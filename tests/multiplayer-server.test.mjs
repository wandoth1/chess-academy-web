import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {request} from 'node:http'
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createServer} from '../multiplayer.mjs'
import {updateRoomGame} from '../dist/room-game.js'

const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const identity=()=>randomBytes(32).toString('hex')
const a=identity(),b=identity(),c=identity()
const fields=['code','color','state','revision','moves','result','reason','updatedAt','createdAt'].sort()
const route='/api/rooms'
const fail=(result,error,status)=>assert.deepEqual(result,{status,data:{error}})

// Each test owns a fresh database and an ephemeral loopback port. A restart
// opens the same file with a new HTTP listener and no in-memory state.
async function setup(t) {
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'rooms-test-'))
  let server,base
  async function stop() {
    if(!server?.listening) return
    await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))
  }
  t.after(async()=>{
    await stop()
    await rm(directory,{recursive:true,force:true})
  })
  async function restart() {
    await stop()
    server=createServer({directory})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    base='http://127.0.0.1:'+server.address().port
  }
  await restart()
  async function call(id,suffix='',data) {
    const headers={'X-Player':id,Origin:base,'Sec-Fetch-Site':'same-origin'}
    const method=data===undefined?'GET':'POST'
    if(method==='POST') headers['Content-Type']='application/json; charset=utf-8'
    const response=await fetch(base+route+suffix,{method,headers,body:JSON.stringify(data)})
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal(response.headers.get('access-control-allow-origin'),null)
    return {status:response.status,data:await response.json()}
  }
  async function ok(id,suffix,data) {
    const reply=await call(id,suffix,data)
    assert.equal(reply.status,200,JSON.stringify(reply.data))
    for(const room of reply.data.rooms?[...reply.data.rooms,...(reply.data.pending??[])]:[reply.data]) {
      assert.deepEqual(Object.keys(room).sort(),fields)
      assert.doesNotThrow(()=>updateRoomGame(null,room))
    }
    return reply.data
  }
  async function active() {
    const {code}=await ok(a,'',{color:'w'})
    return ok(b,'/'+code+'/join',{})
  }
  async function play(room,line) {
    for(const uci of line) {
      const {code,revision,moves}=room
      room=await ok(moves.length%2?b:a,'/'+code+'/move',{revision,uci})
      assert.equal(room.revision,revision+1)
      assert.deepEqual(room.moves,[...moves,uci])
    }
    return room
  }
  return {call,ok,restart,stop,active,play,directory,get base(){return base}}
}

test('El servidor local sirve la academia e identifica el modo multijugador solo en su respuesta',async t=>{
  const {base}=await setup(t)
  const marker='<meta name="chess-rooms" content="local">'
  const original=await readFile(new URL('../dist/index.html',import.meta.url),'utf8')
  assert.ok(!original.includes(marker))
  for(const url of [base+'/',base+'/index.html?lang=en',base.replace('127.0.0.1','localhost')+'/']) {
    const response=await fetch(url)
    assert.equal(response.status,200)
    assert.equal((await response.text()).replace('\n  '+marker,''),original)
  }
  for(const [path,type] of [['/credits','text/html'],['/app.js','text/javascript'],
    ['/bundle.css','text/css'],['/vendor/stockfish.wasm','application/wasm'],
    ['/manifest.webmanifest','application/manifest+json']]) {
    const reply=await fetch(base+path,{method:'HEAD'})
    assert.ok(reply.headers.get('content-type').startsWith(type),path)
  }
  for(const path of ['/multiplayer.mjs','/outputs/rooms/rooms.sqlite','/%2e%2e%2fpackage.json','/package.json']) {
    const reply=await fetch(base+path)
    assert.equal(reply.status,404)
  }
})

