// Local Workers entry point. The simulator alone supplies the bindings.
// There is no account, deployment target or automatic paid fallback.
import {DurableObject} from 'cloudflare:workers'
import {alphabet,checkpoint,colorOf,day,expiry,normalizeCode,play,RequestError,validate,view} from './room-rules.mjs'
import {createBoard} from '../dist/game.js'
import {reviewHub,reviewHello,checkReview,rejectReview,createReviewBoard} from './review-protocol.mjs'

const encoder=new TextEncoder()
const deny=()=>{throw new RequestError(403,'forbidden')}
const missing=()=>{throw new RequestError(404,'not_found')}
const invalid=()=>{throw new RequestError(400,'invalid')}
const ok=(data,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'
}})
function failure(error) {
  return error instanceof RequestError?ok({error:error.message},error.status):ok({error:'server'},503)
}
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  byte=>byte.toString(16).padStart(2,'0')).join('')
const route=code=>digest(encoder.encode(code))
function identify(secret) {
  if(typeof secret!=='string'||!/^[0-9a-f]{64}$/.test(secret)) deny()
  return digest(Uint8Array.from(secret.match(/../g),part=>parseInt(part,16)))
}
export const randomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>alphabet[n&31]).join('')
const stub=(binding,name)=>binding.get(binding.idFromName(name))
const call=(to,data)=>to.fetch('https://internal/',{method:'POST',body:JSON.stringify(data)})
const game=async(env,code,data)=>call(stub(env.GAMES,await route(code)),{...data,code})

async function readBody(req) {
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')) ||
     req.headers.has('content-encoding') || !req.body) invalid()
  if(Number(req.headers.get('content-length'))>1024) invalid()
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

async function rooms(req,url,env) {
  const origin=req.headers.get('origin')
  const site=req.headers.get('sec-fetch-site')
  const upgrade=req.headers.get('upgrade')?.toLowerCase()==='websocket'
  if((origin!==null && origin!==url.origin) || (upgrade && !origin) ||
      (site && site!=='same-origin') || url.search) deny()
  const peer=req.headers.get('cf-connecting-ip')??'local'
  const limit=async(binding,key)=>{
    if(!(await binding.limit({key})).success) throw new RequestError(429,'rate_limit')
  }
  await limit(env.PEER,peer)
  if(upgrade) {
    const match=/^\/api\/rooms\/(events|review)\/([a-f0-9]{64})$/.exec(url.pathname)
    if(!match || req.method!=='GET'||req.headers.has('sec-websocket-protocol')||req.headers.has('x-player')) deny()
    await limit(env.CLASSROOM,'ws:'+peer)
    return stub(env.GAMES,match[2]).fetch('https://internal/',{headers:{Upgrade:'websocket','X-Channel':match[1]}})
  }
  const match=/^\/api\/rooms(?:\/([A-HJ-NP-Z2-9]{6})(?:\/(join|move|claim|cancel|resign|ack|offer|accept|decline|archive))?)?$/.exec(url.pathname)
  if(!match) missing()
  const player=await identify(req.headers.get('x-player'))
  const code=match[1]
  let action,body
  if(req.method==='GET' && !match[2]) action=code?'read':'list'
  else if(req.method==='POST' && (!code||match[2])) {
    action=match[2]??'create'
    body=await readBody(req)
    validate(action,body)
    // Clocks are implemented for the Sites and local Node servers only.
    if(action==='create' && body.clock!==undefined) throw new RequestError(400,'invalid')
  } else invalid()
  if(action==='create'||action==='join'||action==='list') {
    await limit(env.CLASSROOM,action+':'+peer)
    await limit(env.ENTRY,action+':'+player)
    return call(stub(env.PLAYERS,player),{player,action,code,body})
  }
  return game(env,code,{player,action,body})
}

export default {
  async fetch(req,env) {
    try {
      const url=new URL(req.url)
      // Loopback only in this candidate. No implicit public host or origin.
      if(env.LOCAL_ONLY!=='1' || !['127.0.0.1','localhost'].includes(url.hostname)) deny()
      if(url.pathname.startsWith('/api/')) return await rooms(req,url,env)
      return await env.ASSETS.fetch(req)
    } catch(error) {return failure(error)}
  }
}

