import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {readFileSync} from 'node:fs'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {registerTutor} from '../dist/mcp.js'
import {browserSession} from '../dist/rooms.js'
import {activityKey,roomActivity} from '../dist/room-activity.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const storageKey='chess-academy.room-player.v1'
const secret='b'.repeat(64),day=86400000
const start=Date.now()-100
const active={state:'active',code:'ABC234',revision:6,createdAt:start-100,updatedAt:start,
  moves:['e2e4','e7e5','g1f3','b8c6'],reason:null,result:'*',color:'w'}
const other={...active,code:'DEF567',createdAt:start-99}
const waiting={...active,state:'waiting',moves:[],revision:1}
const end={...active,state:'finished',result:'1-0',reason:'resign',revision:7,updatedAt:start+1}
const deny=/partida con un amigo/

function storage() {
  const entries=new Map()
  return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)}
}
function harness(t,{saved=true}={}) {
  const events=new EventTarget(),store=storage(),requests=[],registry=new Map()
  if(saved) store.setItem(storageKey,secret)
  let list=[],pending=[],failure=false,latch
  for(const [key,value] of Object.entries({
    localStorage:store,sessionStorage:storage(),location:new URL('http://127.0.0.1:8123'),
    indexedDB:{open(){throw Error('disabled')}},
    document:{modelContext:{registerTool:tool=>registry.set(tool.name,tool.execute)}},
    addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events)
  })) {
    const previous=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key])
  }
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    requests.push(path)
    assert.equal(path,'/api/rooms')
    assert.equal(options.method,undefined)
    if(latch) await latch.promise
    if(failure) throw Error('offline')
    return Response.json({rooms:list,pending})
  })
  const notify=()=>events.dispatchEvent(Object.assign(new Event('storage'),{key:activityKey}))
  function tab(mode='learn',extra={}) {
    let view,opened=0,closed=0
    const io={loadExplorer:async()=>options=>{
      opened++
      options.onPosition({tab:'openings',fen:options.fen,guessing:false})
      return {close(){closed++;options.onClose()}}
    }}
    const app=academy({lessons,puzzles,initialMode:mode,io,render:s=>{view=s},
      createRooms:changed=>browserSession(changed),...extra})
    t.after(app.dispose)
    return {...app,get state(){return view},get opened(){return opened},get closed(){return closed}}
  }
  function tools(app) {
    t.after(registerTutor(app.bridge))
    return (args={},name='get_position')=>registry.get('chess_'+name)(args)
  }
  return {tab,tools,notify,requests,store,server(rooms,results=[]){list=rooms;pending=results},
    offline(){failure=true},hold(){return latch=Promise.withResolvers()}}
}

test('Un perfil sin plaza accede al Explorador y a WebMCP sin crear identidad ni consultar salas',async t=>{
  const h=harness(t,{saved:false}),app=h.tab('progress'),call=h.tools(app)
  const {version}=await call()
  for(let i=0;i<20;i++) await call({version,explore:'library'})
  await app.dispatch('explore','games')
  assert.equal(app.opened,1)
  assert.equal(h.store.getItem(storageKey),null)
  assert.deepEqual(h.requests,[])
})

test('Una plaza anterior a la actualización se comprueba una sola vez y antes de dar acceso',async t=>{
  const h=harness(t),app=h.tab('progress'),call=h.tools(app)
  await tick()
  assert.deepEqual(h.requests,[])
  h.server([active])
  const latch=h.hold()
  const pending=Array.from({length:20},()=>assert.rejects(call(),deny))
  const show=app.dispatch('explore','openings')
  await tick()
  assert.equal(h.requests.length,1)
  assert.equal(app.opened,0)
  latch.resolve()
  await Promise.all([...pending,show])
  assert.equal(app.opened,0)
  assert.equal(app.state.roomHelpBlocked,true)
  assert.match(app.state.roomHelpNotice,/actualizar/)
  assert.doesNotMatch(h.store.getItem(activityKey),new RegExp(secret+'|e2e4|moves|color'))
  const reloaded=h.tab('learn'),another=h.tools(reloaded)
  await assert.rejects(another(),deny)
  await reloaded.dispatch('explore','games')
  assert.equal(reloaded.opened,0)
  assert.equal(h.requests.length,1)
  // A local lesson remains playable, including ordinary manual training.
  reloaded.dispatch('lesson',0)
  assert.equal(reloaded.state.mode,'learn')
  assert.equal(reloaded.state.board.locked,false)
  h.server([],[end])
  await reloaded.dispatch('roomHelp')
  reloaded.dispatch('roomsClose')
  assert.equal(reloaded.state.roomHelpBlocked,false)
  assert.equal((await another()).mode,'play')
  assert.equal(h.requests.length,2)
})

test('Otra pestaña cierra el Explorador. Solo la última partida viva libera las ayudas',async t=>{
  const h=harness(t),student=h.tab('progress'),playing=h.tab('play'),call=h.tools(student)
  h.server([waiting])
  await student.dispatch('explore','openings')
  assert.equal(student.opened,1)
  for(let i=0;i<20;i++) assert.equal((await call()).mode,'explorer')
  assert.equal(h.requests.length,1)
  h.server([active,other])
  await playing.dispatch('roomsOpen')
  // A check in the same event turn cannot wait for the storage notification.
  await assert.rejects(call(),deny)
  h.notify()
  assert.equal(student.closed,1)
  assert.equal(student.state.roomHelpBlocked,true)
  h.server([other],[end])
  await playing.dispatch('roomsRefresh')
  h.notify()
  await assert.rejects(call(),deny)
  h.server([waiting])
  await playing.dispatch('roomsRefresh')
  h.notify()
  assert.equal(student.state.roomHelpBlocked,false)
  assert.equal((await call()).mode,'progress')
  assert.equal(h.requests.length,4)
})

