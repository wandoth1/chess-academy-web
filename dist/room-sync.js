import {roomHost} from './room-events.js'

// Only the visible game owns a subscription. Local fallback can use HTTP.
// Metered hosts never poll over HTTP. A socket that previously worked has
// a larger reconnection budget than a continuously blocked upgrade.
const reconnectDelays=[3000,9000,24000]
const offerChecks=[3000,18000]
const idleLimit=300000
// Before White's first reply no clock runs yet, but it may start unnoticed.
const openingLimit=3600000
// Keep the first fast reply. A player thinking for a few seconds should
// not keep both browsers checking at the opening rate throughout the turn.
function waitDelay(elapsed) {
  if(elapsed<3000) return 3000
  if(elapsed<11000) return 4000
  if(elapsed<30000) return 5000
  return elapsed<90000?8000:25000
}
// A waiting room with a clock starts a deadline as soon as the rival joins.
const withClock=room=>!!room?.clock && (room.state==='active'||room.state==='waiting')
export function roomSync({subscribe,player,current,receive,poll,pause,onPresence,onWaiting,now=()=>performance.now()}) {
  const host=roomHost(),sites=host==='sites',metered=host==='edge'||sites
  let socket,timer,code,since=0,nextTry=0,attempt=0,revision=-1,idle=false
  let online=null,manual=false,checked=0,lastFailures=0
  // Upgrades refused in a row, and the HTTP fallback for a running clock.
  let refused=0,fallback=false,stale=false,slow
  function presence(value) {
    if(value===online) return
    online=value
    onPresence?.(value)
  }
  function close() {
    clearTimeout(timer)
    clearTimeout(slow)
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
    idle=manual=fallback=stale=false
    refused=0
    lastFailures=0
  }
  // Suspending a tab does not turn an unchanged position into new activity.
  function suspend() {
    close()
    nextTry=0
  }
  // Retry now, but never cut an attempt that is already under way.
  function retry() {
    if(!socket) nextTry=0
    // Over HTTP, returning must read at once rather than at the next turn.
    stale=true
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
    // An upgrade that never answers must not freeze a board with a clock.
    clearTimeout(slow)
    if(sites && withClock(room) && !fallback) {
      slow=setTimeout(()=>{
        if(socket!==owner || owner.ready!==undefined || fallback) return
        fallback=stale=true
        nextTry=now()+30000
        follow()
      },2000)
      slow.unref?.()
    }
    function lost() {
      if(owner!==socket) return
      close()
      if(metered) {
        const latest=current()
        // Giving up with a clock running would lose the game on time.
        const clocked=withClock(latest)
        // A network may refuse every upgrade while HTTP still works.
        if(clocked && sites && (fallback || owner.ready===undefined && ++refused>=2)) {
          nextTry=now()+30000
          if(fallback) return follow()
          fallback=true
          return after(0,poll)
        }
        onWaiting?.()
        if(!clocked && (attempt>=reconnectDelays.length || attempt && owner.ready===undefined)) return unavailable()
        nextTry=now()+(clocked?Math.min(10000,2000*2**attempt):reconnectDelays[attempt])
        attempt++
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
          if(snapshot.clock && snapshot.state==='active') attempt=0
          try {receive(snapshot)} catch {lost()}
        },
        onPresence(value) {
          if(owner===socket) presence(value)
        },
        onStatus(status) {
          if(owner!==socket) return
          if(status==='open') {
            owner.ready=now()
            refused=0
            fallback=stale=false
            if(sites) follow()
          }
          if(status==='closed') lost()
        }})
    } catch {lost()}
  }
  function follow(failures=lastFailures) {
    lastFailures=failures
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
    const turn=room.moves.length%2?'b':'w'
    const mine=room.state==='active' && turn===room.color
    const timed=withClock(room)
    const running=timed && room.state==='active' && room.moves.length>=2
    // Look often enough to notice the rival arriving within the first move.
    const cap=timed && room.state==='waiting'?10000:Infinity
    // A running clock bounds the wait. Never pause while it can still run.
    const limit=running?Math.max(idleLimit,room.clock[turn]+120000):timed?openingLimit:idleLimit
    if(sites && elapsed>=limit) {
      close()
      idle=true
      return pause()
    }
    // No socket gets through: read over HTTP and keep probing for one.
    if(fallback && timed && socket?.ready===undefined) {
      const delay=stale?0:failures?Math.min(10000,2000*failures):mine?15000:running?4000:Math.min(cap,waitDelay(elapsed))
      if(!socket && now()>=nextTry) {
        nextTry=now()+30000
        connect(room)
      }
      return after(Math.min(delay,limit-elapsed),()=>{stale=false;poll()})
    }
    if(socket) {
      if(sites && socket.ready!==undefined) {
        const owner=socket
        // The player who just moved can follow up with a draw offer.
        // Check at +3s and around +19s, then conserve reads during thinking time.
        while(checked<offerChecks.length && elapsed>=offerChecks[checked]) checked++
        const early=mine && !room.offer && !room.offerDeclined && checked<offerChecks.length
        // A timed opponent keeps one batched read open. This local timer
        // only asks for the next batch after the previous one has answered.
        const delay=early?offerChecks[checked]-elapsed:mine?30000:running?1000:Math.min(cap,waitDelay(elapsed))
        after(Math.min(delay,limit-elapsed),()=>{
          if(socket!==owner) return
          if(early) checked++
          const age=now()-since
          if(age<limit) owner.cancel?.watch?.(
            early && checked===1?'offers':!mine && (running||age<20000)?'listen':undefined,timed)
          if(socket===owner) follow()
        })
      }
      return
    }
    if(metered) {
      if(!subscribe) return unavailable()
      onWaiting?.()
      const delay=nextTry-now()
      if(delay>0) return after(sites?Math.min(delay,limit-elapsed):delay,()=>follow())
      return connect(room)
    }
    if(elapsed>=limit) {
      idle=true
      return pause()
    }
    if(subscribe && now()>=nextTry) return connect(room)
    const interval=mine?(elapsed<30000?3000:10000):room.state==='waiting'?(elapsed<30000?3000:elapsed<90000?10000:30000):
      elapsed<30000?1500:elapsed<90000?3000:elapsed<180000?10000:30000
    const delay=failures?Math.min(30000,1000*2**Math.min(5,failures)):interval
    after(Math.min(delay,limit-elapsed),()=>{
      if(now()-since>=limit || subscribe && now()>=nextTry) follow(failures)
      else poll()
    })
  }
  function send(action,body,signal) {
    const room=current()
    if(!room || room.code!==code || !socket?.cancel?.send || metered && socket.ready===undefined)
      return metered&&!manual&&!fallback?Promise.reject(Object.assign(Error('socket'),{code:'socket'})):null
    if(body?.revision!==room.revision) return Promise.reject(Object.assign(Error('stale'),{code:'stale'}))
    // The controller calls follow() after settling the action. Do not cut
    // a game off for inactivity in the middle of a placement confirmation.
    if(sites) clearTimeout(timer)
    const sent=socket.cancel.send(action,body,signal,room)
    if(!sent && metered) return Promise.reject(Object.assign(Error('socket'),{code:'socket'}))
    return sent
  }
  const live=()=>socket?.ready!==undefined
  return {follow,stop,suspend,retry,send,live}
}
