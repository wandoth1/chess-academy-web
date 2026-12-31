// One seat of one game. The credential, the room code, the colour and the
// destination are fixed here; an agent can only read this game and offer a move.
import {Chess} from '../../dist/vendor/chess.js'

export const limits=Object.freeze({
  calls:600,          // tool calls per seat
  rejections:20,      // refused moves per seat
  plies:200,          // half moves per game
  wait:25,            // longest wait in one call, seconds
  timeout:8000,       // one HTTP request, ms
  poll:Object.freeze([2000,3000,5000]) // then every 5 s
})

const colors={w:'white',b:'black'}
const messages={
  stale:'The position changed. Read it again before choosing a move.',
  not_your_turn:'It is not your turn.',
  illegal:'That move is not legal in this position.',
  game_over:'The game is over.',
  time_limit:'The time limit of this experiment was reached. No more moves.',
  move_limit:'The move limit of this experiment was reached. No more moves.',
  call_limit:'This seat used all its tool calls.',
  too_many_rejections:'This seat had too many refused moves and cannot move again.',
  rate_limit:'The server refused the request for now. Read the position again later.',
  not_confirmed:'The move was not in the game when checked. Read the position again before deciding.',
  unknown:'The server did not answer. Do not send the move again: read the position first.',
  unavailable:'The game could not be read. Try again later.'
}
const sleeping=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted) return reject(signal.reason)
  const stop=()=>{clearTimeout(timer);reject(signal.reason)}
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve()},ms)
  signal?.addEventListener('abort',stop,{once:true})
})

export function replay(moves) {
  const game=new Chess()
  for(const uci of moves) game.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
  return game
}

export class Seat {
  #secret
  #origin
  #room
  #fetch
  #sleep
  #deadline
  #limits
  #served=new Map()   // revision → half moves played at that revision
  #accepted=new Set() // revision:uci, so a repeated call sends nothing
  #queue=Promise.resolve()
  stats={calls:0,requests:0,rejections:0,accepted:0}

