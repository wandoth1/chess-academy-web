import {test} from 'node:test'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {simulate} from '../edge-local.mjs'
import {updateRoomGame} from '../dist/room-game.js'

const token=()=>randomBytes(32).toString('hex')
const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const sockets=new Set()
function link(origin,code,player) {
  const hash=createHash('sha256').update(code).digest('hex')
  const socket=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/events/'+hash,{origin})
  sockets.add(socket)
  const queue=[]
  let notify
  socket.on('message',raw=>{
    const text=raw.toString()
    assert(!text.includes(player))
    queue.push(JSON.parse(text))
    notify?.()
  })
  socket.on('close',()=>{sockets.delete(socket);notify?.()})
  socket.on('open',()=>socket.send(JSON.stringify({player,code,revision:0,protocol:2})))
  let seq=0
  return {
    socket,
    async wait(type) {
      const until=Date.now()+15000
      while(true) {
        const i=queue.findIndex(m=>m.type===type)
        if(i!==-1) return queue.splice(i,1)[0]
        if(socket.readyState===3 || Date.now()>until)
          throw Error('Esperando '+type+', estado '+socket.readyState+' y cola '+queue.map(m=>m.type))
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,Math.max(1,until-Date.now()))
          notify=()=>{clearTimeout(timer);resolve()}
        })
      }
    },
    async act(action,revision,uci) {
      socket.send(JSON.stringify({type:'action',id:++seq,action,body:{revision,uci}}))
      const result=await this.wait('result')
      assert.equal(result.id,seq)
      return result
    }
  }
}

test('Worker local con SQLite, WebSockets hibernables, dos plazas y recuperación en frío',{timeout:165000},async t=>{
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'edge-test-'))
  let mf=simulate({directory,test:true})
  t.after(async()=>{
    for(const ws of sockets) ws.close()
    await mf.dispose()
    await rm(directory,{force:true,recursive:true,maxRetries:3})
  })
  let origin=(await mf.ready).origin
  const headers={'Content-Type':'application/json'}
  let http=0
  const req=async(player,path='',body,status=200,extra={})=>{
    http++
    const response=await fetch(origin+'/api/rooms'+path,{method:body?'POST':'GET',
      headers:{...headers,'X-Player':player,Origin:origin,...extra},body:body?JSON.stringify(body):undefined})
    const raw=await response.text()
    assert.equal(response.status,status,path+' '+raw.slice(0,100))
    assert(!raw.includes(player))
    assert.equal(response.headers.get('cache-control'),'no-store')
    return JSON.parse(raw)
  }
  const a=token(),b=token(),c=token()
  assert.match(await (await fetch(origin)).text(),/name="chess-rooms" content="edge"/)
  await req(a,'',null,403,{Origin:'https://otro.invalid'})
  await req(a,'',{color:'x'},400)
  const waiting=await req(a,'',{color:'w'})
  const code=waiting.code,path='/'+code
  await req(c,path,null,404)
  const w=link(origin,code,a)
  assert.equal((await w.wait('room')).online,false)
  const joined=await req(b,path+'/join',{})
  assert.equal(joined.color,'b')
  assert.equal((await w.wait('room')).room.state,'active')
  assert.equal((await req(c,path+'/join',{},409)).error,'full')
  const black=link(origin,code,b)
  assert.equal((await black.wait('room')).online,true)
  assert.equal((await w.wait('presence')).online,true)
  // Force a real isolate eviction: the next frame must work from SQLite and
  // serialized socket attachments, without another authenticated handshake.
  await mf.unsafeEvictDurableObject('academy','ChessRoom',{
    name:createHash('sha256').update(code).digest('hex'),webSockets:'hibernate'
  })
  const before=http
  assert.equal((await black.act('move',2,'e7e5')).error,'turn')
  assert.equal((await w.act('move',2,'e2e5')).error,'illegal')
  let latest
  for(const [index,uci] of ['e2e4','e7e5','f1c4','b8c6','d1h5','g8f6'].entries()) {
    const [actor,other]=index%2?[black,w]:[w,black]
    const {room}=await actor.act('move',index+2,uci)
    assert.equal(room?.revision,index+3)
    const received=(await other.wait('room')).room
    assert.deepEqual(received.moves,room.moves)
    assert.notEqual(received.color,room.color)
    latest=room
  }
  assert.equal((await w.act('move',2,'e2e4')).error,'stale')
  assert.equal((await black.act('offer',8)).room.offer,'b')
  assert.equal((await w.wait('room')).room.offer,'b')
  assert.equal((await w.act('decline',9)).room.offerDeclined,true)
  assert.equal((await black.wait('room')).room.offerDeclined,true)
  assert.equal(http,before)
  black.socket.close()
  assert.equal((await w.wait('presence')).online,false)
  w.socket.close()
  // No later HTTP or WS activity should be needed to release this slot.
  const hash=createHash('sha256').update(code).digest('hex')
  const silent=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/events/'+hash,{origin})
  sockets.add(silent)
  const started=Date.now()
  await once(silent,'open',{signal:AbortSignal.timeout(15000)})
  const closed=once(silent,'close',{signal:AbortSignal.timeout(25000)})
  await mf.unsafeEvictDurableObject('academy','ChessRoom',{name:hash,webSockets:'hibernate'})
  assert.equal((await closed)[0],1008)
  assert.ok(Date.now()-started>=5900)
  sockets.delete(silent)
  await mf.dispose()
  mf=simulate({directory})
  origin=(await mf.ready).origin
  assert.deepEqual((await req(a)).rooms[0].moves,latest.moves)
  const win=await req(a,path+'/move',{revision:10,uci:'h5f7'})
  assert.equal(win.result,'1-0')
  assert.equal((await req(c,path+'/join',{},409)).error,'finished')
  assert.equal(updateRoomGame(null,win).over,true)
  assert.deepEqual((await req(b)).pending[0].moves,win.moves)
  await req(b,path+'/ack',{revision:win.revision})
  assert.deepEqual((await req(b)).pending,[])
  assert.equal((await req(a)).pending.length,1)
  await req(a,path+'/ack',{revision:win.revision})
  const next=await req(a,'',{color:'b'})
  await req(b,'/'+next.code+'/join',{})
  for(const [player,action,revision,uci] of [[b,'move',2,'d2d4'],[a,'move',3,'d7d5'],[a,'offer',4]])
    await req(player,'/'+next.code+'/'+action,{revision,uci})
  const draw=await req(b,'/'+next.code+'/accept',{revision:5})
  assert.equal(draw.result,'1/2-1/2')
  assert.equal(draw.reason,'agreement')
  await req(b,'/'+next.code+'/ack',{revision:6})
  await req(a,'/'+next.code+'/ack',{revision:6})
  const created=await Promise.all(Array.from({length:5},()=>req(a,'',{color:'w'})))
  await req(a,'',{color:'w'},409)
  assert.equal((await req(a)).rooms.length,5)
  await req(a,'/'+created[0].code+'/cancel',{revision:1})
  assert.equal((await req(b,'/'+created[0].code+'/join',{},409)).error,'cancelled')
  assert.equal((await req(a)).rooms.length,4)
})
