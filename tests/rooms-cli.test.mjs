import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {limitRequests} from '../multiplayer.mjs'

const script=fileURLToPath(new URL('../multiplayer.mjs',import.meta.url))
const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const options={timeout:30000}
const host='127.0.0.1'

async function fixture(t) {
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'rooms-cli-test-'))
  const children=[]
  t.after(async()=>{
    for(const {child,closed} of children) {
      if(child.stdin.writable) child.stdin.end('stop\n')
      if(child.connected) child.disconnect()
      await closed
    }
    await rm(directory,{recursive:true,force:true})
  })
  async function launch({occupied=false,filename=script,service=false}={}) {
    const reservation=createServer()
    reservation.listen(0,host)
    await once(reservation,'listening')
    const {port}=reservation.address()
    if(occupied) t.after(()=>reservation.close())
    else await new Promise(resolve=>reservation.close(resolve))
    const args=service?[filename,'--service',String(port)]:[filename,String(port)]
    const child=spawn(process.execPath,args,{windowsHide:true,stdio:service?['pipe','pipe','pipe','ipc']:'pipe',
      env:{...process.env,CHESS_ROOMS_DIR:directory}})
    const closed=once(child,service?'exit':'close')
    children.push({child,closed})
    let stderr=''
    child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk})
    const base='http://'+host+':'+port
    if(!occupied) {
      const [first]=await Promise.race([once(child.stdout,'data'),closed])
      assert.equal(String(first).trim(),'Local '+base+'/',stderr)
    }
    return {base,child,closed,port,get stderr(){return stderr}}
  }
  return launch
}

test('La CLI resuelve dist incluso con otra capitalización en Windows. Revalida estáticos, nunca la API',options,async t=>{
  const launch=await fixture(t)
  const filename=process.platform==='win32'
    ?script[0].toLowerCase()+script.slice(1).replace(/chess-academy-web/i,'CHESS-ACADEMY-WEB')
    :script
  const {base,child,closed}=await launch({filename})
  for(const path of ['/','/bundle.css','/app.js','/credits']) {
    const first=await fetch(base+path)
    assert.equal(first.status,200,path)
    assert.equal(first.headers.get('cache-control'),'private, no-cache')
    const tag=first.headers.get('etag')
    assert.match(tag,/^"[^"]+"$/)
    const body=await first.text()
    if(path==='/') assert.match(body,/<meta name="chess-rooms" content="local">/)
    const cached=await fetch(base+path,{headers:{'If-None-Match':'W/'+tag}})
    assert.equal(cached.status,304)
    assert.equal(await cached.text(),'')
    const stale=await fetch(base+path,{headers:{'If-None-Match':'"stale"'}})
    assert.equal(stale.status,200)
    assert.equal(await stale.text(),body)
  }
  const escape=await fetch(base+'/%2E%2E%2Fpackage.json')
  assert.equal(escape.status,404)
  const api=await fetch(base+'/api/rooms',{headers:{'X-Player':'f'.repeat(64),Origin:base,'If-None-Match':'*'}})
  assert.equal(api.status,200)
  assert.equal(api.headers.get('cache-control'),'no-store')
  assert.equal(api.headers.get('etag'),null)
  assert.deepEqual(await api.json(),{rooms:[]})
  const stats=once(child.stdout,'data')
  child.stdin.write('stats\r\n')
  const [data]=await stats
  assert.deepEqual(JSON.parse(data),{GET:1,POST:0,upgrades:0,connected:0,actions:0})
  child.stdin.write('stop\n')
  assert.deepEqual(await closed,[0,null])
})

test('La CLI termina al cerrar la tubería, sin enviar una orden',options,async t=>{
  const launch=await fixture(t)
  const {child,closed}=await launch()
  child.stdin.end()
  assert.deepEqual(await closed,[0,null])
})

test('El modo --service sobrevive al EOF y se cierra al desconectar el supervisor',options,async t=>{
  const launch=await fixture(t)
  const {base,child,closed}=await launch({service:true})
  await new Promise(resolve=>child.stdin.end(resolve))
  await new Promise(resolve=>setTimeout(resolve,100))
  const response=await fetch(base+'/')
  assert.equal(response.status,200)
  await response.text()
  child.disconnect()
  assert.deepEqual(await closed,[0,null])
})

