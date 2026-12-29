import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerTutor} from '../dist/mcp.js'
import {standard,traceLine} from '../dist/game.js'
import {explorerStudy} from '../dist/explorer-study.js'
import {academy} from '../dist/academy.js'
import {fresh} from '../dist/profile.js'

const line=['e2e4','e7e5','g1f3','b8c6','f1b5']
const title=['Partida española','Spanish game']
const game={id:'example',title,white:'Pérez',black:'García',year:1999,event:'Test',
  source:'https://example.test/score',result:'1-0',intro:title,moves:line,
  moments:[{ply:2,question:['¿Qué desarrollarías?','What would you develop?'],note:title,answer:'private'}]}
const after=traceLine({fen:standard},line.slice(0,2)).b.fen()
const board={mode:'play',version:'board',fen:standard,history:[],color:'w',canMove:true}
const request=(explore,version='board',query)=>({explore,version,...(query===undefined?{}:{query})})
const guard={timeout:8000}

function setup(t) {
  const registry=new Map(),calls=[],changes=[]
  const dialog={id:'explorer',open:false}
  const context={state:{...board},human:false,review:false,view:null}
  const data={
    masterGames:[game],
    searchOpenings(query,limit) {
      calls.push({query,limit})
      return [{id:'C60',name:title[0],eco:'C60',plan:'Centro',moves:line,cache:'private'}]
    },
    explorePosition(fen) {
      calls.push({fen})
      const move=fen===standard?'e2e4':'g1f3'
      return {total:1,name:title[0],eco:'C60',plan:'Centro',moves:[
        {uci:move,count:1,white:1,draws:0,black:0,extra:'private'},
        {uci:'d2d4',count:0,white:0,draws:0,black:0},
        {uci:'a1a8',count:0}],
        games:[{gameId:game.id,ply:fen===standard?0:2,history:'private'}]}
    },
    trainingMatches:()=>({
      lessons:[{id:'course',title:'Curso',stage:1,step:3,answer:'private'}],
      puzzles:[{id:'exercise',theme:'Mate en 1',rating:910,step:1,moves:['private']}]
    })
  }
  const bridge={status(){},inRoom:()=>context.human,inReview:()=>context.review,
    read(){calls.push('read');return context.state},
    explorerState:()=>context.view,
    explorerData:async()=>{calls.push('load');return data},
    progress(){calls.push('progress');return {themes:[]}}}
  for(const name of ['mark','hint','analyze','move']) bridge[name]=()=>calls.push(name)
  globalThis.document={documentElement:{},getElementById:id=>id==='explorer'?dialog:null,
    modelContext:{registerTool:tool=>registry.set(tool.name,tool)}}
  globalThis.MutationObserver=class {
    observe(){}
    takeRecords(){return changes.splice(0)}
    disconnect(){}
  }
  t.mock.method(globalThis,'fetch',async()=>{calls.push('network');throw Error('network')})
  const stop=registerTutor(bridge)
  t.after(()=>{stop();delete globalThis.document;delete globalThis.MutationObserver})
  const call=(input={},name='get_position')=>registry.get('chess_'+name).execute(input)
  function show(view) {
    context.view=view
    dialog.open=!!view
    changes.push({target:dialog})
  }
  return {registry,context,data,bridge,show,calls,call,changes}
}

test('La portada bloquea las nueve herramientas y al salir restaura el acceso',guard,async t=>{
  const {registry,call,changes}=setup(t)
  const home={id:'home',hidden:false}
  const find=document.getElementById
  document.getElementById=id=>id==='home'?home:find(id)
  for(const tool of registry.values())
    await assert.rejects(tool.execute({}),/Abre una actividad/)
  home.hidden=true
  changes.push({target:home})
  const result=await call()
  assert.equal(result.mode,'play')
  assert.equal(result.fen,standard)
})

test('Nueve herramientas y búsqueda local por nombre sin tildes, año, id y ECO',guard,async t=>{
  const {registry,context,data,calls,call}=setup(t)
  context.state={mode:'progress',fen:null,version:'board'}
  assert.equal(registry.size,9)
  const tool=registry.get('chess_get_position')
  assert.equal(tool.annotations.readOnlyHint,true)
  assert.deepEqual(tool.inputSchema.required,[])
  assert.deepEqual(tool.inputSchema.properties.explore.enum,['library','game','openings','position'])
  assert.equal(tool.inputSchema.additionalProperties,false)
  assert.deepEqual(await call(),{...context.state,status:undefined})
  assert.deepEqual(calls,['read'])
  const list=await call(request('library','board','perez 1999'))
  assert.equal(list.total,1)
  assert.equal(list.games[0].title,'Partida española')
  assert.equal(list.games[0].source,game.source)
  assert.ok(!('moves' in list.games[0]))
  const score=await call(request('game','board',list.games[0].id))
  assert.equal(score.game.moments[0].san,'Nf3')
  assert.deepEqual(score.game.san,['e4','e5','Nf3','Nc6','Bb5'])
  assert.doesNotMatch(JSON.stringify(score),/private/)
  score.game.moves[0]='h2h4'
  assert.equal(line[0],'e2e4')
  const matches=await call(request('openings','board','C60'))
  assert.ok(calls.some(c=>c.query==='C60'))
  assert.equal(matches.openings[0].san.at(-1),'Bb5')
  assert.doesNotMatch(JSON.stringify(matches),/private/)
  data.masterGames=Array.from({length:25},(_,n)=>({...game,id:String(n),source:'https://private@example.test'}))
  const many=await call(request('library'))
  assert.equal(many.total,25)
  assert.equal(many.games.length,24)
  assert.doesNotMatch(JSON.stringify(many),/private/)
  await assert.rejects(call(request('position')),/Abre una posición/)
  await assert.rejects(call(request('game','board','absent')),/desconocida/)
  assert.ok(!calls.includes('network'))
})

