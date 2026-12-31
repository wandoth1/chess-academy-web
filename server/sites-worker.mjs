import {apply,admission,spectatorLink,spectatorRead} from './sites-store.mjs'
import {reviewHello,rejectReview} from './review-protocol.mjs'
import {sitesReview} from './sites-review.mjs'
import {normalizeCode,RequestError,validate} from './room-rules.mjs'

const deny=()=>{throw new RequestError(403,'forbidden')}
const invalid=()=>{throw new RequestError(400,'invalid')}
// Both limits count whole minutes, so the next one is the time to retry.
const rateLimit=now=>Object.assign(new RequestError(429,'rate_limit'),{retryAfter:60-Math.floor(now/1000)%60})
const rate=now=>{throw rateLimit(now)}
const failure=error=>error instanceof RequestError?error:new RequestError(503,'server')
const json=(data,status=200,extra)=>Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra
}})
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),
  byte=>byte.toString(16).padStart(2,'0')).join('')
function identify(secret) {
  if(typeof secret!=='string'||!/^[0-9a-f]{64}$/.test(secret)) deny()
  return digest('chess-seat-v1/'+secret)
}

// Use the runtime-provided client address only. Group IPv6 privacy
// addresses by /64. No raw address is retained.
function network(address) {
  if(!address) return 'shared'
  if(!address.includes(':')) return address
  try {
    const canonical=new URL('http://['+address+']/').hostname.slice(1,-1)
    const [head,tail]=canonical.split('::')
    const left=head?head.split(':'):[]
    const right=tail?tail.split(':'):[]
    return [...left,...Array(8-left.length-right.length).fill('0'),...right].slice(0,4).join(':')
  } catch {return 'shared'}
}
export function invitationBuckets(address,player,now) {
  const day=Math.floor(now/86400000)
  return Promise.all([digest('network/'+day+'/'+network(address)),digest('player/'+day+'/'+player)])
}

// Local burst protection only. D1 enforces entry and game limits across all
// instances. Never use isolate memory as the authority for seats or moves.
const bursts=new Map()
function limit(key,cap,now) {
  const minute=Math.floor(now/60000)
  const counter=bursts.get(key)
  if(counter?.minute===minute) {
    if(++counter.n>cap) rate(now)
  } else {
    if(bursts.size>=4096) bursts.delete(bursts.keys().next().value)
    bursts.set(key,{minute,n:1})
  }
}

async function bodyOf(req) {
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')) ||
     req.headers.has('content-encoding') || !req.body || Number(req.headers.get('content-length'))>1024) invalid()
  const reader=req.body.getReader(),buffer=new Uint8Array(1024)
  let length=0
  while(true) {
    const {value,done}=await reader.read()
    if(done) break
    if(length+value.length>buffer.length) {void reader.cancel();invalid()}
    buffer.set(value,length)
    length+=value.length
  }
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,length)))}
  catch {invalid()}
}

