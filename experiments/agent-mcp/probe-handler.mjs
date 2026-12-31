// Read-only connection probe for an EXTERNAL client that brings its own key.
// One tool, one made-up position. It imports no seat, holds no game and calls
// no other server, so there is nothing to move or to leak.
//
// It is NOT the route Dot would use. A plugin hosted on Sites is signed in by
// the platform, which cannot be reproduced here. This route never reads
// identity headers: anyone can send them to a route the platform does not guard.
import {McpServer,createMcpHandler} from '@modelcontextprotocol/server'
import * as z from 'zod'
import {Chess} from '../../dist/vendor/chess.js'

export const route='/mcp-externo'
export const maxBody=4096
export const maxLifetime=24*60*60*1000
const methods=new Set(['initialize','notifications/initialized','notifications/cancelled','ping',
  'server/discover','tools/list','tools/call'])
// The only request headers the MCP layer is given.
const passed=['content-type','accept','mcp-protocol-version','mcp-method','mcp-name']
const fixed={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}

export const fixture=Object.freeze((()=>{
  const game=new Chess(),moves=['e2e4','e7e5','g1f3']
  for(const uci of moves) game.move({from:uci.slice(0,2),to:uci.slice(2,4)})
  return {simulated:true,your_color:'black',turn:'black',your_turn:true,revision:5,status:'active',result:'*',
    ply:moves.length,moves,fen:game.fen(),legal_moves:game.moves({verbose:true}).map(m=>m.from+m.to)}
})())

export function probeServer() {
  const server=new McpServer({name:'chess-academy-read-probe',version:'0.1.0'},{instructions:
    'Connection test only. The position is made up: there is no game and no way to move.'})
  server.registerTool('chess_position',{
    title:'Read the test position',
    description:'Returns a fixed, made-up chess position to check the connection. Nothing can be changed.',
    inputSchema:z.strictObject({}),
    annotations:{readOnlyHint:true,idempotentHint:true,openWorldHint:false}
  },async()=>({content:[{type:'text',text:JSON.stringify(fixture)}]}))
  return server
}

const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
export const hashKey=async key=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)))
// Compares two digests without stopping at the first difference.
function same(a,b) {
  let different=a.length^b.length
  for(let i=0;i<a.length;i++) different|=a.charCodeAt(i)^b.charCodeAt(i%b.length)
  return different===0
}
const reply=(status,extra,body=null)=>new Response(body,{status,headers:{...fixed,...extra}})
const rpcError=(status,id,code,message)=>reply(status,{'Content-Type':'application/json'},
  JSON.stringify({jsonrpc:'2.0',id:id??null,error:{code,message}}))

async function readBody(request) {
  if(Number(request.headers.get('content-length'))>maxBody) return null
  const chunks=[]
  let size=0
  for await(const chunk of request.body??[]) {
    size+=chunk.length
    if(size>maxBody) return null
    chunks.push(chunk)
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer())
}

// NOT for a public route: the request limit below is per instance.
// The key is stored only as a SHA-256 and always expires. The counter lives in
// this isolate: a real deployment would have several and needs a shared one.
export function probe({keyHash,expires,perMinute=60,now=Date.now}) {
  const mcp=createMcpHandler(probeServer,{logger:{debug(){},info(){},warn(){},error(){}}})
  let minute,count=0
  return async request=>{
    const url=new URL(request.url)
    if(url.pathname!==route || url.search) return reply(404)
    // Agents send no Origin. A browser page that does is not a client of this.
    if(request.headers.has('origin')) return reply(403)
    const time=now()
    const key=/^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(request.headers.get('authorization')??'')?.[1]
    // Missing, unconfigured, expired and wrong all look the same from outside.
    const open=/^[0-9a-f]{64}$/.test(keyHash??'') && Number.isFinite(expires) && time<expires &&
      expires-time<=maxLifetime
    if(!key || !open || !same(await hashKey(key),keyHash)) return reply(401,{'WWW-Authenticate':'Bearer'})
    if(request.method!=='POST') return reply(405,{Allow:'POST'})
    if(Math.floor(time/60000)!==minute) {minute=Math.floor(time/60000);count=0}
    if(++count>perMinute) return reply(429,{'Retry-After':String(60-Math.floor(time/1000)%60)})
    if(!/^application\/json\b/i.test(request.headers.get('content-type')??'')) return reply(415)
    const body=await readBody(request)
    if(body===null) return reply(413)
    let message
    try {message=JSON.parse(body)} catch {}
    // No batches: one request is one operation.
    if(!message || typeof message!=='object' || Array.isArray(message) || typeof message.method!=='string')
      return rpcError(400,null,-32600,'Invalid request')
    if(!methods.has(message.method))
      return message.id===undefined?reply(202):rpcError(404,message.id,-32601,'Method not found')
    const headers=new Headers()
    for(const name of passed) if(request.headers.has(name)) headers.set(name,request.headers.get(name))
    const response=await mcp.fetch(new Request(url.origin+route,{method:'POST',headers,body}))
    const out=new Headers(response.headers)
    for(const [name,value] of Object.entries(fixed)) out.set(name,value)
    return new Response(response.body,{status:response.status,headers:out})
  }
}
