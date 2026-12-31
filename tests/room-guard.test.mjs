import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {createHash,randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {registerTutor} from '../dist/mcp.js'
import {fresh} from '../dist/profile.js'
import {roomSession} from '../dist/rooms.js'
import {localKey} from '../dist/room-storage.js'
import {createServer} from '../multiplayer.mjs'

const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const puzzles=JSON.parse(await readFile(new URL('../dist/puzzles.json',import.meta.url)))
const disabled=/La ayuda está desactivada entre jugadores/
const options={timeout:45000}
const inputs=version=>({
  chess_get_position:{},chess_get_progress:{},
  chess_try_line:{version,moves:['g1f3']},chess_study_move:{version,move:'g1f3'},
  chess_mark_squares:{version,squares:['f3']},chess_request_hint:{version},
  chess_make_move:{version,move:'g1f3'},chess_analyze_position:{version},
  chess_evaluate_line:{version,moves:['g1f3']}
})

// Use the same academy, bridge, tool registrations, room controller, HTTP
// API and SQLite store as the app. Supply only the browser surfaces and the
// result of a deferred engine search, so races can be reproduced exactly.
async function setup(t,{confirm=()=>true,search}={}) {
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'room-guard-test-'))
  const server=createServer({directory})
  const original=globalThis.document
  let state,app,unregister
  t.after(async()=>{
    unregister?.()
    app?.dispose()
    if(original) globalThis.document=original
    else delete globalThis.document
    await new Promise(resolve=>server.close(resolve))
    await rm(directory,{recursive:true,force:true})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const secrets=[randomBytes(32).toString('hex'),randomBytes(32).toString('hex')]
  const actions=[],files=[],archive=new Map()
  const moved=Promise.withResolvers(),acked=Promise.withResolvers()
  const client=id=>async(path,body,signal)=>{
    const headers={'X-Player':secrets[id],Origin:base,'Content-Type':'application/json','X-Chess-Clock':'1'}
    const response=await fetch(base+'/api/rooms'+path,{headers,signal,
      method:body===undefined?'GET':'POST',body:JSON.stringify(body)})
    const result=await response.json()
    if(!response.ok) throw Object.assign(Error(result.error),{code:result.error})
    if(path.endsWith('/ack')) acked.resolve()
    return result
  }
  const other=client(1)
  const library={
    list:async()=>[...archive.values()],
    save:async room=>archive.set(room.code,structuredClone(room))
  }
  const profile=fresh()
  profile.match={color:'w',level:3,moves:['d2d4','d7d5'],claimed:false,helped:false}
  app=academy({lessons,puzzles,profile,initialMode:'play',
    createRooms:changed=>roomSession(client(0),changed,{library}),
    engine:{search(fen,config){
      actions.push('search')
      if(!search) throw Error('Búsqueda inesperada')
      return search(fen,config)
    }},
    io:{download:(...args)=>files.push(args),
    async loadExplorer(){
      actions.push('explorer')
      return options=>({close:options.onClose})
    },confirm(){
      actions.push('confirm')
      return confirm()
    }},
    render(s) {
      state=s
      if(!s.rooms?.busy && s.rooms?.current?.moves.length===1) moved.resolve()
    }
  })
  const register=async()=>{
    const tools=new Map()
    globalThis.document={modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}}
    unregister=registerTutor(app.bridge,()=>actions.push('tool'))
    await tick()
    assert.deepEqual([...tools.keys()].sort(),Object.keys(inputs(state.version)).sort())
    return tools
  }
  const tools=await register()
  assert.ok(state.mcp)
  async function activate() {
    if(!state.rooms.open) await app.dispatch('roomsOpen')
    await app.dispatch('roomsCreate','w')
    const waiting=state.rooms.current
    assert.equal(waiting.state,'waiting')
    await other('/'+waiting.code+'/join',{})
    await app.reconnect()
    assert.equal(state.rooms.current.state,'active')
    return waiting.code
  }
  return {...app,get s(){return state},tools,register,files,profile,other,self:client(0),activate,actions,secrets,
    moved:moved.promise,acked:acked.promise}
}

