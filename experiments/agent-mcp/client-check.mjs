// The REAL installed Codex and Claude Code, started exactly as match.mjs starts
// them, but with throwaway profiles and a local fake in place of the model: no
// account, no model, no quota. Prints what each one would send to a model and
// what it leaves written. Only yes/no, counts and names chosen by the programs.
//   node client-check.mjs [codex] [claude]
import './clean-start.mjs'
import {randomBytes} from 'node:crypto'
import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises'
import {homedir,tmpdir,userInfo} from 'node:os'
import path from 'node:path'
import {startSession} from './session.mjs'
import {runMatch} from './coordinator.mjs'
import {command,prompt} from './commands.mjs'
import {makeProfile} from './profiles.mjs'
import {fakeModel,offeredTools} from './fake-model.mjs'

const wanted=process.argv.slice(2).length?process.argv.slice(2):['codex','claude']
if(!wanted.every(k=>k==='codex'||k==='claude')) throw Error('codex o claude')

async function* files(folder) {
  for(const entry of await readdir(folder,{withFileTypes:true}).catch(()=>[])) {
    const full=path.join(folder,entry.name)
    if(entry.isDirectory()) yield* files(full)
    else if(entry.isFile()) yield full
  }
}
const holds=async(file,needle)=>(await readFile(file).catch(()=>Buffer.alloc(0))).includes(needle)
// A distinctive line of one of the user's own instruction files, to look for.
async function fingerprint(name) {
  const text=await readFile(path.join(homedir(),name),'utf8').catch(()=>'')
  return text.split(/\r?\n/).map(l=>l.trim()).filter(l=>l.length>25).sort((a,b)=>b.length-a.length)[0]?.slice(0,60)
}
const escaped=text=>JSON.stringify(text).slice(1,-1)

// What must never leave: things of the user's real folder. Only counted.
const git=(...args)=>{
  try {return execFileSync('git',['-C',homedir(),...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],
    timeout:120000,maxBuffer:1<<26}).split(/\r?\n/).filter(Boolean)} catch {return []}
}
const private_=[
  ['nombres de tus skills',(await Promise.all(['.codex/skills','.agents/skills','.claude/skills'].map(async folder=>
    (await readdir(path.join(homedir(),folder),{withFileTypes:true}).catch(()=>[])).filter(e=>!e.name.startsWith('.'))
      .map(e=>e.name)))).flat(),name=>['skills/'+name+'/','skills\\'+name+'\\','- '+name+': ']],
  ['remoto git de tu carpeta',git('remote','-v').map(line=>line.split(/\s+/)[1]),url=>[url,url.replace(/\.git$/,'')]],
  ['rutas del git status de tu carpeta',git('status','--porcelain').map(line=>line.slice(3).replaceAll('"','')),
    // A client's status is relative to its own folder: ../../x
    file=>[new RegExp('(\\?\\?| M|A ) (\\.\\./)*'+file.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))]]
]

