// Every client here is SIMULATED: the MCP SDK client driven by a script, over
// the real stdio transport, against the real Sites worker and D1 (Miniflare).
// No model plays in this file.
import './clean-start.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
import {Client} from '@modelcontextprotocol/client'
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import {createMcpHandler} from '@modelcontextprotocol/server'
import {chessServer} from './tools.mjs'
import {startSession} from './session.mjs'

const secret=()=>randomBytes(32).toString('hex')
const eras={modern:{pin:'2026-07-28'},legacy:'legacy'}

// Records credentials (only the test can) and injects faults into /move.
function network() {
  const net={secrets:new Set(),moves:0,fault:null}
  net.fetch=async(url,options)=>{
    if(options.headers['x-player']) net.secrets.add(options.headers['x-player'])
    const isMove=url.endsWith('/move')
    if(isMove) net.moves++
    const send=()=>fetch(url,options)
    return net.fault?net.fault({url,options,isMove,send}):send()
  }
  return net
}
async function connect(session,color,mode='legacy') {
  const client=new Client({name:'simulated-'+color,version:'1'},{versionNegotiation:{mode}})
  const transport=new StdioClientTransport({...session.connections[color],stderr:'pipe'})
  const log=[]
  await client.connect(transport)
  transport.stderr?.on('data',d=>log.push(String(d)))
  const raw=async(name,args={},options)=>{
    const result=await client.callTool({name,arguments:args},options)
    log.push(JSON.stringify(result))
    return result
  }
  const json=async(...a)=>JSON.parse((await raw(...a)).content[0].text)
  return {client,log,raw,read:(args,o)=>json('chess_position',args,o),move:(uci,revision)=>json('chess_move',{uci,revision}),
    close:()=>client.close()}
}
async function setup(t,options={}) {
  const net=network()
  const session=await startSession({minutes:10,fetch:net.fetch,...options})
  const clients=[]
  t.after(async()=>{
    for(const c of clients) await c.close().catch(()=>{})
    await session.close()
  })
  const open=async(color,mode)=>{
    const c=await connect(session,color,mode)
    clients.push(c)
    return c
  }
  const stored=async()=>JSON.parse((await session.db.prepare('SELECT data FROM chess_rooms WHERE code=?')
    .bind(session.code).first()).data)
  const spectate=async()=>{
    const response=await fetch(session.origin+'/api/spectators',{headers:{'x-spectator':session.spectator.split('#')[1]}})
    return {status:response.status,body:await response.json()}
  }
  return {session,net,open,stored,spectate}
}
async function playOut(white,black,line) {
  let last
  for(const [i,uci] of line.entries()) {
    const side=i%2?black:white
    const seen=await side.read()
    assert.equal(seen.your_turn,true,'turn at ply '+i)
    assert.deepEqual(seen.moves,line.slice(0,i))
    assert.ok(seen.legal_moves.includes(uci),uci+' must be legal at ply '+i)
    last=await side.move(uci,seen.revision)
    assert.equal(last.accepted,true,uci+' '+last.reason)
  }
  return last
}
const words=text=>text.split(' ')

test('transporte: listado, dos versiones del protocolo y entradas estrictas',async t=>{
  const {open,session,net}=await setup(t)
  const white=await open('white',eras.modern),black=await open('black',eras.legacy)
  assert.equal(white.client.getNegotiatedProtocolVersion(),'2026-07-28')
  assert.equal(black.client.getNegotiatedProtocolVersion(),'2025-11-25')
  for(const c of [white,black]) {
    const {tools}=await c.client.listTools()
    assert.deepEqual(tools.map(x=>x.name),['chess_position','chess_move'])
    assert.deepEqual(Object.keys(tools[0].inputSchema.properties),['wait_seconds'])
    assert.deepEqual(Object.keys(tools[1].inputSchema.properties).sort(),['revision','uci'])
    assert.ok(tools.every(x=>x.inputSchema.additionalProperties===false))
  }
  // Nothing lets an agent pick a game, a colour, a credential or a target.
  for(const extra of ['code','color','player','headers','url']) {
    const result=await white.raw('chess_move',{uci:'e2e4',revision:2,[extra]:'x'})
    assert.equal(result.isError,true,extra)
  }
  for(const bad of [{uci:'e2-e4',revision:2},{uci:'e2e4'},{uci:'e2e4',revision:-1},{uci:'e2e4',revision:2.5}])
    assert.equal((await white.raw('chess_move',bad)).isError,true)
  assert.equal((await white.raw('chess_position',{wait_seconds:26})).isError,true)
  assert.equal(net.moves,0,'a refused input never reaches the server')
  assert.deepEqual([(await white.read()).your_color,(await black.read()).your_color],['white','black'])
  assert.equal(net.secrets.size,2)
  for(const color of ['white','black']) {
    const config=await readFile(session.connections[color].config,'utf8')
    for(const s of net.secrets) assert.ok(!config.includes(s) && !session.connections[color].args.join(' ').includes(s))
    assert.ok(!config.includes(session.code))
  }
})

