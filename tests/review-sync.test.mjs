import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {connectReview} from '../dist/review-sync.js'
import {roomSession} from '../dist/rooms.js'
import {localKey} from '../dist/room-storage.js'

const sample={code:'ABC234',state:'finished',color:'w',reason:'agreement',result:'1/2-1/2',
  moves:['e2e4','e7e5'],revision:5,createdAt:100,updatedAt:123}
const active={...sample,state:'active',reason:null,result:'*',revision:4}
const waiting={...active,state:'waiting',moves:[],revision:1}
const start={ply:2,line:[],arrows:[],marks:[]}
const branch={ply:1,line:['c7c5','g1f3'],arrows:['g1f3'],marks:['d4','e4']}
const review=(version=0,frame=start,online=false)=>({type:'review',frame,version,online})
const identified=(sessionId,version,frame,online=true)=>({...review(version,frame,online),sessionId})
const id1='1'.repeat(32),id2='2'.repeat(32)
const secret='b'.repeat(64)
const guard={timeout:15000}

function harness(t,host='local') {
  t.mock.timers.enable({apis:['setTimeout']})
  const sockets=[],frames=[],metadata=[],states=[],locked=[],credentials=[],created=[]
  const after=index=>{
    if(sockets[index]) return Promise.resolve(sockets[index])
    return (created[index]??=Promise.withResolvers()).promise
  }
  const install=(key,value)=>{
    const saved=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})
    t.after(()=>saved?Object.defineProperty(globalThis,key,saved):delete globalThis[key])
  }
  install('location',new URL(host==='local'?'http://127.0.0.1:8129/path':'https://example.test/academy/'))
  install('document',{querySelector:key=>key==='meta[name="chess-rooms"]'?{content:host}:null})
  install('WebSocket',class {
    readyState=1
    sent=[]
    constructor(url) {
      this.url=url
      created[sockets.length]?.resolve(this)
      sockets.push(this)
    }
    send(data){this.sent.push(JSON.parse(data))}
    close(){this.readyState=3}
    receive(data){this.onmessage?.({data:JSON.stringify(data)})}
    drop(){this.onclose?.({code:1006})}
  })
  t.mock.method(globalThis,'fetch',async()=>assert.fail('El estudio no hace peticiones HTTP'))
  let time=0
  const advance=ms=>{time+=ms;t.mock.timers.tick(ms)}
  const options={room:sample,now:()=>time,valid:()=>true,player:async signal=>{credentials.push(signal);return secret},
    onFrame:(frame,meta)=>{frames.push(frame);metadata.push(meta)},
    onStatus:status=>states.push(status),onPending:p=>locked.push(p)}
  function connect(more={}) {
    const result=connectReview({...options,...more})
    if(result) t.after(result.close)
    return result
  }
  async function open(index=0,first=review()) {
    const ws=await after(index)
    await ws.onopen()
    if(first) ws.receive(first)
    return ws
  }
  return {options,connect,after,open,advance,sockets,frames,metadata,states,locked,credentials}
}

test('Una edición adelanta la espera de Sites aunque se cruce la respuesta anterior',guard,async t=>{
  const h=harness(t,'sites')
  const link=h.connect()
  const channel=await h.open(0,{...identified('empty',0,start,null),batch:1})
  h.advance(3000)
  assert.equal(channel.sent.at(-1),'listen')
  h.advance(8100)
  assert.equal(channel.readyState,1)
  assert.ok(link.send(branch))
  channel.receive('u')
  channel.receive({...identified(id1,1,branch,null),type:'ack'})
  assert.equal(h.states.at(-1),'linked')
  assert.deepEqual(h.locked,[true,false])
  assert.equal(h.metadata.at(-1).version,1)
  h.advance(3000)
  assert.equal(channel.sent.at(-1),'listen')
  h.advance(31001)
  assert.equal(channel.readyState,3)
  assert.equal(channel.sent.filter(msg=>msg.type==='edit').length,1)
})