// A per-player index holds only the references needed for another device to
// find its games. It is not rewritten on moves or consulted by a live socket.
export class PlayerIndex extends DurableObject {
  async fetch(request) {
    const data=await request.json()
    // Share an overlapping read, never a cached response. Each caller gets a
    // fresh response body. A write invalidates any pending index cleanup.
    if(data.action==='list') {
      if(!this.listing?.open) this.listing={player:data.player,open:true}
      const job=this.listing
      if(job.player!==data.player) return failure(new RequestError(403,'forbidden'))
      try {
        job.promise??=this.list(data.player,job)
        return ok(await job.promise)
      } catch(error) {return failure(error)}
      finally {if(this.listing===job) this.listing=null}
    }
    return this.ctx.blockConcurrencyWhile(async()=>{
      try {return await this.run(data)}
      catch(error) {return failure(error)}
    })
  }
  async collect(player,codes,job) {
    const rows=await Promise.all(codes.map(async code=>{
      const response=await game(this.env,code,{player,action:'listed'})
      // Once even one room has replied, a new caller must re-read it.
      // A slow second room must not hide a move in the first one.
      if(job) job.open=false
      if(response.status===404) return null
      if(!response.ok) throw new RequestError(503,'busy')
      return response.json()
    }))
    return rows.filter(Boolean).sort((a,b)=>b.updatedAt-a.updatedAt || a.code.localeCompare(b.code))
  }
  async list(player,job) {
    const saved=this.ctx.storage.kv.get('index')?.codes??[]
    const all=await this.collect(player,saved,job)
    if(all.length!==saved.length) await this.ctx.blockConcurrencyWhile(async()=>{
      if(this.listing===job) await this.saveRows(player,all)
    })
    return {rooms:all.filter(r=>r.state!=='finished'),pending:all.filter(r=>r.state==='finished')}
  }
  saveRows(player,rows) {
    return this.save(player,rows.map(r=>r.code),rows.filter(r=>r.state==='waiting').map(r=>r.code))
  }
  async save(player,codes,waiting) {
    const storage=this.ctx.storage
    if(!codes.length) {
      await storage.deleteAlarm()
      await storage.deleteAll()
      return
    }
    if(await storage.getAlarm()===null) await storage.setAlarm(Date.now()+91*day)
    storage.kv.put('index',{player,codes,waiting})
  }
  async run(data) {
    this.listing=null
    const {action,player}=data
    if(action==='join') {
      // Invalid, full and closed invitations must never cause a write.
      // The room checks again after reservation to resolve competing joins.
      const probe=await game(this.env,data.code,{player,action:'probe'})
      if(!probe.ok) return probe
      const occupied=await probe.json()
      if(occupied) return ok(occupied)
    }
    const saved=this.ctx.storage.kv.get('index')
    // References are conservative upper bounds. An invitation can only
    // leave the waiting state. Treat old indexes as all potentially waiting.
    // A successful probe also rules out a prior reservation for this player.
    let codes=(saved?.codes??[]).filter(code=>code!==data.code)
    let waiting=(saved?.waiting??codes).filter(code=>code!==data.code)
    if(codes.length>=20) {
      const all=await this.collect(player,codes)
      if(all.length>=32 || all.filter(r=>r.state!=='finished').length>=20)
        throw new RequestError(409,'room_limit')
      codes=all.map(r=>r.code)
      waiting=all.filter(r=>r.state==='waiting').map(r=>r.code)
    } else if(action==='create' && waiting.length>=5) {
      const checked=await this.collect(player,waiting)
      codes=codes.filter(code=>!waiting.includes(code)).concat(checked.map(r=>r.code))
      waiting=checked.filter(r=>r.state==='waiting').map(r=>r.code)
    }
    if(action==='create' && waiting.length>=5) throw new RequestError(409,'room_limit')
    for(let i=0;i<4;i++) {
      const code=action==='create'?randomCode():data.code
      if(codes.includes(code)) continue
      // Reserve before allocating a seat. If the remote commit succeeds but
      // its reply is lost, the next listing still discovers the game.
      await this.save(player,[...codes,code],action==='create'?[...waiting,code]:waiting)
      const response=await game(this.env,code,data)
      if(response.ok || response.status>=500) return response
      await this.save(player,codes,waiting)
      if(action!=='create' || response.status!==409) return response
    }
    throw new RequestError(503,'busy')
  }
  async alarm() {
    return this.ctx.blockConcurrencyWhile(async()=>{
      this.listing=null
      const index=this.ctx.storage.kv.get('index')
      if(!index) return
      const all=await this.collect(index.player,index.codes)
      await this.saveRows(index.player,all)
    })
  }
}

const done=room=>room.state==='finished'||room.state==='cancelled'
const greetingMs=6000
const wsActions=new Set(['move','resign','claim','offer','accept','decline','archive'])
const send=(socket,message)=>socket.send(JSON.stringify(message))

