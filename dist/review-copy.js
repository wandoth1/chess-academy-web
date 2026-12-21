import {sameFrame,validateFrame} from './review-board.js'

// At most one current and one displaced diagram per game. No names, room
// codes, player keys, engine output, private marks or speculative edits.
const key='academy-review-copies-v1'
const lifetime=7*86_400_000
const capacity=24
const session=/^(?:[a-f0-9]{32}|legacy|empty)$/
const digest=/^[a-f0-9]{64}$/
const fresh=(entry,now)=>entry && Number.isSafeInteger(entry.at) && entry.at<=now && now-entry.at<lifetime
const moved=(a,b)=>a && a.id!=='empty' && a.id!==b.id
const equal=(a,b)=>a?.id===b?.id && a?.version===b?.version && (!a || sameFrame(a.frame,b.frame))

async function scope(rooms,room) {
  const owner=await rooms.reviewOwner()
  if(typeof owner!=='string' || !digest.test(owner)) throw Error()
  const data=JSON.stringify([owner,room.code,room.createdAt??room.updatedAt,room.color,room.revision])
  const bytes=new TextEncoder().encode(data)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    n=>n.toString(16).padStart(2,'0')).join('')
}

function decode(record) {
  if(!fresh(record,Date.now()) || typeof record.id!=='string' || !session.test(record.id) ||
    !Number.isSafeInteger(record.version) || record.version<0) return null
  try {
    return {id:record.id,version:record.version,at:record.at,frame:validateFrame(record.frame,20_000)}
  } catch {return null}
}
function records(prune=false) {
  const raw=globalThis.localStorage.getItem(key)
  let rows
  try {if(raw?.length<60_000) rows=JSON.parse(raw)} catch {}
  if(!Array.isArray(rows)) return []
  const clean=[]
  for(const row of rows.slice(0,capacity)) {
    if(typeof row?.scope!=='string' || !digest.test(row.scope)) continue
    const last=decode(row.last),previous=decode(row.previous)
    if(last || previous) clean.push({scope:row.scope,last,previous})
  }
  if(prune && JSON.stringify(clean)!==raw) globalThis.localStorage.setItem(key,JSON.stringify(clean))
  return clean
}

export function reviewCopy(board,rooms,changed) {
  const {room}=board.game
  let owner,last=null,previous=null,stored=null,closed=false,warning=false
  const valid=()=>!closed && (!rooms.reviewValid || rooms.reviewValid())
  const useful=f=>f.ply!==room.moves.length || f.line.length || f.arrows.length || f.marks.length
  function restore(record) {
    if(!record) return null
    try {return {...record,frame:board.checked(record.frame)}} catch {return null}
  }
  function adopt(row) {
    stored=row??null
    last=restore(row?.last)
    previous=restore(row?.previous)
  }
  // Tabs sharing a seat can receive the same confirmation, miss an edit
  // while hidden or return after the other tab dismissed its backup. Merge
  // both slots before rotating sessions, including on an identical ACK.
  function reconcile() {
    if(!owner) return
    try {
      const rows=records()
      const row=rows.find(row=>row.scope===owner)
      if(!equal(row?.last,stored?.last) || !equal(row?.previous,stored?.previous)) adopt(row)
      return rows
    } catch {warning=true}
  }
  function save(rows) {
    if(!rows || !valid()) return
    try {
      if(!fresh(last,Date.now())) last=null
      if(!fresh(previous,Date.now())) previous=null
      const next=rows.filter(row=>row.scope!==owner)
      const record=previous || (last && useful(last.frame))?{scope:owner,last,previous}:null
      if(record) next.unshift(record)
      if(next.length || rows.length) globalThis.localStorage.setItem(key,JSON.stringify(next.slice(0,capacity)))
      stored=record
      warning=false
    } catch {warning=true}
  }
  function observe(frame,{sessionId='legacy',version=0,reset=false}={}) {
    if(!valid()) return
    // The session has already verified the legal position. Copy only its
    // transport fields, without replaying the game for each brush stroke.
    const next=decode({frame,id:sessionId,version,at:Date.now()})
    if(!next) return
    const before=last
    const rows=reconcile()
    // D1 can take the initial snapshot before another tab's first edit
    // and deliver it afterwards. "empty" has no session of its own.
    if(next.id==='empty' && !reset && last && !before) return
    if(last?.id==='empty' && previous?.id===next.id) {
      last=previous
      previous=null
      if(last.version>=next.version) return save(rows)
    }
    // A delayed frame from a displaced channel must not roll the local
    // archive back, even if it is newer within that old channel.
    if(!reset && last && last.id!==next.id && (before?.id===next.id || previous?.id===next.id)) return
    const legacyReset=reset && sessionId==='legacy'
    if(equal(next,last) || (!legacyReset && last?.id===next.id && last.version>=next.version)) return
    if((legacyReset || moved(last,next)) && last && useful(last.frame)) previous=last
    if(sameFrame(previous?.frame,next.frame)) previous=null
    last=next
    save(rows)
  }
  function candidate(shared,status) {
    if(!valid()) return null
    const current=board.snapshot(),now=Date.now()
    const disconnected=shared && ['expired','unavailable','paused','disconnected'].includes(status)
    if((!shared || disconnected) && fresh(last,now) && useful(last.frame) &&
      (disconnected || !sameFrame(last.frame,current))) return last
    if(fresh(previous,now) && !sameFrame(previous.frame,current)) return previous
    return null
  }
  function read(shared,status) {
    const row=candidate(shared,status)
    return row?validateFrame(row.frame,room.moves.length):null
  }
  function dismiss(shared,status) {
    const row=candidate(shared,status)
    if(!row) return
    const rows=reconcile()
    if(equal(row,last)) last=null
    else if(equal(row,previous)) previous=null
    else return
    save(rows)
  }
  // Authentication may finish after the first frame arrives. Incorporate
  // that frame without ever pushing a local copy into the shared channel.
  async function load() {
    if(!rooms.reviewOwner) return
    try {
      const id=await scope(rooms,room)
      if(!valid()) return
      owner=id
      const row=records(true).find(record=>record.scope===owner)
      const live=last
      const displaced=previous
      adopt(row)
      if(displaced && (!previous || displaced.id===previous.id && displaced.version>previous.version)) previous=displaced
      if(live) observe(live.frame,{sessionId:live.id,version:live.version})
    } catch {warning=true}
    if(valid()) changed()
  }
  void load()
  return {observe,read,dismiss,warning:()=>warning,close(){closed=true;last=previous=null}}
}