test('El diagrama del Explorador tiene su propia versión, SAN y material sin datos del tablero oculto',guard,async t=>{
  const {call,show,calls}=setup(t)
  const study=explorerStudy([game],{tab:'games',gameId:game.id,ply:2})
  show({...study.read().info,version:'study',solution:'private'})
  const position=await call()
  assert.equal(position.mode,'explorer')
  assert.equal(position.tab,'games')
  assert.equal(position.version,'study')
  assert.equal(position.gameId,game.id)
  assert.deepEqual(position.history,['e4','e5'])
  assert.equal(position.fen,after)
  assert.equal(position.canPlayViaTool,false)
  assert.equal(position.canStudy,false)
  assert.equal(position.canAnalyze,false)
  await assert.rejects(call(request('position')),/desactualizada/)
  assert.deepEqual(calls,[])
  const catalogue=await call(request('position',position.version))
  assert.equal(catalogue.fen,after)
  assert.deepEqual(catalogue.moves.map(m=>[m.san,m.count]),[['Nf3',1],['d4',0]])
  assert.deepEqual(catalogue.games,[{gameId:game.id,ply:2,title:title[0]}])
  assert.equal(catalogue.lessons[0].step,3)
  assert.equal(catalogue.puzzles[0].id,'exercise')
  assert.doesNotMatch(JSON.stringify({position,catalogue}),/private/)
  assert.deepEqual(calls,['load',{fen:after}])
  show({tab:'games',fen:null,version:'index',guessing:false})
  assert.equal((await call()).fen,null)
  await assert.rejects(call(request('position','index')),/Abre una posición/)
  show(null)
  assert.equal((await call()).fen,standard)
  await assert.rejects(call(request('library','study')),/desactualizada/)
})

test('Adivinar, revelar una jugada o cargar el Explorador no permite leer ni alterar otras actividades',guard,async t=>{
  const {registry,show,calls,call}=setup(t)
  const study=explorerStudy([game],{tab:'guess'})
  const guessing=study.read().info
  study.solve()
  const revealed=study.read().info
  for(const view of [{guessing:true},guessing,revealed,{...revealed,tab:'games'}]) {
    show({...view,version:'overlay'})
    for(const [name,tool] of registry) {
      if(name==='chess_get_position'&&view.tab==='games') continue
      const args={version:'board',moves:['e2e4'],move:'e2e4',squares:['e4']}
      const input=Object.fromEntries(tool.inputSchema.required.map(key=>[key,args[key]]))
      await assert.rejects(tool.execute(input),/Explorador/)
    }
    if(view.tab!=='games') for(const mode of ['library','openings','game','position']) {
      await assert.rejects(call(request(mode,'overlay',mode==='game'?game.id:undefined)),/Explorador/)
    }
  }
  assert.deepEqual(calls,[])
})

test('El catálogo no ofrece ayuda durante cursos pendientes, partidas en marcha, salas o revisiones',guard,async t=>{
  const {context,calls,call}=setup(t)
  for(const state of [{mode:'puzzles',complete:false},{mode:'learn',complete:false},
      {mode:'puzzles',complete:false,personal:true},{mode:'play',fen:after,history:['e4','e5']},
      {mode:'play',browsing:true}]) {
    context.state={...board,...state}
    for(const mode of ['library','openings','game','position'])
      await assert.rejects(call(request(mode,'board',mode==='game'?game.id:undefined)),/Termina/)
  }
  context.human=true
  await assert.rejects(call(request('library')),/entre jugadores/)
  context.review=true
  context.state={...board,mode:'review',complete:true,canMove:false}
  assert.equal((await call()).mode,'review')
  await assert.rejects(call(request('position')),/entre jugadores/)
  assert.ok(calls.every(c=>c==='read'))
  context.human=context.review=false
  for(const state of [{mode:'puzzles',complete:true},{mode:'learn',complete:true},
      {mode:'play',over:true,fen:after,history:['e4','e5']},board]) {
    context.state={...board,...state}
    assert.equal((await call(request('position'))).mode,state.mode)
  }
})

