// Alternates two client programs on one game, one turn each. Nothing a client or
// its model writes is ever printed or kept: the move comes from the game, the
// rest are bounded numbers and words chosen here. Only the seat whose turn it is
// can be reached while a client runs.
import {spawn,spawnSync} from 'node:child_process'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {clientEnv} from './client-env.mjs'
import {cleanAll,ownSignals} from './cleanup.mjs'

const tools=['chess_position','chess_move']
const count=value=>Number.isSafeInteger(value) && value>=0 && value<1e9?value:null
const price=value=>Number.isFinite(value) && value>=0 && value<1000?value:null
const uci=value=>/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(value??'')?value:null

export function usage(kind,output) {
  if(kind==='claude') {
    try {
      const data=JSON.parse(output),used=data.usage??{}
      const parts=[used.input_tokens,used.cache_creation_input_tokens??0,used.cache_read_input_tokens??0].map(count)
      return {turns:count(data.num_turns),input:parts.includes(null)?null:parts[0]+parts[1]+parts[2],
        output:count(used.output_tokens),listPriceUsd:price(data.total_cost_usd),failed:data.is_error===true}
    } catch {return {unreadable:true}}
  }
  const events=output.split(/\r?\n/).flatMap(line=>{try {return [JSON.parse(line)]} catch {return []}})
  const items=events.filter(e=>e?.type==='item.completed').map(e=>e.item??{})
  const calls=items.filter(i=>i.type==='mcp_tool_call')
  const used=events.find(e=>e?.type==='turn.completed')?.usage
  return {
    toolCalls:Object.fromEntries(tools.map(t=>[t,calls.filter(c=>c.tool===t && c.status==='completed').length])),
    otherActions:items.filter(i=>!['mcp_tool_call','agent_message','reasoning'].includes(i.type)).length,
    input:count(used?.input_tokens),output:count(used?.output_tokens),
    failed:events.some(e=>e?.type==='error'||e?.type==='turn.failed')}
}

// The client's words are only looked at to pick one of these.
function reason({interrupted,notStarted,timedOut,code,output,errors},failed) {
  if(interrupted) return 'interrumpido'
  if(notStarted) return 'no_arranco'
  if(timedOut) return 'tiempo_agotado'
  if(code===0 && !failed) return null
  const said=errors+output
  if(/authenticat|unauthorized|\b401\b|not logged in/i.test(said)) return 'sesion_no_valida'
  if(/rate.?limit|usage.?limit|hit your .{0,20}limit|quota|\b429\b/i.test(said)) return 'limite_del_servicio'
  return 'fallo_del_cliente'
}

const alive=pid=>{try {process.kill(pid,0);return true} catch(error) {return error.code==='EPERM'}}

