import {test} from 'node:test'
import assert from 'node:assert/strict'
import {roomSession,browserRooms} from '../dist/rooms.js'

const initial={code:'ABC234',state:'active',revision:2,moves:[],color:'b',
  reason:null,result:'*',createdAt:100,updatedAt:123}
const afterWhite={...initial,moves:['e2e4'],revision:3}
const afterBlack={...afterWhite,moves:['e2e4','e7e5'],revision:4}

async function setup(t,mode='sites',start=initial) {
  const saved=globalThis.document
  globalThis.document={querySelector:key=>key==='meta[name="chess-rooms"]'?{content:mode}:null}
  t.after(()=>{if(saved) globalThis.document=saved;else delete globalThis.document})
  t.mock.timers.enable({apis:['setTimeout']})
  const channels=[],calls=[],watches=[]
  let time=0
  const source={value:start}
  const session=roomSession(async(path,body)=>{
    calls.push({path,body})
    if(source.error) throw Object.assign(Error(),{code:source.error})
    return path?source.value:{rooms:[source.value]}
  },()=>{},{
    now:()=>time,subscribe:options=>{
      channels.push(options)
      const cancel=()=>{options.closed=true}
      cancel.watch=()=>watches.push(time)
      cancel.send=(...args)=>options.send(...args)
      return cancel
    }
  })
  t.after(session.dispose)
  await session.action('roomsOpen')
  await session.action('roomsResume',start.code)
  function open(room=source.value) {
    const channel=channels.at(-1)
    channel.onRoom(room)
    channel.onStatus('open')
    return channel
  }
  function advance(ms) {
    time+=ms
    t.mock.timers.tick(ms)
  }
  return {session,state:session.state,channels,calls,watches,open,advance,source}
}

test('Edge recupera la jugada del rival tras dos cortes sin avances y descarta pestañas antiguas',async t=>{
  const {session,state,channels,calls,open,advance}=await setup(t,'edge')
  const first=open()
  first.onStatus('closed')
  advance(3000)
  open().onStatus('closed')
  advance(9000)
  assert.equal(channels.length,3)
  assert.equal(state.offline,true)
  first.onRoom(afterBlack)
  assert.deepEqual(session.board.moves,[])
  const third=open(afterWhite)
  assert.deepEqual(session.board.moves,afterWhite.moves)
  assert.ok(!state.offline && !state.paused)
  third.onStatus('closed')
  advance(3000)
  assert.equal(channels.length,4,'una nueva revisión devuelve el primer intento')
  open(afterWhite)
  session.suspend()
  assert.ok(channels.at(-1).closed)
  advance(500000)
  assert.equal(channels.length,4)
  session.reconnect()
  session.reconnect(true,'focus')
  session.reconnect()
  assert.equal(channels.length,5,'visibility, focus y pageshow comparten la conexión')
  open(afterWhite)
  session.reconnect(true,'focus')
  session.reconnect()
  assert.equal(calls.length,2)
})

test('Sites limita las lecturas WS por turno y las detiene a los cinco minutos sin avances',async t=>{
  const {state,session,advance,open,calls,watches,channels}=await setup(t)
  const socket=open()
  for(const ms of [3000,4000,4000,5000,5000,5000,5000]) advance(ms)
  assert.deepEqual(watches,[3000,7000,11000,16000,21000,26000,31000])
  advance(7999)
  assert.equal(watches.length,7)
  advance(1)
  for(let i=0;i<7;i++) advance(8000)
  assert.equal(watches.length,15)
  advance(24999)
  assert.equal(watches.length,15)
  advance(1)
  assert.equal(watches.length,16)
  const third={...afterBlack,moves:[...afterBlack.moves,'g1f3'],revision:5}
  socket.onRoom(third)
  advance(3000)
  assert.equal(watches.length,17)
  advance(14999)
  assert.equal(watches.length,17)
  advance(1)
  assert.equal(watches.length,18)
  advance(29999)
  assert.equal(watches.length,18)
  advance(1)
  assert.equal(watches.length,19)
  for(let i=0;i<8;i++) advance(30000)
  assert.equal(watches.length,27)
  assert.ok(!state.paused)
  // Neither a tab switch nor an identical fresh snapshot starts another budget.
  session.suspend()
  session.reconnect()
  open(third)
  advance(12000)
  assert.ok(state.paused && channels.at(-1).closed)
  session.reconnect(true,'focus')
  session.suspend()
  session.reconnect()
  advance(3600000)
  assert.equal(channels.length,2)
  assert.equal(calls.length,2)
  assert.equal(watches.length,27)
  await session.action('roomsRefresh')
  assert.equal(channels.length,3)
  assert.ok(!state.paused)
})

test('Sites deja refrescar y mover a mano con WS bloqueado, sin abrir conexiones ni leer en segundo plano',async t=>{
  const {state,session,advance,calls,channels,source}=await setup(t,'sites',afterWhite)
  channels[0].onStatus('closed')
  await session.action('move','e7e5')
  advance(3000)
  channels[1].onStatus('closed')
  assert.ok(state.manual && !state.paused && !state.offline)
  assert.equal(calls.length,2)
  source.value=afterBlack
  await session.action('move','e7e5')
  assert.deepEqual(calls[2],{path:'/ABC234/move',body:{revision:3,uci:'e7e5'}})
  assert.deepEqual(session.board.moves,afterBlack.moves)
  await session.action('roomsRefresh')
  assert.deepEqual(calls[3],{path:'/ABC234',body:undefined})
  session.suspend()
  session.reconnect()
  advance(3600000)
  assert.equal(channels.length,2)
  assert.equal(calls.length,4)
})

