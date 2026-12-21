import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {roomSession} from '../dist/rooms.js'
import {subscribe} from '../dist/room-events.js'
import {createServer} from '../multiplayer.mjs'

// Real loopback HTTP, SQLite, both live sessions and socket clients. Play
// without think time. Separate fake-clock tests exercise long idle periods.
test('Dos jugadores completan 80 medias jugadas por WebSocket sin consultas ni POST por jugada',{timeout:90000},async t=>{
  const output=fileURLToPath(new URL('../outputs/',import.meta.url))
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'rooms-benchmark-'))
  const server=createServer({directory})
  const counts={GET:0,POST:0,upgrades:0,actions:0,results:0,frames:0,bytes:0}
  const prior={WebSocket:globalThis.WebSocket,location:globalThis.location}
  const clients=[]
  t.after(async()=>{
    for(const c of clients) c.detach()
    Object.assign(globalThis,prior)
    await new Promise(resolve=>server.close(resolve))
    await rm(directory,{force:true,recursive:true})
  })
  server.on('request',req=>counts[req.method]++)
  server.on('upgrade',()=>counts.upgrades++)
  server.on('room-action',()=>counts.actions++)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  globalThis.location=new URL(base)
  globalThis.WebSocket=class extends WebSocket {
    constructor(url) {
      super(url,{origin:base})
      this.on('message',data=>{
        counts.frames++
        counts.bytes+=data.length
        if(JSON.parse(data).type==='result') counts.results++
      })
    }
  }
  const bothSaved=Promise.withResolvers()
  let receipts=0
  function seat() {
    const secret=randomBytes(32).toString('hex')
    const library={list:async()=>[],save:async()=>{}}
    const ready=Promise.withResolvers()
    let update
    const session=roomSession(async(path,body,signal)=>{
      const r=await fetch(base+'/api/rooms'+path,{signal,method:body?'POST':'GET',
        headers:{'X-Player':secret,'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)})
      if(!r.ok) throw Error(String(r.status))
      const reply=await r.json()
      if(path.endsWith('/ack') && ++receipts===2) bothSaved.resolve()
      return reply
    },()=>update?.(),{library,player:()=>secret,subscribe:options=>subscribe({...options,
      onStatus:s=>{if(s==='open') ready.resolve();options.onStatus(s)}})})
    clients.push(session)
    return {...session,ready:ready.promise,waitFor:revision=>new Promise(resolve=>{
      update=()=>{if(session.state.current?.revision===revision) resolve()}
      update()
    }),position:()=>session.board.b}
  }
  const w=seat(),b=seat()
  await w.action('roomsOpen')
  await b.action('roomsOpen')
  await w.action('roomsCreate','w')
  await w.ready
  await b.action('roomsJoin',w.state.current.code)
  await Promise.all([b.ready,w.waitFor(2)])
  let seed=427
  for(let i=0;i<80;i++) {
    const [actor,other]=i%2?[b,w]:[w,b]
    const choices=actor.position().moves({verbose:true}).filter(m=>!m.san.endsWith('#'))
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const move=choices[seed%choices.length]
    await actor.action('move',move.from+move.to+(move.promotion??''))
    assert.equal(actor.state.current.revision,i+3)
    await other.waitFor(i+3)
    assert.equal(w.position().fen(),b.position().fen())
  }
  await w.action('roomsResign')
  await bothSaved.promise
  assert.equal(w.state.current.result,'0-1')
  assert.equal(b.state.current.result,'0-1')
  assert.equal(counts.GET,2,'solo abrir una vez el listado de cada jugador')
  assert.equal(counts.upgrades,2)
  assert.equal(counts.POST,4,'crear, unir y dos acuses')
  assert.equal(counts.actions,81,'80 movimientos y abandono')
  assert.equal(counts.results,counts.actions,'una sola confirmación por acción')
  t.diagnostic(JSON.stringify(counts))
})
