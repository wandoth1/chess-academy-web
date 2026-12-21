import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {DatabaseSync,StatementSync} from 'node:sqlite'
import {WebSocket} from 'ws'
import {createServer} from '../multiplayer.mjs'
import {subscribe} from '../dist/room-events.js'

const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const [a,b,c]=Array.from({length:3},()=>randomBytes(32).toString('hex'))
const guard={timeout:45000}
const hello=(player,{code,revision})=>JSON.stringify({player,code,revision})

async function setup(t) {
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'room-events-test-'))
  const servers=[]
  const requests=[]
  t.after(async()=>{
    for(const server of servers) if(server.listening)
      await new Promise(resolve=>server.close(resolve))
    await rm(directory,{recursive:true,force:true})
  })
  async function listen() {
    const server=createServer({directory})
    servers.push(server)
    server.on('request',req=>requests.push(req.method+' '+req.url))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    return 'http://127.0.0.1:'+server.address().port
  }
  const base=await listen()
  const url=base.replace('http:','ws:')+'/api/rooms/events'

  async function post(player,path,body,origin=base) {
    const response=await fetch(origin+'/api/rooms'+path,{method:'POST',
      headers:{'X-Player':player,'Content-Type':'application/json',Origin:origin},
      body:JSON.stringify(body)})
    const value=await response.json()
    if(!response.ok) assert.ok(value.error)
    return value
  }
  const waiting=await post(a,'',{color:'w'})
  assert.equal(waiting.state,'waiting')
  const path='/'+waiting.code
  async function connect(options={},v2=false) {
    const ws=new WebSocket(url,{origin:base,...options})
    const log=[]
    ws.on('message',(data,binary)=>{
      assert.equal(binary,false)
      const room=JSON.parse(data)
      if(v2) {
        assert.ok(![a,b,c].some(secret=>data.includes(secret)))
        assert.ok(['room','presence','result'].includes(room.type))
      } else assert.deepEqual(Object.keys(room).sort(),Object.keys(waiting).sort())
      log.push(room)
    })
    const closed=once(ws,'close').then(([code])=>code)
    await once(ws,'open')
    let cursor=0
    async function next() {
      if(cursor===log.length) await once(ws,'message')
      return log[cursor++]
    }
    return {ws,log,closed,next}
  }
  async function watch(player,room=waiting,options) {
    const client=await connect(options)
    client.ws.send(hello(player,room))
    return client
  }
  async function watch2(player) {
    const client=await connect({},true)
    client.ws.send(JSON.stringify({player,code:waiting.code,revision:waiting.revision,protocol:2}))
    client.act=(id,action,body)=>{
      client.ws.send(JSON.stringify({type:'action',id,action,body}))
      return client.next()
    }
    return client
  }
  return {base,url,path,post,waiting,connect,watch,watch2,requests,listen,directory,server:servers[0]}
}

test('Las dos plazas ven su propio color y solo las revisiones confirmadas, sin GET',guard,async t=>{
  const {waiting,path,post,watch,requests}=await setup(t)
  const white=await watch(a)
  assert.deepEqual(await white.next(),waiting)
  const joined=await post(b,path+'/join',{})
  assert.deepEqual(await white.next(),{...joined,color:'w'})
  const black=await watch(b,waiting)
  assert.deepEqual(await black.next(),joined)
  await post(b,path+'/join',{})
  const {revision}=joined
  assert.deepEqual(await post(a,path+'/move',{revision,uci:'a2a5'}),{error:'illegal'})
  const race=await Promise.all(['e2e4','d2d4'].map(uci=>post(a,path+'/move',{revision,uci})))
  assert.equal(race.filter(r=>r.error==='stale').length,1)
  const moved=race.find(r=>!r.error)
  assert.deepEqual(await white.next(),moved)
  assert.deepEqual(await black.next(),{...moved,color:'b'})
  const finished=await post(b,path+'/resign',{revision:moved.revision})
  assert.equal(finished.reason,'resign')
  assert.deepEqual(await black.next(),finished)
  assert.deepEqual(await white.next(),{...finished,color:'w'})
  assert.deepEqual(await post(b,path+'/ack',{revision:finished.revision}),finished)
  assert.equal(await black.closed,1000)
  assert.equal(await white.closed,1000)
  assert.equal(black.log.length,3)
  assert.equal(white.log.length,4)
  assert.ok(requests.every(path=>path.startsWith('POST ')))
})

