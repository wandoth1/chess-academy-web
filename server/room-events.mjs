import {watch} from 'node:fs'
import {WebSocket,WebSocketServer} from 'ws'
import {expiry,normalizeCode,RequestError} from './room-rules.mjs'
import {reviewHub,reviewHello,checkReview,rejectReview,createReviewBoard} from './review-protocol.mjs'

const actions=new Set(['move','claim','resign','offer','accept','decline','archive'])
const live=room=>room.state==='waiting'||room.state==='active'

// Each socket is bound to one authorized seat. Version 1 receives read-only
// snapshots. Version 2 also supports confirmed actions and ephemeral presence.
export function roomEvents(server,{rooms,directory,localHost,playerDigest,limit}) {
  const seats=new Map()
  const channel=new WebSocketServer({
    server,perMessageDeflate:false,maxPayload:512,maxFragments:16,
    maxBufferedChunks:64,closeTimeout:1000,
    verifyClient({req},accept) {
      try {
        const host=localHost(req)
        const site=req.headers['sec-fetch-site']
        if(!['/api/rooms/events','/api/rooms/review'].includes(req.url) || req.headers.origin!=='http://'+host ||
           (site!==undefined && site!=='same-origin') ||
           req.headers['sec-websocket-version']!=='13' ||
           req.headersDistinct['sec-websocket-protocol'] || req.headersDistinct['x-player'])
          throw new RequestError(403,'forbidden')
        limit(null,'upgrade')
        if(channel.clients.size>=64) throw new RequestError(429,'rate_limit')
      } catch(error) {
        return accept(false,error.status===429?429:403)
      }
      accept(true)
    }
  })

  function send(ws,frame) {
    if(ws.readyState!==WebSocket.OPEN) return
    if(ws.bufferedAmount>256*1024) return ws.terminate()
    ws.send(JSON.stringify(frame))
  }
  function opponent(seat) {
    for(const [other,peer] of seats) {
      if(other.readyState===WebSocket.OPEN && peer.code===seat.code &&
          peer.createdAt===seat.createdAt && peer.color!==seat.color) return true
    }
    return false
  }
  function presence(code) {
    for(const [ws,seat] of seats) {
      if(!seat.v2 || seat.code!==code || ws.readyState!==WebSocket.OPEN) continue
      const online=opponent(seat)
      if(online===seat.online) continue
      seat.online=online
      send(ws,{type:'presence',online})
    }
  }
  function snapshot(ws,seat,room,id) {
    if(room.color!==seat.color || room.createdAt!==seat.createdAt || room.revision<seat.last)
      return ws.close(1008)
    if(room.revision===seat.last && id===undefined) return
    seat.last=room.revision
    seat.expires=expiry(room)
    if(!seat.v2) send(ws,room)
    else if(id!==undefined) send(ws,{type:'result',id,room})
    else {
      seat.online=opponent(seat)
      send(ws,{type:'room',room,online:seat.online})
    }
    if(!live(room)) ws.close(1000)
  }
  function refresh(ws,seat) {
    if(ws.readyState!==WebSocket.OPEN) return
    try {
      // Re-read the committed view for the recipient. The writer's HTTP
      // response carries the writer's color, never the other seat's color.
      snapshot(ws,seat,rooms.request(seat.player,'read',seat.code))
    } catch(error) {
      ws.close(error.message==='busy'?1013:error instanceof RequestError?1008:1011)
    }
  }
  function notify({code,revision}) {
    // Delivering a timed position can itself advance the revision, which
    // the sockets served earlier in this loop have not seen yet.
    for(let target=revision,again=true;again;) {
      again=false
      for(const [ws,seat] of seats)
        if(code===seat.code && target>seat.last) {
          refresh(ws,seat)
          if(seat.last>target) {target=seat.last;again=true}
        }
    }
  }
  function act(ws,seat,frame) {
    if(!seat.v2 || frame?.type!=='action' || Object.keys(frame).length!==4 ||
       !actions.has(frame.action) || !Number.isSafeInteger(frame.id) || frame.id<1)
      return ws.close(1008)
    const {id,action,body}=frame
    if(Date.now()>=seat.expires) return ws.close(1008)
    server.emit('room-action')
    let room
    try {
      limit(seat.player,action)
      if(id<=seat.lastId) throw new RequestError(409,'stale')
      seat.lastId=id
      // Reuse HTTP's validation, durable revision check and transaction.
      // The action frame cannot change the room, side or player credential.
      room=rooms.request(seat.player,action,seat.code,body)
    } catch(error) {
      if(!(error instanceof RequestError)) return ws.close(1011)
      send(ws,{type:'result',id,error:error.message})
      if(error.status===429) ws.close(1008)
      return
    }
    snapshot(ws,seat,room,id)
    notify(room)
  }
  const reviews=new Map()
  const hub=reviewHub({send,save:(ws,seat)=>reviews.set(ws,seat),
    peers:()=>[...reviews].filter(([ws])=>ws.readyState===WebSocket.OPEN)})
  function study(ws,frame) {
    try {
      const current=reviews.get(ws)
      if(!current) {
        const seat=reviewHello(frame)
        const player=playerDigest(frame.player)
        limit(player,'subscribe')
        const room=rooms.request(player,'read',seat.code)
        hub.open(ws,{...seat,player,alive:true,expires:expiry(room)},room)
      } else {
        limit(current.player,'review')
        const room=rooms.request(current.player,'read',current.code)
        checkReview(room,current)
        current.board??=createReviewBoard(room)
        hub.edit(ws,current,frame,current.board)
      }
    } catch(error) {
      send(ws,rejectReview(error))
      ws.close(1008)
    }
  }
  channel.on('connection',(ws,req)=>{
    const timer=setTimeout(()=>ws.close(1008),5000)
    timer.unref()
    ws.on('error',()=>ws.close())
    ws.once('close',()=>{
      clearTimeout(timer)
      const review=reviews.get(ws)
      if(review) {
        reviews.delete(ws)
        hub.presence(review)
      }
      const seat=seats.get(ws)
      seats.delete(ws)
      if(seat) presence(seat.code)
    })
    ws.on('message',(data,binary)=>{
      if(ws.readyState!==WebSocket.OPEN) return
      if(binary) return ws.close(1008)
      try {
        const hello=JSON.parse(data.toString('utf8'))
        if(req.url==='/api/rooms/review') {
          clearTimeout(timer)
          return study(ws,hello)
        }
        if(seats.has(ws)) return act(ws,seats.get(ws),hello)
        const v2=hello?.protocol===2
        if(!hello || typeof hello.code!=='string' || Object.keys(hello).length!==(v2?4:3) ||
           !Number.isSafeInteger(hello.revision) || hello.revision<0) return ws.close(1008)
        const code=normalizeCode(hello.code)
        const player=playerDigest(hello.player)
        limit(player,'subscribe')
        let count=0
        for(const seat of seats.values()) if(seat.player===player) count++
        if(count>=8) return ws.close(1008)
        clearTimeout(timer)
        // Never trust the claimed revision or suppress the initial snapshot.
        const room=rooms.request(player,'read',code)
        const seat={player,code,v2,last:-1,lastId:0,alive:true,color:room.color,createdAt:room.createdAt}
        seats.set(ws,seat)
        snapshot(ws,seat,room)
        presence(code)
      } catch(error) {ws.close(error.message==='busy'?1013:1008)}
    })
    ws.on('pong',()=>{
      const seat=seats.get(ws)??reviews.get(ws)
      if(seat) seat.alive=true
    })
  })

  // SQLite access only follows file changes, never a heartbeat. Coalesce
  // WAL writes; the common single-server case has no external commits.
  let watcher,refreshTimer,version
  function checkStore() {
    refreshTimer=null
    if(!seats.size) return
    try {
      const current=rooms.externalVersion?.()
      if(current!==undefined && current===version) return
      version=current
    } catch {return}
    for(const [ws,seat] of seats) refresh(ws,seat)
  }
  if(directory) try {
    version=rooms.externalVersion?.()
    watcher=watch(directory,{persistent:false},(_event,file)=>{
      if(!seats.size || refreshTimer || file && !['rooms.sqlite','rooms.sqlite-wal'].includes(file)) return
      refreshTimer=setTimeout(checkStore,100)
      refreshTimer.unref()
    })
    watcher.on('error',()=>watcher.close())
  } catch {} // No filesystem notifications: local commits still notify directly.

  // Browsers answer these control frames without a JavaScript timer or GET.
  const heartbeat=setInterval(()=>{
    for(const [ws,seat] of [...seats,...reviews]) {
      if(ws.readyState!==WebSocket.OPEN) continue
      if(!seat.alive) {
        ws.terminate()
        continue
      }
      if(Date.now()>=seat.expires) {
        ws.close(1008)
        continue
      }
      seat.alive=false
      ws.ping()
    }
  },25_000)
  heartbeat.unref()

  // http.Server.close() alone doesn't retire upgraded connections. Release
  // them before waiting for HTTP to drain and finally closing SQLite.
  const close=server.close.bind(server)
  server.close=callback=>{
    clearInterval(heartbeat)
    watcher?.close()
    clearTimeout(refreshTimer)
    channel.close()
    for(const ws of channel.clients) ws.close(1001)
    return close(callback)
  }
  return notify
}