async function blocked(app,prior) {
  const {s,actions,tools,bridge}=app
  const before=actions.slice()
  assert.equal(bridge.inRoom(),true)
  assert.equal(s.mcp,false)
  for(const version of new Set([s.version,prior])) {
    for(const [name,input] of Object.entries(inputs(version)))
      await assert.rejects(tools.get(name)(input),disabled,name)
  }
  // The bridge is a second independent barrier even if the registration
  // layer is bypassed. Insist on the room denial, not an illegal move error.
  assert.throws(()=>bridge.move('g1f3',s.version),disabled)
  assert.throws(()=>bridge.analyze(s.version),disabled)
  assert.throws(()=>bridge.mark(['f3'],s.version),disabled)
  assert.throws(()=>bridge.hint(s.version),disabled)
  for(const control of ['trainerOpen','analyze','undo','reviewGame','showAttacks'])
    app.dispatch(control)
  assert.equal(app.s.trainer.open,false)
  assert.equal(app.s.trainer.canAnalyze,false)
  assert.equal(app.s.version,s.version)
  assert.equal(app.s.fen,s.fen)
  assert.deepEqual(actions,before)
}

test('Las nueve herramientas se bloquean en el listado, invitación, tablero, historial y archivo. Solo la partida humana aparece en el PGN',options,async t=>{
  const app=await setup(t)
  const {dispatch,profile,tools}=app
  const training=await tools.get('chess_get_position')({})
  assert.deepEqual(training.history,['d4','d5'])
  const match=structuredClone(profile.match)
  const plan=structuredClone(profile.day)
  await dispatch('roomsOpen')
  assert.ok(app.s.rooms.open)
  await blocked(app,training.version)
  await dispatch('roomsCreate','w')
  const {code}=app.s.rooms.current
  assert.equal(app.s.rooms.current.state,'waiting')
  await blocked(app,training.version)
  await app.other('/'+code+'/join',{})
  await app.reconnect()
  assert.equal(app.s.rooms.current.state,'active')
  assert.equal(app.s.board.locked,false)
  await blocked(app,training.version)
  app.suspend(true)
  assert.ok(app.s.rooms.offline && app.s.board.locked)
  await blocked(app,training.version)
  await app.reconnect()
  assert.equal(app.s.board.locked,false)
  await blocked(app,training.version)
  dispatch('drag',{from:'e2',to:'e4',version:app.s.version})
  await app.moved
  await app.other('/'+code+'/move',{revision:app.s.rooms.current.revision,uci:'e7e5'})
  await app.reconnect()
  assert.deepEqual(app.s.play.history,['e4','e5'])
  dispatch('jump',0)
  assert.ok(app.s.play.browsing)
  await blocked(app,training.version)
  dispatch('jump',2)
  await dispatch('roomsResign')
  await app.acked
  assert.ok(app.s.play.over)
  await blocked(app,training.version)
  dispatch('pgn')
  const ended=app.s.rooms.current
  await dispatch('roomsOpen')
  await dispatch('roomsArchive',localKey(ended))
  assert.ok(app.s.rooms.archived)
  await blocked(app,training.version)
  dispatch('pgn')
  assert.equal(app.files.length,2)
  for(const [name,pgn,mime] of app.files) {
    assert.equal(mime,'application/x-chess-pgn')
    assert.match(pgn,/1\. e4 e5 0-1/)
    assert.doesNotMatch(pgn,/Stockfish|X-Player|d4 d5/i)
    for(const value of [code,...app.secrets,...app.secrets.map(s=>
      createHash('sha256').update(Buffer.from(s,'hex')).digest('hex'))])
      assert.ok(!name.includes(value) && !pgn.includes(value))
  }
  assert.deepEqual(profile.day,plan)
  assert.deepEqual([profile.played,profile.wins,profile.helpedWins],[0,0,0])
  assert.deepEqual(profile.match,match)
  dispatch('roomsLeave')
  const restored=await tools.get('chess_get_position')({})
  assert.equal(restored.fen,training.fen)
  assert.ok(app.s.mcp)
  assert.deepEqual((await tools.get('chess_try_line')({version:restored.version,moves:['g1f3']})).san,['Nf3'])
})

test('Una partida con reloj mantiene las nueve herramientas bloqueadas mientras corre el tiempo',options,async t=>{
  const app=await setup(t)
  const training=await app.tools.get('chess_get_position')({})
  await app.dispatch('roomsOpen')
  await app.dispatch('roomsCreate',{color:'w',clock:'3+0'})
  const {code}=app.s.rooms.current
  await app.other('/'+code+'/join',{})
  await app.reconnect()
  assert.equal(app.s.rooms.current.clock.control,'3+0')
  await blocked(app,training.version)
  app.dispatch('drag',{from:'e2',to:'e4',version:app.s.version})
  await app.moved
  await app.other('/'+code+'/move',{revision:app.s.rooms.current.revision,uci:'e7e5'})
  await app.reconnect()
  assert.equal(app.s.rooms.clock.running,'w')
  await blocked(app,training.version)
})