test('Un código reserva una plaza por identidad y no permite ver la sala ajena',async t=>{
  const {ok,call}=await setup(t)
  const waiting=await ok(a,'',{color:'b'})
  assert.equal(waiting.state,'waiting')
  assert.equal(waiting.color,'b')
  assert.match(waiting.code,/^[A-HJ-NP-Z2-9]{6}$/)
  const path='/'+waiting.code
  const entered='/'+encodeURIComponent(' '+waiting.code.slice(0,3).toLowerCase()+'- '+waiting.code.slice(3)+' ')
  assert.deepEqual(await ok(a,entered+'/join',{}),waiting)
  assert.deepEqual(await ok(a.toUpperCase(),entered),waiting)
  assert.deepEqual(await ok(a),{rooms:[waiting]})
  assert.deepEqual(await ok(b),{rooms:[]})
  fail(await call(b,path),'forbidden',403)
  fail(await call(a,path+'/move',{revision:waiting.revision,uci:'e2e4'}),'state',409)
  fail(await call(b,path+'/join',{color:'b'}),'invalid',400)
  const trials=await Promise.all([call(b,entered+'/join',{}),call(c,path+'/join',{})])
  const index=trials.findIndex(r=>r.status===200)
  assert.ok(index>=0)
  const player=[b,c][index],other=[c,b][index],room=trials[index].data
  fail(trials[1-index],'full',409)
  assert.equal(room.color,'w')
  assert.equal(room.state,'active')
  assert.equal(room.revision,waiting.revision+1)
  assert.deepEqual(await ok(player,path+'/join',{}),room)
  assert.deepEqual(await ok(a,path),{...room,color:'b'})
  assert.deepEqual(await ok(other),{rooms:[]})
  fail(await call(other,path+'/resign',{revision:room.revision}),'forbidden',403)
  fail(await call(a,path+'/cancel',{revision:room.revision}),'state',409)
  assert.deepEqual(await ok(player,path),room)
})

test('El servidor valida turno, jugada y revisión, incluso con dos escrituras simultáneas y tras reiniciar',async t=>{
  const {ok,call,active,restart,stop,directory}=await setup(t)
  const room=await active(),path='/'+room.code,{revision}=room
  fail(await call(b,path+'/move',{revision,uci:'e7e5'}),'turn',409)
  fail(await call(a,path+'/move',{revision,uci:'e2e5'}),'illegal',422)
  fail(await call(a,path+'/move',{revision,uci:'e2e4q'}),'illegal',422)
  fail(await call(a,path+'/move',{revision,uci:'e2e4',color:'w'}),'invalid',400)
  fail(await call(a,path+'/claim',{revision}),'illegal',422)
  fail(await call(c,path+'/move',{revision,uci:'e2e4'}),'forbidden',403)
  const results=await Promise.all(['e2e4','d2d4'].map(uci=>call(a,path+'/move',{revision,uci})))
  const accepted=results.find(r=>r.status===200).data
  fail(results.find(r=>r.status!==200),'stale',409)
  assert.equal(accepted.moves.length,1)
  assert.equal(accepted.revision,revision+1)
  assert.ok(accepted.updatedAt>room.updatedAt)
  await restart()
  assert.deepEqual(await ok(a,path),accepted)
  assert.deepEqual(await ok(b),{rooms:[{...accepted,color:'b'}]})
  fail(await call(a,path+'/move',{revision,uci:accepted.moves[0]}),'stale',409)
  const resigned=await ok(a,path+'/resign',{revision:accepted.revision})
  assert.equal(resigned.state,'finished')
  assert.equal(resigned.result,'0-1')
  assert.equal(resigned.reason,'resign')
  fail(await call(b,path+'/move',{revision:resigned.revision,uci:'e7e5'}),'state',409)
  assert.deepEqual(await ok(a),{rooms:[],pending:[resigned]})
  await restart()
  assert.deepEqual(await ok(b,path),{...resigned,color:'b'})
  const ack={revision:resigned.revision}
  fail(await call(c,path+'/ack',ack),'forbidden',403)
  fail(await call(a,path+'/ack',{revision:accepted.revision}),'stale',409)
  assert.deepEqual(await ok(a,path+'/ack',ack),resigned)
  assert.deepEqual(await ok(a,path+'/ack',ack),resigned)
  assert.deepEqual(await ok(a),{rooms:[]})
  assert.deepEqual(await ok(b),{rooms:[],pending:[{...resigned,color:'b'}]})
  await stop()
  const database=await readFile(join(directory,'rooms.sqlite'))
  for(const id of [a,b]) {
    assert.ok(!database.includes(id))
    assert.ok(!database.includes(Buffer.from(id,'hex')))
  }
})

