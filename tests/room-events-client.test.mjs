import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {setImmediate as tick} from 'node:timers/promises'
import {subscribe} from '../dist/room-events.js'
import {roomSession} from '../dist/rooms.js'

const room={code:'ABC234',revision:4,color:'b',state:'active',moves:['e2e4','e7e5'],
  reason:null,result:'*',updatedAt:10}
const event=value=>({data:JSON.stringify(value)})

async function waitForSocket(sockets,index) {
  const deadline=performance.now()+5000
  while(!sockets[index] && performance.now()<deadline) await tick()
  assert.ok(sockets[index],'No se inició el canal esperado')
  return sockets[index]
}

function browser(t) {
  const sockets=[],events=[],presence=[]
  const original=globalThis.WebSocket
  const saved=globalThis.location
  globalThis.location=new URL('http://localhost:4460/')
  globalThis.WebSocket=class {
    sent=[]
    closed=false
    readyState=1
    constructor(url) {
      this.url=url
      sockets.push(this)
    }
    send(data) {this.sent.push(data)}
    close() {this.closed=true}
  }
  t.after(()=>{
    globalThis.WebSocket=original
    if(saved) globalThis.location=saved
    else delete globalThis.location
  })
  const start=(player=async()=>'a'.repeat(64))=>subscribe({...room,player,
    onStatus:status=>events.push(status),onRoom:r=>events.push(r),onPresence:value=>presence.push(value)})
  return {sockets,events,presence,start}
}

function edge(t,content='edge') {
  const prior=globalThis.document
  globalThis.document={querySelector:key=>key==='meta[name="chess-rooms"]'?{content}:null}
  t.after(()=>{
    if(prior) globalThis.document=prior
    else delete globalThis.document
  })
}

test('Cambiar de sala antes de obtener la identidad cancela la espera y no envía credenciales tardías',async t=>{
  const {sockets,start,events}=browser(t)
  const pending=Promise.withResolvers()
  let signal
  const cancel=start(s=>{signal=s;return pending.promise})
  await Promise.resolve()
  const socket=sockets[0]
  const late=socket.onmessage
  const opening=socket.onopen()
  cancel()
  assert.ok(signal.aborted)
  pending.resolve('b'.repeat(64))
  await opening
  late(event(room))
  assert.deepEqual(events,[])
  assert.ok(socket.closed)
  assert.deepEqual(socket.sent,[])
  start()()
  await Promise.resolve()
  assert.equal(sockets.length,1)
})

test('Sin canal o con HTTP fuera de localhost avisa una sola vez y sin obtener la identidad',async t=>{
  const {sockets,start,events}=browser(t)
  let callers=0
  function player(){callers++}
  globalThis.location=new URL('http://example.test/academy/')
  start(player)
  await Promise.resolve()
  globalThis.location=new URL('http://localhost:4460/')
  globalThis.WebSocket=undefined
  start(player)
  await Promise.resolve()
  assert.deepEqual(events,['closed','closed'])
  assert.equal(callers,0)
  assert.equal(sockets.length,0)
})

test('Esperar la autenticación no desactiva el respaldo indefinidamente',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {sockets,start,events}=browser(t)
  start()
  await Promise.resolve()
  const socket=sockets[0]
  await socket.onopen()
  assert.equal(socket.url,'ws://localhost:4460/api/rooms/events')
  assert.equal(socket.sent.length,1)
  assert.deepEqual(events,[])
  const late=socket.onmessage
  t.mock.timers.tick(8000)
  assert.ok(socket.closed)
  late(event(room))
  assert.deepEqual(events,['closed'])
})

test('Una instantánea ajena o antigua no reemplaza el tablero y los cierres tardíos no duplican el aviso',async t=>{
  const {sockets,start,events}=browser(t)
  for(const payload of [{...room,revision:3},{...room,code:'DEF567'}]) {
    start()
    await Promise.resolve()
    const socket=sockets.at(-1)
    await socket.onopen()
    const close=socket.onclose
    socket.onmessage(event(room))
    socket.onmessage(event(room))
    socket.onmessage(event(payload))
    close()
    assert.deepEqual(events.splice(0),[room,'open','closed'])
    assert.ok(socket.closed)
  }
})