test('Consultas estrictas y versiones antiguas se rechazan antes de cargar datos',async t=>{
  const {call,calls}=setup(t)
  for(const args of [{query:'C60'},{explore:'library'},{version:'board'},request('game'),
    request('game','board','  '),request('position','board','e4'),request('unknown'),
    request('library','board','Pérez\n1999'),request('library','board','x'.repeat(81)),
    {...request('position'),fen:after},{...request('position'),solution:true},
    {...request('library'),url:'https://example.test/'}]) await assert.rejects(call(args))
  await assert.rejects(call(request('position','old')),/desactualizada/)
  assert.deepEqual(calls,['read'])
})

test('El catálogo tarda en cargar y se abre una sala, un recorrido o cambia el diagrama',guard,async t=>{
  const {bridge,data,context,show,changes,calls,call}=setup(t)
  const view={version:'view',tab:'openings',guessing:false,fen:standard,moves:[]}
  for(const change of ['room','tour','version','open-close','guess','study']) {
    context.state={...board}
    context.human=false
    const active=['guess','study'].includes(change)
    if(active) show(view)
    const latch=Promise.withResolvers()
    bridge.explorerData=()=>latch.promise
    const pending=call(request('position',active?'view':'board'))
    if(change==='room') context.human=true
    if(change==='tour') changes.push({target:{id:'tour'}})
    if(change==='version') context.state.version='later'
    if(change==='open-close') {show(view);show(null)}
    if(change==='guess') context.view={...view,tab:'guess',guessing:true}
    if(change==='study') context.view={...view,version:'changed'}
    latch.resolve(data)
    await assert.rejects(pending,/desactualizada|recorrido|Explorador|entre jugadores/)
    show(null)
  }
  assert.ok(!calls.some(c=>c.fen))
  bridge.explorerData=async()=>{throw Error('private')}
  await assert.rejects(call(request('library')), {message:'No se pudo cargar el catálogo de ajedrez.'})
  assert.equal((await call()).fen,standard)
})

test('Abrir y cerrar el Explorador invalida acciones ya solicitadas aunque se recupere el tablero',guard,async t=>{
  const {bridge,show,calls,call}=setup(t)
  const pending=Promise.withResolvers()
  bridge.analyze=()=>pending.promise
  const analysis=call({version:'board'},'analyze_position')
  const progress=call({},'get_progress')
  show({version:'library',tab:'games',guessing:false,fen:after})
  show(null)
  pending.resolve({version:'board',analysis:'private',result:null})
  await Promise.all([assert.rejects(analysis,/desactualizada/),assert.rejects(progress,/desactualizada/)])
  assert.deepEqual(calls,['read','progress'])
  assert.equal((await call()).version,'board')
})

test('Academia exige consentimiento antes de abrir el catálogo durante la partida y caduca una propuesta previa',guard,async t=>{
  const registry=new Map(),confirmations=[]
  const profile=fresh()
  profile.match={level:1,color:'w',moves:line.slice(0,2),helped:false}
  const move=Promise.withResolvers(),permit=Promise.withResolvers()
  let answer=false,dialog
  const io={
    confirm(text,opts){confirmations.push(text);return opts?.expires?move.promise:answer},
    loadExplorer:async()=>options=>{
      dialog=options
      const study=explorerStudy([game],options)
      options.onPosition(study.read().info)
      return {close:()=>options.onClose()}
    }
  }
  globalThis.document={modelContext:{registerTool:tool=>registry.set(tool.name,tool.execute)}}
  const app=academy({lessons:[{id:'course',fen:standard,title:'Curso',steps:[{answer:'e2e4',prompt:'Avanza'}]}],
    puzzles:[{id:'exercise',rating:800,fen:standard,theme:'Centro',moves:line.slice(0,2)}],
    initialMode:'play',profile,render(){},io})
  const stop=registerTutor(app.bridge)
  t.after(()=>{stop();app.dispose();delete globalThis.document})
  const read=registry.get('chess_get_position')
  const before=await read({})
  await assert.rejects(read(request('position',before.version)),/Termina/)
  assert.deepEqual(confirmations,[])
  await app.dispatch('explore','openings')
  assert.match(confirmations.at(-1),/asistida/)
  assert.equal(dialog,undefined)
  assert.equal(profile.match.helped,false)
  const {version}=await read({})
  const proposed=registry.get('chess_make_move')({version,move:'g1f3'})
  answer=permit.promise
  const pending=app.dispatch('explore','openings')
  await assert.rejects(read({}),/Explorador/)
  assert.equal(profile.match.helped,false)
  permit.resolve(true)
  await pending
  const visible=await read({})
  assert.equal(visible.mode,'explorer')
  assert.equal(visible.fen,after)
  assert.equal(profile.match.helped,true)
  assert.ok((await read(request('position',visible.version))).moves.some(m=>m.san==='Nf3'))
  dialog.onClose()
  move.resolve(true)
  await assert.rejects(proposed,/cambiado|desactualizada/)
  assert.equal((await read({})).fen,before.fen)
  assert.deepEqual(profile.match.moves,line.slice(0,2))
})