test('Un análisis de WebMCP iniciado contra la máquina se cancela al abrir la sala y no se aplica al tablero humano',options,async t=>{
  const result=Promise.withResolvers()
  let signal
  const app=await setup(t,{search:(_,options)=>{signal=options.signal;return result.promise}})
  const version=app.s.version
  const pending=app.tools.get('chess_analyze_position')({version})
  const cancelled=assert.rejects(pending,/posición ha cambiado|cancelad/i)
  assert.ok(app.s.analyzing && !signal.aborted)
  await app.dispatch('roomsOpen')
  assert.equal(signal.aborted,true)
  await blocked(app,version)
  await app.activate()
  await blocked(app,version)
  const before=app.s.fen
  result.resolve({bestmove:'g1f3',pv:['g1f3'],depth:15,score:{type:'cp',value:22}})
  await cancelled
  assert.equal(app.s.fen,before)
  assert.equal(app.s.analysis,null)
  assert.deepEqual(app.s.board.marks,[])
  assert.equal(app.profile.match.helped,false)
  assert.deepEqual(app.actions,['tool','confirm','search'])
})

test('Ni un permiso anterior ni las herramientas retenidas por una sesión reemplazada permiten jugar',options,async t=>{
  const consent=Promise.withResolvers()
  const app=await setup(t,{confirm:()=>consent.promise})
  const version=app.s.version
  const pending=app.tools.get('chess_make_move')({version,move:'g1f3'})
  const denied=assert.rejects(pending,disabled)
  assert.deepEqual(app.actions,['tool','confirm'])
  await app.activate()
  consent.resolve(true)
  await denied
  assert.deepEqual(app.s.play.history,[])
  assert.equal(app.profile.match.helped,false)
  const old=app.tools
  app.tools=await app.register()
  for(const [name,input] of Object.entries(inputs(version)))
    await assert.rejects(old.get(name)(input),{name:'AbortError'})
  await blocked(app,version)
  const game=app.s.rooms.current
  app.dispatch('roomsLeave')
  await assert.rejects(app.tools.get('chess_make_move')({version,move:'g1f3'}),/partida con un amigo/)
  assert.deepEqual(app.actions,['tool','confirm'])
  await app.other('/'+game.code+'/resign',{revision:game.revision})
  await app.dispatch('roomHelp')
  app.dispatch('roomsClose')
  await assert.rejects(app.tools.get('chess_make_move')({version,move:'g1f3'}),/desactualizada/)
  assert.deepEqual(app.actions,['tool','confirm','tool'])
  assert.deepEqual(app.s.play.history,['d4','d5'])
})

test('M-2. Tras 1.e4 e5 2.Cf3 Cc6 el cambio de sección no permite consultar 3.Ab5',options,async t=>{
  const app=await setup(t)
  const code=await app.activate()
  let room=app.s.rooms.current
  for(const [client,uci] of [[app.self,'e2e4'],[app.other,'e7e5'],[app.self,'g1f3'],[app.other,'b8c6']]) {
    room=await client('/'+code+'/move',{revision:room.revision,uci})
  }
  await app.reconnect()
  assert.equal(app.s.fen,'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3')
  const denied=/partida con un amigo en curso/
  for(const mode of ['learn','progress','puzzles','play']) {
    await app.dispatch('mode',mode)
    const {version,fen}=app.s
    assert.equal(app.s.mode,mode)
    assert.equal(app.s.roomHelpBlocked,true)
    assert.match(app.s.roomHelpNotice,/Mis partidas/)
    for(const tab of ['openings','games','guess']) await app.dispatch('explore',tab)
    for(const [name,input] of Object.entries(inputs(version))) await assert.rejects(app.tools.get(name)(input),denied)
    for(const explore of ['position','game','library','openings']) {
      const input={version,explore,...(explore==='game'?{query:'morphy-opera-1858'}:{})}
      await assert.rejects(app.tools.get('chess_get_position')(input),denied)
    }
    assert.throws(()=>app.bridge.mark(['b5'],version),denied)
    assert.throws(()=>app.bridge.analyze(version),denied)
    assert.throws(()=>app.bridge.explorerData(),denied)
    assert.equal(app.s.fen,fen)
    assert.deepEqual(app.actions,[])
  }
  app.dispatch('mode','learn')
  await app.dispatch('roomHelp')
  assert.equal(app.s.mode,'play')
  assert.equal(app.s.rooms.list[0].code,code)
  await app.dispatch('roomsResume',code)
  assert.equal(app.s.play.history.length,4)
  await app.dispatch('roomsResign')
  await app.acked
  app.dispatch('roomsLeave')
  assert.equal(app.s.roomHelpBlocked,false)
  const restored=await app.tools.get('chess_get_position')({})
  assert.deepEqual(restored.history,['d4','d5'])
})