test('HTTPS usa WSS del mismo origen. En edge solo viaja una clave de enrutamiento en la URL',async t=>{
  const {sockets,start}=browser(t)
  globalThis.location=new URL('https://chess.example.test:8443/path/?game=private')
  const direct=start()
  await Promise.resolve()
  assert.equal(sockets.at(-1).url,'wss://chess.example.test:8443/api/rooms/events')
  direct()
  edge(t)
  const hash=createHash('sha256').update(room.code).digest('hex')
  for(const [origin,endpoint] of [['https://chess.example.test','wss://chess.example.test'],
    ['http://127.0.0.1:8124','ws://127.0.0.1:8124']]) {
    globalThis.location=new URL(origin)
    const cancel=start()
    const socket=await waitForSocket(sockets,sockets.length)
    assert.equal(socket.url,endpoint+'/api/rooms/events/'+hash)
    await socket.onopen()
    assert.deepEqual(JSON.parse(socket.sent[0]),{player:'a'.repeat(64),code:room.code,revision:4,protocol:2})
    cancel()
  }
})

test('Una acción tiene un único dueño hasta el resultado. Una respuesta busy no reenvía nada',async t=>{
  const {start,sockets,events,presence}=browser(t)
  const cancel=start()
  await Promise.resolve()
  const socket=sockets[0],body={revision:4,uci:'g8f6'}
  await socket.onopen()
  assert.equal(cancel.send('move',body),null)
  socket.onmessage(event({type:'room',room,online:true}))
  const first=cancel.send('move',body)
  assert.deepEqual(JSON.parse(socket.sent.at(-1)),{type:'action',id:1,action:'move',body})
  await assert.rejects(cancel.send('move',body),{code:'busy'})
  socket.onmessage(event({type:'result',id:1,error:'busy'}))
  await assert.rejects(first,{code:'busy'})
  assert.equal(socket.sent.length,2)
  const retry=cancel.send('move',body)
  const next={...room,revision:5,moves:[...room.moves,body.uci]}
  socket.onmessage(event({type:'presence',online:false}))
  socket.onmessage(event({type:'result',id:2,room:next}))
  assert.deepEqual(await retry,next)
  await assert.rejects(cancel.send('move',body),{code:'stale'})
  assert.deepEqual(events,[room,'open'])
  assert.deepEqual(presence,[true,false])
  cancel()
  assert.deepEqual(presence,[true,false,null])
})

test('Sites usa WSS del mismo origen, un solo watch sin identidad y detecta la ausencia de respuesta',async t=>{
  edge(t,'sites')
  t.mock.timers.enable({apis:['setTimeout']})
  const {start,sockets,events,presence}=browser(t)
  globalThis.location=new URL('https://chess.example.test/academy/')
  const cancel=start()
  await Promise.resolve()
  const socket=sockets[0]
  assert.equal(socket.url,'wss://chess.example.test/api/rooms/events')
  await socket.onopen()
  socket.onmessage(event({type:'room',room}))
  assert.deepEqual(events,[room,'open'])
  cancel.watch()
  cancel.watch()
  assert.deepEqual(socket.sent.slice(1).map(s=>JSON.parse(s)),[{type:'watch'}])
  socket.onmessage(event({type:'unchanged'}))
  t.mock.timers.tick(9000)
  assert.deepEqual(events,[room,'open'])
  cancel.watch()
  const next={...room,revision:5,moves:[...room.moves,'g1f3']}
  socket.onmessage(event({type:'room',room:next}))
  t.mock.timers.tick(9000)
  assert.deepEqual(events,[room,'open',next])
  cancel.watch()
  t.mock.timers.tick(8000)
  assert.ok(socket.closed)
  assert.deepEqual(events,[room,'open',next,'closed'])
  assert.deepEqual(presence,[])
})

