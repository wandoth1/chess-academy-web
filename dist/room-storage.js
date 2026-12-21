import {publicRoom} from './room-game.js'

// Never persist the player credential, profile, engine output or unconfirmed
// moves here. A new seat on the same origin gets a separate local library.
async function openLibrary(player) {
  const bytes=new TextEncoder().encode('chess-academy/history/'+await player())
  const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    n=>n.toString(16).padStart(2,'0')).join('')
  return new Promise((resolve,reject)=>{
    const task=indexedDB.open('chess-academy.games.'+id,1)
    task.onupgradeneeded=()=>task.result.createObjectStore('games')
    task.onsuccess=()=>resolve(task.result)
    task.onerror=()=>reject(task.error)
  })
}

export const localKey=room=>room.code+'.'+room.updatedAt
// Old copies lack createdAt. A later invitation can only be the same game
// when it already existed at the time of that copy.
export function sameRoom(a,b) {
  if(a.code!==b.code) return false
  if(a.createdAt!==undefined && b.createdAt!==undefined) return a.createdAt===b.createdAt
  return !(a.createdAt>b.updatedAt || b.createdAt>a.updatedAt)
}
const newer=(a,b)=>a.updatedAt>b.updatedAt || a.updatedAt===b.updatedAt && a.revision>b.revision

// Keep one copy per expired game, even if a suspended tab wakes later and
// commits an older snapshot after a new invitation reused its code.
function keepHistory(store,room) {
  if(room.state!=='active' && room.state!=='finished') return
  if(room.createdAt===undefined) return store.put(room,localKey(room))
  const key=room.code+'.game.'+room.createdAt
  const read=store.get(key)
  read.onsuccess=()=>{
    let old
    try {old=publicRoom(read.result)} catch {}
    if(!old || newer(room,old)) store.put(room,key)
  }
}
export function readableRooms(records) {
  const rooms=[]
  for(const record of records) {
    try {
      const room=publicRoom(record)
      if(/^[A-HJ-NP-Z2-9]{6}$/.test(room.code) && room.state!=='cancelled') rooms.push(room)
    } catch {} // Ignore an unreadable record without hiding the other games.
  }
  return rooms.sort((a,b)=>b.updatedAt-a.updatedAt)
}

// Compare and put in one read/write transaction, including across tabs.
// Keep a small cancellation marker to prevent a delayed save reviving a lobby.
export function storeSnapshot(store,room) {
  const read=store.get(room.code)
  read.onsuccess=()=>{
    let old
    try {old=publicRoom(read.result)} catch {}
    if(old && old.code===room.code) {
      const reused=!sameRoom(old,room)
      if(newer(old,room)) {
        if(reused || room.state==='finished') keepHistory(store,room)
        return
      }
      // An invitation code can be issued again after the server expires it.
      if(reused || old.state==='finished' && old.updatedAt<room.updatedAt) keepHistory(store,old)
    }
    store.put(room,room.code)
  }
}

export function gameLibrary(player,valid=()=>true) {
  async function transaction(mode,start) {
    const db=await openLibrary(player)
    try {
      if(!valid()) throw Error('Player changed')
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('games',mode)
        tx.onabort=()=>reject(tx.error)
        const request=start(tx.objectStore('games'))
        // The success of an individual put is NOT a durable receipt.
        tx.oncomplete=()=>resolve(request?.result)
      })
    } finally {db.close()}
  }
  return {
    async list() {return readableRooms(await transaction('readonly',store=>store.getAll()))},
    save(room) {
      const snapshot=publicRoom(room)
      return transaction('readwrite',store=>storeSnapshot(store,snapshot))
    }
  }
}
