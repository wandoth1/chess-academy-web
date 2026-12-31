// The coordinator and the entry points against FAKE client programs that write a
// marker wherever they can. No model and no account is involved.
import './clean-start.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {existsSync} from 'node:fs'
import {chmod,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {startSession} from './session.mjs'
import {runMatch,onInterrupt,canKill} from './coordinator.mjs'
import {reachable} from './fake-client.mjs'
import {ownSignals} from './cleanup.mjs'

const here=path.dirname(fileURLToPath(import.meta.url))
const file=name=>path.join(here,name)
const marker='MARCADOR'+randomBytes(12).toString('hex')
// Stands for another project's key in the coordinator's own environment.
process.env.FAKE_SERVICE_TOKEN=marker

const lines=async name=>existsSync(name)?(await readFile(name,'utf8')).trim().split('\n').map(JSON.parse):[]
const added=(before,now)=>({pipes:now.pipes.filter(x=>!before.pipes.includes(x)),
  seats:now.seats.filter(x=>!before.seats.includes(x))})
const alive=pid=>{try {process.kill(pid,0);return true} catch {return false}}
async function gone(pids) {
  for(let i=0;i<50 && pids.some(alive);i++) await sleep(100)
  return !pids.some(alive)
}
async function setup(t) {
  const folder=await mkdtemp(path.join(tmpdir(),'chess-test-'))
  t.after(()=>rm(folder,{recursive:true,force:true,maxRetries:4}))
  const report=path.join(folder,'report')
  const fake=(mode,kind='claude')=>({kind,command:connection=>[process.execPath,
    [file('fake-client.mjs'),mode,kind,marker,report,tmpdir(),...connection.args]]})
  return {folder,report,fake}
}
async function match(t,clients,options={}) {
  const before=reachable()
  const session=await startSession({minutes:10,maxPlies:2,connect:[]})
  t.after(()=>session.close())
  assert.deepEqual(added(before,reachable()),{pipes:[],seats:[]},'no seat is served between turns')
  const log=[]
  const result=await runMatch({session,plies:2,clients,log:line=>log.push(line),...options})
  assert.ok(!JSON.stringify([log,result,session.clients]).includes(marker),'no client text is recorded')
  assert.deepEqual(added(before,reachable()),{pipes:[],seats:[]},'nothing is left open')
  return {before,log,result,session}
}

test('solo jugadas del servidor y números: ni una palabra del cliente',async t=>{
  const {report,fake}=await setup(t)
  const {before,log,result,session}=await match(t,{white:fake('move'),black:fake('move','codex')})
  assert.equal(result.moves.length,2)
  assert.deepEqual(log.map(l=>l.move),result.moves)
  assert.deepEqual([log[0].input,log[0].output,log[0].listPriceUsd,log[0].error],[5,null,null,undefined])
  assert.deepEqual([log[1].toolCalls,log[1].otherActions,log[1].input,log[1].output],
    [{chess_position:0,chess_move:0},0,null,7])
  assert.deepEqual(session.clients.map(c=>Object.keys(c)),[['seat','protocol'],['seat','protocol']])
  const seen=await lines(report)
  assert.equal(seen.length,2)
  for(const turn of seen) {
    const own=added(before,turn)
    assert.deepEqual([own.pipes.length,own.seats.length],[1,1],'only the seat on turn can be found')
    assert.deepEqual([turn.leaked,turn.cwdFiles],[false,[]],'clean environment and empty folder')
    assert.ok(!existsSync(turn.cwd),'its folder and what it wrote are removed')
    assert.ok(turn.ownRepository,'it does not climb to a repository of the user')
  }
  assert.notEqual(seen[0].cwd,seen[1].cwd)
  assert.notDeepEqual(added(before,seen[0]).pipes,added(before,seen[1]).pipes)
})

test('un cliente que falla deja un código conocido y la partida se detiene',async t=>{
  const {fake}=await setup(t)
  const {log}=await match(t,{white:fake('fail','codex'),black:fake('move')})
  assert.deepEqual([log[0].error,log[0].exit,log[0].move],['sesion_no_valida',3,null])
  assert.deepEqual(log.slice(1),[{stopped:'no_se_jugo_exactamente_una_jugada'}])
})

test('agotar el tiempo termina el cliente y lo que arrancó',async t=>{
  const {report,fake}=await setup(t)
  const {log}=await match(t,{white:fake('hang'),black:fake('move')},{timeout:4000})
  assert.equal(log[0].error,'tiempo_agotado')
  const [pids]=await lines(report+'.pids')
  assert.ok(await gone(pids))
})

test('interrumpir limpia procesos, plaza y carpetas',async t=>{
  const {report,fake}=await setup(t)
  const controller=new AbortController(),signals=new EventEmitter()
  onInterrupt(controller,signals)
  const pressing=(async()=>{
    while(!existsSync(report+'.pids')) await sleep(100)
    signals.emit('SIGINT')
    signals.emit('SIGINT')
  })()
  const {log,result}=await match(t,{white:fake('hang'),black:fake('move')},{signal:controller.signal})
  await pressing
  assert.equal(log[0].error,'interrumpido')
  assert.equal(result.moves.length,0)
  const [pids]=await lines(report+'.pids')
  assert.ok(await gone(pids))
  assert.ok(!existsSync((await lines(report))[0].cwd))
})

// The limit of this: it survives, and one that holds nothing of the client's
// would not even be noticed.
test('un proceso que el cliente deja suelto detiene la partida antes de la otra plaza',async t=>{
  const {report,fake}=await setup(t)
  const started=Date.now()
  const {log}=await match(t,{white:fake('linger'),black:fake('move')})
  assert.ok(Date.now()-started<30000)
  assert.ok(log[0].move)
  assert.deepEqual(log.slice(1),[{stopped:'el_cliente_dejo_algo_en_marcha'}])
  const seen=await lines(report)
  assert.equal(seen.length,1,'the other side never ran')
  const [[,left]]=await lines(report+'.pids')
  const survived=alive(left)
  if(survived) process.kill(left) // ours: the fake client of this test started it
  await gone([left])
  await rm(seen[0].cwd,{recursive:true,force:true,maxRetries:8,retryDelay:250})
  assert.ok(survived)
})

test('un fallo al cerrar la plaza no impide borrar la carpeta, y se informa',async t=>{
  const {report,fake}=await setup(t)
  const session=await startSession({minutes:10,maxPlies:2,connect:[]})
  t.after(()=>session.close())
  const real=session.connect
  // Injected: the seat's close throws instead of closing.
  session.connect=async color=>({...await real(color),close:async()=>{throw Error(marker)}})
  const log=[]
  const {clean}=await runMatch({session,plies:2,clients:{white:fake('move'),black:fake('move')},log:l=>log.push(l)})
  assert.equal(clean,false)
  assert.deepEqual(log[0].limpieza_fallida,['plaza'])
  assert.deepEqual(log.at(-1),{stopped:'limpieza_incompleta'})
  assert.ok(!JSON.stringify(log).includes(marker))
  const [turn]=await lines(report)
  assert.ok(!existsSync(turn.cwd),'the client folder is removed all the same')
  assert.deepEqual(await session.close(),[],'closing the session still closes that seat')
})

test('al cerrar la sesión, una carpeta bloqueada no detiene el resto de la limpieza',
  {skip:process.platform!=='win32' && 'only Windows locks the folder a process is in'},async t=>{
  const before=reachable()
  const session=await startSession({minutes:10})
  const white=path.dirname(session.connections.white.config),black=path.dirname(session.connections.black.config)
  const holder=spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{cwd:white,stdio:'ignore'})
  t.after(async()=>{holder.kill();await gone([holder.pid]);await rm(white,{recursive:true,force:true,maxRetries:8})})
  await sleep(500)
  const failed=await session.close()
  assert.deepEqual(failed,['plaza'])
  assert.ok(existsSync(white) && !existsSync(black),'the other seat is removed')
  assert.deepEqual(added(before,reachable()).pipes,[],'both pipes are closed')
})

