import {createServer as httpServer} from 'node:http'
import {createHash} from 'node:crypto'
import {readFile,realpath} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {normalizeCode,openRooms,RequestError} from './server/rooms.mjs'
import {roomEvents} from './server/room-events.mjs'

const dist=await realpath(fileURLToPath(new URL('./dist/',import.meta.url)))
const store=fileURLToPath(new URL('./outputs/rooms/',import.meta.url))
const mime={
  '.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2',
  '.wasm':'application/wasm','.txt':'text/plain; charset=utf-8',
  '.webmanifest':'application/manifest+json','.png':'image/png'
}

function localHost(req) {
  const {remoteAddress,localPort}=req.socket
  const host=req.headers.host?.toLowerCase()
  const port=localPort===80?'':':'+localPort
  if(!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(remoteAddress) ||
     req.headersDistinct.host?.length!==1 ||
     !['localhost'+port,'127.0.0.1'+port].includes(host))
    throw new RequestError(403,'forbidden')
  return host
}

function identify(req,host) {
  const origin=req.headers.origin,site=req.headers['sec-fetch-site']
  if((origin!==undefined && origin!=='http://'+host) ||
     (site!==undefined && site!=='same-origin')) throw new RequestError(403,'forbidden')
  return playerDigest(req.headers['x-player'])
}

function playerDigest(secret) {
  if(typeof secret!=='string' || !/^[a-f0-9]{64}$/i.test(secret)) throw new RequestError(403,'forbidden')
  return createHash('sha256').update(Buffer.from(secret,'hex')).digest('hex')
}

// Bound both a single browser and the total work if local identities rotate.
// The counters and their digests live for at most one minute of activity.
export function limitRequests(now=()=>performance.now()) {
  const counts=new Map()
  let reset=now()+60_000
  return (player,action)=>{
    const time=now()
    if(time>=reset) {
      reset=time+60_000
      counts.clear()
    }
    // Test all applicable budgets before charging any of them. A rejected
    // retry must not consume another player's allowance or grow this map.
    // Before the first WS message there is no player, so handshakes have
    // their own ceiling and cannot drain the quota for actual HTTP moves.
    const budgets=action==='upgrade' ? [['upgrade',240]] : [[player,600],['total',3000]]
    if(action==='subscribe') budgets.push([player+action,60])
    if(action==='review') budgets.push([player+action,120])
    if(['move','resign','claim','offer','accept','decline','archive'].includes(action))
      budgets.push([player+'actions',120])
    if(action==='create') budgets.push([player+action,12],['create',100])
    if(action==='join') budgets.push([player+action,40],['join',240])
    if(budgets.some(([key,max])=>(counts.get(key)??0)>=max))
      throw new RequestError(429,'rate_limit')
    for(const [key] of budgets) counts.set(key,(counts.get(key)??0)+1)
  }
}

async function jsonBody(req) {
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']??'') ||
      req.headers['content-encoding']) throw new RequestError(415,'invalid')
  const limit=1024
  if(Number(req.headers['content-length'])>limit) throw new RequestError(413,'invalid')
  const chunks=[]
  let bytes=0
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    bytes+=chunk.length
    if(bytes>limit) throw new RequestError(413,'invalid')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
  } catch {throw new RequestError(400,'invalid')}
}

function send(res,status,value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(value))
}

async function api(req,res,pathName,host,rooms,limit,notify) {
  const player=identify(req,host)
  const match=/^\/api\/rooms(?:\/([^/]+)(?:\/(join|move|claim|cancel|resign|offer|accept|decline|archive|ack))?)?$/.exec(pathName)
  if(!match) throw new RequestError(404,'not_found')
  const code=match[1]?normalizeCode(match[1]):null
  let action
  if(req.method==='GET' && !match[2]) {
    if(req.headers['transfer-encoding'] || Number(req.headers['content-length'])>0)
      throw new RequestError(400,'invalid')
    action=code?'read':'list'
  } else if(req.method==='POST' && (!code||match[2])) {
    action=match[2]??'create'
  } else throw new RequestError(405,'invalid')
  limit(player,action)
  const body=req.method==='POST'?await jsonBody(req):undefined
  const reply=rooms.request(player,action,code,body,{clocks:req.headers['x-chess-clock']==='1'})
  // A timed read can close the game or start a clock the other tab must see.
  if(code && action!=='ack' && (req.method==='POST' || reply.clock)) notify(reply)
  send(res,200,reply)
}

