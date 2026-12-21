import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {createServer} from '../multiplayer.mjs'
import {connectReview} from '../dist/review-sync.js'

// Two real review clients on the loopback transport. Both send before the
// event loop can deliver either edit. The winning side is deliberately free.
test('Ambos revisores convergen tras editar a la vez y solo el cambio confirmado se conserva',{timeout:30000},async t=>{
  const output=fileURLToPath(new URL('../outputs/',import.meta.url))
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'review-sync-test-'))
  const server=createServer({directory})
  const clients=[],sent=[],requests=[]
  const original=globalThis.WebSocket,location=globalThis.location
  t.after(async()=>{
    for(const seat of clients) seat.link.close()
    globalThis.WebSocket=original
    if(location) globalThis.location=location
    else delete globalThis.location
    await new Promise(resolve=>server.close(resolve))
    await rm(directory,{force:true,recursive:true,maxRetries:3})
  })
  server.on('request',req=>requests.push(req.method))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  globalThis.location=new URL(origin)
  globalThis.WebSocket=class extends WebSocket {
    constructor(url) {super(url,{origin})}
    send(data) {
      sent.push(JSON.parse(data).type??'hello')
      super.send(data)
    }
  }
  const request=async(player,path,body)=>{
    const response=await fetch(origin+'/api/rooms'+path,{method:body?'POST':'GET',
      headers:{'X-Player':player,'Content-Type':'application/json',Origin:origin},
      body:JSON.stringify(body)})
    assert.equal(response.status,200)
    return response.json()
  }
  const white=randomBytes(32).toString('hex'),black=randomBytes(32).toString('hex')
  const invited=await request(white,'',{color:'w'})
  const path='/'+invited.code
  const joined=await request(black,path+'/join',{})
  const b=await request(black,path+'/resign',{revision:joined.revision})
  const w=await request(white,path)
  assert.equal(w.result,'1-0')
  let wake
  async function until(condition) {
    if(condition()) return
    const {resolve,promise}=Promise.withResolvers()
    wake=()=>{if(condition()) resolve()}
    await promise
    wake=null
  }
  for(const [player,room] of [[white,w],[black,b]]) {
    const seat={pending:false,applied:0}
    clients.push(seat)
    seat.link=connectReview({room,player:async()=>player,valid:()=>true,
      onFrame:frame=>{seat.applied++;seat.frame=frame;wake?.()},
      onPending:pending=>{seat.pending=pending;wake?.()},
      onStatus:status=>{seat.status=status;wake?.()}})
  }
  await until(()=>clients.every(c=>c.status==='online' && c.frame))
  const [a,z]=clients
  assert.deepEqual(sent,['hello','hello'])
  assert.ok(a.link.send({...a.frame,line:['e2e4']}))
  assert.ok(z.link.send({...z.frame,line:['d2d4']}))
  await until(()=>clients.every(c=>!c.pending) && clients.some(c=>c.status==='conflict'))
  assert.deepEqual(a.frame,z.frame)
  assert.ok(['e2e4','d2d4'].includes(a.frame.line[0]))
  const other=clients.find(c=>c.status==='conflict')
  assert.equal(other.link.send(other.frame),false)
  const next={...other.frame,line:[...other.frame.line,'g8f6']}
  assert.ok(other.link.send(next))
  await until(()=>clients.every(c=>!c.pending && c.status==='online' && c.frame.line.length===2))
  assert.deepEqual(a.frame,next)
  assert.deepEqual(z.frame,next)
  assert.deepEqual(clients.map(c=>c.applied),[3,3],'diagrama inicial y dos cambios reales')
  assert.deepEqual(sent,['hello','hello','edit','edit','edit'])
  assert.deepEqual(requests,['POST','POST','POST','GET'])
  assert.deepEqual(await request(white,path),w,'el estudio no cambia la partida terminada')
})
