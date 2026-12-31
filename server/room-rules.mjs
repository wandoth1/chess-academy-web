import {Chess} from '../dist/vendor/chess.js'
import {adjudicate,automaticEnd,key,lookup} from '../dist/game.js'
import {resignationResult,timeoutResult} from '../dist/room-game.js'
import {deliveryGrace,firstTurnGrace,flagMargin,increment,newClock,timeControls,firstMoveTime} from '../dist/clock.js'
export {newClock}

export const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const day=86_400_000

export class RequestError extends Error {
  constructor(status,code) {
    super(code)
    this.status=status
  }
}

export function normalizeCode(raw) {
  if(typeof raw!=='string') throw new RequestError(400,'invalid')
  const code=raw.replace(/[ -]/g,'').toUpperCase()
  if(code.length!==6 || ![...code].every(c=>alphabet.includes(c)) || /[^a-zA-Z0-9 -]/.test(raw))
    throw new RequestError(400,'invalid')
  return code
}

export function validate(action,body) {
  if(!body || typeof body!=='object' || Array.isArray(body)) throw new RequestError(400,'invalid')
  const size=Object.keys(body).length
  const valid=action==='create'?['w','b','random'].includes(body.color) &&
      (size===1 || size===2 && timeControls.includes(body.clock))
    :action==='join'?size===0
    :Number.isSafeInteger(body.revision) && body.revision>=0 && (action==='move'
      ?size===2 && typeof body.uci==='string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(body.uci)
      :size===1 && ['claim','cancel','resign','ack','offer','accept','decline','archive'].includes(action))
  if(!valid) throw new RequestError(400,'invalid')
}

export function colorOf(room,player) {
  if(!player) return null
  return room.white===player?'w':room.black===player?'b':null
}

export const turnOf=room=>room.moves.length%2?'b':'w'
// Each side makes its first move without a clock.
const ticking=room=>!!room.clock && room.state==='active' && room.moves.length>=2
const spent=(room,now)=>ticking(room) && room.clock.since!==null?Math.max(0,now-room.clock.since):0
// The last join or move starts the time to make a first move.
const openingEnd=room=>room.clock && room.state==='active' && room.moves.length<2?
  room.updatedAt+firstMoveTime:null
export function flagTime(room) {
  if(openingEnd(room)!==null) return openingEnd(room)
  return ticking(room) && room.clock.since!==null?room.clock.since+room.clock[turnOf(room)]:null
}
export function clockView(room,now) {
  const {control,w,b,since}=room.clock
  const times={w,b},running=ticking(room)?turnOf(room):null
  let wait=null
  if(running && since!==null) {
    times[running]=Math.max(0,times[running]-spent(room,now))
    wait=Math.min(firstTurnGrace,Math.max(0,since-now))
  }
  const end=openingEnd(room)
  return {control,w:times.w,b:times.b,running,wait,
    ...(end===null?{}:{opening:Math.min(firstMoveTime,Math.max(0,end-now))})}
}

// Close the game if the side to move has no time left. A move received at
// the very instant the clock reaches zero is already too late.
export function flag(room,position,now,margin=0) {
  const end=flagTime(room)
  if(end===null || now<end+margin) return false
  if(room.moves.length<2) {
    finish(room,'inactive','*',end)
    room.updatedAt=Math.max(room.updatedAt+1,end)
    return true
  }
  const loser=turnOf(room)
  let board
  try {
    if(typeof position?.fen!=='string') throw Error()
    board=new Chess(position.fen)
  } catch {throw new RequestError(500,'corrupt_room')}
  room.clock[loser]=0
  room.clock.since=null
  finish(room,'timeout',timeoutResult(board,loser),end)
  room.updatedAt=Math.max(room.updatedAt+1,end)
  return true
}
// The server has just handed the position to this player. Returns 'start'
// for the first running turn of the game, which both players must learn
// about, or 'early' when the current turn starts before its latest moment.
export function deliver(room,player,now) {
  if(!ticking(room) || colorOf(room,player)!==turnOf(room)) return false
  const {since}=room.clock
  if(since!==null && since<=now) return false
  room.clock.since=now
  // After the long first delay the others need a new revision to see it.
  return room.moves.length===2?'start':'early'
}
export function observe(room,position,player,now) {
  return flag(room,position,now,flagMargin)?'flag':deliver(room,player,now)
}

