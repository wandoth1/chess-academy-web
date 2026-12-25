import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {academy} from '../dist/academy.js'
import {Chess} from '../dist/vendor/chess.js'
import {lessons} from '../dist/lessons.js'
import {roomSession} from '../dist/rooms.js'
import {roomActivity} from '../dist/room-activity.js'
import {registerTutor} from '../dist/mcp.js'
import {studySession} from '../dist/review-session.js'

const puzzles=JSON.parse(await readFile(new URL('../dist/puzzles.json',import.meta.url)))
const game={code:'ABC234',state:'finished',reason:'agreement',result:'1/2-1/2',color:'w',
  revision:5,createdAt:100,updatedAt:125,moves:['e2e4','e7e5']}
const inputs=version=>({
  get_position:{},get_progress:{},try_line:{version,moves:['g1f3']},study_move:{version,move:'g1f3'},
  mark_squares:{version,squares:['a3','h6']},request_hint:{version},make_move:{version,move:'g1f3'},
  analyze_position:{version},evaluate_line:{version,moves:['g1f3']}
})
const noHelp=/desactivada entre jugadores/
const guard={timeout:15000}

test('Un favorito de otra pestaña nunca sustituye al elegido en la revisión compartida',guard,async t=>{
  let saved
  install(t,'localStorage',{getItem:()=>saved,setItem:(_,data)=>{saved=data}})
  const sent=[]
  const shared=await setup(t)
  const solo=studySession({room:game,rooms:{},changed(){}})
  t.after(solo.dispose)
  solo.dispatch('mark','d4')
  solo.dispatch('favorite')
  shared.app.dispatch('roomsTogether')
  const socket=await shared.opened
  await socket.onopen()
  socket.receive(0,{ply:2,marks:[],line:[],arrows:[]})
  const displayed=shared.state.study.favorites[0]
  assert.deepEqual(displayed.marks,['d4'])
  solo.dispatch('clear')
  solo.dispatch('mark','h8')
  solo.dispatch('favorite')
  assert.deepEqual(solo.state(false).favorites[0].marks,['h8'])
  shared.study('load',displayed)
  sent.push(...shared.messages.filter(m=>m.type==='edit'))
  assert.deepEqual(sent.map(m=>m.frame.marks),[['d4']])
  socket.receive(1,displayed,'ack')
  const removed=shared.state.study.favorites[0]
  solo.dispatch('favorite')
  shared.study('load',removed)
  assert.match(shared.state.study.error,/favoritos han cambiado/)
  assert.equal(shared.messages.filter(m=>m.type==='edit').length,1)
  assert.deepEqual(shared.state.study.marks,['d4'])
})

function install(t,key,value) {
  const saved=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>saved?Object.defineProperty(globalThis,key,saved):delete globalThis[key])
}
function tools(t,bridge) {
  const registry=new Map()
  install(t,'document',{modelContext:{registerTool(tool){registry.set(tool.name,tool.execute)}}})
  t.after(registerTutor(bridge))
  assert.equal(registry.size,9)
  return (key,version,extra)=>registry.get('chess_'+key)({...inputs(version)[key],...extra})
}
async function setup(t,room=game,engine,others=[],activity) {
  const token='c'.repeat(64),opened=Promise.withResolvers(),messages=[],requests=[],searches=[]
  install(t,'location',new URL('http://127.0.0.1:8123/'))
  install(t,'WebSocket',class {
    readyState=1
    constructor(url){this.url=url;opened.resolve(this)}
    send(data){messages.push(JSON.parse(data))}
    close(){this.readyState=3}
    receive(version,frame,type='review') {
      this.onmessage?.({data:JSON.stringify({type,version,frame,online:true})})
    }
  })
  const request=async(path,body)=>{
    requests.push({path,body})
    return path?room:{rooms:others,pending:[room]}
  }
  let state,notify
  const app=academy({lessons,puzzles,initialMode:'play',render:next=>{state=next},
    createRooms:change=>{
      notify=()=>change(true)
      return roomSession(request,change,{player:async()=>token,activity})
    },
    engine:engine??{async search(fen,options) {
      const b=new Chess(fen)
      for(const move of options.moves) b.move(move)
      searches.push(b.fen())
      const bestmove=b.turn()==='w'?'g1f3':'b8c6'
      return {bestmove,pv:[bestmove],score:{type:'cp',value:22},depth:14}
    }}
  })
  t.after(app.dispose)
  const call=tools(t,app.bridge)
  const run=(key,extra)=>call(key,state.version,extra)
  const study=(action,value)=>app.dispatch('study',{action,value})
  const blocked=async()=>{
    for(const key of Object.keys(inputs('v'))) await assert.rejects(run(key),noHelp,key)
  }
  await app.dispatch('roomsOpen')
  await blocked()
  await app.dispatch('roomsResume',room.code)
  await blocked()
  return {app,run,blocked,study,notify,token,messages,requests,searches,get state(){return state},opened:opened.promise}
}

