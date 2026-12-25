import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import path from 'node:path'
import {WebSocket} from 'ws'
import {createServer} from '../multiplayer.mjs'
import {simulate} from '../edge-local.mjs'
import {previewSites} from '../sites-local.mjs'

const secret=()=>randomBytes(32).toString('hex')
const frame=(ply,line=[],marks=[],arrows=[])=>({ply,line,marks,arrows})
async function run(t,kind) {
  const local=kind==='node',sites=kind==='sites'
  const root=path.resolve('outputs')
  await mkdir(root,{recursive:true})
  const directory=await mkdtemp(path.join(root,'review-test-'))
  let mf,server,origin,db,artifacts
  const connections=[]
  t.after(async()=>{
    for(const ws of connections) ws.close()
    if(server) await new Promise(resolve=>server.close(resolve))
    await mf?.dispose()
    for(const folder of [directory,artifacts?.directory]) {
      if(!folder) continue
      assert.equal(path.dirname(path.resolve(folder)),root)
      await rm(folder,{recursive:true,maxRetries:4,force:true})
    }
  })
  if(local) {
    server=createServer({directory})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    origin='http://127.0.0.1:'+server.address().port
  } else {
    if(sites) ({mf,db,artifacts}=await previewSites({directory}))
    else mf=simulate({directory,test:true})
    origin=(await mf.ready).origin
  }
  const a=secret(),b=secret(),outsider=secret()
  async function req(key,route,body) {
    const res=await fetch(origin+'/api/rooms'+route,{method:body?'POST':'GET',
      headers:{'X-Player':key,'Content-Type':'application/json',Origin:origin},
      body:body?JSON.stringify(body):undefined})
    assert.equal(res.status,200,route)
    return res.json()
  }
  const waiting=await req(a,'',{color:'w'})
  const {code,createdAt}=waiting
  const suffix=kind==='edge'?'/'+createHash('sha256').update(code).digest('hex'):''
  const active=await req(b,'/'+code+'/join',{})
  async function open(player,room,override={}) {
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/review'+suffix,{origin})
    connections.push(ws)
    const queue=[]
    let wake
    ws.on('message',raw=>{queue.push(raw.toString());wake?.()})
    ws.on('close',()=>wake?.())
    await once(ws,'open')
    const send=msg=>ws.send(JSON.stringify(msg))
    async function read(type) {
      if(!queue.length && ws.readyState!==3) await new Promise((resolve,reject)=>{
        const id=setTimeout(()=>reject(Error('Missing review packet '+type)),9000)
        wake=()=>{clearTimeout(id);wake=null;resolve()}
      })
      const raw=queue.shift()
      assert.ok(raw,'Closed before '+type)
      for(const token of [a,b,outsider,code,'player','history','moves']) assert(!raw.includes(token))
      const packet=JSON.parse(raw)
      if(type) assert.equal(packet.type,type)
      return packet
    }
    send({protocol:1,player,createdAt,code,revision:room.revision,...override})
    return {read,send,ws}
  }
  const denied=await open(a,active)
  await denied.read('error')
  const after=await req(a,'/'+code+'/move',{revision:active.revision,uci:'e2e4'})
  const end=await req(b,'/'+code+'/resign',{revision:after.revision})
  assert.equal(end.state,'finished')
  for(const [key,override] of [[outsider,{}],[a,{createdAt:createdAt+1}],[b,{revision:active.revision}]]) {
    const other=await open(key,end,override)
    await other.read('error')
  }
  const first=await open(a,end)
  const packet=await first.read('review')
  const {sessionId}=packet
  if(sites) assert.equal(sessionId,'empty')
  else assert.match(sessionId,/^[0-9a-f]{32}$/)
  assert.deepEqual(packet,{type:'review',sessionId,frame:frame(1),online:sites?null:false,version:0,
    ...(sites?{batch:1}:{})})
  const second=await open(b,end)
  assert.deepEqual(await second.read('review'),{...packet,online:sites?null:true})
  if(!sites) assert.equal((await first.read('presence')).online,true)
  const row=()=>db.prepare('SELECT * FROM chess_review WHERE code=?').bind(code).first()
  if(sites) assert.equal(await row(),null)
  const edit=(version,frame)=>({type:'edit',version,frame})
  const line=frame(1,['c7c5'],['d4'],['g1f3'])
  first.send(edit(0,line))
  const ack=await first.read('ack')
  assert.deepEqual(ack.frame,line)
  assert.match(ack.sessionId,/^[0-9a-f]{32}$/)
  if(!sites) assert.equal(ack.sessionId,sessionId)
  // Two clients submit edits based on the same initial diagram.
  second.send(edit(0,frame(0)))
  if(!sites) assert.deepEqual((await second.read('review')).frame,line)
  assert.equal((await second.read('error')).error,'conflict')
  assert.deepEqual(await second.read('review'),{...ack,type:'review'})
  const late=await open(a,end)
  const restored=await late.read('review')
  assert.equal(restored.sessionId,ack.sessionId)
  assert.equal(restored.version,1)
  assert.deepEqual(restored.frame,line)
  if(kind==='edge') await mf.unsafeEvictDurableObject('academy','ChessRoom',{
    name:createHash('sha256').update(code).digest('hex'),webSockets:'hibernate'
  })
  late.send(edit(1,frame(1,['e2e4'])))
  assert.equal((await late.read('error')).error,'invalid')
  if(sites) {
    const saved=await row()
    assert.equal(saved.session_id,ack.sessionId)
    assert.deepEqual(JSON.parse(saved.frame),line)
    first.send({type:'watch'})
    await first.read('unchanged')
    first.send('w')
    assert.equal(await first.read(),'u')
    assert.deepEqual(await row(),saved)
    first.send('listen')
    second.send('listen')
  }
  second.send(edit(1,frame(0)))
  const change=await second.read('ack')
  assert.equal(change.version,2)
  assert.equal(change.sessionId,ack.sessionId)
  assert.deepEqual(await first.read('review'),{...change,type:'review',frame:frame(0)})
  assert.deepEqual(await req(b,'/'+code),end)
  if(sites) {
    assert.equal((await row()).version,2)
    await db.prepare('UPDATE chess_review SET expires=0 WHERE code=?').bind(code).run()
    first.send({type:'watch'})
    assert.equal((await first.read('error')).error,'expired')
    const newSession=await open(a,end)
    assert.deepEqual(await newSession.read('review'),packet)
    newSession.send(edit(0,frame(0)))
    const restarted=await newSession.read('ack')
    assert.equal(restarted.version,1)
    assert.match(restarted.sessionId,/^[0-9a-f]{32}$/)
    assert.notEqual(restarted.sessionId,ack.sessionId)
    assert.deepEqual(JSON.parse((await row()).frame),frame(0))
    assert.deepEqual(await req(b,'/'+code),end)
    await db.prepare('UPDATE chess_rooms SET expires=0 WHERE code=?').bind(code).run()
    newSession.send(edit(1,line))
    assert.equal((await newSession.read('error')).error,'conflict')
    assert.equal((await newSession.read('error')).error,'expired')
    await req(a,'',{color:'w'})
    assert.equal(await row(),null)
  }
}
for(const host of ['node','sites','edge']) test('Revisión entre dos plazas · '+host+
  ' · solo tras el final, conflictos, caducidad y partida intacta',{timeout:90000},t=>run(t,host))