test('una biblioteca no puede añadir su propio manejador de interrupción',async()=>{
  const signals=new EventEmitter(),calls=[]
  signals.on('SIGINT',()=>calls.push('earlier'))
  ownSignals(()=>calls.push('own'),signals)
  signals.once('SIGINT',()=>calls.push('later'))
  await sleep(10)
  signals.emit('SIGINT')
  signals.emit('SIGINT')
  assert.deepEqual(calls,['own','own'])
})

test('si no se puede terminar el cliente, no se espera para siempre y se avisa',async t=>{
  const {report,fake}=await setup(t)
  const session=await startSession({minutes:10,maxPlies:2,connect:[]})
  t.after(()=>session.close())
  const log=[],started=Date.now()
  // Injected: the environment refuses to end it.
  const {clean}=await runMatch({session,plies:2,clients:{white:fake('hang'),black:fake('move')},
    timeout:3000,terminate:()=>false,log:l=>log.push(l)})
  const [pids]=await lines(report+'.pids')
  const survived=pids.every(alive)
  for(const pid of pids) if(alive(pid)) process.kill(pid) // ours: this test's fake client
  await gone(pids)
  const [turn]=await lines(report)
  await rm(path.dirname(turn.cwd),{recursive:true,force:true,maxRetries:8,retryDelay:250})
  assert.ok(survived && Date.now()-started<25000)
  assert.equal(clean,false)
  assert.deepEqual(log.at(-1),{stopped:'no_se_pudo_terminar'})
})

test('este entorno permite terminar procesos',async()=>assert.equal(await canKill(),true))