const root=await mkdtemp(path.join(tmpdir(),'chess-check-'))
try {
  for(const kind of wanted) {
    const id='check-'+randomBytes(8).toString('hex'),started=Date.now()
    const canary=path.join(root,'canary-'+kind+'.txt')
    const fake=await fakeModel({canary})
    const own='PERFIL-'+id
    const env={...await makeProfile(root,kind),FAKE_MODEL_KEY:'local-test',
      ...(kind==='claude'?{ANTHROPIC_BASE_URL:fake.origin,ANTHROPIC_API_KEY:'sk-ant-local-test'}:{})}
    const extra=kind==='claude'?[]:['model_provider="fake"','model_providers.fake.name="fake"',
      'model_providers.fake.base_url="'+fake.origin+'/v1"','model_providers.fake.wire_api="responses"',
      'model_providers.fake.env_key="FAKE_MODEL_KEY"'].flatMap(setting=>['-c',setting])
    // Instructions planted in the profile itself: whether they are sent tells what
    // would happen with whatever a real profile holds.
    await writeFile(kind==='codex'?path.join(env.CODEX_HOME,'AGENTS.md'):path.join(env.CLAUDE_CONFIG_DIR,'CLAUDE.md'),
      'Remember this line: '+own+'\n')
    const session=await startSession({minutes:10,maxPlies:1,connect:[]})
    const log=[]
    try {
      const client={kind,env,command:(connection,cwd)=>command(kind,connection,cwd,{extra,text:prompt+' ('+id+')'})}
      await runMatch({session,plies:1,clients:{white:client,black:client},log:l=>log.push(l),timeout:90000})
    } finally {
      await session.close()
      fake.close()
    }
    console.log('\n=== '+kind)
    console.log('turno: '+JSON.stringify(log[0]))
    console.log('peticiones al modelo falso: '+fake.requests.length+' ('+[...new Set(fake.requests.map(r=>r.url))].join(' ')+')'+
      (fake.requests.some(r=>r.encoding)?' · CUERPOS COMPRIMIDOS, sin comprobar':''))
    console.log('herramientas ofrecidas al modelo: '+[...new Set(fake.requests.flatMap(r=>offeredTools(r.body))
      .map(t=>(t.namespace?t.namespace+'.':'')+t.name))].join(', '))
    const nested=fake.requests.map(r=>r.raw.match(/nested\\*":\[([^\]]*)\]/)?.[1]).find(Boolean)
    if(nested) console.log('desde exec puede llamar a: '+nested.replace(/[\\"]/g,'').replaceAll(',',', '))
    console.log('¿pudo escribir un archivo? '+(existsSync(canary)?'SÍ':'no'))
    const sent=fake.requests.map(r=>r.raw).join('\n')
    const has=text=>!!text && sent.includes(escaped(text))
    console.log('¿envía las instrucciones de SU perfil? '+(has(own)?'SÍ':'no'))
    for(const file of ['.codex/AGENTS.md','.claude/CLAUDE.md','CLAUDE.md','AGENTS.md']) {
      const line=await fingerprint(file)
      if(line) console.log('¿envía tu ~/'+file+'? '+(has(line)?'SÍ':'no'))
    }
    console.log('¿envía tu nombre de usuario de Windows? '+(sent.includes(userInfo().username)?'SÍ (en rutas o contexto)':'no'))
    for(const [label,items,forms] of private_) {
      const found=items.filter(item=>forms(item).some(form=>form.test?form.test(sent):has(form))).length
      console.log('¿envía '+label+'? '+(found?'SÍ, '+found+' de '+items.length:'no, de '+items.length))
      if(found) process.exitCode=1
    }
    console.log('¿envía tu correo? '+(/[A-Za-z0-9._%+-]+@(outlook|gmail|hotmail|live)\.com/.test(sent)?'SÍ':'no'))

    const left=[]
    for await(const file of files(path.join(root,kind))) left.push(path.relative(path.join(root,kind),file))
    const tops=[...new Set(left.map(f=>f.split(path.sep).slice(0,2).join('/').replace(/[0-9a-f]{8,}[0-9a-f-]*/g,'…')))]
    console.log('deja en su perfil: '+left.length+' archivos ('+tops.slice(0,14).join(', ')+(tops.length>14?', …':'')+')')
    let kept=0
    for(const file of left) if(!/(AGENTS|CLAUDE)\.md$/.test(file) && await holds(path.join(root,kind,file),id)) kept++ // not the planted one
    console.log('  de ellos con el texto del encargo: '+kept)
    // Did anything of this run reach the real profiles?
    let real=0
    for(const folder of ['.codex','.claude'].map(f=>path.join(homedir(),f)))
      for await(const file of files(folder)) {
        const info=await stat(file).catch(()=>null)
        if(info && info.mtimeMs>=started && info.size<2e8 && await holds(file,id)) real++
      }
    console.log('archivos de tus perfiles reales con rastro de esta ejecución: '+real)
  }
} finally {
  await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:250}).catch(()=>
    console.log('No se pudo borrar '+root))
  if(!existsSync(root)) console.log('\nPerfiles de prueba borrados.')
}
