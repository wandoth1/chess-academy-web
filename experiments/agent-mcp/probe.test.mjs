// The read probe in workerd on loopback, over real HTTP. The key, its expiry and
// the clients here are SIMULATED. Nothing reproduces Sites sign-in, its routing
// or Cloudflare's edge.
import './clean-start.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import {startProbe,newKey} from './probe-local.mjs'
import {probe,hashKey,route,fixture,maxBody,maxLifetime} from './probe-handler.mjs'
import {clientEnv} from './client-env.mjs'

const LEGACY='2025-11-25'
const both='application/json, text/event-stream'
const bearer=key=>({authorization:'Bearer '+key})
const post=(url,key,message,headers={})=>fetch(url,{method:'POST',
  headers:{'content-type':'application/json',accept:both,...(key?bearer(key):{}),...headers},
  body:typeof message==='string'?message:JSON.stringify(message)})
const rpc=(method,params,id=1)=>({jsonrpc:'2.0',id,method,...(params?{params}:{})})
// A response is one JSON body or one server-sent event.
async function payload(response) {
  const text=await response.text()
  if(response.headers.get('content-type')?.startsWith('text/event-stream'))
    return JSON.parse(text.split(/\r?\n/).find(l=>l.startsWith('data:')).slice(5))
  return text?JSON.parse(text):null
}
async function running(t,options={}) {
  const key=newKey()
  const server=await startProbe({key,perMinute:1000,...options})
  t.after(()=>server.close())
  return {key,url:server.url,size:server.size}
}