test('WebMCP estudia desde el límite de 24 medias jugadas sin alargar la variante compartida',guard,async t=>{
  const s=await setup(t,game,{async search(){
    return {bestmove:'a6a5',pv:['a6a5'],score:{type:'cp',value:22},depth:14}
  }})
  const board=new Chess()
  const line='e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7 Nbd2 Bb7 Bc2 Re8'
    .split(' ').map(m=>board.move(m).lan)
  s.app.dispatch('roomsTogether')
  const socket=await s.opened
  await socket.onopen()
  socket.receive(3,{ply:0,line,marks:[],arrows:[]})
  const moves=['a2a3']
  const trial=await s.run('try_line',{moves})
  const evaluated=await s.run('evaluate_line',{moves})
  assert.deepEqual(evaluated.san,['a3'])
  assert.equal(evaluated.fen,trial.fen)
  assert.equal(s.state.study.fen,board.fen())
  assert.deepEqual(s.state.study.line,line)
  assert.deepEqual(s.state.study.analysisMarks,[])
  assert.equal(s.messages.length,1)
})

test('La sala finalizada sigue cerrada a las nueve herramientas hasta abrir el estudio local',guard,async t=>{
  const s=await setup(t)
  await s.app.dispatch('roomsStudy')
  assert.ok(s.app.bridge.inRoom() && s.app.bridge.inReview())
  const pos=await s.run('get_position')
  assert.equal(pos.mode,'review')
  assert.equal(pos.complete,true)
  assert.equal(pos.canPlayViaTool,false)
  assert.equal(pos.terminal,null,'el acuerdo de tablas no termina la variante de estudio')
  assert.equal(pos.canStudy,true)
  assert.equal(pos.canAnalyze,true)
  assert.deepEqual(pos.history,['e4','e5'])
  assert.ok(pos.legalSan.includes('Nf3'))
  assert.deepEqual((await s.run('try_line')).san,['Nf3'])
  assert.equal((await s.run('study_move')).san,'Nf3')
  for(const key of ['get_progress','make_move','request_hint']) await assert.rejects(s.run(key),noHelp)
  assert.deepEqual(s.state.study.line,[])
  assert.deepEqual(s.state.rooms.current.moves,game.moves)
  assert.equal(s.messages.length,0)
  assert.equal(s.requests.length,2)
  s.study('exit')
  await s.blocked()
})

const live={...game,code:'DEF567',state:'active',reason:null,result:'*',revision:6,
  moves:['e2e4','e7e5','g1f3','b8c6'],updatedAt:Date.now()}
const ended={...live,state:'finished',reason:'resign',result:'1-0',revision:7}

test('Copiar una partida viva al estudio de otra no da acceso a ninguna herramienta ni al motor',guard,async t=>{
  const activity=roomActivity()
  const s=await setup(t,game,undefined,[live],activity)
  assert.ok(s.app.bridge.roomHelpBlocked())
  assert.ok(s.state.rooms.helpBlocked)
  await s.app.dispatch('roomsAnalyze')
  await s.app.dispatch('roomsStudy')
  assert.ok(s.state.study.helpBlocked)
  assert.match(s.state.study.helpNotice,/motor/)
  assert.equal(s.state.study.mcp,false)
  await s.blocked()
  s.study('jump',0)
  for(const uci of live.moves) s.study('move',uci)
  assert.equal(s.state.study.fen,'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3')
  await assert.rejects(s.run('evaluate_line',{moves:['f1b5']}),noHelp)
  assert.throws(()=>s.app.bridge.analyze(s.state.version,['f1b5']),noHelp)
  assert.throws(()=>s.app.bridge.mark(['b5'],s.state.version),noHelp)
  for(const action of ['analyze','moments','full']) await s.study(action)
  assert.deepEqual(s.searches,[])
  assert.equal(s.state.study.analysis,null)
  assert.equal(s.state.study.busy,null)
  assert.equal(s.state.study.report,null)
  const old=s.state.version
  s.study('jump',2)
  activity.observe(ended)
  s.notify()
  assert.equal(s.state.study.helpBlocked,false)
  assert.equal(s.state.study.mcp,true)
  await assert.rejects(s.run('evaluate_line',{version:old}),/desactualizada/)
  const {version,mode}=await s.run('get_position')
  assert.equal(mode,'review')
  await assert.rejects(s.run('get_position',{version,explore:'position'}),noHelp)
  assert.equal((await s.run('try_line')).san[0],'Nf3')
  assert.equal((await s.run('study_move')).san,'Nf3')
  assert.deepEqual((await s.run('mark_squares')).marks,['a3','h6'])
  assert.equal((await s.run('analyze_position')).result.bestSan,'Nf3')
  assert.equal((await s.run('evaluate_line')).result.bestSan,'Nc6')
  for(const key of ['get_progress','make_move','request_hint']) await assert.rejects(s.run(key),noHelp)
  assert.equal(s.requests.length,2)
  s.study('exit')
  await s.app.dispatch('roomsLeave')
  assert.equal((await s.run('get_position')).mode,'play')
})