const active=new Map()
const commands=new Set(['move','claim','resign','offer','accept','decline','archive'])
function subscribe(db,study=false) {
  let review
  const [client,socket]=Object.values(new WebSocketPair())
  let player,code,createdAt,last,seat,closed=false,queued=0,recent=0,frames=0,sequence=Promise.resolve()
  let listening,tick,hello=true,timed=false
  const send=message=>{
    if(closed) return
    // Only the greeting advertises the optional protocol. Older tabs still
    // issue single reads and receive their immediate acknowledgements.
    if(hello && (message?.type==='room'||message?.type==='review')) message={...message,batch:1}
    hello=false
    socket.send(JSON.stringify(message))
  }
  function cancelListen() {
    clearTimeout(tick)
    listening=null
  }
  function fail(error) {
    if(study) try {send(rejectReview(error))} catch {}
    close(1008)
  }
  // Two tabs may run in unrelated Workers. D1, never a socket registry,
  // remains authoritative. One request covers at most five reads.
  // No completion message is needed if the client supersedes it by moving.
  async function check(token) {
    if(closed || token!==listening) return
    if(study) {
      if(await review.snapshot(false,true,true)) return cancelListen()
    } else {
      const room=await apply(db,{action:'watch',player,code,createdAt,last})
      if(room) {
        last=room.revision
        cancelListen()
        return send({type:'room',room})
      }
    }
    if(closed || token!==listening) return
    if(!token.remaining || Date.now()+token.interval>token.until) {
      cancelListen()
      return send(study?'u':{type:'unchanged'})
    }
    token.remaining--
    tick=setTimeout(()=>{
      if(closed || token!==listening) return
      // Re-enter the same queue as writes. Never hold the queue while waiting.
      sequence=sequence.then(()=>check(token)).catch(fail)
    },token.interval)
  }
  function close(status=1000) {
    if(closed) return
    closed=true
    cancelListen()
    clearTimeout(deadline)
    if(seat) {
      const n=active.get(seat)-1
      if(n) active.set(seat,n)
      else active.delete(seat)
    }
    try {socket.close(status)} catch {}
  }
  let deadline=setTimeout(()=>close(1008),7000)
  async function receive(text) {
    if(closed) return
    const msg=JSON.parse(text)
    const now=Date.now()
    if(now-recent>=60000) {recent=now;frames=0}
    if(++frames>120) return close(1008)
    cancelListen()
    if(!player) {
      const info=study?reviewHello(msg):null
      if(!study && (msg?.protocol!==2 || Object.keys(msg).length!==4 ||
          !Number.isSafeInteger(msg.revision) || msg.revision<0)) return close(1008)
      player=await identify(msg.player)
      code=normalizeCode(msg.code)
      limit('open/'+player,20,now)
      const room=await apply(db,{action:'read',player,code})
      if(closed) return
      const key=player+'/'+code,count=active.get(key)??0
      if(count>=4) return close(1008)
      seat=key
      active.set(key,count+1)
      createdAt=room.createdAt
      last=room.revision
      timed=!!room.clock
      if(study) {
        review=sitesReview(db,room,{...info,player},send)
        await review.snapshot(true)
      } else send({type:'room',room})
    } else if(msg==='listen' || !study && msg==='offers') {
      if(study) limit('review/'+player,120,now)
      const offers=msg==='offers'
      // A timed opponent waits: check for the move within the delivery grace.
      listening=offers?{interval:16500,remaining:1}:timed?{interval:2000,remaining:3}:{interval:4500,remaining:4}
      // Short answers with a clock: silence then means a dead channel.
      listening.until=now+(timed&&!offers?8000:22500)
      await check(listening)
    } else if(study) {
      limit('review/'+player,120,now)
      if(msg==='w') await review.snapshot(false,true)
      else if(msg?.type==='watch' && Object.keys(msg).length===1) await review.snapshot(false)
      else await review.edit(msg)
    } else if(msg?.type==='watch' && Object.keys(msg).length===1) {
      const room=await apply(db,{action:'watch',player,code,createdAt,last})
      if(room) {
        last=room.revision
        send({type:'room',room})
      } else send({type:'unchanged'})
    } else {
      const {id,action,body}=msg
      if(msg.type!=='action'||!commands.has(action)||!Number.isSafeInteger(id)||id<1) return close(1008)
      try {
        validate(action,body)
        const room=await apply(db,{action,player,code,createdAt,body})
        last=room.revision
        send({type:'result',id,room})
      } catch(error) {
        // The commit may already have completed. A missing result forces a
        // new snapshot, never a blind second submission.
        if(!(error instanceof RequestError)) return close(1011)
        send({type:'result',id,error:error.message})
      }
    }
    if(!closed) {
      clearTimeout(deadline)
      deadline=setTimeout(()=>close(1000),75000)
    }
  }
  socket.accept()
  socket.addEventListener('close',()=>close())
  socket.addEventListener('error',()=>close(1011))
  socket.addEventListener('message',({data})=>{
    if(typeof data!=='string'||data.length>512||++queued>3) return close(1008)
    sequence=sequence.then(()=>receive(data)).catch(fail).finally(()=>queued--)
  })
  return new Response(null,{status:101,webSocket:client})
}

