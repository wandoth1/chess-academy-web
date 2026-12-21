import {normalizeCode,RequestError} from './room-rules.mjs'
import {createReviewBoard,sameFrame} from '../dist/review-board.js'

const invalid=()=>{throw new RequestError(400,'invalid')}
export function reviewHello(msg) {
  if(msg?.protocol!==1 || Object.keys(msg).length!==5 || typeof msg.player!=='string' ||
     !Number.isSafeInteger(msg.createdAt) || msg.createdAt<0 ||
     !Number.isSafeInteger(msg.revision) || msg.revision<1) invalid()
  return {code:normalizeCode(msg.code),createdAt:msg.createdAt,revision:msg.revision}
}
export function checkReview(room,seat) {
  if(room.state!=='finished' || room.result==='*' || room.createdAt!==seat.createdAt ||
     room.code!==seat.code || room.revision!==seat.revision) throw new RequestError(403,'unavailable')
}
// An incarnation belongs to a study, not a participant. It is never a
// credential. Revisions alone can coincide after an empty room restarts.
const newSession=()=>crypto.randomUUID().replaceAll('-','')
export function initialReview(room,sessionId=newSession()) {
  return {sessionId,version:0,frame:{ply:room.moves.length,line:[],arrows:[],marks:[]}}
}
export function reviewEdit(msg,snapshot,board) {
  if(msg?.type!=='edit' || Object.keys(msg).length!==3 || !Number.isSafeInteger(msg.version) ||
    msg.version<0 || !msg.frame) invalid()
  if(msg.version!==snapshot.version) return null
  let frame
  try {frame=board.apply(msg.frame)} catch {invalid()}
  if(sameFrame(frame,snapshot.frame)) invalid()
  const sessionId=snapshot.sessionId==='empty'?newSession():snapshot.sessionId??'legacy'
  return {sessionId,frame,version:snapshot.version+1}
}
export function reviewPacket({sessionId='legacy',version,frame},online=null,type='review') {
  return {type,sessionId,version,frame,online}
}
export function rejectReview(error) {
  return {type:'error',error:error?.status===404?'expired':error?.status===429?'rate_limit':
    error?.status===400?'invalid':'unavailable'}
}

// A room can have several open tabs for the same player. Those tabs receive
// updates but do not count as an opponent. Never expose a seat or a code.
export function reviewHub({peers,save,send}) {
  const members=seat=>peers().filter(([,other])=>other.code===seat.code && other.createdAt===seat.createdAt)
  function presence(seat) {
    const list=members(seat)
    for(const [ws,s] of list) {
      const online=list.some(([,peer])=>peer.player!==s.player)
      if(s.online===online) continue
      save(ws,{...s,online})
      send(ws,{type:'presence',online})
    }
  }
  function open(ws,seat,room) {
    checkReview(room,seat)
    const list=members(seat)
    if(list.filter(([,p])=>p.player===seat.player).length>=4) throw new RequestError(429,'rate_limit')
    const snapshot=list[0]?.[1].snapshot??initialReview(room)
    const online=list.some(([,p])=>p.player!==seat.player)
    save(ws,{...seat,snapshot,online})
    send(ws,reviewPacket(snapshot,online))
    presence(seat)
  }
  function edit(ws,seat,msg,board) {
    const next=reviewEdit(msg,seat.snapshot,board)
    if(!next) {
      send(ws,{type:'error',error:'conflict'})
      send(ws,reviewPacket(seat.snapshot,seat.online))
      return
    }
    for(const [other,peer] of members(seat)) {
      save(other,{...peer,snapshot:next})
      send(other,reviewPacket(next,peer.online,other===ws?'ack':'review'))
    }
  }
  return {open,edit,presence}
}
export {createReviewBoard}