test('El mate termina la partida y una invitación cancelada no puede reactivarse',async t=>{
  const {ok,call,active,play}=await setup(t)
  const waiting=await ok(a,'',{color:'random'})
  assert.ok(['w','b'].includes(waiting.color))
  const url='/'+waiting.code
  fail(await call(c,url+'/cancel',{revision:waiting.revision}),'forbidden',403)
  const cancelled=await ok(a,url+'/cancel',{revision:waiting.revision})
  assert.equal(cancelled.state,'cancelled')
  fail(await call(b,url+'/join',{}),'cancelled',409)
  assert.deepEqual(await ok(a,url),cancelled)
  const mate=await play(await active(),['f2f3','e7e5','g2g4','d8h4'])
  assert.equal(mate.reason,'checkmate')
  assert.equal(mate.result,'0-1')
  assert.equal(mate.state,'finished')
  fail(await call(c,'/'+mate.code+'/join',{}),'finished',409)
  assert.deepEqual(await ok(a),{rooms:[],pending:[{...mate,color:'w'}]})
  fail(await call(a,'/'+mate.code+'/resign',{revision:mate.revision}),'state',409)
  assert.deepEqual(await ok(b,'/'+mate.code),mate)
})

test('La triple repetición se reclama en turno, la quinta es automática',async t=>{
  const {active,ok,call,play,restart}=await setup(t)
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  const triple=await play(await active(),[...cycle,...cycle])
  assert.equal(triple.state,'active')
  const url='/'+triple.code+'/claim',body={revision:triple.revision}
  await restart()
  fail(await call(b,url,body),'turn',409)
  const claimed=await ok(a,url,body)
  assert.equal(claimed.reason,'claim')
  assert.equal(claimed.result,'1/2-1/2')
  assert.deepEqual(await ok(b,'/'+claimed.code),{...claimed,color:'b'})
  const automatic=await play(await active(),[...cycle,...cycle,...cycle,...cycle])
  assert.equal(automatic.state,'finished')
  assert.equal(automatic.reason,'fivefold')
  assert.equal(automatic.result,'1/2-1/2')
})

// Host and chunked-transfer framing cannot be chosen freely with fetch().
function raw(base,{headers={},method='GET',path=route,chunks=[]}={}) {
  return new Promise((resolve,reject)=>{
    const req=request(base+path,{method,headers},res=>{
      let data=''
      res.setEncoding('utf8')
      res.on('data',chunk=>{data+=chunk})
      res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(data)}))
      res.on('error',reject)
    })
    req.on('error',reject)
    for(const chunk of chunks) req.write(chunk)
    req.end()
  })
}

test('La API requiere identidad y origen local y rechaza cuerpos inválidos o grandes',async t=>{
  const {base,ok,call}=await setup(t)
  const {port}=new URL(base)
  const headers={'X-Player':a,Origin:base,'Content-Type':'application/json'}
  const local='localhost:'+port
  const alternate=await raw(base,{headers:{...headers,Host:local,Origin:'http://'+local}})
  assert.deepEqual(alternate,{status:200,data:{rooms:[]}})
  fail(await raw(base),'forbidden',403)
  fail(await raw(base,{method:'OPTIONS',headers:{Origin:'https://example.test'}}),'forbidden',403)
  for(const override of [
    {Host:'example.test:'+port,Origin:'http://example.test:'+port},
    {Host:'127.0.0.1:42'},{Origin:'http://'+local},{Origin:'null'},
    {'Sec-Fetch-Site':'cross-site'},{'X-Player':a.slice(1)},{'X-Player':'z'.repeat(64)}
  ]) {
    fail(await raw(base,{method:'POST',headers:{...headers,...override},chunks:['{"color":"w"}']}),'forbidden',403)
  }
  const post=chunks=>raw(base,{method:'POST',headers,chunks})
  fail(await post(['{']),'invalid',400)
  fail(await post(['{"color":"w"',', "moves":[]}']),'invalid',400)
  fail(await post([' '.repeat(700),' '.repeat(700),'{"color":"w"}']),'invalid',413)
  fail(await raw(base,{method:'POST',headers:{...headers,'Content-Type':'text/plain'},
    chunks:['{"color":"w"}']}),'invalid',415)
  fail(await call(a,'',{color:'x'.repeat(2048)}),'invalid',413)
  fail(await call(a,'',{color:['w']}),'invalid',400)
  fail(await call(a,'/AAAAAA'),'not_found',404)
  fail(await call(a,'/ABC0I1'),'invalid',400)
  assert.deepEqual(await ok(a),{rooms:[]})
})

