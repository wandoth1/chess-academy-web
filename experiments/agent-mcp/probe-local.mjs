// Runs the read probe in workerd on 127.0.0.1. Nothing is published.
//   $env:PROBE_KEY = <43 to 128 letters, digits, - or _>; node probe-local.mjs [--port 4490] [--minutes 15]
import {probeKey} from './clean-start.mjs'
import {randomBytes} from 'node:crypto'
import {parseArgs} from 'node:util'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from '../../node_modules/esbuild/lib/main.js'
import {Miniflare,convertV4MiniflareOptions} from '../../node_modules/miniflare/dist/src/index.js'
import {hashKey,route} from './probe-handler.mjs'
import {ownSignals} from './cleanup.mjs'

export const newKey=()=>randomBytes(32).toString('base64url')

export async function startProbe({key,expires=Date.now()+15*60000,port=0,perMinute=60,bindings}) {
  const bundle=await build({entryPoints:[fileURLToPath(new URL('probe-worker.mjs',import.meta.url))],bundle:true,
    write:false,format:'esm',platform:'neutral',mainFields:['module','main'],conditions:['workerd','worker','browser']})
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,
    compatibilityDate:'2026-09-01',host:'127.0.0.1',port,cf:false,inspectorPort:undefined,
    bindings:bindings??{PROBE_KEY_SHA256:await hashKey(key),PROBE_KEY_EXPIRES:String(expires),
      PROBE_PER_MINUTE:String(perMinute)},
    // It has nothing to call; make sure it could not anyway.
    outboundService:()=>new Response(null,{status:403})}))
  let url
  try {url=new URL(route,await mf.ready)}
  catch(error) {
    await mf.dispose().catch(()=>{})
    throw error
  }
  return {url:url.href,size:bundle.outputFiles[0].contents.length,close:()=>mf.dispose()}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {values}=parseArgs({options:{port:{type:'string',default:'4490'},minutes:{type:'string',default:'15'}}})
  const key=probeKey,minutes=Number(values.minutes),port=Number(values.port)
  // The key is never printed nor taken from the command line.
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(key??'')) throw Error('Define PROBE_KEY (43 a 128 caracteres: letras, cifras, - o _)')
  if(!(minutes>0 && minutes<=120) || !Number.isInteger(port) || port<1024 || port>65535) throw Error('Puerto o minutos no válidos')
  const probe=await startProbe({key,expires:Date.now()+minutes*60000,port})
  console.log('Sonda de solo lectura en '+probe.url+' durante '+minutes+' min. Escribe stop y pulsa Intro para cerrar.')
  const limit=setTimeout(()=>process.stdin.destroy(),minutes*60000)
  ownSignals(()=>process.stdin.destroy())
  process.stdin.setEncoding('utf8')
  try {
    for await(const input of process.stdin) if(input.trim()==='stop') break
  } catch {}
  clearTimeout(limit)
  await probe.close()
  process.stdin.destroy()
}