test('Un rival que entra durante la carga impide montar el diálogo y anula el análisis externo',async t=>{
  const h=harness(t),playing=h.tab('play')
  const mount=Promise.withResolvers(),opening=Promise.withResolvers()
  let mounted=0
  const study=h.tab('learn',{io:{loadExplorer:async()=>{opening.resolve();await mount.promise;return ()=>mounted++}}})
  const starting=study.dispatch('explore','openings')
  await opening.promise
  const searched=Promise.withResolvers(),result=Promise.withResolvers()
  const practice=h.tab('play',{engine:{search:(_,options)=>{searched.resolve(options.signal);return result.promise}},
    io:{confirm:()=>true}})
  const tools=h.tools(practice)
  const {version}=await tools()
  const analysis=assert.rejects(tools({version},'analyze_position'),/cambiado|partida con un amigo/)
  const signal=await searched.promise
  h.server([active])
  await playing.dispatch('roomsOpen')
  h.notify()
  assert.equal(signal.aborted,true)
  result.resolve({bestmove:'g1f3',pv:['g1f3'],score:{type:'cp',value:10},depth:14})
  mount.resolve()
  await Promise.all([analysis,starting])
  assert.equal(mounted,0)
  assert.equal(practice.state.analysis,null)
  assert.equal(practice.state.play.helped,false)
})

test('Una invitación no aceptada sin conexión permite estudiar. No hay sondeo ni red por cada consulta',async t=>{
  const h=harness(t)
  const old=roomActivity({storage:h.store})
  old.listed([waiting],[],[])
  h.offline()
  const app=h.tab('progress'),call=h.tools(app)
  const {version}=await call()
  for(let i=0;i<20;i++) await call({version,explore:'library'})
  await app.dispatch('explore','games')
  assert.equal(h.requests.length,1)
  assert.equal(app.opened,1)
})

test('El laboratorio no analiza una variante libre durante otra partida humana ni acepta respuestas tardías',async t=>{
  const h=harness(t),playing=h.tab('play')
  const started=Promise.withResolvers(),reply=Promise.withResolvers()
  let calls=0
  const app=h.tab('play',{engine:{search:(_,options)=>{
    calls++
    started.resolve(options.signal)
    return reply.promise
  }}})
  const line=()=>app.dispatch('line',{version:app.state.version,moves:active.moves})
  const pending=line()
  const signal=await started.promise
  h.server([active])
  await playing.dispatch('roomsOpen')
  h.notify()
  assert.ok(signal.aborted)
  await line()
  assert.equal(calls,1)
  assert.equal(app.state.roomHelpBlocked,true)
  app.dispatch('square','e2')
  assert.equal(app.state.board.selected,'e2','la práctica ordinaria sigue abierta')
  h.server([],[end])
  await playing.dispatch('roomsRefresh')
  h.notify()
  reply.resolve({bestmove:'f1b5',pv:['f1b5'],score:{type:'cp',value:18},depth:14})
  await pending
  assert.equal(app.state.analysis,null)
  assert.equal(app.state.play.helped,false)
  assert.equal(app.state.roomHelpBlocked,false)
  await line()
  assert.equal(calls,2)
  assert.ok(app.state.analysis)
  assert.equal(app.state.play.helped,true)
  h.server([other])
  await playing.dispatch('roomsRefresh')
  h.notify()
  assert.equal(app.state.analysis,null)
  assert.equal(app.state.analysisDetail,null)
  assert.equal(h.requests.length,4)
})

test('El índice descarta caducadas, acepta códigos reutilizados y protege frente a respuestas tardías',()=>{
  const store=storage()
  let time=start
  const options={storage:store,now:()=>time}
  const a=roomActivity(options),b=roomActivity(options)
  const before=a.cursor()
  b.observe(active)
  a.listed([],[],before)
  assert.ok(a.blocked())
  a.observe(end)
  b.observe(active)
  assert.equal(a.blocked(),false)
  time+=10*day
  b.observe({...active,createdAt:time,updatedAt:time,revision:2})
  assert.ok(a.blocked())
  time+=90*day
  assert.equal(a.blocked(),false)
  const legacy=roomActivity({storage:storage(),now:()=>time})
  legacy.legacy([active,end,waiting])
  assert.equal(legacy.blocked(),false)
  legacy.legacy([{...active,updatedAt:time}])
  assert.ok(legacy.blocked())
  legacy.listed([],[],legacy.cursor())
  legacy.legacy([{...active,updatedAt:time}])
  assert.equal(legacy.blocked(),false)
})

test('Una lista anterior no resucita partidas retiradas, ni retira una más reciente',()=>{
  const store=storage()
  const a=roomActivity({storage:store}),b=roomActivity({storage:store})
  a.listed([active,other],[],[])
  const old=a.cursor()
  b.listed([],[],b.cursor())
  a.listed([active,other],[],old)
  assert.equal(a.blocked(),false)
  a.observe({...active,revision:7,updatedAt:start+2})
  b.removed(active.code,old)
  assert.equal(b.blocked(),true)
  b.removed(active.code,b.cursor())
  assert.equal(a.blocked(),false)
})