test('Sites recibe una oferta durante el turno propio y actualiza la sala sin consultar por HTTP',async t=>{
  edge(t,'sites')
  t.mock.timers.enable({apis:['setTimeout']})
  const {sockets}=browser(t)
  let time=0
  const initial={...room,color:'w'},http=[]
  const s=roomSession(async path=>{
    http.push(path)
    return path?initial:{rooms:[initial]}
  },()=>{},{now:()=>time,player:async()=>'a'.repeat(64),subscribe})
  t.after(s.detach)
  await s.action('roomsOpen')
  await s.action('roomsResume',room.code)
  const socket=await waitForSocket(sockets,0)
  await socket.onopen()
  socket.onmessage(event({type:'room',room:initial}))
  time=3000
  t.mock.timers.tick(3000)
  assert.deepEqual(JSON.parse(socket.sent[1]),{type:'watch'})
  const offered={...initial,revision:5,offer:'b'}
  socket.onmessage(event({type:'room',room:offered}))
  assert.equal(s.state.current.offer,'b')
  time=9000
  t.mock.timers.tick(6000)
  assert.equal(socket.sent.length,2,'no se repite la búsqueda de una oferta recibida')
  const accept=s.action('roomsAccept')
  assert.deepEqual(JSON.parse(socket.sent[2]),{type:'action',id:1,action:'accept',body:{revision:5}})
  socket.onmessage(event({type:'result',id:1,room:{...initial,state:'finished',revision:6,
    result:'1/2-1/2',reason:'agreement'}}))
  await accept
  assert.equal(s.board.result,'1/2-1/2')
  assert.ok(socket.closed)
  assert.deepEqual(http,['','/'+room.code])
})

test('Sites permite responder a una jugada recibida con Actualizar antes del siguiente watch',async t=>{
  edge(t,'sites')
  const {sockets}=browser(t)
  let current=room
  const http=[]
  const s=roomSession(async path=>{
    http.push(path)
    return path?current:{rooms:[current]}
  },()=>{},{player:async()=>'a'.repeat(64),subscribe})
  t.after(s.detach)
  await s.action('roomsOpen')
  await s.action('roomsResume',room.code)
  const socket=await waitForSocket(sockets,0)
  await socket.onopen()
  socket.onmessage(event({type:'room',room}))
  current={...room,moves:[...room.moves,'g1f3'],revision:5}
  await s.action('roomsRefresh')
  assert.equal(s.board.b.turn(),'b')
  const move=s.action('move','b8c6')
  assert.equal(socket.sent.length,2)
  assert.deepEqual(JSON.parse(socket.sent[1]),{type:'action',id:1,action:'move',body:{revision:5,uci:'b8c6'}})
  socket.onmessage(event({type:'result',id:1,room:{...current,revision:6,moves:[...current.moves,'b8c6']}}))
  await move
  assert.equal(s.board.b.turn(),'w')
  assert.deepEqual(http,['','/'+room.code,'/'+room.code])
})

test('Falta de acuse, cancelación o ID incorrecto no autorizan un segundo transporte',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {start,sockets}=browser(t)
  for(const cause of ['timeout','abort','badId','badError','wrongSeat','lost','stop']) {
    const cancel=start()
    await Promise.resolve()
    const socket=sockets.at(-1)
    await socket.onopen()
    socket.onmessage(event({type:'room',room,online:true}))
    const controller=new AbortController()
    const pending=cancel.send('resign',{revision:4},controller.signal)
    if(cause==='timeout') t.mock.timers.tick(7500)
    if(cause==='abort') controller.abort()
    if(cause==='lost') socket.onclose()
    if(cause==='stop') cancel()
    if(cause==='badId') socket.onmessage(event({type:'result',id:2,room:{...room,revision:5}}))
    if(cause==='badError') socket.onmessage(event({type:'result',id:1,error:''}))
    if(cause==='wrongSeat') socket.onmessage(event({type:'result',id:1,room:{...room,color:'w',revision:5}}))
    await assert.rejects(pending,{code:'uncertain'})
    assert.ok(socket.closed)
    assert.equal(socket.sent.length,2)
  }
})