async function api(req,url,db) {
  const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site')
  const upgrade=req.headers.get('upgrade')?.toLowerCase()==='websocket'
  if((origin!==null && origin!==url.origin) || (upgrade && !origin) ||
      (site && site!=='same-origin') || url.search) deny()
  const now=Date.now()
  const address=req.headers.get('cf-connecting-ip')
  const peer=await digest(Math.floor(now/60000)+'/'+network(address))
  const spectator=/^\/api\/spectators(?:\/([A-HJ-NP-Z2-9]{6}))?$/.exec(url.pathname)
  if(spectator && !upgrade) {
    limit('spectator-peer/'+peer,600,now)
    if(req.method==='POST' && spectator[1]) {
      const code=normalizeCode(spectator[1])
      const player=await identify(req.headers.get('x-player'))
      const body=await bodyOf(req)
      if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length) invalid()
      limit('spectator-link/'+player,12,now)
      const bytes=crypto.getRandomValues(new Uint8Array(24))
      const token=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
      await spectatorLink(db,player,code,await digest('chess-spectator-v1/'+token),now)
      return json({token})
    }
    if(req.method==='GET' && !spectator[1]) {
      const token=req.headers.get('x-spectator')
      if(typeof token!=='string'||!/^[a-f0-9]{48}$/.test(token)) deny()
      limit('spectator-read/'+peer,120,now)
      return json(await spectatorRead(db,await digest('chess-spectator-v1/'+token),now))
    }
    invalid()
  }
  limit('peer/'+peer,600,now)
  if(upgrade) {
    if(!['/api/rooms/events','/api/rooms/review'].includes(url.pathname)||req.method!=='GET'||req.headers.has('sec-websocket-protocol')||
       req.headers.has('x-player')) deny()
    limit('ws/'+peer,150,now)
    return subscribe(db,url.pathname==='/api/rooms/review')
  }
  const route=/^\/api\/rooms(?:\/([A-HJ-NP-Z2-9]{6})(?:\/(join|move|claim|cancel|resign|ack|offer|accept|decline|archive))?)?$/.exec(url.pathname)
  if(!route) throw new RequestError(404,'not_found')
  const player=await identify(req.headers.get('x-player'))
  const code=route[1]
  let action,body
  if(req.method==='GET' && !route[2]) action=code?'read':'list'
  else if(req.method==='POST' && (!code||route[2])) {
    action=route[2]??'create'
    body=await bodyOf(req)
    validate(action,body)
  } else invalid()
  limit('seat/'+player,100,now)
  if(action==='create' || action==='join') {
    limit('entry/'+player,36,now)
    try {await admission(db,peer,now)}
    catch(error) {throw error.status===429?rateLimit(now):error}
  }
  const allowance=action==='create'?await invitationBuckets(address,player,now):undefined
  const clocks=req.headers.get('x-chess-clock')==='1'
  return json(await apply(db,{player,code,action,body,allowance,clocks},now))
}

export default {
  async fetch(req,env) {
    try {
      const url=new URL(req.url)
      if(!url.pathname.startsWith('/api/')) {
        const res=await env.ASSETS?.fetch(req)
        if(!res) return new Response(null,{status:404})
        if(res.status!==200 || !/^\/(?:module-[A-Z0-9]{8}\.js|asset-[0-9a-f]{20}\.(?:css|json|woff2|svg))$/.test(url.pathname))
          return res
        const cached=new Response(res.body,res)
        cached.headers.set('Cache-Control','private, max-age=31536000, immutable')
        return cached
      }
      if(!env.DB) throw new RequestError(503,'server')
      return await api(req,url,env.DB)
    } catch(error) {
      const problem=failure(error)
      return json({error:problem.message},problem.status,
        problem.retryAfter?{'Retry-After':String(problem.retryAfter)}:undefined)
    }
  }
}