test('Otra pestaña corta el cálculo y sus marcas sin desconectar la revisión compartida',guard,async t=>{
  let raw=null
  const storage={getItem:()=>raw,setItem:(_,data)=>{raw=data}}
  const activity=roomActivity({storage}),other=roomActivity({storage})
  const started=Promise.withResolvers(),reply=Promise.withResolvers()
  const s=await setup(t,game,{search:(_,options)=>{started.resolve(options.signal);return reply.promise}},[],activity)
  await s.app.dispatch('roomsTogether')
  const socket=await s.opened
  await socket.onopen()
  socket.receive(3,{ply:2,line:[],arrows:[],marks:['c5']})
  await s.run('mark_squares')
  const evaluation=s.run('evaluate_line')
  const signal=await started.promise
  other.observe(live)
  await assert.rejects(s.run('get_position'),noHelp)
  s.notify()
  assert.ok(signal.aborted)
  assert.equal(s.state.study.busy,null)
  assert.deepEqual(s.state.study.privateMarks,[])
  assert.deepEqual(s.state.study.marks,['c5'])
  assert.ok(s.state.study.shared)
  assert.equal(s.state.study.connection,'online')
  s.study('arrow','b1c3')
  const edit={ply:2,line:[],marks:['c5'],arrows:['b1c3']}
  assert.deepEqual(s.messages[1],{type:'edit',version:3,frame:edit})
  socket.receive(4,edit,'ack')
  assert.deepEqual(s.state.study.arrows,['b1c3'])
  other.observe(ended)
  s.notify()
  assert.ok(s.state.study.mcp)
  reply.resolve({bestmove:'b8c6',pv:['b8c6'],depth:14,score:{type:'cp',value:22}})
  await assert.rejects(evaluation)
  assert.equal(s.state.study.analysis,null)
  assert.deepEqual(s.state.study.analysisMarks,[])
  assert.equal(s.messages.length,2)
  assert.equal(s.requests.length,2)
})

for(const action of ['moments','full','roomsAnalyze']) test('Al reanudar, una partida iniciada fuera suspende '+action,guard,async t=>{
  const activity=roomActivity()
  const started=Promise.withResolvers(),reply=Promise.withResolvers()
  const s=await setup(t,game,{search:(_,options)=>{started.resolve(options.signal);return reply.promise}},[],activity)
  const study=action!=='roomsAnalyze'
  if(study) await s.app.dispatch('roomsStudy')
  const pending=study?s.study(action):s.app.dispatch(action)
  const signal=await started.promise
  s.app.suspend()
  activity.observe(live)
  await s.app.reconnect('visible')
  assert.ok(signal.aborted)
  assert.ok(s.state.rooms.helpBlocked)
  if(study) {
    assert.equal(s.state.study.busy,null)
    assert.equal(s.state.study.mcp,false)
    await s.blocked()
    s.study('jump',0)
    s.study('mark','d4')
    assert.deepEqual(s.state.study.marks,['d4'])
  }
  s.app.suspend()
  activity.observe(ended)
  await s.app.reconnect('visible')
  reply.resolve({bestmove:'e2e4',pv:['e2e4'],depth:14,score:{type:'cp',value:22}})
  await pending
  assert.equal(s.state.rooms.helpBlocked,false)
  if(study) {
    assert.equal(s.state.study.mcp,true)
    assert.equal(s.state.study.report,null)
    assert.equal(s.state.study.moments,null)
    assert.deepEqual((await s.run('get_position')).marks,['d4'])
  } else {
    assert.equal(s.state.play.reviewing,false)
    assert.equal(s.state.play.coverage,null)
    assert.equal(s.state.challenges.length,0)
  }
  assert.equal(s.requests.length,2)
})