test('Una reconexión entre jugadas recibe la historia completa y el resultado de la reclamación',guard,async t=>{
  const {waiting,path,post,watch}=await setup(t)
  let room=await post(b,path+'/join',{})
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  for(const uci of [...cycle,...cycle]) {
    room=await post(room.moves.length%2?b:a,path+'/move',{uci,revision:room.revision})
  }
  const black=await watch(b,waiting)
  assert.deepEqual(await black.next(),room)
  const result=await post(a,path+'/claim',{revision:room.revision})
  assert.equal(result.reason,'claim')
  assert.deepEqual(await black.next(),{...result,color:'b'})
  assert.equal(await black.closed,1000)
  const restored=await watch(a,waiting)
  assert.deepEqual(await restored.next(),result)
  assert.equal(await restored.closed,1000)
})

test('El canal no admite otros orígenes, credenciales en cabeceras, protocolos ni consultas en la URL',guard,async t=>{
  const {base,url}=await setup(t)
  for(const [suffix,options] of [
    ['',{}],['',{origin:'null'}],['',{origin:'https://example.test'}],
    ['',{origin:base,headers:{Host:'example.test'}}],
    ['',{origin:base,headers:{'Sec-Fetch-Site':'cross-site'}}],
    ['',{origin:base,headers:{'X-Player':'unwanted'}}],
    ['',{origin:base,headers:{'Sec-WebSocket-Protocol':'unwanted'}}],
    ['?player=unwanted',{origin:base}],['/other',{origin:base}]
  ]) {
    const ws=new WebSocket(url+suffix,options)
    const [,reply]=await once(ws,'unexpected-response')
    assert.equal(reply.statusCode,403)
    reply.resume()
  }
})

test('La primera trama exige una plaza propia. Una segunda trama no puede jugar ni cambiar de sala',guard,async t=>{
  const {waiting,path,post,connect,watch}=await setup(t)
  for(const data of [
    'null','{}',hello(c,waiting),hello([a],waiting),Buffer.from(hello(a,waiting)),
    JSON.stringify({...JSON.parse(hello(a,waiting)),uci:'e2e4'})
  ]) {
    const client=await connect()
    client.ws.send(data)
    assert.equal(await client.closed,1008)
    assert.deepEqual(client.log,[])
  }
  const large=await connect()
  large.ws.send('x'.repeat(1024))
  assert.equal(await large.closed,1009)
  const member=await watch(a)
  assert.deepEqual(await member.next(),waiting)
  member.ws.send(hello(b,waiting))
  assert.equal(await member.closed,1008)
  assert.equal(member.log.length,1)
  const owner=await watch(a)
  assert.deepEqual(await owner.next(),waiting)
  const cancelled=await post(a,path+'/cancel',{revision:waiting.revision})
  assert.equal(cancelled.state,'cancelled')
  assert.deepEqual(await owner.next(),cancelled)
  assert.equal(await owner.closed,1000)
})

test('El servidor limita conexiones por identidad, libera las plazas y drena clientes al cerrarse',guard,async t=>{
  const {server,watch,connect,waiting}=await setup(t)
  const clients=await Promise.all(Array.from({length:8},()=>watch(a)))
  for(const client of clients) assert.deepEqual(await client.next(),waiting)
  const extra=await watch(a)
  assert.equal(await extra.closed,1008)
  clients[0].ws.close()
  await clients[0].closed
  const replacement=await watch(a)
  assert.deepEqual(await replacement.next(),waiting)
  const pending=await connect()
  await new Promise(resolve=>server.close(resolve))
  assert.equal(await pending.closed,1001)
  assert.equal(await replacement.closed,1001)
})

test('El proceso local tiene un techo conjunto de 64 conexiones aunque cambie la identidad',guard,async t=>{
  const {connect,base,url}=await setup(t)
  const clients=await Promise.all(Array.from({length:64},()=>connect()))
  const extra=new WebSocket(url,{origin:base})
  const [error]=await once(extra,'error')
  assert.match(error.message,/429/)
  for(const client of clients) client.ws.close()
  await Promise.all(clients.map(client=>client.closed))
})