test('La revisión requiere un resultado válido y ninguna conexión se abre por estar en una sala',guard,async t=>{
  const h=harness(t)
  for(const room of [waiting,active,{...sample,result:'*',reason:'inactive'},
    {...sample,reason:'checkmate',result:'1-0'},{...sample,createdAt:undefined}])
    assert.equal(h.connect({room}),null)
  const archive={list:async()=>[sample],save:async()=>{}}
  const s=roomSession(async path=>path?active:{rooms:[active]},()=>{},
    {player:h.options.player,library:archive})
  t.after(s.dispose)
  await s.action('roomsOpen')
  assert.equal(s.review(h.options),null)
  await s.action('roomsResume',sample.code)
  assert.equal(s.review(h.options),null)
  await s.action('roomsOpen')
  await s.action('roomsArchive',localKey(sample))
  assert.equal(s.state.archived,true)
  assert.equal(h.sockets.length,0)
  const transport=s.review({...h.options,room:active,player:()=>assert.fail('Plaza sustituida')})
  assert.ok(transport)
  const socket=await h.open()
  await s.action('roomsLeave')
  assert.equal(socket.readyState,3)
  assert.equal(transport.send(branch),false)
  assert.equal(s.review(h.options),null)
})

test('La invitación propia se reanuda con GET. La biblioteca local o un código ajeno no acreditan plaza',async t=>{
  for(const room of [waiting,active,sample,null]) {
    const calls=[]
    const s=roomSession(async(path,body)=>{
      calls.push({path,body})
      return path?room??active:{rooms:room && room!==sample?[room]:[],pending:room===sample?[room]:[]}
    },()=>{},{invite:sample.code,library:{list:async()=>[waiting],save:async()=>{}}})
    t.after(s.dispose)
    await s.restore()
    assert.deepEqual(s.state.ownInvite,room)
    assert.equal(calls.length,1)
    await s.action('roomsJoin','abc-234')
    assert.deepEqual(calls[1],room?{path:'/ABC234',body:undefined}:{path:'/ABC234/join',body:{}})
    assert.equal(s.state.ownInvite,null)
    assert.equal(s.state.invite,null)
  }
})

for(const host of ['local','edge']) test('Una sola identidad, sin sondeo ni escrituras al entrar en '+host,guard,async t=>{
  const h=harness(t,host)
  const link=h.connect()
  assert.equal(link.send(branch),false)
  const socket=await h.open()
  const digest=createHash('sha256').update(sample.code).digest('hex')
  assert.equal(socket.url,host==='local'?'ws://127.0.0.1:8129/api/rooms/review':'wss://example.test/api/rooms/review/'+digest)
  assert.deepEqual(socket.sent,[{protocol:1,player:secret,code:sample.code,createdAt:100,revision:5}])
  assert.deepEqual(h.states,['connecting','waiting'])
  socket.receive({type:'presence',online:true})
  assert.equal(h.states.at(-1),'online')
  h.advance(3600000)
  assert.equal(socket.sent.length,1)
  assert.deepEqual(h.frames,[start])
  assert.equal(link.send(start),false)
  for(const bad of [{...branch,line:['e2e5']},{...branch,privateMarks:['a1']},{...branch,ply:3},
    {...branch,favorites:[start]},{...branch,analysis:'never'},{...branch,arrows:['x1b2']}])
    assert.equal(link.send(bad),false)
  assert.equal(link.send(branch),true)
  assert.equal(link.send(start),false)
  assert.deepEqual(socket.sent[1],{type:'edit',version:0,frame:branch})
  assert.deepEqual(h.frames,[start])
  assert.deepEqual(h.locked,[true])
  socket.receive({type:'ack',frame:branch,version:1,online:true})
  assert.deepEqual(h.locked,[true,false])
  assert.deepEqual(h.frames,[start,branch])
  h.frames[1].marks.length=0
  assert.equal(link.send({...branch,marks:['e4','d4']}),false)
  socket.receive(review(1,branch,true))
  assert.equal(h.frames.length,2)
  assert.equal(socket.sent.length,2)
})

