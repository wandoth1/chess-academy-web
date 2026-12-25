import {createReviewBoard,sameFrame,validateFrame} from './review-board.js'
import {roomHost} from './room-events.js'

const retries=[3000,9000]
const limit=180000
const deadline=8000

// Each transport belongs to one finished game. The URL is checked before
// reading the seat credential; it never includes that credential or the code.
async function endpoint(host,code) {
  const url=new URL('/api/rooms/review',location.origin)
  if(url.protocol==='https:') url.protocol='wss:'
  else if(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))
    url.protocol='ws:'
  else return null
  if(host==='edge') {
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))
    url.pathname+='/'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
  }
  return url.href
}

export function connectReview({room,player,valid,onFrame,onStatus,onPending,now=()=>performance.now()}) {
  if(room?.state!=='finished' || room.result==='*' || room.revision<1 || !/^[A-HJ-NP-Z2-9]{6}$/.test(room.code) ||
     !Number.isSafeInteger(room.createdAt) || typeof player!=='function' || typeof valid!=='function') return null
  // Independent replay, including the result, for both saved copies and
  // incoming variations. The transport never mutates the visible board.
  let verifier
  try {verifier=createReviewBoard(room)} catch {return null}
  const {code,createdAt,revision}=room
  const maxPly=room.moves.length
  const host=roomHost(),sites=host==='sites'
  const initial=verifier.snapshot()
  let owner,timer,status,pending,confirmed,online=null,sessionId,identified=false
  let since=now(),attempt=0,version=-1
  let stopped=false,paused=false,suspended=false,conflict=false,reconcile=false,reset=false

  function report(value) {
    if(status===value) return
    status=value
    onStatus?.(value)
  }
  function linked() {
    report(conflict?'conflict':reset?'reset':sites || online===null?'linked':online?'online':'waiting')
  }
  function settle() {
    if(!pending) return
    pending=null
    onPending?.(false)
  }
  function disconnect() {
    clearTimeout(timer)
    const previous=owner
    owner=null
    if(!previous) return
    clearTimeout(previous.reply)
    clearTimeout(previous.watch)
    previous.auth.abort()
    const ws=previous.ws
    if(ws) {
      ws.onopen=ws.onmessage=ws.onclose=null
      ws.onerror=()=>{}
      ws.close()
    }
    // A write can be committed even when its confirmation was lost.
    // Resolve from the next snapshot, never by replaying the edit.
    if(pending) reconcile=true
    settle()
  }
  function close() {
    stopped=true
    disconnect()
  }
  function refuse(reason='unavailable') {
    close()
    report(reason)
  }
  function active(channel) {
    if(!channel || owner!==channel || suspended || stopped) return false
    try {if(valid() && owner===channel) return true} catch {}
    if(!stopped) refuse()
    return false
  }
  function pause(reason='paused') {
    paused=true
    disconnect()
    report(reason)
  }
  function retry(channel) {
    if(channel!==owner) return
    disconnect()
    if(stopped || suspended) return
    if(attempt>=retries.length) return pause()
    timer=setTimeout(start,retries[attempt++])
    report('disconnected')
  }
  function write(channel,data) {
    if(!active(channel)) return false
    const {ws}=channel
    if(ws?.readyState===1 && !(ws.bufferedAmount>16384)) {
      try {ws.send(JSON.stringify(data));return true} catch {}
    }
    retry(channel)
    return false
  }
  // Only Sites needs cross-worker reads. Presence, unchanged replies and
  // reconnects do not extend the budget. Node and edge have no idle traffic.
  function schedule(channel) {
    if(!sites || channel!==owner || pending || channel.watch!==undefined) return
    clearTimeout(timer)
    const elapsed=now()-since
    if(elapsed>=limit) return pause()
    const delay=elapsed<30000?3000:elapsed<90000?8000:20000
    timer=setTimeout(()=>{
      if(!active(channel) || pending) return
      if(now()-since>=limit) return pause()
      const listen=channel.batch && now()-since<22000
      channel.watch=setTimeout(()=>retry(channel),listen?31000:deadline)
      // Servers that supply a session ID support compact watch / unchanged
      // frames. Keep the original format for older local previews.
      write(channel,listen?'listen':identified?'w':{type:'watch'})
    },Math.min(delay,limit-elapsed))
  }
  function receive(channel,data) {
    if(!active(channel)) return
    try {
      if(!channel.sent || typeof data!=='string' || data.length>2048) return refuse()
      const msg=JSON.parse(data)
      if(msg.type==='error') {
        if(msg.error==='expired') return pause('expired')
        if(msg.error==='unavailable' || msg.error==='rate_limit') return pause('unavailable')
        if(msg.error!=='conflict' || !pending) return refuse()
        conflict=true
        reconcile=true
        // Keep the edit locked until the server supplies its winning frame.
        return report('conflict')
      }
      if(msg.type==='presence' && channel.ready && typeof msg.online==='boolean') {
        online=msg.online
        return linked()
      }
      // A watch reply can already be in transit when we submit an edit.
      if(channel.batch && pending && msg==='u') return
      if((msg.type==='unchanged' || msg==='u' && identified) && channel.watch!==undefined) {
        clearTimeout(channel.watch)
        channel.watch=undefined
        return schedule(channel)
      }
      const ack=msg.type==='ack'
      if(!ack && msg.type!=='review' || !Number.isSafeInteger(msg.version) || msg.version<0 ||
         !(msg.online===null || typeof msg.online==='boolean')) return refuse()
      const frame=verifier.apply(msg.frame)
      if(msg.version===0 && !sameFrame(frame,initial)) return refuse()
      const first=!channel.ready && !ack
      const tagged=Object.hasOwn(msg,'sessionId')
      if(first) channel.batch=sites && tagged && msg.batch===1
      if(identified && !tagged) return refuse()
      const incoming=tagged?msg.sessionId:'legacy'
      if(typeof incoming!=='string' || (incoming!=='legacy' && !/^[0-9a-f]{32}$/.test(incoming) &&
          !(sites && incoming==='empty' && msg.version===0))) return refuse()
      // Sites creates the first persistent identity with the first write.
      // Every later replacement may be accepted only as the first snapshot
      // on a newly authenticated socket, even if versions happen to match.
      const changed=confirmed && incoming!==sessionId &&
        !(sites && sessionId==='empty' && version===0 && msg.version>0)
      if(changed && !first) return refuse()
      const same=confirmed && sameFrame(confirmed,frame)
      const legacyReset=!tagged && (msg.version<version || msg.version===version && !same)
      const restarted=Boolean(first && (changed || legacyReset))
      if(msg.version<version && !restarted) return refuse()
      // An opponent's broadcast can precede a conflict on this channel.
      // Even if both edits matched, it cannot also be our acknowledgement.
      if(ack && (!pending || reconcile || pending.version!==version || msg.version!==pending.version+1 ||
          !sameFrame(frame,pending.frame))) return refuse()
      const advanced=msg.version>version
      if(!advanced && !restarted && !same) return refuse()
      const update=first || !same
      const collided=conflict && reconcile
      if(advanced && confirmed && !restarted) {
        since=now()
        attempt=0
      }
      if(restarted || advanced) reset=restarted
      if(restarted || advanced && !collided) conflict=false
      confirmed=frame
      sessionId=incoming
      identified=tagged
      version=msg.version
      online=msg.online
      channel.ready=true
      if(!ack) {
        clearTimeout(channel.watch)
        channel.watch=undefined
      }
      if(ack || reconcile || !pending) {
        clearTimeout(channel.reply)
        reconcile=false
        settle()
      }
      if(!active(channel)) return
      if(update) onFrame?.(validateFrame(frame,maxPly),{sessionId,version,reset:restarted})
      if(!active(channel)) return
      linked()
      schedule(channel)
    } catch {refuse()}
  }
  async function start() {
    if(stopped || suspended || paused || owner) return
    if(sites && now()-since>=limit) return pause()
    const channel=owner={auth:new AbortController()}
    if(!active(channel)) return
    channel.reply=setTimeout(()=>retry(channel),deadline)
    report('connecting')
    try {
      const url=await endpoint(host,code)
      if(!active(channel)) return
      if(!url || typeof WebSocket!=='function') return refuse()
      const ws=channel.ws=new WebSocket(url)
      ws.onerror=()=>retry(channel)
      ws.onclose=event=>{
        if(!active(channel)) return
        if(event?.code===1008) return refuse()
        retry(channel)
      }
      ws.onmessage=event=>receive(channel,event.data)
      ws.onopen=async()=>{
        if(!active(channel)) return
        if(ws.url!==url || channel.open) return refuse()
        channel.open=true
        try {
          const secret=await player(channel.auth.signal)
          if(!active(channel)) return
          if(typeof secret!=='string' || !/^[0-9a-f]{64}$/.test(secret)) return refuse()
          channel.sent=true
          write(channel,{protocol:1,player:secret,code,createdAt,revision})
        } catch {if(owner===channel) refuse()}
      }
    } catch {retry(channel)}
  }
  function send(input) {
    const channel=owner
    if(!channel?.ready || pending || !active(channel)) return false
    let frame
    try {frame=verifier.apply(input)} catch {return false}
    if(sameFrame(frame,confirmed)) return false
    clearTimeout(timer)
    if(channel.batch) {clearTimeout(channel.watch);channel.watch=undefined}
    pending={version,frame}
    channel.reply=setTimeout(()=>retry(channel),deadline)
    onPending?.(true)
    return write(channel,{type:'edit',version,frame})
  }
  function suspend() {
    suspended=true
    disconnect()
    if(!stopped && !paused) report('disconnected')
  }
  function refresh(manual=false) {
    if(stopped || owner || (!manual && !suspended)) return
    suspended=false
    if(manual && paused) {
      paused=false
      since=now()
      attempt=0
    }
    clearTimeout(timer)
    void start()
  }
  queueMicrotask(start)
  return {send,close,suspend,refresh}
}