test('Un cliente sin identificar no retiene el canal indefinidamente',guard,async t=>{
  const {connect}=await setup(t)
  const client=await connect()
  assert.equal(await client.closed,1008)
  assert.deepEqual(client.log,[])
})

test('El aviso del archivo detecta cambios de otra conexión SQLite y el ping detecta huérfanos',guard,async t=>{
  t.mock.timers.enable({apis:['setInterval']})
  const {watch,listen,post,path,waiting,requests}=await setup(t)
  const stale=await watch(a,waiting,{autoPong:false})
  assert.deepEqual(await stale.next(),waiting)
  const other=await listen()
  const joined=await post(b,path+'/join',{},other)
  const ping=once(stale.ws,'ping')
  t.mock.timers.tick(25000)
  await ping
  assert.deepEqual(await stale.next(),{...joined,color:'w'})
  t.mock.timers.tick(25000)
  assert.equal(await stale.closed,1006)
  assert.equal(requests.length,2)
})

test('El latido no consulta SQLite, ni siquiera al expirar una invitación en espera',guard,async t=>{
  t.mock.timers.enable({apis:['setInterval']})
  const {watch2,waiting}=await setup(t)
  const owner=await watch2(a)
  assert.deepEqual(await owner.next(),{type:'room',room:waiting,online:false})
  const get=t.mock.method(StatementSync.prototype,'get')
  const ping=once(owner.ws,'ping')
  t.mock.timers.tick(25000)
  assert.equal(get.mock.calls.length,0)
  await ping
  const pong=once(owner.ws,'pong')
  owner.ws.ping()
  await pong
  t.mock.method(Date,'now',()=>waiting.updatedAt+86_400_000)
  get.mock.resetCalls()
  t.mock.timers.tick(25000)
  assert.equal(get.mock.calls.length,0)
  assert.equal(await owner.closed,1008)
  assert.equal(owner.log.length,1)
})

test('La presencia es por rival. Dos pestañas de la misma plaza no dan falsos avisos',guard,async t=>{
  const {watch2,post,waiting,path}=await setup(t)
  const white=await watch2(a)
  assert.deepEqual(await white.next(),{type:'room',room:waiting,online:false})
  const joined=await post(b,path+'/join',{})
  assert.deepEqual(await white.next(),{type:'room',room:{...joined,color:'w'},online:false})
  const black=await watch2(b)
  assert.deepEqual(await black.next(),{type:'room',room:joined,online:true})
  assert.deepEqual(await white.next(),{type:'presence',online:true})
  const second=await watch2(b)
  assert.deepEqual(await second.next(),{type:'room',room:joined,online:true})
  black.ws.close()
  await black.closed
  const moved=await white.act(1,'move',{revision:joined.revision,uci:'e2e4'})
  assert.equal(moved.type,'result')
  assert.equal(moved.id,1)
  assert.deepEqual(moved.room.moves,['e2e4'])
  assert.deepEqual(await second.next(),{type:'room',room:{...moved.room,color:'b'},online:true})
  second.ws.close()
  assert.deepEqual(await white.next(),{type:'presence',online:false})
  assert.equal(white.log.length,5)
})

test('Las acciones no pueden cambiar de jugador ni repetir un ID. Oferta, rechazo y acuerdo se confirman una sola vez',guard,async t=>{
  const {watch2,post,path,requests}=await setup(t)
  await post(b,path+'/join',{})
  const outsider=await watch2(c)
  assert.equal(await outsider.closed,1008)
  assert.deepEqual(outsider.log,[])
  const white=await watch2(a),black=await watch2(b)
  assert.equal((await white.next()).room.color,'w')
  assert.deepEqual(await white.next(),{type:'presence',online:true})
  assert.equal((await black.next()).room.color,'b')
  assert.deepEqual(await black.act(1,'move',{revision:2,uci:'e7e5'}),{type:'result',id:1,error:'turn'})
  assert.deepEqual(await white.act(1,'move',{revision:2,uci:'e2e4',color:'w'}),{type:'result',id:1,error:'invalid'})
  assert.deepEqual(await white.act(1,'move',{revision:2,uci:'e2e4'}),{type:'result',id:1,error:'stale'})
  let revision=2
  async function command(sender,other,id,action,uci) {
    const ack=await sender.act(id,action,uci?{revision,uci}:{revision})
    assert.equal(ack.type,'result')
    assert.equal(ack.id,id)
    assert.equal(ack.room.revision,++revision)
    const update=await other.next()
    assert.equal(update.type,'room')
    assert.deepEqual(update.room,{...ack.room,color:ack.room.color==='w'?'b':'w'})
    return ack.room
  }
  await command(white,black,2,'move','e2e4')
  assert.deepEqual(await white.act(2,'move',{revision:2,uci:'e2e4'}),{type:'result',id:2,error:'stale'})
  await command(black,white,2,'move','e7e5')
  assert.equal((await command(black,white,3,'offer')).offer,'b')
  assert.equal((await command(white,black,3,'decline')).offerDeclined,true)
  await command(white,black,4,'move','g1f3')
  assert.equal((await command(white,black,5,'offer')).offer,'w')
  const result=await command(black,white,4,'accept')
  assert.equal(result.reason,'agreement')
  assert.equal(result.result,'1/2-1/2')
  assert.deepEqual(result.moves,['e2e4','e7e5','g1f3'])
  assert.equal(await white.closed,1000)
  assert.equal(await black.closed,1000)
  assert.equal(requests.length,2)
})

