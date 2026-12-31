import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {DatabaseSync} from 'node:sqlite'
import {WebSocket} from 'ws'
import {createServer} from '../multiplayer.mjs'

const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const identity=()=>randomBytes(32).toString('hex')

async function setup(t) {
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'clock-server-'))
  let server,base
  const stop=()=>server?.listening && new Promise(resolve=>server.close(resolve))
  t.after(async()=>{
    await stop()
    await rm(directory,{recursive:true,force:true})
  })
  async function start() {
    server=createServer({directory})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    base='http://127.0.0.1:'+server.address().port
  }
  await start()
  async function call(id,suffix='',data,clocks=true) {
    const res=await fetch(base+'/api/rooms'+suffix,{method:data===undefined?'GET':'POST',
      headers:{'X-Player':id,Origin:base,...(clocks?{'X-Chess-Clock':'1'}:{}),
        ...(data===undefined?{}:{'Content-Type':'application/json'})},body:JSON.stringify(data)})
    return {status:res.status,data:await res.json()}
  }
  const sql=work=>{
    const db=new DatabaseSync(join(directory,'rooms.sqlite'))
    try {return work(db)} finally {db.close()}
  }
  return {call,sql,stop,start,get base(){return base}}
}

test('Servidor local: el reloj persiste al reiniciar y la bandera cae con la pestaña cerrada',async t=>{
  const {call,sql,stop,start}=await setup(t)
  const a=identity(),b=identity()
  const {code}=(await call(a,'',{color:'w',clock:'5+3'})).data
  const path='/'+code
  const old=await call(b,path+'/join',{},false)
  assert.deepEqual([old.status,old.data.error],[409,'clock'])
  assert.equal((await call(b,path+'/join',{})).data.clock.running,null)
  await call(a,path+'/move',{revision:2,uci:'e2e4'})
  await call(b,path+'/move',{revision:3,uci:'e7e5'})
  const first=(await call(a,path)).data
  assert.equal(first.clock.running,'w')
  assert.equal(first.revision,5)
  const since=sql(db=>JSON.parse(db.prepare('SELECT clock FROM rooms WHERE code=?').get(code).clock).since)
  await stop()
  await new Promise(resolve=>setTimeout(resolve,1200))
  await start()
  const again=(await call(a,path)).data
  assert.ok(again.clock.w<=first.clock.w-1000,'el tiempo sin servidor también cuenta')
  assert.equal(again.revision,5)
  assert.equal(sql(db=>JSON.parse(db.prepare('SELECT clock FROM rooms WHERE code=?').get(code).clock).since),since)
  // White leaves: after the time is used up, the other listing closes the game.
  sql(db=>db.prepare(`UPDATE rooms SET clock=json_set(clock,'$.since',?) WHERE code=?`)
    .run(Date.now()-400_000,code))
  const list=(await call(b)).data
  assert.deepEqual(list.rooms,[])
  assert.deepEqual([list.pending[0].result,list.pending[0].reason,list.pending[0].clock.w],['0-1','timeout',0])
  const late=await call(a,path+'/move',{revision:5,uci:'g1f3'})
  assert.equal(late.status,409)
  assert.equal((await call(a,path)).data.result,'0-1')
})

test('Servidor local: el canal avisa del vencimiento y una base sin columna de reloj se amplía sin perder partidas',async t=>{
  const {call,sql,stop,start}=await setup(t)
  const a=identity(),b=identity()
  const plain=(await call(a,'',{color:'w'})).data
  await call(b,'/'+plain.code+'/join',{})
  await call(a,'/'+plain.code+'/move',{revision:2,uci:'e2e4'})
  await stop()
  sql(db=>db.exec('ALTER TABLE rooms DROP COLUMN clock'))
  await start()
  const kept=(await call(a,'/'+plain.code)).data
  assert.deepEqual([kept.moves,kept.state,kept.clock],[['e2e4'],'active',undefined])
  assert.equal((await call(b,'/'+plain.code+'/move',{revision:3,uci:'e7e5'})).status,200)
  assert.equal(sql(db=>db.prepare('PRAGMA user_version').get().user_version),2)
  // A second restart keeps the widened schema.
  await stop()
  await start()
  const c=identity(),d=identity()
  const {code}=(await call(c,'',{color:'w',clock:'3+0'})).data
  await call(d,'/'+code+'/join',{})
  await call(c,'/'+code+'/move',{revision:2,uci:'e2e4'})
  await call(d,'/'+code+'/move',{revision:3,uci:'e7e5'})
  await call(c,'/'+code)
  // Damaged clock: the room is rejected and never rewritten.
  const broken=(await call(c,'',{color:'w',clock:'3+0'})).data.code
  sql(db=>db.prepare(`UPDATE rooms SET clock='{"control":"9+9"}' WHERE code=?`).run(broken))
  assert.deepEqual((await call(c,'/'+broken)).data,{error:'corrupt_room'})
  assert.equal((await call(c)).data.skipped,1)
  assert.equal(sql(db=>db.prepare('SELECT clock FROM rooms WHERE code=?').get(broken).clock),'{"control":"9+9"}')
})

test('Servidor local: los dos sockets reciben el final por tiempo',async t=>{
  const server=await setup(t)
  const {call,sql,base}=server
  const a=identity(),b=identity()
  const {code}=(await call(a,'',{color:'w',clock:'3+0'})).data
  await call(b,'/'+code+'/join',{})
  await call(a,'/'+code+'/move',{revision:2,uci:'e2e4'})
  const sockets=[]
  t.after(()=>sockets.forEach(ws=>ws.terminate()))
  async function watch(player) {
    const ws=new WebSocket(base.replace('http:','ws:')+'/api/rooms/events',{origin:base})
    sockets.push(ws)
    const seen=[]
    ws.on('message',data=>seen.push(JSON.parse(data)))
    await once(ws,'open')
    ws.send(JSON.stringify({code,player,revision:0,protocol:2}))
    return {seen,async until(ready) {
      const end=Date.now()+5000
      while(!seen.some(f=>f.room && ready(f.room))) {
        assert.ok(Date.now()<end,'sin aviso: '+JSON.stringify(seen.at(-1)))
        await new Promise(resolve=>setTimeout(resolve,20))
      }
      return seen.findLast(f=>f.room).room
    }}
  }
  const white=await watch(a),black=await watch(b)
  await black.until(r=>r.revision===3)
  // Black's move reaches White through the socket, which starts the clock.
  await call(b,'/'+code+'/move',{revision:3,uci:'e7e5'})
  const started=await white.until(r=>r.moves.length===2 && r.clock.wait!==null)
  assert.equal(started.clock.running,'w')
  await black.until(r=>r.revision===started.revision && r.clock.wait!==null)
  sql(db=>db.prepare(`UPDATE rooms SET clock=json_set(clock,'$.since',?) WHERE code=?`)
    .run(Date.now()-200_000,code))
  await call(a,'/'+code)
  for(const peer of [white,black]) {
    const done=await peer.until(r=>r.state==='finished')
    assert.deepEqual([done.result,done.reason],['0-1','timeout'])
  }
})
