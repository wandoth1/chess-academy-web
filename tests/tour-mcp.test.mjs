import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerTutor} from '../dist/mcp.js'
import {standard} from '../dist/game.js'

const requests={
  get_position:{},get_progress:{},try_line:{version:'v',moves:['e2e4']},
  study_move:{version:'v',move:'e2e4'},mark_squares:{version:'v',squares:['e4']},
  request_hint:{version:'v'},make_move:{version:'v',move:'e2e4'},
  analyze_position:{version:'v'},evaluate_line:{version:'v',moves:['e2e4']}
}

function setup(t) {
  const dialog={id:'tour',open:false}
  const queue=[]
  const tools=new Map(),calls=[]
  const state={version:'v',fen:standard,mode:'play',canMove:true,color:'w'}
  let observer
  globalThis.MutationObserver=class {
    constructor(notify) {observer=this;this.notify=notify}
    observe(target,options) {
      assert.equal(target,document.documentElement)
      assert.ok(options.subtree)
      assert.deepEqual(options.attributeFilter,['open'])
    }
    takeRecords(){return queue.splice(0)}
    disconnect(){this.disconnected=true}
  }
  globalThis.document={
    documentElement:{},
    getElementById:id=>id==='tour'?dialog:null,
    modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}
  }
  const bridge={status(){},
    read(){calls.push('read');return state},
    progress(){calls.push('progress');return {themes:[]}},
    mark(){calls.push('mark');return state},
    move(){calls.push('move');return state},
    hint(){calls.push('hint');return state},
    analyze(){calls.push('analysis');return {version:'v',result:null}}
  }
  const close=registerTutor(bridge)
  t.after(()=>{
    close()
    delete globalThis.document
    delete globalThis.MutationObserver
    assert.ok(observer.disconnected)
  })
  const call=name=>tools.get('chess_'+name)(requests[name])
  const setOpen=value=>{
    dialog.open=value
    queue.push({target:dialog})
  }
  return {calls,bridge,state,call,tools,dialog,setOpen,observer,close}
}

test('Las nueve herramientas se detienen antes de leer o alterar datos con el recorrido abierto',async t=>{
  const {calls,call,tools,dialog}=setup(t)
  assert.equal(tools.size,9)
  // No observer notification is required to detect an already open tour.
  dialog.open=true
  for(const name of Object.keys(requests)) await assert.rejects(call(name),/recorrido/)
  assert.deepEqual(calls,[])
  dialog.open=false
  assert.equal((await call('get_position')).fen,standard)
  assert.deepEqual(calls,['read'])
})

test('Una lectura pendiente no devuelve el tablero ni el progreso si se abre la bienvenida',async t=>{
  const {call,setOpen}=setup(t)
  for(const name of ['get_position','get_progress','try_line','study_move']) {
    const pending=call(name)
    setOpen(true)
    await assert.rejects(pending,/recorrido/)
    setOpen(false)
  }
})

test('Un recorrido abierto y cerrado durante la espera descarta las respuestas tardías sin volver a leer el tablero',async t=>{
  const {bridge,state,call,calls,setOpen,observer}=setup(t)
  for(const [name,method] of [['make_move','move'],['request_hint','hint'],['mark_squares','mark'],
    ['analyze_position','analyze'],['evaluate_line','analyze']]) {
    calls.length=0
    state.mode=method==='hint'?'puzzles':'play'
    const request=Promise.withResolvers()
    bridge[method]=()=>request.promise
    const pending=call(name)
    setOpen(true)
    setOpen(false)
    // Test both the asynchronous callback and changes queued in this tick.
    if(method==='hint') observer.notify(observer.takeRecords())
    request.resolve({version:'v',analysis:'private',result:null})
    await assert.rejects(pending,/recorrido/)
    assert.deepEqual(calls,['read'])
    assert.equal((await call('get_position')).fen,standard)
  }
})

test('Los diálogos de confirmación normales no invalidan la solicitud. El alumno puede rechazarla',async t=>{
  const {bridge,call,observer,close}=setup(t)
  const decision=Promise.withResolvers()
  bridge.move=()=>decision.promise
  const pending=call('make_move')
  observer.notify([{target:{id:'decision'}},{target:{id:'decision'}}])
  decision.reject(Error('Solicitud cancelada.'))
  await assert.rejects(pending,/cancelada/)
  const accepted=call('mark_squares')
  observer.notify([{target:{id:'modal'}}])
  assert.equal((await accepted).version,'v')
  close()
  await assert.rejects(call('get_position'),{name:'AbortError'})
})