test('partida completa entre dos clientes simulados: al paso, promoción, enroques y mate',async t=>{
  const {open,stored,spectate,net,session}=await setup(t)
  const white=await open('white',eras.modern),black=await open('black',eras.legacy)
  const line=words('e2e4 a7a6 e4e5 d7d5 e5d6 g8f6 d6c7 b8c6 c7d8q c6d8 g1f3 e7e6 f1d3 f8e7 e1g1 e8g8 f3g5 f6e8 d1h5 b7b6 h5h7')
  const last=await playOut(white,black,line)
  assert.deepEqual([last.status,last.result,last.reason],['finished','1-0','checkmate'])
  const room=await stored()
  assert.deepEqual(room.moves,line)
  assert.equal(room.result,'1-0')
  const end=await black.read({wait_seconds:25})
  assert.deepEqual([end.status,end.legal_moves,end.your_turn],['finished',[],false])
  assert.match(end.pgn,/exd6 .*cxd8=Q\+ .*O-O O-O .*Qxh7#/)
  assert.equal((await black.move('a6a5',end.revision)).reason,'game_over')
  const seen=await spectate()
  assert.deepEqual([seen.status,seen.body.result,seen.body.moves],[200,'1-0',line])
  for(const s of net.secrets) assert.ok(!(white.log.join('')+black.log.join('')+JSON.stringify(seen)).includes(s))
  assert.equal(net.moves,line.length+1,'one request per move, plus the refused one')
  assert.equal(session.seats.white.stats.accepted+session.seats.black.stats.accepted,line.length)
})

test('turnos, plaza equivocada, ilegales, duplicadas, simultáneas y revisión vieja',async t=>{
  const {open,stored,net}=await setup(t)
  const white=await open('white'),black=await open('black')
  const w=await white.read(),b=await black.read()
  assert.deepEqual([b.your_turn,b.legal_moves],[false,[]])
  assert.equal((await black.move('e7e5',b.revision)).reason,'not_your_turn')
  assert.equal((await white.move('e2e5',w.revision)).reason,'illegal')
  assert.equal((await white.move('e7e5',w.revision)).reason,'illegal','a black piece')
  assert.equal((await white.move('e2e4',w.revision+7)).reason,'stale','a revision this seat never read')
  assert.equal((await stored()).moves.length,0)
  // The same call twice at once, and two different moves at once.
  const twice=await Promise.all([white.move('e2e4',w.revision),white.move('e2e4',w.revision)])
  assert.deepEqual(twice.map(x=>x.accepted),[true,true])
  assert.equal(twice.filter(x=>x.duplicate).length,1)
  const again=await white.move('e2e4',w.revision)
  assert.deepEqual([again.accepted,again.duplicate],[true,true])
  assert.equal((await stored()).moves.length,1)
  const b2=await black.read()
  const race=await Promise.all([black.move('e7e5',b2.revision),black.move('c7c5',b2.revision)])
  assert.equal(race.filter(x=>x.accepted).length,1)
  assert.equal(race.filter(x=>x.reason==='stale').length,1)
  assert.equal((await stored()).moves.length,2)
  assert.equal((await white.move('d2d4',w.revision)).reason,'stale','a move from the old position')
  assert.equal((await stored()).moves.length,2)
  assert.ok(net.moves<=8)
})

test('confirmaciones perdidas y respuestas tardías: se mira, no se repite',async t=>{
  const {open,stored,net}=await setup(t,{seatLimits:{timeout:1500}})
  const white=await open('white'),black=await open('black')
  const turn=async side=>(await side.read()).revision
  const once=fault=>{net.fault=request=>{
    if(!request.isMove) return request.send()
    net.fault=null
    return fault(request)
  }}

  // Lost before it arrived.
  let revision=await turn(white),sent=net.moves
  once(()=>Promise.reject(new TypeError('cut')))
  let result=await white.move('e2e4',revision)
  assert.deepEqual([result.accepted,result.reason],[false,'not_confirmed'])
  assert.equal((await stored()).moves.length,0)
  assert.equal(net.moves,sent+1,'the seat does not resend by itself')
  assert.equal((await white.move('e2e4',revision)).accepted,true,'the agent may, after being told')

  // Committed, but the answer is lost: the seat finds it in the game.
  revision=await turn(black)
  once(async({send})=>{await send();throw new TypeError('cut')})
  result=await black.move('e7e5',revision)
  assert.deepEqual([result.accepted,result.recovered],[true,true])

  // Committed, answered with a server error or with rubbish.
  revision=await turn(white)
  once(async({send})=>{await send();return new Response('{"error":"server"}',{status:503})})
  assert.equal((await white.move('g1f3',revision)).recovered,true)
  revision=await turn(black)
  once(async({send})=>{await send();return new Response('<html>',{status:200})})
  assert.equal((await black.move('b8c6',revision)).recovered,true)
  assert.equal((await stored()).moves.length,4)

  // Neither the move nor the check answers: unknown, and reading resolves it.
  revision=await turn(white)
  net.fault=async request=>{
    if(request.isMove) await request.send()
    throw new TypeError('cut')
  }
  result=await white.move('f1c4',revision)
  assert.deepEqual([result.accepted,result.reason],[null,'unknown'])
  assert.equal((await white.read()).error,'unavailable')
  net.fault=null
  assert.equal((await white.read()).moves.at(-1),'f1c4')
  assert.equal((await stored()).moves.length,5)

  // The request arrives after the seat stopped waiting and already looked.
  revision=await turn(black)
  let arrived
  once(({url,options})=>{
    arrived=sleep(2500).then(()=>fetch(url,{...options,signal:undefined}))
    return Promise.reject(new DOMException('slow','TimeoutError'))
  })
  result=await black.move('g8f6',revision)
  assert.deepEqual([result.accepted,result.reason],[false,'not_confirmed'])
  await arrived
  sent=net.moves
  const retry=await black.move('g8f6',revision)
  assert.deepEqual([retry.accepted,retry.recovered],[true,true],'the late copy counts once')
  assert.equal((await stored()).moves.length,6)

  // A late copy of one move against a new choice: only one can apply.
  revision=await turn(white)
  once(({url,options})=>{
    arrived=sleep(2500).then(()=>fetch(url,{...options,signal:undefined}))
    return Promise.reject(new DOMException('slow','TimeoutError'))
  })
  await white.move('d2d3',revision)
  assert.equal((await white.move('b1c3',revision)).accepted,true)
  assert.equal((await arrived).status,409)
  assert.deepEqual((await stored()).moves.slice(6),['b1c3'])
})

test('desconexión del cliente y vuelta; una plaza admite un solo cliente a la vez',async t=>{
  const {open,stored,session}=await setup(t)
  let white=await open('white')
  await assert.rejects(connect(session,'white'),'a second client on a busy seat')
  const revision=(await white.read()).revision
  assert.equal((await white.move('e2e4',revision)).accepted,true)
  // Gone right after the move: the next client reads what happened.
  await white.close()
  await sleep(300)
  white=await open('white',eras.modern)
  const seen=await white.read()
  assert.deepEqual([seen.moves,seen.your_turn],[['e2e4'],false])
  assert.equal((await white.move('e2e4',revision)).duplicate,true)
  assert.equal((await stored()).moves.length,1)
})

test('tablas en posiciones concretas: ahogado y quíntuple repetición',async t=>{
  for(const [name,line,reason] of [
    ['stalemate',words('e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6'),'stalemate'],
    ['fivefold',Array(4).fill(words('g1f3 g8f6 f3g1 f6g8')).flat(),'fivefold']
  ]) await t.test(name,async t=>{
    const {open,stored}=await setup(t)
    const white=await open('white'),black=await open('black')
    const last=await playOut(white,black,line)
    assert.deepEqual([last.status,last.result],['finished','1/2-1/2'])
    assert.equal(last.reason,reason)
    assert.equal((await stored()).result,'1/2-1/2')
  })
})

test('espectador de solo lectura, otras partidas y partida humana en el mismo servidor',async t=>{
  const {open,net,session,spectate}=await setup(t)
  const {origin,code}=session
  const api=(player,path,body,headers={})=>fetch(origin+path,{method:body?'POST':'GET',
    headers:{...(player?{'x-player':player}:{}),...(body?{'content-type':'application/json'}:{}),...headers},
    ...(body?{body:JSON.stringify(body)}:{})})
  const token=session.spectator.split('#')[1]
  // The link's token opens nothing but the spectator view.
  for(const [path,body] of [['/api/rooms/'+code],['/api/rooms/'+code+'/move',{revision:2,uci:'e2e4'}],['/api/rooms']])
    assert.equal((await api(null,path,body,{'x-spectator':token})).status,403,path)
  assert.equal((await api(token,'/api/rooms/'+code)).status,403)
  assert.equal((await api(null,'/api/spectators',{revision:2},{'x-spectator':token})).status,400)
  assert.equal((await api(secret(),'/api/rooms/'+code)).status,404,'a stranger cannot read the game')
  assert.equal((await api(secret(),'/api/rooms/'+code+'/join',{})).status,409,'nor take a seat')

  // A human game on the same server keeps working as before, apart.
  const ana=secret(),ben=secret()
  const human=await (await api(ana,'/api/rooms',{color:'w'})).json()
  assert.equal((await api(ben,'/api/rooms/'+human.code+'/join',{})).status,200)
  assert.equal((await api(ana,'/api/rooms/'+human.code+'/move',{revision:2,uci:'d2d4'})).status,200)
  for(const s of net.secrets) assert.equal((await api(s,'/api/rooms/'+human.code)).status,404)
  const white=await open('white'),black=await open('black')
  await playOut(white,black,['e2e4'])
  const seen=await spectate()
  assert.deepEqual(seen.body.moves,['e2e4'])
  const text=white.log.join('')+black.log.join('')+JSON.stringify(seen.body)
  for(const hidden of [human.code,ana,ben,token,...net.secrets]) assert.ok(!text.includes(hidden))
  const mine=await (await api(ana,'/api/rooms/'+human.code)).json()
  assert.deepEqual([mine.moves,mine.color],[['d2d4'],'w'])
  assert.ok(!('card' in seen.body) && !('color' in seen.body) && !('white' in seen.body))
})

test('límites: jugadas, tiempo, llamadas, rechazos y espera acotada y cancelable',async t=>{
  await t.test('jugadas y rechazos',async t=>{
    const {open,stored}=await setup(t,{maxPlies:2,seatLimits:{rejections:3}})
    const white=await open('white'),black=await open('black')
    await playOut(white,black,['e2e4','e7e5'])
    const seen=await white.read()
    assert.deepEqual([seen.experiment_limit,seen.legal_moves,seen.result],['move_limit',[],'*'])
    assert.equal((await white.move('g1f3',seen.revision)).reason,'move_limit')
    assert.equal((await stored()).result,'*','a limit never invents a result')
    for(let i=0;i<3;i++) await black.move('a7a6',999)
    assert.equal((await black.move('a7a6',999)).reason,'too_many_rejections')
  })
  await t.test('llamadas',async t=>{
    const {open,session}=await setup(t,{seatLimits:{calls:3}})
    const white=await open('white')
    for(let i=0;i<3;i++) await white.read()
    assert.equal((await white.read()).error,'call_limit')
    assert.equal((await white.move('e2e4',2)).reason,'call_limit')
    assert.equal(session.seats.white.stats.requests,3)
  })
  await t.test('límite del servidor: la consulta dice cuánto esperar',async t=>{
    const {open,net}=await setup(t)
    const white=await open('white')
    net.fault=()=>new Response('{"error":"rate_limit"}',{status:429,headers:{'retry-after':'42'}})
    const seen=await white.read({wait_seconds:25})
    assert.deepEqual([seen.error,seen.retry_after_seconds],['rate_limit',42])
    net.fault=null
    assert.equal((await white.read()).your_turn,true)
  })
  await t.test('tiempo',async t=>{
    const {open,net}=await setup(t,{minutes:0.01})
    const white=await open('white')
    await sleep(800)
    const seen=await white.read()
    assert.equal(seen.experiment_limit,'time_limit')
    assert.equal((await white.move('e2e4',seen.revision)).reason,'time_limit')
    assert.equal(net.moves,0)
  })
  await t.test('espera',async t=>{
    const {open,session}=await setup(t)
    const white=await open('white'),black=await open('black',eras.modern)
    const stats=session.seats.black.stats
    let from=Date.now()
    assert.equal((await black.read({wait_seconds:6})).your_turn,false)
    assert.ok(Date.now()-from>=5900 && Date.now()-from<9000)
    assert.ok(stats.requests<=4,'reads at 0, 2, 5 and 6 s, got '+stats.requests)
    // Returns soon after the opponent moves.
    from=Date.now()
    const waiting=black.read({wait_seconds:25})
    await sleep(500)
    const revision=(await white.read()).revision
    await white.move('e2e4',revision)
    assert.equal((await waiting).your_turn,true)
    assert.ok(Date.now()-from<6000)
    // Cancelling the call stops the polling.
    const own=(await black.read()).revision
    await black.move('e7e5',own)
    const abort=new AbortController()
    const cancelled=black.read({wait_seconds:25},{signal:abort.signal})
    await sleep(700)
    abort.abort()
    await assert.rejects(cancelled)
    await sleep(300)
    const after=stats.requests
    await sleep(6000)
    assert.equal(stats.requests,after,'no reads after cancellation')
  })
})

// Nothing listens here: requests go straight to the handler in memory. It only
// shows that the same tools work behind HTTP with the seat taken from the
// credential. It is not a remote server and has no real authentication.
test('las mismas herramientas sirven por HTTP con la plaza tomada de la credencial',async t=>{
  const {session,stored}=await setup(t)
  const invitations=new Map([[secret(),'white'],[secret(),'black']])
  const handler=createMcpHandler(({authInfo})=>chessServer(session.seats[authInfo.clientId]))
  t.after(()=>handler.close())
  const gateway=async(url,init)=>{
    const request=new Request(url,init)
    const token=request.headers.get('authorization')?.slice('Bearer '.length)
    const color=invitations.get(token)
    return color?handler.fetch(request,{authInfo:{token,clientId:color,scopes:[]}}):new Response(null,{status:401})
  }
  const join=async token=>{
    const client=new Client({name:'simulated-remote',version:'1'},{versionNegotiation:{mode:{pin:'2026-07-28'}}})
    await client.connect(new StreamableHTTPClientTransport(new URL('http://mcp.invalid/mcp'),
      {fetch:gateway,requestInit:{headers:{authorization:'Bearer '+token}}}))
    t.after(()=>client.close())
    return async(name,args={})=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  }
  const [white,black]=await Promise.all([...invitations.keys()].map(join))
  await assert.rejects(join(secret()))
  const seen=await white('chess_position')
  assert.deepEqual([seen.your_color,(await black('chess_position')).your_color],['white','black'])
  assert.equal((await black('chess_move',{uci:'e2e4',revision:seen.revision})).accepted,false)
  assert.equal((await white('chess_move',{uci:'e2e4',revision:seen.revision})).accepted,true)
  assert.deepEqual((await stored()).moves,['e2e4'])
})