test('La concurrencia conserva el cambio confirmado del rival sin aplicar ni repetir la edición rechazada',guard,async t=>{
  const h=harness(t)
  const link=h.connect(),socket=await h.open()
  assert.equal(link.send(branch),true)
  socket.receive({type:'error',error:'conflict'})
  assert.equal(h.states.at(-1),'conflict')
  assert.equal(link.send(branch),false)
  const winner={...start,arrows:['g1f3']}
  socket.receive(review(1,winner,true))
  assert.equal(h.states.at(-1),'conflict')
  assert.deepEqual(h.frames,[start,winner])
  assert.deepEqual(h.locked,[true,false])
  assert.equal(socket.sent.length,2)
  assert.ok(link.send(branch))
  assert.deepEqual(socket.sent[2],{type:'edit',version:1,frame:branch})
  socket.receive({type:'ack',version:2,frame:branch,online:true})
  assert.equal(h.states.at(-1),'online')
  assert.deepEqual(h.frames,[start,winner,branch])
})

test('Si falta un acuse se recupera la versión autorizada, sin retransmitir ni aceptar callbacks tardíos',guard,async t=>{
  const h=harness(t,'edge')
  const link=h.connect(),first=await h.open()
  const late=first.onmessage
  link.send(branch)
  h.advance(8000)
  assert.equal(first.readyState,3)
  assert.equal(h.states.at(-1),'disconnected')
  assert.deepEqual(h.locked,[true,false])
  h.advance(3000)
  const next=await h.open(1,review(1,branch,true))
  assert.equal(next.sent.length,1)
  assert.deepEqual(h.frames,[start,branch])
  late({data:JSON.stringify(review(9,start))})
  assert.deepEqual(h.frames,[start,branch])
  next.drop()
  h.advance(3000)
  const third=await h.open(2,review(1,branch))
  third.drop()
  h.advance(9000)
  const fourth=await h.open(3,review(1,branch))
  fourth.drop()
  assert.equal(h.states.at(-1),'paused')
  h.advance(3600000)
  assert.equal(h.sockets.length,4)
  assert.deepEqual(h.frames,[start,branch,branch,branch])
  assert.deepEqual(h.metadata.map(m=>m.reset),[false,false,false,false])
})

test('Un corte sin acuse seguido de una edición del rival nunca reenvía el diagrama anterior',guard,async t=>{
  const h=harness(t,'sites')
  const id='a'.repeat(32)
  const link=h.connect()
  const original=await h.open(0,identified(id,4,start,null))
  assert.ok(link.send(branch))
  original.drop()
  h.advance(3000)
  const remote={...start,marks:['b3']}
  const fresh=await h.open(1,identified(id,5,remote,null))
  h.advance(3000)
  assert.deepEqual(h.frames,[start,remote])
  assert.equal(fresh.sent.filter(m=>m.type==='edit').length,0)
  assert.ok(!h.locked.at(-1))
})

test('Sites usa watch acotado y la misma versión no renueva el presupuesto al mostrar la pestaña',guard,async t=>{
  const h=harness(t,'sites')
  const link=h.connect()
  const empty=identified('empty',0,start,null)
  const first=await h.open(0,empty)
  assert.equal(first.url,'wss://example.test/api/rooms/review')
  assert.equal(h.states.at(-1),'linked')
  for(const ms of [...Array(10).fill(3000),...Array(8).fill(8000),...Array(4).fill(20000)]) {
    const n=first.sent.length
    h.advance(ms)
    assert.equal(first.sent.length,n+1)
    assert.equal(first.sent.at(-1),'w')
    first.receive('u')
  }
  link.suspend()
  assert.equal(first.readyState,3)
  h.advance(1000)
  link.refresh()
  const second=await h.open(1,empty)
  h.advance(5000)
  assert.equal(h.states.at(-1),'paused')
  assert.equal(second.readyState,3)
  link.suspend()
  link.refresh()
  h.advance(3600000)
  assert.equal(h.sockets.length,2)
  link.refresh(true)
  const third=await h.open(2,empty)
  h.advance(3000)
  assert.equal(third.sent.at(-1),'w')
  h.advance(8000)
  assert.equal(h.states.at(-1),'disconnected')
})