test('Sites no vuelve a enviar una jugada incierta al entrar en modo manual',async t=>{
  const {state,session,calls,channels,open,source}=await setup(t,'sites',afterWhite)
  const socket=open()
  socket.send=async()=>{
    socket.onStatus('closed')
    throw Object.assign(Error(),{code:'uncertain'})
  }
  await session.action('move','e7e5')
  assert.equal(channels.length,2)
  channels[1].onStatus('closed')
  assert.ok(state.manual && state.offline)
  await session.action('move','e7e5')
  assert.equal(calls.length,2)
  source.value=afterBlack
  await session.action('roomsRefresh')
  assert.deepEqual(session.board.moves,afterBlack.moves)
  assert.ok(!state.offline)
  assert.ok(calls.every(call=>!call.body))
})

test('Si se pierde el canal local en turno propio se detecta pronto una jugada hecha en otra pestaña',async t=>{
  const {session,advance,source,open,calls}=await setup(t,'local',afterWhite)
  open().onStatus('closed')
  advance(0)
  await Promise.resolve()
  source.value=afterBlack
  advance(3000)
  await Promise.resolve()
  assert.deepEqual(session.board.moves,afterBlack.moves)
  assert.equal(calls.length,4)
  assert.ok(calls.every(call=>!call.body))
})

test('HTTP 429 y 503 sin JSON se identifican y nunca se repite el POST',async t=>{
  let status=429,calls=0
  t.mock.method(globalThis,'fetch',async()=>{
    calls++
    return new Response('<html></html>',{status})
  })
  const send=()=>browserRooms('/ABC234/resign',{revision:2},undefined,async()=>'a'.repeat(64))
  await assert.rejects(send(),{code:'rate_limit'})
  status=503
  await assert.rejects(send(),{code:'unavailable'})
  assert.equal(calls,2)
})

for(const reason of ['quota','create_limit']) test('El tope '+reason+' no reintenta la creación ni impide reanudar una partida pendiente',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push([path,options.body])
    if(options.body) return Response.json({error:reason},{status:429})
    return Response.json(path==='/api/rooms'?{rooms:[initial]}:initial)
  })
  const s=roomSession((path,body,signal)=>browserRooms(path,body,signal,async()=>'b'.repeat(64)),()=>{})
  t.after(s.dispose)
  await s.action('roomsOpen')
  await s.action('roomsCreate','w')
  assert.match(s.state.error,/00:00 UTC/)
  assert.ok(!s.state.paused && !s.state.offline)
  assert.equal(calls.length,2)
  await s.action('roomsResume',initial.code)
  assert.equal(s.state.current.code,initial.code)
  assert.equal(calls.length,3)
})

for(const queued of [true,false]) test('Abandono atrasado permanece visible tras '+(queued?'una actualización en cola':'refrescar'),async t=>{
  const {session,state,calls,source,open}=await setup(t,'sites',{...afterWhite,color:'w'})
  const channel=open()
  let attempts=0
  channel.send=async(action,body)=>{
    assert.equal(action,'resign')
    attempts++
    if(attempts===1) {
      assert.equal(body.revision,3)
      source.value={...afterBlack,color:'w'}
      if(queued) channel.onRoom(source.value)
      throw Object.assign(Error(),{code:'stale'})
    }
    assert.equal(body.revision,4)
    return {...source.value,state:'finished',result:'0-1',reason:'resign',revision:5}
  }
  await session.action('roomsResign')
  await Promise.resolve()
  assert.equal(state.current.revision,4)
  assert.equal(state.current.state,'active')
  assert.match(state.resignWarning,/sigue en curso/)
  channel.onRoom(source.value)
  await session.action('roomsRefresh')
  assert.match(state.resignWarning,/Abandonar/)
  assert.equal(attempts,1)
  assert.ok(calls.every(call=>!call.body))
  await session.action('roomsResign')
  assert.equal(state.current.result,'0-1')
  assert.equal(state.resignWarning,null)
})

for(const code of ['rate_limit','quota','busy','unavailable']) test('Una respuesta '+code+' pausa la sincronización hasta que se solicite un refresco',async t=>{
  const {state,session,advance,open,calls,watches,channels,source}=await setup(t)
  const socket=open()
  source.error=code
  await session.action('roomsRefresh')
  assert.ok(state.paused && state.offline && state.error && socket.closed)
  if(code==='rate_limit') assert.match(state.error,/minuto/)
  session.reconnect(true,'focus')
  session.suspend()
  session.reconnect()
  advance(3600000)
  assert.equal(calls.length,3)
  assert.equal(channels.length,1)
  assert.equal(watches.length,0)
  source.error=null
  await session.action('roomsRefresh')
  assert.equal(channels.length,2)
  open()
  assert.ok(!state.paused && !state.offline && !state.error)
})
