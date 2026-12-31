// The installed client programs against the local read probe, WITHOUT asking any
// model anything. Each gets an empty settings folder of its own (not the user's
// sign-in or connectors), a minimal environment and a throwaway key.
//   node probe-clients.mjs
import './clean-start.mjs'
import {spawn,execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {createServer} from 'node:http'
import {startProbe,newKey} from './probe-local.mjs'
import {fixture} from './probe-handler.mjs'
import {clientEnv} from './client-env.mjs'

const key=newKey()
const probe=await startProbe({key,perMinute:1000})
// A recorder in between: what each client sends and what it gets back. The
// Authorization value is never kept.
const seen=[]
// Only words chosen here are printed, never what a client wrote.
const known=(value,list)=>list.includes(value)?value:'otro'
const methods=['initialize','notifications/initialized','server/discover','tools/list','tools/call','ping',
  'resources/list','resources/templates/list','prompts/list','subscriptions/listen']
const types=['application/json','text/event-stream','-']
const versions=['2025-03-26','2025-06-18','2025-11-25','2026-07-28','-']
const recorder=createServer(async(incoming,outgoing)=>{
  const chunks=[]
  for await(const chunk of incoming) chunks.push(chunk)
  const body=Buffer.concat(chunks)
  const headers=Object.fromEntries(Object.entries(incoming.headers).filter(([name])=>
    !['host','connection','content-length','transfer-encoding'].includes(name)))
  const response=await fetch(new URL(incoming.url,probe.url),{method:incoming.method,headers,
    ...(body.length?{body}:{})})
  const data=Buffer.from(await response.arrayBuffer())
  let rpc
  try {rpc=JSON.parse(body).method} catch {}
  seen.push(known(incoming.method,['GET','POST','DELETE','OPTIONS'])+' '+(rpc?known(rpc,methods):'-')+' → '+
    response.status+' '+known(response.headers.get('content-type')?.split(';')[0]??'-',types)+
    ' | accept='+String(headers.accept??'-').split(',').map(t=>known(t.trim(),types)).join(',')+
    ' | version='+known(headers['mcp-protocol-version']??'-',versions)+(headers.origin?' | ORIGIN':''))
  outgoing.writeHead(response.status,Object.fromEntries(response.headers))
  outgoing.end(data)
})
await new Promise(resolve=>recorder.listen(0,'127.0.0.1',resolve))
const address='http://127.0.0.1:'+recorder.address().port+new URL(probe.url).pathname

function codexCommand() {
  const found=execFileSync(process.platform==='win32'?'where.exe':'which',['codex'],{encoding:'utf8'}).split(/\r?\n/)[0]
  const script=path.join(path.dirname(found),'node_modules/@openai/codex/bin/codex.js')
  return existsSync(script)?[process.execPath,[script]]:[found,[]]
}
// The key must not stay in anything a client writes.
async function holds(folder) {
  for(const entry of await readdir(folder,{recursive:true,withFileTypes:true})) {
    if(!entry.isFile()) continue
    const data=await readFile(path.join(entry.parentPath,entry.name)).catch(()=>Buffer.alloc(0))
    if(data.includes(key)) return entry.name
  }
  return null
}
const clean=folder=>rm(folder,{recursive:true,force:true,maxRetries:8,retryDelay:250})

async function codex() {
  const home=await mkdtemp(path.join(tmpdir(),'chess-probe-codex-'))
  await writeFile(path.join(home,'config.toml'),
    '[mcp_servers.probe]\nurl = '+JSON.stringify(address)+'\nbearer_token_env_var = "PROBE_KEY"\n')
  const [program,first]=codexCommand()
  const child=spawn(program,[...first,'app-server'],{cwd:home,env:clientEnv({CODEX_HOME:home,PROBE_KEY:key}),
    stdio:['pipe','pipe','ignore'],windowsHide:true})
  const waiting=new Map()
  createInterface({input:child.stdout}).on('line',line=>{
    let message
    try {message=JSON.parse(line)} catch {return}
    waiting.get(message.id)?.(message)
  })
  let id=0
  const send=message=>child.stdin.write(JSON.stringify(message)+'\n')
  const ask=(method,params)=>new Promise((resolve,reject)=>{
    const own=++id,timer=setTimeout(()=>reject(Error(method+': sin respuesta')),30000)
    waiting.set(own,message=>{clearTimeout(timer);resolve(message)})
    send({id:own,method,params})
  })
  try {
    await ask('initialize',{clientInfo:{name:'chess-probe',version:'1'}})
    send({method:'initialized'})
    const status=await ask('mcpServerStatus/list',{})
    const server=status.result?.data?.find(x=>x.name==='probe')
    const listed=Object.keys(server?.tools??{})
    console.log('Codex, herramientas que ve: '+listed.length+
      (listed.join()==='chess_position'?' (chess_position)':' (NO es la lista esperada)')+
      ' · autenticación: '+known(server?.authStatus,['bearerToken','unsupported','notLoggedIn','oAuth']))
    // A thread is only a container here: no turn is started, no model is used.
    const thread=(await ask('thread/start',{cwd:home,ephemeral:true})).result?.thread?.id
    const call=async(tool,args)=>{
      const {result,error}=await ask('mcpServer/tool/call',{threadId:thread,server:'probe',tool,arguments:args})
      if(error || result.isError) return 'rechazada'
      return result.content?.[0]?.text===JSON.stringify(fixture)?'la posición ficticia':'OTRA respuesta'
    }
    console.log('Codex, chess_position → '+await call('chess_position',{}))
    console.log('Codex, chess_move → '+await call('chess_move',{uci:'e7e6',revision:5}))
  } finally {
    const closed=new Promise(resolve=>child.once('close',resolve))
    child.stdin.end()
    const timer=setTimeout(()=>child.kill(),5000)
    await closed
    clearTimeout(timer)
    console.log('Codex, clave en sus archivos temporales: '+(await holds(home)??'no'))
    await clean(home)
  }
}

async function claude() {
  const home=await mkdtemp(path.join(tmpdir(),'chess-probe-claude-'))
  await writeFile(path.join(home,'.claude.json'),JSON.stringify({mcpServers:{probe:{type:'http',url:address,
    headers:{Authorization:'Bearer ${PROBE_KEY}'}}}}))
  try {
    const output=await new Promise(resolve=>{
      const child=spawn('claude',['mcp','list'],{cwd:home,env:clientEnv({CLAUDE_CONFIG_DIR:home,PROBE_KEY:key}),
        stdio:['ignore','pipe','pipe'],windowsHide:true})
      let text=''
      child.stdout.on('data',d=>text+=d)
      child.stderr.on('data',d=>text+=d)
      const timer=setTimeout(()=>child.kill(),60000)
      child.on('error',()=>resolve(''))
      child.on('close',()=>{clearTimeout(timer);resolve(text)})
    })
    console.log('Claude Code, mcp list → '+(/^probe: .*Connected/m.test(output)?'conectado':'NO conectado'))
    console.log('Claude Code, clave en sus archivos temporales: '+(await holds(home)??'no'))
  } finally {await clean(home)}
}

try {
  for(const run of [codex,claude]) {
    seen.length=0
    await run().catch(error=>console.log(run.name+': no se pudo completar'))
    for(const line of new Set(seen)) console.log('    '+line)
  }
} finally {
  recorder.closeAllConnections()
  recorder.close()
  await probe.close()
}