test('la sonda no puede tocar partidas: no importa plaza, sala ni red',async()=>{
  const entry=await readFile(new URL('probe-worker.mjs',import.meta.url),'utf8')
  assert.deepEqual([...entry.matchAll(/^import .* from '([^']+)'/gm)].map(m=>m[1]),['./probe-handler.mjs'])
  const source=await readFile(new URL('probe-handler.mjs',import.meta.url),'utf8')
  const imports=[...source.matchAll(/^import .* from '([^']+)'/gm)].map(m=>m[1])
  assert.deepEqual(imports,['@modelcontextprotocol/server','zod','../../dist/vendor/chess.js'])
  assert.deepEqual(source.match(/fetch\(.{0,15}/g),['fetch(new Request(url'],
    'its only fetch call hands the request to its own MCP layer')
  assert.ok(!/api\/rooms|x-player|oai-/.test(source))
})

test('transporte completo con el cliente del SDK, en las dos versiones',async t=>{
  const {key,url,size}=await running(t)
  t.diagnostic('paquete sin minificar: '+Math.round(size/1024)+' KiB')
  for(const [version,mode] of [['2026-07-28',{pin:'2026-07-28'}],[LEGACY,'legacy']]) {
    const seen=[]
    const client=new Client({name:'simulated-probe',version:'1'},{versionNegotiation:{mode}})
    await client.connect(new StreamableHTTPClientTransport(new URL(url),{requestInit:{headers:bearer(key)},
      fetch:async(target,init)=>{
        const response=await fetch(target,init)
        seen.push({method:init.method,status:response.status,type:response.headers.get('content-type'),
          cache:response.headers.get('cache-control'),session:response.headers.get('mcp-session-id')})
        return response
      }}))
    assert.equal(client.getNegotiatedProtocolVersion(),version)
    const {tools}=await client.listTools()
    assert.deepEqual(tools.map(x=>[x.name,x.annotations.readOnlyHint]),[['chess_position',true]])
    assert.deepEqual(Object.keys(client.getServerCapabilities()),['tools'])
    const result=await client.callTool({name:'chess_position',arguments:{}})
    assert.deepEqual(JSON.parse(result.content[0].text),fixture)
    // A direct attempt to move, by name, from a real client.
    const move=await client.callTool({name:'chess_move',arguments:{uci:'e7e6',revision:5}}).then(r=>r,e=>e)
    assert.ok(move instanceof Error || move.isError)
    assert.equal((await client.callTool({name:'chess_position',arguments:{}})).content[0].text,result.content[0].text)
    await client.close()
    assert.ok(seen.every(r=>r.cache==='no-store' && !r.session),'never cached, no session')
    t.diagnostic(version+': '+[...new Set(seen.map(r=>r.method+' '+r.status+' '+(r.type?.split(';')[0]??'-')))].join(' · '))
  }
})

test('credencial ausente, incorrecta, caducada o sin configurar: la misma negativa',async t=>{
  const {key,url}=await running(t)
  const refused=async(response)=>{
    assert.equal(response.status,401)
    assert.equal(response.headers.get('www-authenticate'),'Bearer')
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal(await response.text(),'')
  }
  const list=rpc('tools/list')
  assert.equal((await post(url,key,list)).status,200)
  await refused(await post(url,null,list))
  await refused(await post(url,newKey(),list))
  await refused(await post(url,'short',list))
  await refused(await post(url,null,list,{authorization:'Basic '+key}))
  // Invented platform identity headers open nothing on this route.
  await refused(await post(url,null,list,{'oai-authenticated-user-email':'owner@example.invalid',
    'oai-authenticated-user-id':'owner','x-forwarded-user':'owner','cf-access-authenticated-user-email':'owner@example.invalid'}))
  await refused(await post(url,null,list,{'oai-sites-authorization':'Bearer '+key}))
  for(const options of [{expires:Date.now()-1},{expires:Date.now()+maxLifetime+60000},{expires:NaN},{bindings:{}}]) {
    const other=await running(t,options)
    await refused(await post(other.url,other.key,list))
  }
})

test('caducidad en el instante exacto y contador por minuto',async()=>{
  let now=Date.UTC(2027,0,1,12)
  const key=newKey()
  const handle=probe({keyHash:await hashKey(key),expires:now+90_000,perMinute:3,now:()=>now})
  const ask=()=>handle(new Request('http://probe.invalid'+route,{method:'POST',
    headers:{'content-type':'application/json',accept:both,...bearer(key)},body:JSON.stringify(rpc('tools/list'))}))
  for(let i=0;i<3;i++) assert.equal((await ask()).status,200)
  const limited=await ask()
  assert.deepEqual([limited.status,limited.headers.get('retry-after'),limited.headers.get('cache-control')],[429,'60','no-store'])
  now+=60_000
  assert.equal((await ask()).status,200)
  now+=29_999
  assert.equal((await ask()).status,200)
  now+=1
  assert.equal((await ask()).status,401)
})

test('rutas, métodos, tamaño, formatos y operaciones no previstas',async t=>{
  const {key,url}=await running(t)
  const origin=new URL(url).origin
  const status=async(response)=>{
    assert.equal(response.headers.get('cache-control'),'no-store')
    await response.arrayBuffer()
    return response.status
  }
  for(const path of ['/','/mcp','/mcp-externo/','/mcp-externo/x','/api/rooms','/.well-known/oauth-protected-resource'])
    assert.equal(await status(await post(origin+path,key,rpc('tools/list'))),404,path)
  assert.equal(await status(await post(url+'?key='+key,null,rpc('tools/list'))),404,'no credential in the URL')
  for(const method of ['GET','DELETE','PUT','OPTIONS'])
    assert.equal(await status(await fetch(url,{method,headers:bearer(key)})),405,method)
  assert.equal(await status(await post(url,key,rpc('tools/list'),{origin:'https://example.invalid'})),403)
  assert.equal(await status(await post(url,key,rpc('tools/list'),{'content-type':'text/plain'})),415)
  assert.equal(await status(await post(url,key,'{'+' '.repeat(maxBody))),413)
  assert.equal(await status(await post(url,key,'{')),400)
  assert.equal(await status(await post(url,key,[rpc('tools/list'),rpc('tools/list',undefined,2)])),400,'no batches')
  for(const method of ['resources/list','resources/read','prompts/list','subscriptions/listen','events/subscribe',
    'logging/setLevel','completion/complete','tasks/get'])
    assert.equal(await status(await post(url,key,rpc(method,{}))),404,method)
  // Raw call to the move tool, without any client in between.
  const raw=await payload(await post(url,key,rpc('tools/call',{name:'chess_move',arguments:{uci:'e7e6',revision:5}}),
    {'mcp-protocol-version':LEGACY}))
  assert.ok(raw.error || raw.result.isError)
  assert.ok(!JSON.stringify(raw).includes('accepted'))
  const extra=await payload(await post(url,key,rpc('tools/call',{name:'chess_position',arguments:{code:'ABC234'}}),
    {'mcp-protocol-version':LEGACY}))
  assert.ok(extra.error || extra.result.isError,'no argument chooses a game')
})

test('cabeceras Accept y MCP: qué exige el servidor en cada versión',async t=>{
  const {key,url}=await running(t)
  const outcome={}
  for(const [name,accept] of [['los dos',both],['solo JSON','application/json'],['cualquiera','*/*']]) {
    const response=await post(url,key,rpc('tools/list'),{accept,'mcp-protocol-version':LEGACY})
    outcome[name]=response.status+' '+(response.headers.get('content-type')?.split(';')[0]??'-')
    await response.arrayBuffer()
  }
  assert.equal(outcome['los dos'],'200 text/event-stream')
  assert.equal(outcome['solo JSON'].slice(0,3),'406')
  t.diagnostic('2025-11-25 '+JSON.stringify(outcome))
  // The newer protocol: replay what the SDK client really sends, altered.
  let sent
  const client=new Client({name:'simulated-probe',version:'1'},{versionNegotiation:{mode:{pin:'2026-07-28'}}})
  await client.connect(new StreamableHTTPClientTransport(new URL(url),{requestInit:{headers:bearer(key)},
    fetch:(target,init)=>{sent=init;return fetch(target,init)}}))
  await client.callTool({name:'chess_position',arguments:{}})
  await client.close()
  const headers=Object.fromEntries(new Headers(sent.headers))
  t.diagnostic('2026-07-28 cabeceras enviadas: '+Object.keys(headers).filter(h=>h!=='authorization').join(', '))
  const again=async(change)=>{
    const next={...headers}
    for(const [name,value] of Object.entries(change)) value===null?delete next[name]:next[name]=value
    const response=await fetch(url,{method:'POST',headers:next,body:sent.body})
    await response.arrayBuffer()
    return response.status
  }
  const modern={'igual':await again({}),'solo JSON':await again({accept:'application/json'}),
    'sin mcp-protocol-version':await again({'mcp-protocol-version':null}),
    'sin mcp-method':await again({'mcp-method':null}),'sin mcp-name':await again({'mcp-name':null})}
  assert.equal(modern.igual,200)
  t.diagnostic('2026-07-28 '+JSON.stringify(modern))
})

test('los programas cliente no heredan claves ni variables de la sesión',()=>{
  const env=clientEnv({PROBE_KEY:'x'},{PATH:'p',SystemRoot:'s',USERPROFILE:'u',TRADEPANEL_MCP_TOKEN:'1',
    FRED_API_KEY:'2',CLAUDE_CODE_MESSAGING_TOKEN:'3',ANTHROPIC_BASE_URL:'4',CLAUDE_CODE_USER_EMAIL:'5'})
  assert.deepEqual(Object.keys(env).sort(),['PATH','PROBE_KEY','SystemRoot','USERPROFILE'])
})
