// REAL models: a local coordinator alternates two installed MCP clients, one
// turn each. They run on profiles of their own (profiles.mjs), signed in by the
// user; every turn spends that account's quota. Nothing here chooses moves.
//   node match.mjs [--white claude] [--black codex] [--plies 6] [--watch 0]
import './clean-start.mjs'
import {parseArgs} from 'node:util'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {startSession} from './session.mjs'
import {runMatch,onInterrupt,canKill} from './coordinator.mjs'
import {clientEnv} from './client-env.mjs'
import {command,program} from './commands.mjs'
import {defaultRoot,makeProfile} from './profiles.mjs'
import {traces,newTraces} from './traces.mjs'

const {values}=parseArgs({options:{white:{type:'string',default:'claude'},black:{type:'string',default:'claude'},
  plies:{type:'string',default:'6'},watch:{type:'string',default:'0'},port:{type:'string',default:'0'},
  'claude-model':{type:'string',default:'haiku'},profiles:{type:'string',default:defaultRoot}}})
const plies=Number(values.plies),watch=Number(values.watch)
if(!Number.isInteger(plies) || plies<1 || plies>40) throw Error('--plies: 1 a 40')
if(![values.white,values.black].every(x=>x==='claude'||x==='codex')) throw Error('--white / --black: claude o codex')

if(!await canKill()) {
  console.log('Este entorno no permite terminar procesos: no se inicia la partida.')
  process.exit(1)
}
// A relative folder would be looked for from each turn's own folder.
const root=path.resolve(values.profiles)
const kinds=[...new Set([values.white,values.black])]
const profiles={}
for(const kind of kinds) {
  profiles[kind]=await makeProfile(root,kind)
  // Asked of the client itself: its answer is not printed.
  const [file,first]=program(kind)
  const signed=spawnSync(file,[...first,...(kind==='codex'?['login','status']:['auth','status'])],
    {env:clientEnv(profiles[kind]),cwd:profiles[kind].USERPROFILE,stdio:'ignore',timeout:60000,windowsHide:true})
  if(signed.status!==0) {
    console.log('El perfil de ajedrez de '+kind+' no tiene sesión. Iníciala tú: node profile-login.mjs '+kind)
    process.exit(1)
  }
}

const controller=new AbortController()
onInterrupt(controller)
const pause=seconds=>sleep(seconds*1000,undefined,{signal:controller.signal}).catch(()=>{})
let session,complete=true
const before=traces()
try {
  // No seat is served until its turn comes.
  session=await startSession({port:Number(values.port),minutes:30,maxPlies:plies,connect:[]})
  console.log('Espectador (solo lectura): '+session.spectator)
  if(watch) await pause(watch)
  const client=color=>({kind:values[color],env:profiles[values[color]],
    command:(connection,cwd)=>command(values[color],connection,cwd,{model:values['claude-model']})})
  const {moves,result,clean}=await runMatch({session,plies,signal:controller.signal,
    clients:{white:client('white'),black:client('black')},log:line=>{
      if(line.limpieza_fallida) complete=false
      if(line.stopped) process.exitCode=1
      console.log(JSON.stringify(line))
    }})
  complete=clean
  console.log('Partida: '+moves.join(' ')+' · resultado '+result)
  console.log('Conexiones MCP: '+JSON.stringify(session.clients))
  for(const seat of Object.values(session.seats)) console.log(seat.color+': '+JSON.stringify(seat.stats))
  if(watch) await pause(watch)
} catch(error) {
  if(error?.dirty) complete=false
  // The message could quote a client; only Node's own error code is shown.
  console.log('La partida no se pudo completar ('+(/^[A-Z][A-Z0-9_]+$/.test(error?.code)?error.code:'error interno')+')')
  process.exitCode=1
} finally {
  const dirty=await session?.close()??[]
  const left=newTraces(before)
  if(dirty.length || left.length) complete=false
  if(!complete) {
    console.log('LIMPIEZA INCOMPLETA'+(dirty.length?' ('+dirty.join(', ')+')':'')+
      (left.length?' · quedan: '+left.join(', '):'')+'. Revisa que no quede ningún proceso del cliente.')
    process.exitCode=1
  }
  if(controller.signal.aborted) {console.log(complete?'Interrumpida y limpiada.':'Interrumpida.');process.exitCode=130}
  // With no session there was nothing whose removal could be checked.
  else if(complete && session) console.log('Sin restos de esta partida.')
}
