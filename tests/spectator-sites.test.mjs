import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {rm} from 'node:fs/promises'
import {previewSites} from '../sites-local.mjs'

test('Sites: varios espectadores solo leen la misma partida y no ocupan plaza',{timeout:120000},async t=>{
  const {mf,db,url,artifacts,directory}=await previewSites()
  t.after(async()=>{
    await mf.dispose()
    await rm(directory,{recursive:true,force:true})
    await rm(artifacts.directory,{recursive:true,force:true})
  })
  const origin=url.origin, white=randomBytes(32).toString('hex'),black=randomBytes(32).toString('hex')
  async function send(path,key,body,header='X-Player') {
    const res=await fetch(origin+path,{method:body===undefined?'GET':'POST',
      headers:{[header]:key,Origin:origin,...(body===undefined?{}:{'Content-Type':'application/json'})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})})
    return {status:res.status,data:await res.json()}
  }
  let created=await send('/api/rooms',white,{color:'w'})
  assert.equal(created.status,200)
  const code=created.data.code
  assert.equal((await send('/api/spectators/'+code,white,{})).status,404)
  let joined=await send('/api/rooms/'+code+'/join',black,{})
  assert.equal(joined.data.state,'active')
  let link=await send('/api/spectators/'+code,white,{})
  assert.equal(link.status,200)
  const token=link.data.token
  assert(!JSON.stringify(link.data).includes(code))
  assert.match(token,/^[a-f0-9]{48}$/)
  assert.notEqual((await db.prepare('SELECT token_hash FROM chess_spectators').first()).token_hash,token)
  const paths=Array.from({length:5},()=>send('/api/spectators',token,undefined,'X-Spectator'))
  for(const snapshot of await Promise.all(paths)) {
    assert.equal(snapshot.status,200)
    assert.deepEqual(snapshot.data.moves,[])
    assert(!JSON.stringify(snapshot.data).includes(white))
  }
  assert.equal((await send('/api/spectators','0'.repeat(48),undefined,'X-Spectator')).status,404)
  await db.prepare('UPDATE chess_spectator_daily SET reads=4999').run()
  assert.equal((await send('/api/spectators',token,undefined,'X-Spectator')).status,200)
  const capped=await send('/api/spectators',token,undefined,'X-Spectator')
  assert.equal(capped.status,429)
  assert.equal(capped.data.error,'spectator_quota')
  await db.prepare('DELETE FROM chess_spectator_daily').run()
  assert.notEqual((await send('/api/rooms/'+code+'/move',token,{revision:2,uci:'e2e4'})).status,200)
  const moved=await send('/api/rooms/'+code+'/move',white,{revision:2,uci:'e2e4'})
  assert.equal(moved.status,200)
  const viewers=await Promise.all(Array.from({length:5},()=>send('/api/spectators',token,undefined,'X-Spectator')))
  for(const viewer of viewers) {
    assert.equal(viewer.status,200)
    assert.deepEqual(viewer.data.moves,['e2e4'])
    assert.equal(viewer.data.revision,moved.data.revision)
  }
  const rotated=await send('/api/spectators/'+code,white,{})
  assert.equal(rotated.status,200)
  assert.equal((await send('/api/spectators',token,undefined,'X-Spectator')).status,200)
  assert.equal((await send('/api/spectators',rotated.data.token,undefined,'X-Spectator')).status,200)
  await db.prepare('UPDATE chess_rooms SET expires=? WHERE code=?').bind(Date.now()-1,code).run()
  assert.equal((await send('/api/spectators',token,undefined,'X-Spectator')).status,404)
  console.log('5 espectadores sincronizados; el contador diario D1 bloquea el exceso.')
})

test('Una base anterior sin la migración permite crear partidas',{timeout:120000},async t=>{
  const {mf,db,url,artifacts,directory}=await previewSites()
  t.after(async()=>{
    await mf.dispose()
    await rm(directory,{recursive:true,force:true})
    await rm(artifacts.directory,{recursive:true,force:true})
  })
  await db.prepare('DROP TABLE chess_spectators').run()
  await db.prepare('DROP TABLE chess_spectator_daily').run()
  const res=await fetch(url.origin+'/api/rooms',{method:'POST',
    headers:{'X-Player':randomBytes(32).toString('hex'),Origin:url.origin,'Content-Type':'application/json'},
    body:JSON.stringify({color:'w'})})
  assert.equal(res.status,200)
  assert.equal((await res.json()).state,'waiting')
})
