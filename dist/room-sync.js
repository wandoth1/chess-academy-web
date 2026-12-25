import {roomHost} from './room-events.js'

// Only the visible game owns a subscription. Local fallback can use HTTP.
// Metered hosts never poll over HTTP. A socket that previously worked has
// a larger reconnection budget than a continuously blocked upgrade.
const reconnectDelays=[3000,9000,24000]
const offerChecks=[3000,18000]
const idleLimit=300000
// Keep the first fast reply. A player thinking for a few seconds should
// not keep both browsers checking at the opening rate throughout the turn.
function waitDelay(elapsed) {
  if(elapsed<3000) return 3000
  if(elapsed<11000) return 4000
  if(elapsed<30000) return 5000
  return elapsed<90000?8000:25000
}
export function roomSync({subscribe,player,current,receive,poll,pause,onPresence,onWaiting,now=()=>performance.now()}) {
  const host=roomHost(),sites=host==='sites',metered=host==='edge'||sites
  let socket,timer,code,since=0,nextTry=0,attempt=0,revision=-1,idle=false
  let online=null,manual=false,checked=0
  function presence(value) {
    if(value===online) return
    online=value
    onPresence?.(value)
  }
  function close() {
    clearTimeout(timer)
    const previous=socket
    socket=null
    previous?.cancel?.()
    presence(null)
  }
  function stop() {
    close()
    code=null
    attempt=nextTry=0
    revision=-1
    idle=manual=false
  }
  // Suspending a tab does not turn an unchanged position into new activity.
  function suspend() {
    close()
    nextTry=0
  }
  function unavailable() {
    idle=true
    manual=sites
    pause(sites?'manual':'socket')
  }
  function after(delay,fn) {
    clearTimeout(timer)
    timer=setTimeout(fn,delay)
    timer.unref?.()
  }
  function connect(room) {
    const owner=socket={}
    function lost() {
      if(owner!==socket) return
      close()
      if(metered) {
        onWaiting?.()
        if(attempt>=reconnectDelays.length || attempt && owner.ready===undefined) return unavailable()
        nextTry=now()+reconnectDelays[attempt++]
        return follow()
      }
      // Retry the socket sparingly. A proxy may block every upgrade.
      nextTry=now()+Math.min(120000,30000*2**Math.min(attempt++,2))
      after(0,poll)
    }
    try {
      owner.cancel=subscribe({code,revision,player,
        onRoom(snapshot) {
          if(owner!==socket) return
          if(snapshot?.code!==code || snapshot.color!==room.color ||
            snapshot.createdAt!==room.createdAt) return lost()
          try {receive(snapshot)} catch {lost()}
        },
        onPresence(value) {
          if(owner===socket) presence(value)
        },
        onStatus(status) {
          if(owner!==socket) return
          if(status==='open') {
            owner.ready=now()
            if(sites) follow()
          }
          if(status==='closed') lost()
        }})
    } catch {lost()}
  }
  function follow(failures=0) {
    clearTimeout(timer)
    const room=current()
    if(!room) return stop()
    if(room.code!==code) {
      stop()
      code=room.code
    }
    if(manual) return
    if(revision!==room.revision) {
      since=now()
      checked=0
      revision=room.revision
      idle=false
      if(socket) attempt=0
    }
    if(idle) return
    const elapsed=now()-since
    const mine=room.state==='active' && (room.moves.length%2?'b':'w')===room.color
    if(sites && elapsed>=idleLimit) {
      close()
      idle=true
      return pause()
    }
    if(socket) {
      if(sites && socket.ready!==undefined) {
        const owner=socket
        // The player who just moved can follow up with a draw offer.
        // Check at +3s and around +19s, then conserve reads during thinking time.
        while(checked<offerChecks.length && elapsed>=offerChecks[checked]) checked++
        const early=mine && !room.offer && !room.offerDeclined && checked<offerChecks.length
        const delay=early?offerChecks[checked]-elapsed:mine?30000:waitDelay(elapsed)
        after(Math.min(delay,idleLimit-elapsed),()=>{
          if(socket!==owner) return
          if(early) checked++
          const age=now()-since
          if(age<idleLimit) owner.cancel?.watch?.(
            early && checked===1?'offers':!mine && age<20000?'listen':undefined)
          if(socket===owner) follow()
        })
      }
      return
    }
    if(metered) {
      if(!subscribe) return unavailable()
      onWaiting?.()
      const delay=nextTry-now()
      if(delay>0) return after(sites?Math.min(delay,idleLimit-elapsed):delay,()=>follow())
      return connect(room)
    }
    if(elapsed>=idleLimit) {
      idle=true
      return pause()
    }
    if(subscribe && now()>=nextTry) return connect(room)
    const interval=mine?(elapsed<30000?3000:10000):room.state==='waiting'?(elapsed<30000?3000:elapsed<90000?10000:30000):
      elapsed<30000?1500:elapsed<90000?3000:elapsed<180000?10000:30000
    const delay=failures?Math.min(30000,1000*2**Math.min(5,failures)):interval
    after(Math.min(delay,idleLimit-elapsed),()=>{
      if(now()-since>=idleLimit || subscribe && now()>=nextTry) follow(failures)
      else poll()
    })
  }
  function send(action,body,signal) {
    const room=current()
    if(!room || room.code!==code || !socket?.cancel?.send || metered && socket.ready===undefined)
      return metered&&!manual?Promise.reject(Object.assign(Error('socket'),{code:'socket'})):null
    if(body?.revision!==room.revision) return Promise.reject(Object.assign(Error('stale'),{code:'stale'}))
    // The controller calls follow() after settling the action. Do not cut
    // a game off for inactivity in the middle of a placement confirmation.
    if(sites) clearTimeout(timer)
    const sent=socket.cancel.send(action,body,signal,room)
    if(!sent && metered) return Promise.reject(Object.assign(Error('socket'),{code:'socket'}))
    return sent
  }
  return {follow,stop,suspend,send}
}