test('El rechazo, un ACK ajeno o una variante ilegal cierran el canal sin reintentos',guard,async t=>{
  const h=harness(t)
  for(const msg of [{type:'error',error:'invalid'},
    {type:'ack',version:4,frame:branch,online:true},{type:'ack',version:1,frame:start,online:true},
    review(1,{...branch,line:['e2e4']}),review(1,{...branch,favorites:[]})]) {
    const index=h.sockets.length
    const link=h.connect(),socket=await h.open(index)
    link.send(branch)
    socket.receive(msg)
    assert.equal(h.states.at(-1),'unavailable')
    assert.equal(socket.readyState,3)
    link.refresh(true)
    h.advance(900000)
    assert.equal(h.sockets.length,index+1)
    assert.ok(h.frames.every(frame=>frame.ply===2))
  }
})

test('Un límite temporal requiere pulsar reintentar. El foco por sí solo no hace solicitudes',guard,async t=>{
  const h=harness(t)
  const link=h.connect()
  for(const [index,error] of ['unavailable','rate_limit','expired'].entries()) {
    const socket=await h.open(index,null)
    socket.receive({type:'error',error})
    assert.equal(h.states.at(-1),error==='expired'?'expired':'unavailable')
    h.advance(3600000)
    link.suspend()
    link.refresh()
    assert.equal(h.sockets.length,index+1)
    link.refresh(true)
    await h.after(index+1)
  }
  await h.open(3)
  assert.ok(link.send(branch))
})

for(const host of ['local','edge','sites']) test('Reinicio de una sesión vacía al reconectar en '+host,guard,async t=>{
  const h=harness(t,host)
  const link=h.connect()
  const first=await h.open(0,review(7,branch))
  assert.ok(link.send(start))
  first.drop()
  h.advance(3000)
  const second=await h.open(1)
  assert.equal(second.sent.length,1)
  assert.deepEqual(h.frames,[branch,start])
  assert.equal(h.states.at(-1),'reset')
  assert.ok(link.send(branch))
  assert.equal(second.sent.at(-1).version,0)
  second.receive({type:'ack',frame:branch,version:1,online:true})
  assert.equal(h.states.at(-1),host==='sites'?'linked':'online')
  second.receive(review())
  assert.equal(h.states.at(-1),'unavailable','una versión anterior no se acepta en la misma conexión')
})

for(const host of ['local','edge','sites']) test('La identidad distingue reinicios aun con el mismo diagrama en '+host,guard,async t=>{
  const h=harness(t,host)
  for(const [version,frame] of [[1,start],[4,start],[4,branch],[6,branch]]) {
    const index=h.sockets.length
    const link=h.connect()
    const first=await h.open(index,identified(id1,4,branch))
    assert.deepEqual(h.metadata.at(-1),{sessionId:id1,version:4,reset:false})
    assert.ok(link.send(start))
    const late=first.onmessage
    first.drop()
    h.advance(3000)
    const second=await h.open(index+1,identified(id2,version,frame))
    assert.equal(h.states.at(-1),'reset')
    assert.deepEqual(h.metadata.at(-1),{sessionId:id2,version,reset:true})
    assert.deepEqual(h.frames.at(-1),frame)
    assert.equal(h.locked.at(-1),false)
    late({data:JSON.stringify({...identified(id1,5,start),type:'ack'})})
    assert.equal(h.metadata.at(-1).sessionId,id2)
    assert.equal(second.sent.length,1,'no se repite una edición sin acuse')
    const edit=frame===start?branch:start
    assert.ok(link.send(edit))
    assert.deepEqual(second.sent[1],{type:'edit',frame:edit,version})
    second.receive({...identified(id2,version+1,edit),type:'ack'})
    assert.deepEqual(h.metadata.at(-1),{sessionId:id2,version:version+1,reset:false})
    link.close()
  }
})

