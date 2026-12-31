// Trusted launcher: starts an isolated local copy of the Sites server, creates
// one game, takes both seats with new credentials and can serve each seat on its
// own local pipe, with its own folder. The credentials exist only in this process.
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:net'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {serveStdio,StdioServerTransport} from '@modelcontextprotocol/server/stdio'
import {previewSites} from '../../sites-local.mjs'
import {buildSites} from '../../build-sites.mjs'
import {Seat,limits} from './seat.mjs'
import {chessServer} from './tools.mjs'
import {cleanAll} from './cleanup.mjs'

const here=path.dirname(fileURLToPath(import.meta.url))
const root=path.resolve(here,'../..')
export const bridge=path.join(here,'bridge.mjs')

// The pipe name is the whole capability: whoever connects may read this game
// and play this colour, and learns no credential. One client at a time.
async function pipeFor(seat,folders,clients) {
  let name
  if(process.platform==='win32') name='\\\\.\\pipe\\chess-agent-'+randomBytes(16).toString('hex')
  else {
    const folder=await mkdtemp(path.join(tmpdir(),'chess-agent-'))
    folders.push(folder)
    name=path.join(folder,'chess-agent-'+randomBytes(8).toString('hex')+'.sock')
  }
  let current=null
  const net=createServer(socket=>{
    if(current) return socket.destroy()
    current=socket
    let server
    const handle=serveStdio(()=>server=chessServer(seat),{transport:new StdioServerTransport(socket,socket),onerror:()=>{}})
    socket.on('error',()=>{})
    socket.once('close',()=>{
      const client=server?.server.getClientVersion()
      // The name and version a client announces are its own words: not kept.
      if(client) clients.push({seat:seat.color,protocol:server.server.getNegotiatedProtocolVersion()})
      current=null
      handle.close().catch(()=>{})
    })
  })
  await new Promise((resolve,reject)=>{net.once('error',reject);net.listen(name,resolve)})
  return {name,close:()=>new Promise(resolve=>{current?.destroy();net.close(resolve)})}
}

export async function startSession({port=0,minutes=30,maxPlies=limits.plies,fetch=globalThis.fetch,seatLimits,
    connect=['white','black']}={}) {
  if(!(minutes>0 && minutes<=120)) throw Error('minutes must be between 0 and 120')
  if(!Number.isInteger(maxPlies) || maxPlies<1 || maxPlies>limits.plies) throw Error('plies must be between 1 and '+limits.plies)
  await mkdir(path.join(root,'outputs'),{recursive:true})
  const folders=[],open=new Set(),clients=[]
  let server,closed
  // Resolves with the names of what could not be cleaned: empty when all went well.
  const close=()=>closed??=(async()=>cleanAll([
    ...[...open].map(disconnect=>['plaza',disconnect]),
    ['servidor',()=>server?.mf.dispose()],
    // Only folders this session made itself.
    ...folders.map(folder=>['carpeta',()=>rm(folder,{recursive:true,force:true,maxRetries:4})])
  ]))()
  try {
    const data=await mkdtemp(path.join(root,'outputs','agents-data-'))
    folders.push(data)
    const artifacts=await buildSites()
    folders.push(artifacts.directory)
    // Miniflare names the modules relative to the working directory and
    // fails to start when the bundle is above it.
    const cwd=process.cwd()
    process.chdir(root)
    try {server=await previewSites({port,artifacts,directory:data})}
    finally {process.chdir(cwd)}
    const {origin,hostname}=server.url
    if(hostname!=='127.0.0.1') throw Error('the server is not on loopback')

    const call=async(secret,route,body)=>{
      const response=await fetch(origin+route,{method:body?'POST':'GET',redirect:'error',
        headers:{'x-player':secret,...(body?{'content-type':'application/json'}:{})},
        ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(limits.timeout)})
      if(!response.ok) throw Error('the local server refused to prepare the game ('+response.status+')')
      return response.json()
    }
    // New credentials every time: this can never take over an existing seat.
    const white=randomBytes(32).toString('hex'),black=randomBytes(32).toString('hex')
    const created=await call(white,'/api/rooms',{color:'w'})
    const {code,createdAt}=created
    await call(black,'/api/rooms/'+code+'/join',{})
    const verified=async(secret,color)=>{
      const room=await call(secret,'/api/rooms/'+code)
      if(room.code!==code || room.createdAt!==createdAt || room.color!==color || room.state!=='active' ||
         room.moves.length!==0 || room.clock) throw Error('the new game does not match what was asked')
      return room
    }
    const deadline=Date.now()+minutes*60000
    const seats={}
    for(const [color,secret] of [['w',white],['b',black]]) {
      seats[color==='w'?'white':'black']=new Seat({origin,secret,room:await verified(secret,color),
        deadline,fetch,limits:{plies:maxPlies,...seatLimits}})
    }
    const {token}=await call(white,'/api/spectators/'+code,{})

    // Serving a seat opens its pipe and writes its settings in a folder of their
    // own; closing removes both.
    const serve=async color=>{
      if(closed) throw Error('the session is closed')
      const pipe=await pipeFor(seats[color],folders,clients)
      let folder,gone
      // If something fails it stays listed, and closing the session tries again.
      const disconnect=()=>gone??=(async()=>{
        const failed=await cleanAll([['tuberia',()=>pipe.close()],
          ['configuracion',()=>folder && rm(folder,{recursive:true,force:true,maxRetries:4})]])
        if(failed.length) {gone=undefined;throw Error('not cleaned: '+failed.join(', '))}
        open.delete(disconnect)
      })()
      open.add(disconnect)
      folder=await mkdtemp(path.join(tmpdir(),'chess-seat-'))
      const config=path.join(folder,'mcp.json')
      await writeFile(config,JSON.stringify({mcpServers:{chess:{type:'stdio',command:process.execPath,
        args:[bridge,pipe.name]}}},null,2),{mode:0o600})
      return {config,command:process.execPath,args:[bridge,pipe.name],close:disconnect}
    }
    const connections={}
    for(const color of connect) connections[color]=await serve(color)
    return {origin,code,createdAt,deadline,seats,connections,connect:serve,clients,db:server.db,
      spectator:origin+'/spectator#'+token,close}
  } catch(error) {
    const dirty=await close()
    if(dirty.length) error.dirty=dirty
    throw error
  }
}
