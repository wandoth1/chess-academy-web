import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {readFile,realpath} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'

const root=fileURLToPath(new URL('.',import.meta.url))
const dist=await realpath(path.join(root,'dist'))
const mime={html:'text/html; charset=utf-8',js:'text/javascript',json:'application/json',
  wasm:'application/wasm',css:'text/css',svg:'image/svg+xml',webmanifest:'application/manifest+json',
  png:'image/png',woff2:'font/woff2',txt:'text/plain; charset=utf-8'}

async function assets(req) {
  const name=new URL(req.url).pathname
  if(!['GET','HEAD'].includes(req.method) || name.includes('/.') || /[%:\\]/.test(name))
    return new Response(null,{status:404})
  try {
    const file=await realpath(path.join(dist,name==='/'?'index.html':name==='/credits'?'credits.html':name))
    const type=mime[path.extname(file).slice(1)]
    if(!file.startsWith(dist+path.sep)||!type) throw Error()
    let content=await readFile(file)
    if(file===path.join(dist,'index.html')) content=content.toString().replace('<head>',
      '<head>\n  <meta name="chess-rooms" content="edge">')
    const tag='"'+createHash('sha256').update(content).digest('base64url')+'"'
    const headers={'Content-Type':type,ETag:tag,'Cache-Control':'private, no-cache',
      'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'}
    if(req.headers.get('if-none-match')===tag) return new Response(null,{status:304,headers})
    return new Response(req.method==='HEAD'?null:content,{headers})
  } catch {return new Response(null,{status:404})}
}

// Each action has a shared classroom allowance (45 pupils and one retry)
// and a separate, smaller allowance per player. PEER covers all endpoints.
export const edgeLimits=Object.freeze({PEER:300,ENTRY:36,CLASSROOM:90})

// Deliberately local. No remote bindings, network fallback, account or Wrangler.
export function simulate({port=0,directory=path.join(root,'outputs','edge-local-'+port),test=false}={}) {
  const config=convertV4MiniflareOptions({
    name:'academy',host:'127.0.0.1',port,inspectorPort:undefined,cf:false,verbose:false,
    modulesRoot:root,modules:['server/edge-worker.mjs','server/room-rules.mjs','dist/game.js',
      'server/review-protocol.mjs','dist/review-board.js',
      'dist/language.js','dist/room-game.js','dist/clock.js','dist/vendor/chess.js'].map(file=>({type:'ESModule',path:path.join(root,file)})),
    compatibilityDate:'2026-09-01',bindings:{LOCAL_ONLY:'1'},
    serviceBindings:{ASSETS:assets},outboundService:()=>new Response(null,{status:403}),
    durableObjects:{GAMES:{className:'ChessRoom',useSQLite:true},PLAYERS:{className:'PlayerIndex',useSQLite:true}},
    ratelimits:{PEER:{namespace_id:'2001',simple:{limit:edgeLimits.PEER,period:60}},
      ENTRY:{namespace_id:'2002',simple:{limit:edgeLimits.ENTRY,period:60}},
      CLASSROOM:{namespace_id:'2003',simple:{limit:edgeLimits.CLASSROOM,period:60}}}
  })
  return new Miniflare({...config,resourcePersistencePath:directory,
    unsafeInspectDurableObjects:test,
    enableDevRegistry:false,telemetry:{enabled:false},logRequests:false})
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port=Number(process.argv[2]??4471)
  if(!Number.isInteger(port)||port<1024||port>65535) throw Error('Puerto no válido')
  const mf=simulate({port})
  try {
    console.log('Chess Academy · '+await mf.ready+' · stop para salir')
    process.stdin.setEncoding('utf8')
    for await(const input of process.stdin) if(input.trim()==='stop') break
  } finally {await mf.dispose()}
}
