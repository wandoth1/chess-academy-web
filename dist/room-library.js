import {localKey,sameRoom} from './room-storage.js'

// A game disappears from "pending" only after a player has opened it and
// their browser has committed a copy. Reading the lobby never signs a receipt.
export function roomLibrary({library,state,request,redraw,valid}) {
  let generation=0
  async function load() {
    if(!library) return
    const ticket=++generation
    try {
      const records=await library.list()
      if(ticket!==generation || !valid()) return
      state.archive=records
      if(!state.loaded && !state.current) state.list=records.filter(r=>
        (r.state==='active'||r.state==='waiting') && Date.now()-r.updatedAt<(r.state==='waiting'?1:90)*86400000)
      redraw()
    } catch {
      if(ticket===generation && valid()) {
        state.storageError=true
        redraw()
      }
    }
  }
  async function save(room) {
    if(!library) return
    try {
      await library.save(room)
      if(!valid()) return
    } catch {
      if(!valid()) return
      state.storageError=true
      redraw()
      return
    }
    const key=localKey(room)
    const matches=r=>sameRoom(r,room) && !(r.state==='finished' && localKey(r)!==key)
    if(state.archive.some(r=>matches(r) && (r.updatedAt>room.updatedAt ||
      r.updatedAt===room.updatedAt && r.revision>room.revision))) return
    const recent=state.archive.filter(r=>!matches(r))
    if(room.state!=='cancelled') recent.unshift(room)
    state.archive=recent
    if(state.storageError) {state.storageError=false;redraw()}
    if(room.state!=='finished') return
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),8000)
    try {
      await request('/'+room.code+'/ack',{revision:room.revision},controller.signal)
      if(valid()) state.pending=state.pending.filter(r=>localKey(r)!==key)
    } catch {
      // The server retains this result. Reopening it retries the receipt.
    } finally {
      clearTimeout(timeout)
      redraw()
    }
  }
  return {load,save,detach(){generation++}}
}