// Ends a client this file started, with what it started. False when that could
// not be done. On Windows the tree is only known while the client is alive.
export function killTree(child) {
  if(!child.pid) return true
  if(process.platform!=='win32') {
    try {process.kill(-child.pid,'SIGKILL');return true} catch(error) {return error.code==='ESRCH'}
  }
  if(child.exitCode!==null || child.signalCode!==null) return true
  const {status}=spawnSync(path.join(process.env.SystemRoot??'C:\\Windows','System32','taskkill.exe'),
    ['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,env:clientEnv()})
  // 128: there was no such process any more (a real Ctrl+C reaches it too).
  if(status===0 || status===128 || !alive(child.pid)) return true
  child.kill()
  return false
}

// Some restricted environments refuse to end processes: find out before starting.
export async function canKill() {
  const child=spawn(process.execPath,['-e','setTimeout(()=>{},10000)'],{stdio:'ignore',windowsHide:true,
    env:clientEnv(),detached:process.platform!=='win32'})
  const exited=new Promise(resolve=>{child.once('exit',()=>resolve(true));child.once('error',()=>resolve(false))})
  await new Promise(resolve=>{child.once('spawn',resolve);child.once('error',resolve)})
  const done=killTree(child)
  let timer
  const gone=await Promise.race([exited,new Promise(resolve=>timer=setTimeout(resolve,5000,false))])
  clearTimeout(timer)
  return done && gone
}

function run([program,args],cwd,env,timeout,signal,terminate) {
  return new Promise(resolve=>{
    let output='',errors='',timedOut=false,interrupted=false,notStarted=false,leftover=false,unkilled=false
    let child
    try {
      child=spawn(program,args,{cwd,env:clientEnv(env),stdio:['ignore','pipe','pipe'],windowsHide:true,
        detached:process.platform!=='win32'})
    } catch {return resolve({output,errors,notStarted:true})}
    child.stdout.on('data',d=>{if(output.length<2_000_000) output+=d})
    child.stderr.on('data',d=>errors=(errors+d).slice(-2000))
    let grace,giveUp
    // A process that cannot be ended must not leave the match waiting for ever.
    const end=()=>{
      if(terminate(child)) return
      unkilled=true
      giveUp=setTimeout(()=>{child.stdout.destroy();child.stderr.destroy();child.unref();done(null)},5000)
    }
    const abort=()=>{interrupted=true;end()}
    const timer=setTimeout(()=>{timedOut=true;end()},timeout)
    const done=code=>{
      clearTimeout(timer)
      clearTimeout(grace)
      clearTimeout(giveUp)
      signal?.removeEventListener('abort',abort)
      if(process.platform!=='win32' && !terminate(child)) unkilled=true
      resolve({output,errors,code,timedOut,interrupted,notStarted,leftover,unkilled})
    }
    signal?.addEventListener('abort',abort,{once:true})
    if(signal?.aborted) abort()
    child.on('error',()=>{notStarted=true;done(null)})
    // Something the client left behind may keep its pipes open: do not wait for it.
    child.on('exit',code=>grace=setTimeout(()=>{leftover=true;child.stdout.destroy();child.stderr.destroy();done(code)},5000))
    child.on('close',done)
  })
}

// A second Ctrl+C does not cut the cleaning short.
export function onInterrupt(controller,target=process) {
  ownSignals(()=>controller.abort(),target)
}

export async function runMatch({session,plies,clients,log,signal,timeout=150_000,terminate=killTree}) {
  const game=async()=>JSON.parse((await session.db.prepare('SELECT data FROM chess_rooms WHERE code=?')
    .bind(session.code).first()).data)
  let clean=true
  for(let ply=0;ply<plies && !signal?.aborted;ply++) {
    if((await game()).result!=='*') break
    const color=ply%2?'black':'white',{kind,command,env}=clients[color]
    const started=Date.now()
    let connection,turn,ran,dirty=[]
    try {
      connection=await session.connect(color)
      // One folder for the turn: where it works and where its temporary files go.
      turn=await mkdtemp(path.join(tmpdir(),'chess-client-'))
      const cwd=path.join(turn,'work'),temp=path.join(turn,'tmp')
      await mkdir(cwd)
      await mkdir(temp)
      // An empty repository here: clients climb from where they work to the first
      // one, and the user's own folder may be one, with its remote and its files.
      for(const inner of ['objects','refs/heads']) await mkdir(path.join(turn,'.git',inner),{recursive:true})
      await writeFile(path.join(turn,'.git','HEAD'),'ref: refs/heads/main\n')
      ran=await run(command(connection,cwd),cwd,{TEMP:temp,TMP:temp,TMPDIR:temp,...env},timeout,signal,terminate)
    } finally {
      // Each on its own: a seat that fails to close must not keep the folder.
      dirty=await cleanAll([['plaza',()=>connection?.close()],
        ['carpeta_del_cliente',()=>turn && rm(turn,{recursive:true,force:true,maxRetries:8,retryDelay:250})]])
      if(dirty.length) clean=false
      // With no turn to report it on, it is said at once.
      if(dirty.length && !ran) log({limpieza_fallida:dirty})
    }
    // A folder that cannot be removed means something is still running in it.
    if(dirty.includes('carpeta_del_cliente')) ran.leftover=true
    const room=await game()
    const {failed,...numbers}=usage(kind,ran.output)
    const why=reason(ran,failed)
    log({ply:ply+1,color,client:kind,move:uci(room.moves[ply]),seconds:Math.round((Date.now()-started)/1000),
      ...(dirty.length?{limpieza_fallida:dirty}:{}),
      ...numbers,...(why?{error:why,exit:Number.isInteger(ran.code)?ran.code:null}:{})})
    // Whatever was left behind could reach the next seat: serve no more.
    if(ran.unkilled) {clean=false;log({stopped:'no_se_pudo_terminar'});break}
    if(ran.leftover) {clean=false;log({stopped:'el_cliente_dejo_algo_en_marcha'});break}
    if(dirty.length) {log({stopped:'limpieza_incompleta'});break}
    // Anything besides reading, moving and answering is not part of a turn.
    if(numbers.otherActions) {log({stopped:'el_cliente_hizo_algo_mas'});break}
    if(room.moves.length!==ply+1) {log({stopped:'no_se_jugo_exactamente_una_jugada'});break}
  }
  const room=await game()
  return {clean,moves:room.moves.map(uci),result:['*','1-0','0-1','1/2-1/2'].includes(room.result)?room.result:null}
}