test('Ni consultas, ni marcas privadas, ni análisis se copian al diagrama compartido',guard,async t=>{
  const s=await setup(t)
  await s.app.dispatch('roomsTogether')
  const socket=await s.opened
  await socket.onopen()
  const first={ply:2,line:[],arrows:[],marks:['c5']}
  socket.receive(3,first)
  const initial=await s.run('get_position')
  const position=await s.run('mark_squares')
  assert.ok(position.marks.includes('a3') && position.marks.includes('h6'))
  assert.deepEqual(s.state.study.marks,['c5'])
  assert.deepEqual(s.state.study.privateMarks,['a3','h6'])
  const analysis=await s.run('analyze_position')
  assert.equal(analysis.result.bestSan,'Nf3')
  const line=await s.run('evaluate_line')
  assert.equal(line.result.bestSan,'Nc6')
  assert.deepEqual(line.san,['Nf3'])
  assert.equal(s.searches.length,2)
  assert.equal(s.messages.length,1)
  for(const raw of [initial,position,analysis,line]) {
    const text=JSON.stringify(raw)
    for(const value of [game.code,s.token,'createdAt','favorites','shared','online','historyKeys'])
      assert.equal(text.includes(value),false)
  }
  s.study('arrow','b1c3')
  assert.equal(s.messages.length,2)
  const edited={...first,arrows:['b1c3']}
  assert.deepEqual(s.messages[1],{type:'edit',version:3,frame:edited})
  assert.deepEqual(s.state.study.arrows,[])
  socket.receive(4,edited,'ack')
  assert.deepEqual(s.state.study.arrows,['b1c3'])
  assert.deepEqual(s.state.study.privateMarks,[])
  assert.equal(s.requests.length,2)
})

test('Editar inmediatamente tras el análisis no comparte las marcas privadas de Stockfish',guard,async t=>{
  const s=await setup(t)
  await s.app.dispatch('roomsTogether')
  const socket=await s.opened
  await socket.onopen()
  const frame={ply:2,line:[],arrows:[],marks:['c5']}
  socket.receive(3,frame)
  await s.run('analyze_position')
  assert.deepEqual(s.state.study.analysisMarks,['g1','f3'])
  s.study('mark','f7')
  assert.deepEqual(s.messages.slice(1),[{type:'edit',version:3,frame:{...frame,marks:['c5','f7']}}])
})

test('Si cambia el diagrama, una búsqueda pendiente no devuelve el análisis anterior',guard,async t=>{
  const started=Promise.withResolvers(),answer=Promise.withResolvers()
  const s=await setup(t,game,{search:(_,options)=>{started.resolve(options.signal);return answer.promise}})
  await s.app.dispatch('roomsTogether')
  const socket=await s.opened
  await socket.onopen()
  const frame={ply:2,line:[],arrows:[],marks:[]}
  socket.receive(0,frame)
  const analysis=s.run('analyze_position')
  const signal=await started.promise
  socket.receive(1,{...frame,ply:1})
  assert.equal(signal.aborted,true)
  answer.resolve({bestmove:'g1f3',pv:['g1f3'],score:{type:'cp',value:22},depth:14})
  await assert.rejects(analysis)
  assert.equal(s.state.study.analysis,null)
  assert.equal(s.messages.length,1)
  assert.deepEqual((await s.run('get_position')).history,['e4'])
})

test('Un mate sigue siendo terminal y se puede explicar sin invocar Stockfish ni mover',guard,async t=>{
  const s=await setup(t,{...game,reason:'checkmate',result:'0-1',moves:['f2f3','e7e5','g2g4','d8h4'],revision:6})
  await s.app.dispatch('roomsStudy')
  const pos=await s.run('get_position')
  assert.equal(pos.terminal,'checkmate')
  assert.deepEqual(pos.legalMoves,[])
  assert.equal(pos.canStudy,false)
  assert.equal((await s.run('analyze_position')).result.terminal,'checkmate')
  await assert.rejects(s.run('study_move'))
  assert.equal(s.searches.length,0)
})

test('Versiones, contexto de sala y permiso de estudio deben coincidir antes y después de la consulta',async t=>{
  let enabled=true,active=true
  const board={mode:'review',version:'v',complete:true,canMove:false,fen:new Chess().fen(),
    history:[],goal:'privado',status:'privado',hint:'privado',code:game.code,favorites:['privado']}
  const wait=Promise.withResolvers()
  const call=tools(t,{inRoom:()=>active,inReview:()=>enabled,read:()=>board,status(){},analyze:()=>wait.promise})
  const position=await call('get_position')
  assert.doesNotMatch(JSON.stringify(position),/privado|ABC234/)
  for(const wrong of [{mode:'play'},{canMove:true},{complete:false}]) {
    const saved={...board}
    Object.assign(board,wrong)
    await assert.rejects(call('get_position'),noHelp)
    Object.assign(board,saved)
  }
  active=false
  await assert.rejects(call('get_position'),noHelp)
  active=true
  await assert.rejects(call('try_line','old'),/desactualizada/)
  const pending=call('analyze_position','v')
  enabled=false
  wait.resolve({version:'v',analysis:'privado',result:null})
  await assert.rejects(pending,noHelp)
})
