const actions=new Set(['move','claim','resign','offer','accept','decline','archive'])
const problem=code=>Object.assign(Error(code),{code})
export const roomHost=()=>globalThis.document?.querySelector?.('meta[name="chess-rooms"]')?.content
export const edgeRooms=()=>roomHost()==='edge'

// The controller decides when to reconnect. A null return from send() is the
// only signal that it is safe to use HTTP for the same action.
export function subscribe({code,revision,player,onRoom,onStatus,onPresence}) {
  const host=roomHost()
  let socket,stopped=false,sent=false,open=false,last=revision,version2=false
  let color,createdAt,inflight,sequence=0,online=null,watchTimer
  let batch=false
  const pending=new AbortController()
  const timer=setTimeout(lost,8000)
  function presence(value) {
    if(value===online) return
    online=value
    onPresence?.(value)
  }
  function finish(room,error) {
    const request=inflight
    if(!request) return
    inflight=null
    clearTimeout(request.timer)
    request.signal?.removeEventListener('abort',lost)
    if(error) request.reject(problem(error))
    else request.resolve(room)
  }
  function unsubscribe() {
    if(stopped) return
    stopped=true
    clearTimeout(timer)
    clearTimeout(watchTimer)
    pending.abort()
    finish(null,'uncertain')
    if(socket) {
      socket.onopen=socket.onmessage=socket.onclose=null
      socket.onerror=()=>{}
      socket.close()
    }
    presence(null)
  }
  function lost() {
    if(stopped) return
    unsubscribe()
    onStatus('closed')
  }

  // A Sites connection can be on another Worker than the opponent. At
  // most one read can be outstanding, with its own deadline. Never send
  // credentials again or attempt to replay a write on timeout.
  if(host==='sites') unsubscribe.watch=(mode,timed)=>{
    if(stopped || !open || !version2 || socket.readyState!==1) return lost()
    if(inflight || watchTimer!==undefined) return
    const listen=batch && (mode==='listen'||mode==='offers')
    // With a clock the server answers sooner, so a mute channel shows sooner.
    watchTimer=setTimeout(lost,!listen?8000:timed && mode==='listen'?11000:31000)
    try {socket.send(JSON.stringify(listen?mode:{type:'watch'}))}
    catch {lost()}
  }

  unsubscribe.send=(action,body,signal,current)=>{
    if(inflight) return Promise.reject(problem('busy'))
    if(stopped || !open || !version2 || socket.readyState!==1) return null
    if(signal?.aborted) return Promise.reject(signal.reason)
    if(!actions.has(action)) return Promise.reject(problem('invalid'))
    // On Sites a manual HTTP refresh may beat the next WS watch. Only
    // advance to a revision already validated by the session for this seat.
    if(body?.revision!==last && !(host==='sites' && valid(current) && current.revision===body?.revision))
      return Promise.reject(problem('stale'))
    // A move supersedes a pending listen on the server. The action has
    // its own short reply deadline and is never replayed on timeout.
    if(batch) {clearTimeout(watchTimer);watchTimer=undefined}
    const id=++sequence
    return new Promise((resolve,reject)=>{
      inflight={id,revision:body.revision,signal,resolve,reject,timer:setTimeout(lost,7500)}
      signal?.addEventListener('abort',lost,{once:true})
      try {socket.send(JSON.stringify({type:'action',id,action,body}))}
      catch {lost()}
    })
  }

  function valid(room) {
    return room?.code===code && Number.isSafeInteger(room.revision) && room.revision>=last &&
      (room.color==='w'||room.color==='b') && (!color || color===room.color && room.createdAt===createdAt)
  }
  function receive(event) {
    if(stopped) return
    try {
      if(!sent || typeof event.data!=='string' || event.data.length>200_000) return lost()
      const frame=JSON.parse(event.data)
      if(host==='sites' && open && version2 && (frame?.type==='room' || frame?.type==='unchanged')) {
        clearTimeout(watchTimer)
        watchTimer=undefined
        if(frame.type==='unchanged') return
      }
      if(open && version2 && frame?.type==='presence') {
        return typeof frame.online==='boolean'?presence(frame.online):lost()
      }
      if(open && version2 && frame?.type==='result') {
        if(!inflight || frame.id!==inflight.id) return lost()
        if(typeof frame.error==='string' && /^[a-z_]{1,32}$/.test(frame.error) && frame.room===undefined)
          return finish(null,frame.error)
        if(!valid(frame.room) || frame.error!==undefined || frame.room.revision<=Math.max(last,inflight.revision))
          return lost()
        last=frame.room.revision
        return finish(frame.room)
      }
      // Old servers only support raw read-only snapshots, never actions.
      if(!open) {
        version2=frame?.type==='room'
        batch=host==='sites' && version2 && frame.batch===1
      }
      if(version2 && frame?.type!=='room') return lost()
      const room=version2?frame.room:frame
      if(!valid(room)) return lost()
      if(open && room.revision===last) return
      last=room.revision
      color=room.color
      createdAt=room.createdAt
      // The first complete snapshot also covers changes between the HTTP
      // response and opening the socket. Only then can polling be suspended.
      onRoom(room)
      if(!stopped && version2 && typeof frame.online==='boolean') presence(frame.online)
      if(!stopped && !open) {
        open=true
        clearTimeout(timer)
        onStatus('open')
      }
    } catch {lost()}
  }

  // Credentials are sent only after checking the exact endpoint. Edge uses
  // an opaque routing key so the invitation itself is absent from URLs.
  queueMicrotask(async()=>{
    if(stopped) return
    try {
      const url=new URL('/api/rooms/events',location.origin)
      if(url.protocol==='https:') url.protocol='wss:'
      else if(url.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname))
        url.protocol='ws:'
      else return lost()
      if(host==='edge') {
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))
        if(stopped) return
        url.pathname+='/'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
      }
      socket=new WebSocket(url.href)
      socket.onerror=socket.onclose=lost
      socket.onmessage=receive
      socket.onopen=async()=>{
        try {
          if(stopped || socket.url!==url.href) return lost()
          const secret=await player(pending.signal)
          if(stopped) return
          if(typeof secret!=='string' || !/^[a-f0-9]{64}$/i.test(secret)) return lost()
          sent=true
          socket.send(JSON.stringify({player:secret,code,revision,protocol:2}))
        } catch {lost()}
      }
    } catch {lost()}
  })
  return unsubscribe
}