test('Nunca se acepta un retroceso de la misma sesión, ni otra sesión en el mismo canal',guard,async t=>{
  const h=harness(t)
  for(const msg of [identified(id1,1,start),identified(id1,2,start),identified(id2,3,start),
      {...identified(id2,3,start),type:'ack'},review(3,start),identified('empty',0,start),
      identified('xxx',3,start),identified(null,3,start)]) {
    const index=h.sockets.length
    const link=h.connect()
    const socket=await h.open(index,identified(id1,2,branch))
    assert.ok(link.send(start))
    socket.receive(msg)
    assert.equal(socket.readyState,3)
    assert.equal(h.states.at(-1),'unavailable')
    assert.deepEqual(h.frames.at(-1),branch)
    assert.deepEqual(h.metadata.at(-1),{sessionId:id1,version:2,reset:false})
    assert.equal(socket.sent.length,2)
  }
  for(const version of [1,2]) {
    const index=h.sockets.length
    h.connect()
    const old=await h.open(index,identified(id1,2,branch))
    old.drop()
    h.advance(3000)
    await h.open(index+1,identified(id1,version,start))
    assert.equal(h.states.at(-1),'unavailable')
    assert.deepEqual(h.frames.at(-1),branch)
  }
})

test('Un diagrama recibido del rival no puede volver a confirmar mi propia edición',guard,async t=>{
  const h=harness(t)
  const link=h.connect()
  const socket=await h.open(0,identified(id1,2,start))
  assert.ok(link.send(branch))
  const other=identified(id1,3,branch)
  socket.receive(other)
  assert.deepEqual(h.locked,[true])
  socket.receive({...other,type:'ack'})
  assert.equal(h.states.at(-1),'unavailable')
  assert.deepEqual(h.frames,[start,branch])
  assert.equal(socket.readyState,3)
  assert.equal(socket.sent.length,2)
})

test('Sites distingue el primer cambio de una sesión nueva tras caducar y exige reingreso manual',guard,async t=>{
  const h=harness(t,'sites')
  const link=h.connect()
  const empty=identified('empty',0,start,null)
  const first=await h.open(0,empty)
  assert.ok(link.send(branch))
  first.receive({...identified(id1,1,branch,null),type:'ack'})
  assert.deepEqual(h.metadata.at(-1),{sessionId:id1,version:1,reset:false})
  assert.ok(link.send(start))
  first.receive({type:'error',error:'expired'})
  link.suspend()
  link.refresh()
  h.advance(600000)
  assert.equal(h.sockets.length,1)
  assert.deepEqual(h.frames,[start,branch])
  assert.equal(h.states.at(-1),'expired')
  link.refresh(true)
  const next=await h.open(1,empty)
  assert.deepEqual(h.metadata.at(-1),{sessionId:'empty',version:0,reset:true})
  assert.equal(next.sent.length,1)
  h.advance(3000)
  assert.equal(next.sent[1],'w')
  next.receive(identified(id2,1,branch,null))
  assert.deepEqual(h.metadata.at(-1),{sessionId:id2,version:1,reset:false})
  assert.equal(h.states.at(-1),'linked')
  next.receive(identified(id1,2,start,null))
  assert.equal(h.states.at(-1),'unavailable')
  assert.equal(h.metadata.at(-1).sessionId,id2)
})

test('Ni un origen inseguro ni una autenticación cancelada transmiten la identidad',guard,async t=>{
  const h=harness(t)
  const old=globalThis.location
  globalThis.location=new URL('http://other.example/')
  const rejected=Promise.withResolvers()
  h.connect({onStatus:s=>{if(s==='unavailable') rejected.resolve()}})
  await rejected.promise
  assert.equal(h.sockets.length,0)
  globalThis.location=old
  h.connect()
  const redirected=await h.after(0)
  redirected.url='wss://another.example/api/rooms/review'
  await redirected.onopen()
  assert.deepEqual(h.credentials,[])
  const auth=Promise.withResolvers()
  let signal
  const link=h.connect({player:s=>{signal=s;return auth.promise}})
  const socket=await h.after(1)
  const opening=socket.onopen()
  link.close()
  assert.ok(signal.aborted)
  auth.resolve(secret)
  await opening
  assert.deepEqual(socket.sent,[])
})