test('Edge aguanta dos cortes sin jugadas, bloquea durante el corte y limita los reintentos sin sondeo HTTP',async t=>{
  edge(t)
  t.mock.timers.enable({apis:['setTimeout']})
  const channels=[],calls=[]
  let time=0
  const current={...room,color:'w'}
  const session=roomSession(async(path,body)=>{
    calls.push({path,body})
    return path?current:{rooms:[current]}
  },()=>{},{now:()=>time,subscribe:options=>{
    channels.push(options)
    return ()=>{}
  }})
  t.after(session.detach)
  await session.action('roomsOpen')
  await session.action('roomsResume',room.code)
  assert.equal(session.state.offline,true)
  channels[0].onRoom(current)
  channels[0].onStatus('open')
  assert.equal(session.state.offline,false)
  channels[0].onStatus('closed')
  assert.equal(session.state.offline,true)
  await session.action('move','g1f3')
  time=3000
  t.mock.timers.tick(3000)
  assert.equal(channels.length,2)
  // A repeated proxy timeout must not start a permanent reconnect loop.
  channels[1].onRoom(current)
  channels[1].onStatus('open')
  time+=60000
  t.mock.timers.tick(60000)
  channels[1].onStatus('closed')
  assert.ok(!session.state.paused && session.state.offline)
  for(const [index,delay] of [[2,9000],[3,24000]]) {
    time+=delay
    t.mock.timers.tick(delay)
    assert.equal(channels.length,index+1)
    channels[index].onRoom(current)
    channels[index].onStatus('open')
    assert.equal(session.state.offline,false)
    time+=60000
    t.mock.timers.tick(60000)
    channels[index].onStatus('closed')
  }
  assert.ok(session.state.paused)
  t.mock.timers.tick(1800000)
  assert.equal(channels.length,4)
  session.reconnect(true,'focus')
  session.reconnect(true,'focus')
  assert.equal(channels.length,5)
  channels[4].onRoom(current)
  channels[4].onStatus('open')
  assert.ok(!session.state.paused && !session.state.offline)
  assert.deepEqual(calls.map(c=>c.path),['','/'+room.code])
})

for(const mode of ['local','edge','sites']) test('Una jugada enviada antes del corte se reconcilia sin POST ni segundo envío en '+mode,async t=>{
  if(mode!=='local') edge(t,mode)
  const {sockets}=browser(t)
  const calls=[]
  const initial={...room,color:'w'}
  const session=roomSession(async(path,body)=>{
    calls.push({path,body})
    return path?initial:{rooms:[initial]}
  },()=>{},{player:async()=>'a'.repeat(64),subscribe})
  t.after(session.detach)
  await session.action('roomsOpen')
  await session.action('roomsResume',room.code)
  await waitForSocket(sockets,0)
  await sockets[0].onopen()
  sockets[0].onmessage(event({type:'room',room:initial,online:true}))
  const moved=session.action('move','g1f3')
  sockets[0].onclose()
  await moved
  await waitForSocket(sockets,1)
  assert.equal(sockets.length,2)
  await sockets[1].onopen()
  const committed={...initial,moves:[...initial.moves,'g1f3'],revision:5}
  sockets[1].onmessage(event({type:'room',room:committed,online:true}))
  assert.deepEqual(session.board.moves,committed.moves)
  assert.equal(sockets.flatMap(ws=>ws.sent).filter(data=>JSON.parse(data).type==='action').length,1)
  assert.deepEqual(calls.map(c=>c.body),[undefined,undefined])
})