// One authoritative writer per invitation. SQLite-backed synchronous storage
// keeps history, clocks and the derived position in a single committed record.
export class ChessRoom extends DurableObject {
  current() {
    const room=this.ctx.storage.kv.get('game')
    if(!room || expiry(room)<=Date.now()) missing()
    return room
  }
  async schedule(deadline) {
    const storage=this.ctx.storage
    // Keep an earlier alarm. Its handler checks the real deadline. A move
    // must not write an alarm and a second database row every turn.
    const scheduled=await storage.getAlarm()
    if(scheduled===null || scheduled>deadline) await storage.setAlarm(deadline)
  }
  async store(room) {
    await this.schedule(expiry(room))
    this.ctx.storage.kv.put('game',room)
  }
  async fetch(req) {
    try {
      const upgrade=req.headers.get('upgrade')==='websocket'
      const input=upgrade?null:await req.json()
      return await this.ctx.blockConcurrencyWhile(async()=>{
        try {return upgrade?await this.connect(req.headers.get('x-channel')==='review'):ok(await this.apply(input))}
        catch(error) {return failure(error)}
      })
    } catch(error) {return failure(error)}
  }
  async apply({player,action,body,code},source,existing) {
    const now=Date.now()
    if(action==='create') {
      if(this.ctx.storage.kv.get('game')) throw new RequestError(409,'exists')
      const white=body.color==='random'?(crypto.getRandomValues(new Uint8Array(1))[0]&1)===0:body.color==='w'
      const room={code,state:'waiting',white:white?player:null,black:white?null:player,
        createdAt:now,updatedAt:now,revision:1,moves:[],result:'*',reason:null,position:checkpoint(createBoard())}
      await this.store(room)
      return view(room,player)
    }
    const room=existing??this.current()
    if(room.code!==code) missing()
    const color=colorOf(room,player)
    if(action==='join'||action==='probe') {
      if(color) return view(room,player)
      if(room.state!=='waiting') throw new RequestError(409,done(room)?room.state:'full')
      if(action==='probe') return null
      room[room.white?'black':'white']=player
      room.state='active'
    } else {
      if(!color) missing()
      const ack=color==='w'?'whiteAckAt':'blackAckAt'
      if(action==='listed') return room.state==='cancelled'||room[ack]!=null?null:view(room,player)
      if(action==='read') return view(room,player)
      if(action==='ack') {
        if(room.revision!==body.revision) throw new RequestError(409,'stale')
        if(room.state!=='finished') throw new RequestError(409,'state')
        if(room[ack]==null) {
          room[ack]=Math.max(now,room.updatedAt)
          await this.store(room)
        }
        return view(room,player)
      }
      room.position=play(room,player,action,body,room.position,now)
    }
    if(action!=='offer' && action!=='decline') room.updatedAt=Math.max(now,room.updatedAt+1)
    room.revision++
    await this.store(room)
    this.broadcast(room,source)
    return view(room,player)
  }
  async alarm() {
    return this.ctx.blockConcurrencyWhile(async()=>{
      const room=this.ctx.storage.kv.get('game')
      const now=Date.now()
      if(room && expiry(room)>now)
        return this.ctx.storage.setAlarm(Math.min(expiry(room),this.pending(now).next))
      for(const ws of this.ctx.getWebSockets()) ws.close(1000,'expired')
      await this.ctx.storage.deleteAll()
    })
  }