test('El bloqueo de escritura devuelve busy, con reintento explícito y sin consumir la revisión',guard,async t=>{
  const {base,watch2,post,path,directory}=await setup(t)
  await post(b,path+'/join',{})
  const white=await watch2(a)
  const {revision}=(await white.next()).room
  const lock=new DatabaseSync(join(directory,'rooms.sqlite'))
  const body={revision,uci:'d2d4'}
  try {
    lock.exec('BEGIN IMMEDIATE')
    assert.deepEqual(await white.act(1,'move',body),{type:'result',id:1,error:'busy'})
    const response=await fetch(base+'/api/rooms'+path+'/move',{method:'POST',
      headers:{'X-Player':a,Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)})
    assert.equal(response.status,503)
    assert.equal(response.headers.get('retry-after'),'1')
    assert.deepEqual(await response.json(),{error:'busy'})
  } finally {lock.close()}
  const accepted=await white.act(2,'move',body)
  assert.equal(accepted.room.revision,revision+1)
  assert.deepEqual(accepted.room.moves,['d2d4'])
})

test('El archivo por inactividad exige siete días y la reclamación exige la posición correcta',guard,async t=>{
  const {watch2,post,path}=await setup(t)
  await post(b,path+'/join',{})
  const black=await watch2(b)
  const {revision,updatedAt}=(await black.next()).room
  assert.deepEqual(await black.act(1,'archive',{revision}),{type:'result',id:1,error:'state'})
  assert.deepEqual(await black.act(2,'claim',{revision}),{type:'result',id:2,error:'turn'})
  t.mock.method(Date,'now',()=>updatedAt+7*86_400_000)
  const archived=await black.act(3,'archive',{revision})
  assert.equal(archived.room.reason,'inactive')
  assert.equal(archived.room.result,'*')
  assert.equal(await black.closed,1000)
})

test('El transporte de navegador se autentica una sola vez y solo da por sano el canal tras recibir la sala',guard,async t=>{
  const {base,url,waiting,path,post,requests}=await setup(t)
  const sockets=[],events=[]
  const {resolve:done,promise}=Promise.withResolvers()
  const original=globalThis.WebSocket
  const saved=globalThis.location
  globalThis.location=new URL(base+'/index.html?lang=en')
  globalThis.WebSocket=class extends WebSocket {
    constructor(address) {
      super(address,{origin:base})
      sockets.push(this)
    }
  }
  t.after(()=>{
    globalThis.WebSocket=original
    if(saved) globalThis.location=saved
    else delete globalThis.location
  })
  const cancel=subscribe({...waiting,player:async()=>a,
    onRoom:r=>events.push(r),onStatus:status=>{events.push(status);done()}})
  await promise
  assert.deepEqual(events,[waiting,'open'])
  assert.equal(sockets.length,1)
  assert.equal(sockets[0].url,url)
  const next=once(sockets[0],'message')
  const joined=await post(b,path+'/join',{})
  await next
  assert.deepEqual(events.at(-1),{...joined,color:'w'})
  const closed=once(sockets[0],'close')
  cancel()
  await closed
  assert.equal(events.length,3)
  assert.equal(requests.length,2)
})