// Never expose the seat credentials, stored checkpoint or receipt times.
export function view(room,player,now=Date.now()) {
  const color=colorOf(room,player)
  if(!color) throw new RequestError(403,'forbidden')
  const {code,state,revision,moves,result,reason,updatedAt,createdAt,offer,lastOfferPly}=room
  const resultView={code,color,state,revision,moves,result,reason,updatedAt}
  if(createdAt!=null) resultView.createdAt=createdAt
  if(room.clock) resultView.clock=clockView(room,now)
  if(offer!=null) resultView.offer=offer
  else if(state==='active' && lastOfferPly===moves.length) resultView.offerDeclined=true
  return resultView
}

export function expiry({state,updatedAt,whiteAckAt,blackAckAt}) {
  if(state==='cancelled') return updatedAt+day/24
  if(state==='waiting') return updatedAt+day
  const limit=updatedAt+90*day
  if(state!=='finished' || whiteAckAt==null || blackAckAt==null) return limit
  return Math.min(limit,Math.max(updatedAt+7*day,Math.max(whiteAckAt,blackAckAt)+day))
}

// A position cannot repeat across a capture or pawn move. Keep all keys
// since the last one (including the resulting position), at most 151.
export function checkpoint({b,keys}) {
  const fen=b.fen()
  return {fen,keys:keys.slice(-1-Number(fen.split(' ')[4]))}
}

function clearOffer(room) {
  room.offer=null
  room.lastOfferPly=null
}
function finish(room,reason,result,now) {
  if(ticking(room)) {
    room.clock[turnOf(room)]=Math.max(0,room.clock[turnOf(room)]-spent(room,now))
    room.clock.since=null
  }
  clearOffer(room)
  room.state='finished'
  room.reason=reason
  room.result=result
}

// The caller owns the transaction, revision and clock. Do not refresh
// updatedAt on offer or decline: the waiting player cannot extend a turn.
export function play(room,player,action,{revision,uci},position,now=Date.now()) {
  const color=colorOf(room,player)
  if(!color) throw new RequestError(403,'forbidden')
  // An offer changes no position. With a clock running, a move sent before
  // the offer arrived still counts.
  const crossed=action==='move' && revision===room.revision-1 && room.clock?.offered===room.revision &&
    !!room.offer && room.offer!==color
  if(revision!==room.revision && !crossed) throw new RequestError(409,'stale')
  if(action==='cancel') {
    if(room.state!=='waiting') throw new RequestError(409,'state')
    room.state='cancelled'
    return position
  }
  if(room.state!=='active') throw new RequestError(409,'state')
  // Rebuild only this position, never accepting a board or turn from a client.
  const game={b:new Chess(position.fen),keys:position.keys.slice(),color}
  const myTurn=game.b.turn()===color
  if(action==='resign') {
    finish(room,'resign',resignationResult(game.b,color),now)
    return position
  }
  if(action==='archive') {
    if(myTurn) throw new RequestError(409,'turn')
    if(now<room.updatedAt+7*day) throw new RequestError(409,'state')
    finish(room,'inactive','*',now)
    return position
  }
  if(action==='offer') {
    if(myTurn) throw new RequestError(409,'turn')
    if(room.moves.length<2 || room.offer || room.lastOfferPly===room.moves.length)
      throw new RequestError(409,'state')
    room.offer=color
    room.lastOfferPly=room.moves.length
    if(room.clock) room.clock.offered=room.revision+1
    return position
  }
  if(action==='accept' || action==='decline') {
    if(!myTurn || !room.offer || room.offer===color) throw new RequestError(409,'state')
    if(action==='accept') finish(room,'agreement','1/2-1/2',now)
    else room.offer=null
    return position
  }
  if(action!=='claim' && action!=='move') throw new RequestError(400,'invalid')
  if(!myTurn) throw new RequestError(409,'turn')
  const claim=action==='claim'
  if(!claim) {
    const legal=lookup(game.b,uci)
    if(!legal) throw new RequestError(422,'illegal')
    game.b.move(legal)
    game.keys.push(key(game.b))
    const used=spent(room,now)
    room.moves.push(uci)
    if(room.clock) {
      // The increment belongs only to an accepted legal move.
      room.clock[color]=Math.max(0,room.clock[color]-used)+increment(room.clock.control)
      // Latest start of the next turn. Both first moves are free.
      const plies=room.moves.length
      room.clock.since=plies>2?now+deliveryGrace:plies===2?now+firstTurnGrace:null
    }
    clearOffer(room)
  }
  const result=adjudicate(game,claim)
  if(claim && !result) throw new RequestError(422,'illegal')
  if(result) finish(room,claim?'claim':automaticEnd(game.b,game.keys),result,now)
  return checkpoint(game)
}
