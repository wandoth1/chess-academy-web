import {Chess} from '../dist/vendor/chess.js'
import {adjudicate,automaticEnd,key,lookup} from '../dist/game.js'
import {resignationResult} from '../dist/room-game.js'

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
  const valid=action==='create'?size===1 && ['w','b','random'].includes(body.color)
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

// Never expose the seat credentials, stored checkpoint or receipt times.
export function view(room,player) {
  const color=colorOf(room,player)
  if(!color) throw new RequestError(403,'forbidden')
  const {code,state,revision,moves,result,reason,updatedAt,createdAt,offer,lastOfferPly}=room
  const resultView={code,color,state,revision,moves,result,reason,updatedAt}
  if(createdAt!=null) resultView.createdAt=createdAt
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
function finish(room,reason,result) {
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
  if(revision!==room.revision) throw new RequestError(409,'stale')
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
    finish(room,'resign',resignationResult(game.b,color))
    return position
  }
  if(action==='archive') {
    if(myTurn) throw new RequestError(409,'turn')
    if(now<room.updatedAt+7*day) throw new RequestError(409,'state')
    finish(room,'inactive','*')
    return position
  }
  if(action==='offer') {
    if(myTurn) throw new RequestError(409,'turn')
    if(room.moves.length<2 || room.offer || room.lastOfferPly===room.moves.length)
      throw new RequestError(409,'state')
    room.offer=color
    room.lastOfferPly=room.moves.length
    return position
  }
  if(action==='accept' || action==='decline') {
    if(!myTurn || !room.offer || room.offer===color) throw new RequestError(409,'state')
    if(action==='accept') finish(room,'agreement','1/2-1/2')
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
    room.moves.push(uci)
    clearOffer(room)
  }
  const result=adjudicate(game,claim)
  if(claim && !result) throw new RequestError(422,'illegal')
  if(result) finish(room,claim?'claim':automaticEnd(game.b,game.keys),result)
  return checkpoint(game)
}