test('una acción que no es del turno detiene la partida',async t=>{
  const {fake}=await setup(t)
  const {log,result}=await match(t,{white:fake('extra','codex'),black:fake('move')})
  assert.deepEqual([log[0].otherActions,result.moves.length],[1,1])
  assert.deepEqual(log.at(-1),{stopped:'el_cliente_hizo_algo_mas'})
})

test('el límite de uso se llama límite',async t=>{
  const {fake}=await setup(t)
  const {log}=await match(t,{white:fake('limit','codex'),black:fake('move')})
  assert.equal(log[0].error,'limite_del_servicio')
})

const freePort=()=>new Promise(resolve=>{
  const server=createServer().listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port))})
})
// Runs an entry point as a person would, noting every process it starts.
async function entry(args,{env={},secret=marker,folder,stopAfter}) {
  const spied=path.join(folder,'spawns-'+randomBytes(4).toString('hex'))
  const child=spawn(process.execPath,['--import',pathToFileURL(file('spy.mjs')).href,...args],{cwd:here,
    env:{...process.env,FAKE_SERVICE_TOKEN:marker,CLAUDE_CODE_MESSAGING_TOKEN:marker,...env,
      SPY_FILE:spied,SPY_MARKER:secret},stdio:['pipe','pipe','pipe']})
  let output=''
  const read=data=>{
    output+=data
    if(stopAfter && output.includes(stopAfter)) {child.stdin.end('stop\n');stopAfter=null}
  }
  child.stdout.on('data',read)
  child.stderr.on('data',read)
  const timer=setTimeout(()=>child.kill(),90000)
  const code=await new Promise(resolve=>child.on('close',resolve))
  clearTimeout(timer)
  return {code,output,spawns:await lines(spied)}
}

test('el espía detecta la herencia cuando no se limpia',async t=>{
  const {folder}=await setup(t)
  const {spawns}=await entry(['-e',"require('child_process').spawnSync(process.execPath,['-e',''])"],{folder})
  assert.deepEqual(spawns.map(s=>s.leak),[true])
})

test('ningún proceso auxiliar de los puntos de entrada hereda las claves',async t=>{
  const {folder}=await setup(t)
  const key=randomBytes(32).toString('base64url')
  for(const [name,args,options] of [
    ['lanzador',['launcher.mjs','--port',String(await freePort()),'--minutes','1'],{stopAfter:'Se cierra sola'}],
    ['sonda',['probe-local.mjs','--port',String(await freePort()),'--minutes','1'],
      {stopAfter:'Sonda de solo lectura',secret:key,env:{PROBE_KEY:key}}]
  ]) {
    const {code,output,spawns}=await entry(args,{folder,...options})
    assert.equal(code,0,name+': '+output.slice(-600))
    assert.ok(spawns.some(s=>/workerd/.test(s.program)) && spawns.some(s=>/esbuild/.test(s.program)),name)
    assert.deepEqual(spawns.filter(s=>s.leak),[],name)
    assert.ok(!output.includes(marker) && !output.includes(key),name)
  }
})

test('match.mjs de principio a fin con un codex falso',async t=>{
  const {folder,report}=await setup(t)
  const bin=path.join(folder,'bin'),script=path.join(bin,'node_modules/@openai/codex/bin/codex.js')
  await mkdir(path.dirname(script),{recursive:true})
  await writeFile(script,`const args=process.argv.slice(2),key='mcp_servers.chess.args='
if(args[0]==='login') process.exit(args[1]==='status'?0:1)
else import(${JSON.stringify(pathToFileURL(file('fake-client.mjs')).href)}).then(m=>m.act({mode:'move',kind:'codex',
  marker:${JSON.stringify(marker)},report:${JSON.stringify(report)},temp:${JSON.stringify(tmpdir())},
  bridge:JSON.parse(args.find(a=>a.startsWith(key)).slice(key.length))}))\n`)
  const found=path.join(bin,process.platform==='win32'?'codex.cmd':'codex')
  await writeFile(found,'')
  await chmod(found,0o755)
  const at=Object.keys(process.env).find(name=>name.toLowerCase()==='path')
  const profiles=path.join(folder,'profiles')
  const {code,output,spawns}=await entry(['match.mjs','--white','codex','--black','codex','--plies','2','--profiles',profiles],
    {folder,env:{[at]:bin+path.delimiter+process.env[at]}})
  assert.equal(code,0,output.slice(-600))
  assert.match(output,/Partida: [a-h1-8]{4} [a-h1-8]{4} · resultado \*/)
  assert.ok(!output.includes(marker),'neither the environment nor the client reaches the output')
  assert.match(output,/Sin restos de esta partida/)
  assert.deepEqual(spawns.filter(s=>s.leak),[])
  const seen=await lines(report)
  assert.deepEqual(seen.map(s=>s.leaked),[false,false])
  for(const turn of seen) {
    assert.equal(turn.home,path.join(profiles,'codex'),'not the user profile')
    assert.ok(!existsSync(turn.temp),'its temporary folder is removed')
  }
})
