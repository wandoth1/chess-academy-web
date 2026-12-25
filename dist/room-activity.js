// The open board belongs to one tab. A live game belongs to the player
// across tabs, even while the open board is a lesson or a game vs the CPU.
// Never store moves, names, credentials or profile data in this index.
export const activityKey='chess-academy.room-activity.v1'
const day=86400000
const codePattern=/^[A-HJ-NP-Z2-9]{6}$/
const live=room=>room.state==='active'||room.state==='waiting'
const minimal=({code,state,revision,updatedAt,createdAt})=>({code,state,revision,updatedAt,createdAt})
const newer=(a,b)=>a.updatedAt>b.updatedAt || a.updatedAt===b.updatedAt && a.revision>b.revision
const lifetime=room=>(room.state==='waiting'?1:90)*day

function decode(raw) {
  try {
    const data=JSON.parse(raw)
    if(typeof data?.known!=='boolean'||!Array.isArray(data.rooms)||data.rooms.length>100) return
    for(const r of data.rooms) {
      if(!codePattern.test(r.code)||!['active','waiting','finished','cancelled','gone'].includes(r.state)||
        !Number.isSafeInteger(r.revision)||!Number.isSafeInteger(r.updatedAt)) return
    }
    return data
  } catch {}
}

export function roomActivity({storage,hasSeat,now=Date.now}={}) {
  let rooms=[],known=false,raw=null,checked=-Infinity
  function read() {
    if(!storage) return
    try {
      const saved=storage.getItem(activityKey)
      if(saved===raw) return
      raw=saved
      const data=decode(saved)
      rooms=data?.rooms.map(minimal)??[]
      known=data?.known??false
    } catch {}
  }
  function save() {
    if(!storage) return
    const active=rooms.filter(r=>live(r) && present(r))
    // Keep a few terminal revisions so a delayed response on another tab
    // cannot revive a game after resignation. Never evict a live match.
    rooms=active.concat(rooms.filter(r=>!live(r)).slice(-20))
    const encoded=JSON.stringify({known,rooms})
    try {
      if(encoded!==raw) storage.setItem(activityKey,encoded)
      raw=encoded
    } catch {} // Keep enforcing the in-memory state when storage is full.
  }
  function present(room) {
    return !storage || now()-room.updatedAt<lifetime(room)
  }
  function blocked() {
    read()
    return rooms.some(r=>r.state==='active' && present(r))
  }
  function put(room) {
    const previous=rooms.find(r=>r.code===room.code)
    if(previous) {
      if(newer(previous,room)) return
      if(previous.createdAt===room.createdAt && !live(previous) && live(room) &&
          (previous.state!=='gone' || previous.revision>=room.revision)) return
      if(previous.state===room.state && previous.revision===room.revision &&
          previous.updatedAt===room.updatedAt && previous.createdAt===room.createdAt) return
      rooms.splice(rooms.indexOf(previous),1)
    }
    rooms.push(minimal(room))
  }
  function observe(room) {
    read()
    put(room)
    if(room.state==='waiting') checked=-Infinity
    save()
  }
  function cursor() {
    read()
    return rooms.slice()
  }
  function listed(list,results,before) {
    read()
    const codes=new Set(list.map(r=>r.code))
    // The list is authoritative only for entries that did not advance on
    // another tab while it was in flight.
    for(const r of rooms.slice()) {
      if(live(r) && !codes.has(r.code) && before.some(old=>old.code===r.code &&
          old.createdAt===r.createdAt && old.revision===r.revision && old.state===r.state)) {
        // A missing active seat may already have been acknowledged by a
        // different tab. Retain its last revision against stale snapshots.
        put({...r,state:'gone'})
      }
    }
    for(const room of [...list,...results]) put(room)
    known=true
    checked=now()
    save()
  }
  function removed(code,before) {
    read()
    const r=rooms.find(room=>room.code===code)
    if(r && before.some(old=>old.code===code && old.createdAt===r.createdAt && old.revision===r.revision))
      put({...r,state:'gone'})
    save()
  }
  function legacy(records) {
    read()
    if(known) return
    for(const room of records) if(live(room) && now()-room.updatedAt<lifetime(room)) put(room)
    // Only a server listing can confirm which of the older copies are live.
    if(rooms.length) save()
  }
  function needsCheck() {
    if(!hasSeat?.()) return false
    read()
    // A pre-upgrade seat may have no index, and a waiting invite can be
    // accepted while nobody is watching it. Reconcile only on demand.
    return (!known || rooms.some(r=>r.state==='waiting')) && now()-checked>=60000
  }
  return {blocked,cursor,listed,observe,removed,legacy,needsCheck,
    checked(){checked=now()},
    uncertain(){read();known=false;checked=-Infinity;save()},
    detached(){checked=-Infinity}}
}