  constructor({origin,secret,room,deadline=Infinity,fetch=globalThis.fetch,sleep=sleeping,limits:own}) {
    this.#origin=origin
    this.#secret=secret
    this.#room={code:room.code,color:room.color,createdAt:room.createdAt}
    this.#deadline=deadline
    this.#fetch=fetch
    this.#sleep=sleep
    this.#limits={...limits,...own}
  }
  get color() {return colors[this.#room.color]}

  async #request(path,body,signal) {
    this.stats.requests++
    const timeout=AbortSignal.timeout(this.#limits.timeout)
    const response=await this.#fetch(this.#origin+'/api/rooms/'+this.#room.code+path,{
      method:body?'POST':'GET',redirect:'error',cache:'no-store',
      headers:{'x-player':this.#secret,...(body?{'content-type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{}),
      signal:signal?AbortSignal.any([signal,timeout]):timeout
    })
    return {status:response.status,data:await response.json(),
      retryAfter:Number(response.headers.get('retry-after'))||60}
  }
  // Only a complete view of this very game counts. Anything else is no answer.
  #check(room) {
    if(!room || room.code!==this.#room.code || room.color!==this.#room.color ||
       room.createdAt!==this.#room.createdAt || !Array.isArray(room.moves) ||
       !Number.isSafeInteger(room.revision)) throw Error('unavailable')
    return room
  }
  async #read(signal) {
    const {status,data,retryAfter}=await this.#request('',null,signal)
    // A polling client must know how long to stay away.
    if(status===429) throw Object.assign(Error('rate_limit'),{retryAfter})
    if(status!==200) throw Error('unavailable')
    return this.#check(data)
  }
  #limit(plies) {
    return Date.now()>=this.#deadline?'time_limit':plies>=this.#limits.plies?'move_limit':null
  }
  #describe(room) {
    const game=replay(room.moves)
    const turn=game.turn(),over=room.state==='finished',limit=this.#limit(room.moves.length)
    const yours=!over && room.state==='active' && turn===this.#room.color
    this.#served.set(room.revision,room.moves.length)
    return {
      your_color:this.color,turn:colors[turn],your_turn:yours,revision:room.revision,
      status:room.state,result:room.result,reason:room.reason,ply:room.moves.length,
      moves:room.moves,pgn:game.pgn().replace(/^\[.*\]\s*$/gm,'').replace(/\s*\*$/,'').trim(),
      fen:game.fen(),in_check:game.inCheck(),
      legal_moves:yours && !limit?game.moves({verbose:true}).map(m=>m.from+m.to+(m.promotion??'')):[],
      experiment_limit:limit
    }
  }
  #spend() {
    if(this.stats.calls>=this.#limits.calls) return false
    this.stats.calls++
    return true
  }
  #refuse(reason,extra) {
    return {accepted:false,reason,message:messages[reason],...extra}
  }

  async position({wait_seconds=0}={},signal) {
    if(!this.#spend()) return {error:'call_limit',message:messages.call_limit}
    const until=Date.now()+Math.min(Math.max(0,wait_seconds),this.#limits.wait)*1000
    try {
      for(let i=0;;i++) {
        const room=await this.#read(signal)
        const view=this.#describe(room)
        const left=until-Date.now()
        if(view.your_turn || view.status!=='active' || view.experiment_limit || left<=0) return view
        const steps=this.#limits.poll
        await this.#sleep(Math.min(left,steps[Math.min(i,steps.length-1)]),signal)
      }
    } catch(error) {
      if(error.message==='rate_limit')
        return {error:'rate_limit',message:messages.rate_limit,retry_after_seconds:error.retryAfter}
      return {error:'unavailable',message:messages.unavailable}
    }
  }

  move(input) {
    // One write at a time: a repeated call waits and then sees the first one.
    const run=this.#queue.then(()=>this.#move(input))
    this.#queue=run.catch(()=>{})
    return run
  }
  async #move({uci,revision}) {
    if(!this.#spend()) return this.#refuse('call_limit')
    const key=revision+':'+uci
    if(this.#accepted.has(key)) return {accepted:true,duplicate:true,uci,
      message:'This move was already accepted. It was not sent again.'}
    if(this.stats.rejections>=this.#limits.rejections) return this.#refuse('too_many_rejections')
    const ply=this.#served.get(revision)
    // Only a position this seat was actually given can be moved from.
    if(ply===undefined) return this.#reject('stale')
    const limit=this.#limit(ply)
    if(limit) return this.#refuse(limit)
    const mine=ply%2===(this.#room.color==='w'?0:1)
    const confirm=room=>{
      if(!mine || room.moves[ply]!==uci) return null
      this.#accepted.add(key)
      this.stats.accepted++
      return {accepted:true,uci,ply:ply+1,status:room.state,result:room.result,reason:room.reason}
    }
    let answer
    try {answer=await this.#request('/move',{revision,uci})} catch {}
    if(answer?.status===200) {
      try {
        const done=confirm(this.#check(answer.data))
        if(done) return done
      } catch {}
    } else if(answer) {
      const {status,data}=answer
      if(status===422) return this.#reject('illegal')
      if(status===429) return this.#refuse('rate_limit')
      if(status===409 && data?.error==='turn') return this.#reject('not_your_turn')
      if(status===409 && data?.error==='state') return this.#reject('game_over')
    }
    // Stale, a lost or damaged answer, or a server error: the write may have
    // happened. Look; never send it again from here.
    try {
      const done=confirm(await this.#read())
      if(done) return {...done,recovered:true}
    } catch {
      return {accepted:null,reason:'unknown',message:messages.unknown}
    }
    return answer?.status===409?this.#reject('stale'):this.#refuse('not_confirmed')
  }
  #reject(reason) {
    this.stats.rejections++
    return this.#refuse(reason)
  }
}