test('El límite de intentos protege el acceso por código sin impedir consultar una sala propia',async t=>{
  const {call,ok}=await setup(t)
  const room=await ok(a,'',{color:'w'})
  const path='/'+room.code
  const requests=Array.from({length:41},()=>call(a,path+'/join',{}))
  const results=await Promise.all(requests)
  assert.equal(results.filter(r=>r.status===200).length,40)
  fail(results.find(r=>r.status!==200),'rate_limit',429)
  assert.deepEqual(await ok(a,path),room)
  const other=await ok(b,path+'/join',{})
  assert.equal(other.state,'active')
})

test('Si abandonan las blancas contra el rey solo, ambos reciben tablas y PGN coherente',async t=>{
  const {active,play,ok}=await setup(t)
  const line=`b2b4 h7h6 f2f3 g8f6 b4b5 f6g4 f3g4 g7g6 c2c4 c7c6 b5c6 b8c6 g2g3 a7a6 g1f3
    e7e5 f3e5 c6e5 d2d4 e5g4 c1h6 g4h6 b1c3 d7d5 c3d5 d8d5 c4d5 h8h7 a1b1 f7f6
    b1b7 h7b7 g3g4 h6g4 d1b1 g4h2 b1g6 e8d7 h1h2 f8b4 e1d1 b4d2 d1d2 a8b8 g6f6
    b7c7 f6a6 c8a6 h2h4 a6e2 f1e2 b8b3 a2b3 c7a7 h4h5 a7b7 e2f1 b7b3 d5d6 d7d6
    d2c2 d6e7 c2b3 e7d6 h5d5 d6d5`.split(/\s+/)
  const {code,revision}=await play(await active(),line)
  const before=updateRoomGame(null,await ok(a,'/'+code))
  assert.equal(before.b.fen(),'8/8/8/3k4/3P4/1K6/8/5B2 w - - 0 34')
  assert.equal(before.resignResult,'1/2-1/2')
  const end=await ok(a,'/'+code+'/resign',{revision})
  for(const view of [end,await ok(b,'/'+code)]) {
    const game=updateRoomGame(null,view)
    assert.equal(game.result,'1/2-1/2')
    assert.match(game.status,/Tablas por abandono\. Las negras no pueden dar mate\./)
    assert.match(game.b.pgn(),/1\/2-1\/2$/)
    assert.throws(()=>updateRoomGame(null,{...view,result:'0-1'}))
  }
})

test('La notación UCI distingue una subpromoción de un intento sin pieza elegida',async t=>{
  const {active,play,call,ok}=await setup(t)
  const before=await play(await active(),['a2a4','h7h5','a4a5','h5h4','a5a6','h4h3','a6b7','h3g2'])
  const {code,revision}=before
  fail(await call(a,'/'+code+'/move',{revision,uci:'b7a8'}),'illegal',422)
  const after=await play(before,['b7a8n'])
  const opponent=await ok(b,'/'+code)
  assert.deepEqual(opponent.moves,after.moves)
  assert.deepEqual(updateRoomGame(null,opponent).b.get('a8'),{type:'n',color:'w'})
})
