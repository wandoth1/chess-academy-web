// Cost of one game with 0, 1, 5 and 20 spectators. The real seat code and the
// real Sites worker run over SQLite in memory with a simulated clock. It counts
// API requests and SQL statements, not billable rows. No model is called.
import './clean-start.mjs'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import worker from '../../server/sites-worker.mjs'
import {spectatorDelay} from '../../dist/spectator-poll.js'
import {Seat} from './seat.mjs'

const PLIES=60,THINK=20_000,ORIGIN='https://measure.test'
// Sixty legal half moves without a fivefold repetition: knights and rooks walk.
const LINE=('a2a4 a7a5 h2h4 h7h5 b1c3 b8c6 g1f3 g8f6 a1a3 a8a6 h1h3 h8h6 a3b3 a6b6 h3g3 h6g6 '+
  'c3b5 c6b4 f3g5 f6g4 b5d4 b4d5 g5e4 g4e5 d4f3 d5f6 e4g5 e5g4 b3a3 b6a6 g3h3 g6h6 f3d4 f6d5 '+
  'g5e4 g4e5 d4b5 d5b4 e4g5 e5g4 a3b3 a6b6 h3g3 h6g6 b5c3 b4c6 g5f3 g4f6 c3b1 c6b8 f3g1 f6g8 '+
  'b3a3 b6a6 g3h3 g6h6 a3a1 a6a8 h3h1 h6h8').split(' ')

let day=0
async function run(mode,spectators) {
  // A day of its own: the worker's per-minute limits are keyed by the clock.
  const start=Date.UTC(2027,0,++day,12)
  let now=start
  Date.now=()=>now
  const sqlite=new DatabaseSync(':memory:')
  for(const name of ['0000_chess','0001_review','0002_invites','0003_review_session','0004_spectators','0005_spectator_daily'])
    sqlite.exec(readFileSync(new URL('../../drizzle/'+name+'.sql',import.meta.url),'utf8'))
  let meter
  const reset=()=>meter={agentRequests:0,spectatorRequests:0,selects:0,writes:0,refused:0}
  reset()
  const DB={
    prepare(sql) {
      const stmt=sqlite.prepare(sql)
      return {bind(...values) {
        const args=sql.includes('?1')?[Object.fromEntries(values.map((v,i)=>['?'+(i+1),v]))]:values
        const count=()=>/^\s*SELECT/i.test(sql)?meter.selects++:meter.writes++
        return {
          first(){count();return stmt.get(...args)??null},
          all(){count();return {results:stmt.all(...args)}},
          run(){count();return {meta:stmt.run(...args)}}
        }
      }}
    },
    batch:statements=>statements.map(s=>s.run())
  }
  const call=async(url,options={})=>{
    const response=await worker.fetch(new Request(url,{method:options.method,headers:options.headers,body:options.body}),{DB})
    if(!response.ok) meter.refused++
    return response
  }
  const api=async(secret,path,body)=>(await call(ORIGIN+path,{method:body?'POST':'GET',
    headers:{'x-player':secret,...(body?{'content-type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})})).json()

  const secrets=[0,1].map(()=>randomBytes(32).toString('hex'))
  const {code}=await api(secrets[0],'/api/rooms',{color:'w'})
  await api(secrets[1],'/api/rooms/'+code+'/join',{})
  const rooms=[await api(secrets[0],'/api/rooms/'+code),await api(secrets[1],'/api/rooms/'+code)]
  const {token}=await api(secrets[0],'/api/spectators/'+code,{})
  const setup={requests:meter.agentRequests+5,selects:meter.selects,writes:meter.writes}
  reset()

  // Discrete events: spectator polls and the opponent's move.
  const events=[]
  const at=(time,run)=>events.push({time,run})
  const advance=async until=>{
    for(;;) {
      events.sort((a,b)=>a.time-b.time)
      if(!events.length || events[0].time>until) break
      const next=events.shift()
      now=Math.max(now,next.time)
      await next.run()
    }
    now=Math.max(now,until)
  }
  let over=false
  for(let i=0;i<spectators;i++) {
    let revision,unchanged=0
    const poll=async()=>{
      if(over) return
      meter.spectatorRequests++
      const response=await call(ORIGIN+'/api/spectators',{method:'GET',headers:{'x-spectator':token}})
      let delay=65_000
      if(response.ok) {
        const data=await response.json()
        unchanged=data.revision===revision?unchanged+1:0
        revision=data.revision
        delay=spectatorDelay(unchanged)
      }
      at(now+delay,poll)
    }
    at(start+i*997%15_000,poll)
  }
  const fetchSeat=(url,options)=>{meter.agentRequests++;return call(url,options)}
  let moved
  const seats=rooms.map((room,i)=>new Seat({origin:ORIGIN,secret:secrets[i],room,fetch:fetchSeat,
    sleep:async ms=>{await advance(now+ms)}}))
  const play=async ply=>{
    const seat=seats[ply%2]
    const view=await seat.position()
    const result=await seat.move({uci:LINE[ply],revision:view.revision})
    if(!result.accepted) throw Error(LINE[ply]+' '+result.reason)
  }
  if(mode==='coordinator') {
    for(let ply=0;ply<PLIES;ply++) {
      await advance(start+(ply+1)*THINK)
      await play(ply)
    }
  } else {
    // Each agent waits for its turn while the other one thinks.
    for(let ply=0;ply<PLIES;ply++) {
      moved=false
      at(start+(ply+1)*THINK,async()=>{await play(ply);moved=true})
      const waiting=seats[(ply+1)%2]
      while(!moved) {
        const view=await waiting.position({wait_seconds:25})
        if(view.your_turn || view.status!=='active') break
      }
      await advance(start+(ply+1)*THINK)
    }
  }
  over=true
  sqlite.close()
  return {mode,spectators,...meter,setup}
}

const real=Date.now
console.log(PLIES+' medias jugadas, una cada '+THINK/1000+' s ('+PLIES*THINK/60000+' min), sin reloj. Llamadas a modelos: 0.')
console.log('modo         espectadores  peticiones agentes  peticiones espectadores  SELECT  escrituras  rechazadas')
for(const mode of ['coordinator','waiting']) for(const spectators of [0,1,5,20]) {
  const r=await run(mode,spectators)
  console.log(mode.padEnd(12),String(r.spectators).padStart(12),String(r.agentRequests).padStart(19),
    String(r.spectatorRequests).padStart(24),String(r.selects).padStart(7),String(r.writes).padStart(11),String(r.refused).padStart(11))
}
Date.now=real