test('La CLI acepta stop partido en dos sin salto de línea ni EOF',options,async t=>{
  const launch=await fixture(t)
  const {child,closed}=await launch()
  child.stdin.write('st')
  child.stdin.write('op')
  assert.deepEqual(await closed,[0,null])
})

test('Un puerto ocupado produce un aviso breve y un estado de salida de error',options,async t=>{
  const launch=await fixture(t)
  const client=await launch({occupied:true})
  assert.deepEqual(await client.closed,[1,null])
  assert.match(client.stderr,new RegExp('puerto '+client.port+'.*ocupado'))
  assert.doesNotMatch(client.stderr,/\n\s*at |EADDRINUSE|Error:|rooms\.sqlite|multiplayer\.mjs/)
})

test('Dos procesos con la misma base solo pueden confirmar una jugada por revisión',options,async t=>{
  const launch=await fixture(t)
  const one=await launch(),two=await launch()
  async function post({base},player,path,body) {
    const response=await fetch(base+'/api/rooms'+path,{method:'POST',
      headers:{'X-Player':player.repeat(64),Origin:base,'Content-Type':'application/json'},
      body:JSON.stringify(body)})
    return {status:response.status,data:await response.json()}
  }
  const waiting=await post(one,'a','',{color:'w'})
  const path='/'+waiting.data.code
  const joined=await post(two,'b',path+'/join',{})
  assert.equal(joined.data.state,'active')
  const {revision}=joined.data
  const attempts=[
    ()=>post(one,'a',path+'/move',{revision,uci:'e2e4'}),
    ()=>post(two,'a',path+'/move',{revision,uci:'d2d4'})
  ]
  const results=await Promise.all(attempts.map(submit=>submit()))
  assert.equal(results.filter(r=>r.status===200).length,1)
  const other=results.findIndex(r=>r.status!==200)
  let rejected=results[other]
  // An fsync can outlast the server's 150 ms lock budget. After both
  // requests return, the same revision must then be conclusively stale.
  if(rejected.status===503) {
    assert.deepEqual(rejected.data,{error:'busy'})
    rejected=await attempts[other]()
  }
  assert.deepEqual(rejected,{status:409,data:{error:'stale'}})
  const accepted=results.find(r=>r.status===200).data
  assert.equal(accepted.moves.length,1)
  assert.equal(accepted.revision,revision+1)
  assert.deepEqual((await post(two,'a',path+'/join',{})).data,accepted)
})

const limited={status:429,message:'rate_limit'}
test('Los reintentos rechazados por jugador no agotan ni el cupo compartido ni las demás acciones',()=>{
  let time=0
  const limit=limitRequests(()=>time)
  for(const [action,max] of [['create',12],['join',40],['subscribe',60]]) {
    for(let i=0;i<max;i++) limit('playerA',action)
    for(let i=0;i<250;i++) assert.throws(()=>limit('playerA',action),limited)
    limit('playerB',action)
  }
  for(let i=12+40+60;i<600;i++) limit('playerA','read')
  for(let i=0;i<3000;i++) assert.throws(()=>limit('playerA','read'),limited)
  limit('playerB','move')
  time=59_999
  assert.throws(()=>limit('playerA','move'),limited)
  time=60_000
  limit('playerA','move')
  limit('playerA','join')
})

test('Los topes del proceso acotan identidades cambiantes y los upgrades no agotan el presupuesto HTTP',()=>{
  for(const [action,max,personal] of [['create',100,12],['join',240,40],['read',3000,600],['upgrade',240,240]]) {
    const limit=limitRequests(()=>0)
    for(let i=0;i<max;i++) limit('p'+Math.floor(i/personal),action)
    assert.throws(()=>limit('fresh',action),limited)
    if(action!=='read') limit('fresh','move')
  }
})

test('Las acciones comparten cuota por jugador entre HTTP y WebSocket sin bloquear consultas ni al rival',()=>{
  const limit=limitRequests(()=>0)
  for(let i=0;i<120;i++) limit('playerA',i%2?'move':'offer')
  for(const action of ['move','resign','claim','offer','accept','decline','archive'])
    assert.throws(()=>limit('playerA',action),limited)
  limit('playerA','read')
  limit('playerB','move')
})
