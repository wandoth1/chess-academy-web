import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {setImmediate as flush} from 'node:timers/promises'
import worker from '../server/sites-worker.mjs'
import {roomSync} from '../dist/room-sync.js'
import {subscribe} from '../dist/room-events.js'
import {connectReview} from '../dist/review-sync.js'
import {updateRoomGame} from '../dist/room-game.js'
import {wire} from '../sites-usage.mjs'

// Both sides run the actual protocols, scheduler and SQL. Only the clock,
// socket wire and D1 binding are simulated. Count SELECT statements, not
// rows scanned or billable requests. Miniflare covers the actual upgrade.
function transport(t,batched) {
  const meter={http:0,connections:0,up:0,down:0,reads:0,writes:0}
  const sqlite=new DatabaseSync(':memory:')
  t.after(()=>sqlite.close())
  for(const name of ['0000_chess','0001_review','0002_invites','0003_review_session','0004_spectators','0005_spectator_daily'])
    sqlite.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'))
  const DB={
    prepare(sql) {
      const stmt=sqlite.prepare(sql)
      return {bind(...values) {
        const args=sql.includes('?1')?[Object.fromEntries(values.map((v,i)=>['?'+(i+1),v]))]:values
        const count=()=>/^SELECT/i.test(sql.trim())?meter.reads++:meter.writes++
        return {
          first(){count();return stmt.get(...args)},
          all(){count();return {results:stmt.all(...args)}},
          run(){count();return {meta:stmt.run(...args)}}
        }
      }}
    },
    batch:statements=>statements.map(s=>s.run())
  }
  function replace(key,value) {
    const saved=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>saved?Object.defineProperty(globalThis,key,saved):delete globalThis[key])
  }
  const origin='https://chess.test'
  replace('location',new URL(origin))
  replace('document',{querySelector:()=>({content:'sites'})})
  const NativeResponse=Response
  replace('Response',class extends NativeResponse {
    constructor(body,options) {
      if(options?.status===101) return options
      super(body,options)
    }
  })
  replace('WebSocketPair',class {
    constructor() {
      const server=new EventTarget()
      server.accept=()=>{}
      const link={server}
      server.send=data=>{
        meter.down++
        const msg=JSON.parse(data)
        if(!batched && msg?.batch) delete msg.batch
        queueMicrotask(()=>link.client.onmessage?.({data:JSON.stringify(msg)}))
      }
      server.close=code=>queueMicrotask(()=>link.client.onclose?.({code}))
      return [link,server]
    }
  })
  replace('WebSocket',class {
    readyState=0
    constructor(url) {
      meter.connections++
      this.url=url
      const req=new Request(url.replace('wss:','https:'),{headers:{origin,Upgrade:'websocket'}})
      worker.fetch(req,{DB}).then(({webSocket})=>{
        webSocket.client=this
        this.server=webSocket.server
        this.readyState=1
        this.onopen()
      })
    }
    send(data) {
      meter.up++
      this.server.dispatchEvent(new MessageEvent('message',{data}))
    }
    close() {
      this.readyState=3
      this.server.dispatchEvent(new Event('close'))
    }
  })
  async function http(player,path='',body) {
    meter.http++
    const req=new Request(origin+'/api/rooms'+path,{method:body?'POST':'GET',
      headers:{origin,'X-Player':player,'Content-Type':'application/json'},body:JSON.stringify(body)})
    const response=await worker.fetch(req,{DB})
    assert.equal(response.status,200)
    return response.json()
  }
  return {meter,http}
}