  // Hibernatable sockets carry only a seat digest and a bounded message
  // counter. No setInterval, keep-alive reads or presence rows.
  pending(now) {
    let count=0,next=Infinity
    for(const ws of this.ctx.getWebSockets()) {
      if(ws.readyState!==1) continue
      const seat=ws.deserializeAttachment()
      if(seat.player) continue
      const deadline=seat.since+greetingMs
      if(now>=deadline) ws.close(1008)
      else {count++;next=Math.min(next,deadline)}
    }
    return {count,next}
  }
  async connect(review=false) {
    this.current()
    const now=Date.now()
    const {count,next}=this.pending(now)
    if(count>=8) throw new RequestError(429,'rate_limit')
    // A JS timer is lost on eviction. Borrow the room expiry alarm once
    // per burst, so silent clients time out even across hibernation. An
    // authenticated socket needs no further wakeups, writes or pings.
    await this.schedule(Math.min(next,now+greetingMs))
    const [client,server]=Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({since:now,review})
    return new Response(null,{status:101,webSocket:client})
  }
  peers(except,review=false) {
    return this.ctx.getWebSockets().filter(ws=>ws!==except && ws.readyState===1)
      .map(ws=>[ws,ws.deserializeAttachment()]).filter(([,seat])=>seat.player && !!seat.review===review)
  }
  broadcast(room,source) {
    for(const [ws,seat] of this.peers(source)) {
      try {
        if(seat.createdAt!==room.createdAt || !colorOf(room,seat.player)) {ws.close(1008);continue}
        send(ws,{type:'room',room:view(room,seat.player)})
        if(done(room)) ws.close(1000)
      } catch {ws.close(1011)}
    }
  }
  presence() {
    const peers=this.peers()
    for(const [ws,seat] of peers) {
      const online=peers.some(([,s])=>s.player!==seat.player)
      if(seat.online===online) continue
      try {
        send(ws,{type:'presence',online})
        ws.serializeAttachment({...seat,online})
      } catch {ws.close(1011)}
    }
  }
  // Use only hibernation attachments for diagrams. No database update,
  // scheduled job or polling loop is needed when nobody is interacting.
  reviewHub() {
    return reviewHub({peers:()=>this.peers(null,true),save:(ws,s)=>ws.serializeAttachment(s),
      send:(ws,packet)=>{try {send(ws,packet)} catch {ws.close(1011)}}})
  }
  async reviewMessage(ws,seat,msg) {
    try {
      const now=Date.now()
      if(!seat.player) {
        if(now-seat.since>=greetingMs) deny()
        const info=reviewHello(msg)
        const player=await identify(msg.player)
        const room=view(this.current(),player)
        this.reviewHub().open(ws,{review:true,player,...info,count:0,window:now},room)
        return
      }
      if(now-seat.window>=60000) {seat.window=now;seat.count=0}
      if(++seat.count>120) throw new RequestError(429,'rate_limit')
      ws.serializeAttachment(seat)
      const room=view(this.current(),seat.player)
      checkReview(room,seat)
      if(this.verifier?.game.room.createdAt!==room.createdAt)
        this.verifier=createReviewBoard(room)
      this.reviewHub().edit(ws,seat,msg,this.verifier)
    } catch(error) {
      send(ws,rejectReview(error))
      ws.close(1008)
    }
  }
  async webSocketMessage(ws,text) {
    if(typeof text!=='string'||text.length>512) return ws.close(1008)
    let msg
    try {msg=JSON.parse(text)} catch {return ws.close(1008)}
    await this.ctx.blockConcurrencyWhile(async()=>{
      const seat=ws.deserializeAttachment()
      try {
        if(seat.review) return await this.reviewMessage(ws,seat,msg)
        if(!seat.player) {
          if(Date.now()-seat.since>=greetingMs || msg?.protocol!==2 || Object.keys(msg).length!==4 ||
            !Number.isSafeInteger(msg.revision) || msg.revision<0) deny()
          const player=await identify(msg.player)
          const room=this.current()
          if(normalizeCode(msg.code)!==room.code || !colorOf(room,player)) deny()
          const peers=this.peers(ws)
          if(peers.filter(([,s])=>s.player===player).length>=4) deny()
          const online=peers.some(([,s])=>s.player!==player)
          ws.serializeAttachment({player,online,createdAt:room.createdAt,seq:0,count:0,window:Date.now()})
          send(ws,{type:'room',room:view(room,player),online})
          if(done(room)) return ws.close(1000)
          this.presence()
          return
        }
        if(!wsActions.has(msg?.action) || msg.type!=='action' ||
          !Number.isSafeInteger(msg.id) || msg.id<=seat.seq) deny()
        if(Date.now()-seat.window>=60000) {seat.window=Date.now();seat.count=0}
        if(++seat.count>120) return ws.close(1008)
        seat.seq=msg.id
        ws.serializeAttachment(seat)
        validate(msg.action,msg.body)
        const current=this.current()
        if(current.createdAt!==seat.createdAt) deny()
        const room=await this.apply({player:seat.player,action:msg.action,body:msg.body,code:current.code},ws,current)
        send(ws,{type:'result',id:msg.id,room})
        if(done(room)) ws.close(1000)
      } catch(error) {
        if(seat.player && error instanceof RequestError && error.status!==403 && error.status!==404) {
          send(ws,{type:'result',id:msg.id,error:error.message})
        } else ws.close(error instanceof RequestError?1008:1011)
      }
    })
  }
  webSocketClose(ws,code) {
    if(ws.readyState!==3) ws.close(code===1000?1000:1001)
    const seat=ws.deserializeAttachment()
    if(seat?.review) return this.reviewHub().presence(seat)
    this.presence()
  }
  webSocketError(ws) {
    ws.close(1011)
    const seat=ws.deserializeAttachment()
    if(seat?.review) return this.reviewHub().presence(seat)
    this.presence()
  }
}
