import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {readFile,mkdir,mkdtemp} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {buildSites} from './build-sites.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
export async function previewSites({port=0,artifacts,directory}={}) {
  artifacts??=await buildSites()
  await mkdir(path.join(root,'outputs'),{recursive:true})
  directory??=await mkdtemp(path.join(root,'outputs','sites-data-'))
  const config=convertV4MiniflareOptions({
    name:'academy',host:'127.0.0.1',port,cf:false,verbose:false,inspectorPort:undefined,
    compatibilityDate:'2026-09-01',modules:true,scriptPath:artifacts.worker,
    d1Databases:{DB:'academy-local'},assets:{directory:artifacts.client,binding:'ASSETS',
      routerConfig:{has_user_worker:true}},
    outboundService:()=>new Response(null,{status:403})
  })
  const mf=new Miniflare({...config,resourcePersistencePath:directory,
    enableDevRegistry:false,telemetry:{enabled:false},logRequests:false})
  try {
    const url=await mf.ready
    const db=await mf.getD1Database('DB')
    for(const [table,file] of [['chess_rooms','0000_chess.sql'],['chess_review','0001_review.sql'],
      ['chess_invites','0002_invites.sql'],['chess_review','0003_review_session.sql'],
      ['chess_spectators','0004_spectators.sql'],['chess_spectator_daily','0005_spectator_daily.sql']]) {
      if(file==='0003_review_session.sql') {
        if(await db.prepare("SELECT 1 FROM pragma_table_info('chess_review') WHERE name='session_id'").first()) continue
      } else if(await db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").bind(table).first()) continue
      const schema=await readFile(path.join(root,'drizzle',file),'utf8')
      await db.batch(schema.split('--> statement-breakpoint').map(stmt=>db.prepare(stmt.trim())))
    }
    return {mf,db,url,artifacts,directory}
  } catch(error) {
    await mf.dispose()
    throw error
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port=Number(process.argv[2]??4476)
  if(!Number.isInteger(port)||port<1024||port>65535) throw Error('Puerto no válido')
  const {mf,url}=await previewSites({port,directory:path.join(root,'outputs','sites-local-'+port)})
  try {
    console.log('Chess Academy · '+url+' · stop para salir')
    process.stdin.setEncoding('utf8')
    for await(const input of process.stdin) if(input.trim()==='stop') break
  } finally {await mf.dispose()}
}