async function serve(req,res,pathname) {
  if(!['GET','HEAD'].includes(req.method)) throw new RequestError(405,'invalid')
  if(pathname==='/') pathname='/index.html'
  if(pathname==='/credits') pathname='/credits.html'
  const ext=path.extname(pathname)
  if(!Object.hasOwn(mime,ext) || pathname.split('/').some(part=>part.startsWith('.')))
    throw new RequestError(404,'not_found')
  let bytes
  try {
    const file=await realpath(path.join(dist,pathname))
    const relative=path.relative(dist,file)
    if(!relative || relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative))
      throw Error()
    bytes=await readFile(file)
  } catch {throw new RequestError(404,'not_found')}
  if(pathname==='/index.html') bytes=bytes.toString('utf8').replace('<head>',
    '<head>\n  <meta name="chess-rooms" content="local">')
  // Revalidate the exact representation, including the local HTML marker.
  const etag='"'+createHash('sha256').update(bytes).digest('base64url')+'"'
  res.setHeader('Cache-Control','private, no-cache')
  res.setHeader('ETag',etag)
  if(req.headers['if-none-match']?.split(',').some(tag=>
    tag.trim()==='*' || tag.trim().replace(/^W\//,'')===etag)) {
    res.writeHead(304)
    return res.end()
  }
  res.writeHead(200,{'Content-Type':mime[ext]})
  res.end(req.method==='HEAD'?undefined:bytes)
}

export function createServer({directory=store}={}) {
  const rooms=openRooms(directory)
  const limit=limitRequests()
  const server=httpServer({requestTimeout:12_000,headersTimeout:8_000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Frame-Options','DENY')
    try {
      const host=localHost(req)
      let pathname
      try {pathname=decodeURIComponent(req.url.split('?',1)[0])}
      catch {throw new RequestError(400,'invalid')}
      if(!pathname.startsWith('/') || pathname.includes('//') || /[\\:\x00-\x1f]/.test(pathname))
        throw new RequestError(400,'invalid')
      if(pathname.startsWith('/api/')) {
        await api(req,res,pathname,host,rooms,limit,notify)
      } else await serve(req,res,pathname)
    } catch(error) {
      if(!req.complete) {
        res.setHeader('Connection','close')
        req.resume()
      }
      if(error instanceof RequestError && error.status===503) res.setHeader('Retry-After','1')
      if(error instanceof RequestError) send(res,error.status,{error:error.message})
      else send(res,500,{error:'server'})
    }
  })
  // Only attach the WebSocket server after a successful bind. In particular
  // a port conflict should be handled once by the caller of listen().
  let notify
  server.once('listening',()=>{notify=roomEvents(server,{rooms,directory,localHost,playerDigest,limit})})
  server.once('close',rooms.close)
  return server
}

function startLocal(port,service) {
  const server=createServer({directory:process.env.CHESS_ROOMS_DIR||store})
  const stats={GET:0,POST:0,upgrades:0,connected:0,actions:0}
  server.on('room-action',()=>stats.actions++)
  server.on('request',req=>{
    if(req.url.startsWith('/api/rooms') && ['GET','POST'].includes(req.method)) stats[req.method]++
  })
  server.on('upgrade',(_req,socket)=>{
    stats.upgrades++
    stats.connected++
    socket.once('close',()=>stats.connected--)
  })
  let stopping=false,pending=''
  function stop() {
    if(stopping) return
    stopping=true
    process.stdin.destroy()
    if(process.connected) process.disconnect()
    server.close()
  }
  server.once('error',error=>{
    console.error(error.code==='EADDRINUSE'?'El puerto '+port+' ya está ocupado. Elige otro puerto.':
      'No se pudo abrir el servidor local en el puerto '+port+'.')
    process.exitCode=1
    stop()
  })
  server.listen(port,'127.0.0.1',()=>{
    console.log('Local http://127.0.0.1:'+port+'/')
    process.once('SIGINT',stop).once('SIGTERM',stop)
    if(process.connected) process.once('disconnect',stop)
    const eof=()=>{if(!service) stop()}
    process.stdin.once('end',eof).once('close',eof).once('error',eof)
    process.stdin.setEncoding('utf8').on('data',chunk=>{
      const lines=(pending+chunk).split('\n')
      pending=lines.pop().trim()
      if(pending==='stats'||pending==='stop') {
        lines.push(pending)
        pending=''
      }
      for(const line of lines) {
        if(line.trim()==='stats') console.log(JSON.stringify(stats))
        if(line.trim()==='stop') return stop()
      }
    })
    if(process.stdin.readableEnded||process.stdin.destroyed) eof()
  })
}

if(process.argv[1] && path.relative(process.argv[1],fileURLToPath(import.meta.url))==='') {
  const args=process.argv.slice(2)
  const service=args.includes('--service')
  const ports=args.filter(value=>value!=='--service')
  const port=Number(ports[0]??4460)
  if(ports.length>1||!Number.isInteger(port)||port<1024||port>65535) {
    console.error('Puerto local no válido')
    process.exitCode=1
  } else {
    try {startLocal(port,service)} catch {
      console.error('No se pudo iniciar el servidor local. Comprueba la carpeta de partidas.')
      process.exitCode=1
    }
  }
}