async function scenario(t,batched,spread=0) {
  const interval=i=>20000+(i%2?spread:-spread)
  const {meter,http}=transport(t,batched)
  const now=()=>Date.now()
  async function advance(ms) {
    for(let n=0;n<ms;n+=500) {
      t.mock.timers.tick(500)
      await flush()
    }
  }
  async function opened(ready) {
    const end=performance.now()+5000
    while(!ready() && performance.now()<end) await flush()
    assert.ok(ready(),'No se recibió el saludo')
  }
  const keys=['a'.repeat(64),'b'.repeat(64)]
  for(const key of keys) await http(key)
  const room=await http(keys[0],'',{color:'w'})
  const path='/'+room.code
  const boards=[room],seats=[],updates=[]
  async function enter(i) {
    let ready=false
    const sync=seats[i]=roomSync({now,current:()=>boards[i],player:()=>keys[i],subscribe,
      pause:()=>assert.fail('Pausa inesperada'),receive:snapshot=>{
        ready=true
        boards[i]=snapshot
        updates[i]=now()
        sync.follow()
      }})
    sync.follow()
    await opened(()=>ready)
  }
  await enter(0)
  await advance(60000)
  boards[1]=await http(keys[1],path+'/join',{})
  await enter(1)
  let board=updateRoomGame(null,boards[1]),seed=427,maxDelay=0
  for(let ply=0;ply<=60;ply++) {
    const elapsed=ply<60?interval(ply):5000
    await advance(elapsed)
    const i=ply%2
    assert.deepEqual(boards[0].moves,boards[1].moves)
    assert.equal(boards[i].revision,ply+2)
    if(ply) maxDelay=Math.max(maxDelay,updates[i]-(now()-elapsed))
    const body={revision:ply+2}
    if(ply<60) {
      const choices=board.b.moves({verbose:true}).filter(m=>!m.san.endsWith('#'))
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const move=choices[seed%choices.length]
      body.uci=move.from+move.to+(move.promotion??'')
    }
    boards[i]=await seats[i].send(ply<60?'move':'resign',body)
    seats[i].follow()
    if(ply<60) board=updateRoomGame(board,boards[i])
  }
  await advance(5000)
  for(const [i,sync] of seats.entries()) {
    sync.stop()
    assert.equal(boards[i].result,'0-1')
    await http(keys[i],path+'/ack',{revision:63})
  }
  const game={...meter,maxDelay}
  for(const key of Object.keys(meter)) meter[key]=0
  const versions=[],links=boards.map((room,i)=>connectReview({room,player:()=>keys[i],valid:()=>true,now,
    onFrame:(_,info)=>{versions[i]=info.version}}))
  await opened(()=>versions[0]===0 && versions[1]===0)
  for(let i=0;i<15;i++) {
    await advance(i===14?20000:interval(i))
    assert.deepEqual(versions,[i,i])
    assert.equal(links[i%2].send({ply:i,marks:['a4'],arrows:[],line:[]}),true)
    await flush()
  }
  await advance(5000)
  assert.deepEqual(versions,[15,15])
  const review={...meter}
  await advance(200000)
  const idle={...meter}
  await advance(60000)
  assert.deepEqual(meter,idle,'El canal en pausa debe estar en silencio')
  for(const link of links) link.close()
  t.diagnostic(JSON.stringify({batched,spread,game,review}))
  return {game,review}
}

test('Sites · dos jugadores, 60 medias jugadas y 15 ediciones con y sin agrupación',async t=>{
  let previous,current
  for(const batch of [false,true]) await t.test(batch?'Agrupadas':'Individuales',async sub=>{
    sub.mock.timers.enable({apis:['Date','setTimeout'],now:1790000000000})
    const result=await scenario(sub,batch)
    if(batch) current=result
    else previous=result
  })
  for(const key of ['game','review']) {
    const before=previous[key],after=current[key]
    assert.equal(after.up+after.down,wire[key])
    assert.equal(after.up,wire[key+'Up'])
    assert.equal(after.http,key==='game'?6:0)
    assert.equal(after.connections,2)
    assert.ok(after.up+after.down<0.6*(before.up+before.down))
    assert.ok(after.reads<=before.reads)
    assert.equal(after.writes,before.writes)
  }
  assert.ok(current.game.maxDelay<=5000)
  await t.test('Ritmo irregular · confirmaciones sin duplicados al alternar 17,5 y 22,5 s',async sub=>{
    sub.mock.timers.enable({apis:['Date','setTimeout'],now:1790000000000})
    const variable=await scenario(sub,true,2500)
    assert.ok(variable.game.maxDelay<=5000)
    for(const key of ['game','review']) {
      assert.equal(variable[key].writes,current[key].writes)
      assert.equal(variable[key].connections,2)
      assert.ok(variable[key].up+variable[key].down<previous[key].up+previous[key].down)
    }
  })
})
