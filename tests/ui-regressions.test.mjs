import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { setImmediate as tick } from 'node:timers/promises'
import { Chess } from '../dist/vendor/chess.js'
import { Vector3 } from '../dist/vendor/three.module.min.js'
import { center } from '../dist/camera.js'
import { academy, watchVisibility } from '../dist/academy.js'
import { lessons } from '../dist/lessons.js'
import { laboratory } from '../dist/lab.js'
import { key, standard, boardView, createBoard, move } from '../dist/game.js'
import { fresh } from '../dist/profile.js'
import { addChallenges } from '../dist/sessions.js'
import { material } from '../dist/training.js'
import { playerLosses } from '../dist/study-view.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const dist=new URL('../dist/',import.meta.url)

// Solo se sustituyen las interfaces del navegador que no existen en Node.
// Se importan los mismos módulos de la vista, el laboratorio y la cámara.
async function withImports(file,stubs) {
  const entry=new URL(file,dist).href
  const hooks=registerHooks({
    resolve(specifier,context,next) {
      if(context.parentURL!==entry || !Object.hasOwn(stubs,specifier)) return next(specifier,context)
      return {url:'data:text/javascript,'+encodeURIComponent(stubs[specifier])+'#'+encodeURIComponent(entry),shortCircuit:true}
    }
  })
  try {return await import(entry)} finally {hooks.deregister()}
}

function install(t,values) {
  for(const [name,value] of Object.entries(values)) {
    const saved=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true,writable:true})
    t.after(()=>{
      if(saved) Object.defineProperty(globalThis,name,saved)
      else delete globalThis[name]
    })
  }
}

class Element extends EventTarget {
  children=[]
  dataset={}
  classList={add(){},remove(){},contains(){return false},toggle(){}}
  setAttribute(name,value) {this[name]=value}
  removeAttribute(name) {delete this[name]}
  contains() {return false}
  querySelector() {return null}
  querySelectorAll() {return []}
  append(...nodes) {this.children.push(...nodes)}
  replaceChildren(...nodes) {this.children=nodes}
  insertAdjacentHTML() {}
  focus() {}
  scrollIntoView() {}
  showModal() {this.open=true}
  close(value) {
    this.returnValue=value
    this.open=false
    this.dispatchEvent(new Event('close'))
  }
}

function page(t) {
  const elements=new Map()
  const get=id=>{
    if(!elements.has(id)) elements.set(id,new Element())
    return elements.get(id)
  }
  const doc=Object.assign(new Element(),{
    body:get('body'),activeElement:null,createElement:()=>new Element(),
    getElementById:get,querySelector:s=>s==='dialog[open]'?null:get(s)
  })
  install(t,{document:doc,location:new URL('https://academy.example/'),window:new EventTarget(),cancelAnimationFrame(){},
    matchMedia:()=>({matches:true,addEventListener(){}})})
  return get
}

async function activity(t,profile=fresh(),get=page(t)) {
  window.scrollTo=()=>{}
  const {render}=await import('../dist/view.js?'+encodeURIComponent(t.name))
  let state
  const app=academy({lessons,puzzles,profile,render(s,send){state=s;render(s,send)}})
  const click=dataset=>{
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>({dataset})}})
    document.dispatchEvent(event)
  }
  const move=uci=>{
    click({square:uci.slice(0,2)})
    click({square:uci.slice(2,4)})
    if(uci[4]) click({promote:uci[4]})
  }
  return {app,get,click,move,get state(){return state},get panel(){return get('panel').innerHTML}}
}

test('Las pérdidas cuentan al paso y la pieza realmente capturada después de coronar',()=>{
  const loss=(position,color)=>playerLosses({color,material:material(position)})
  const ep=createBoard()
  for(const uci of ['e2e4','a7a6','e4e5','d7d5','e5d6'])move(ep,uci)
  assert.deepEqual(loss(ep,'b'),['bP'])
  assert.deepEqual(loss(ep,'w'),[])
  const promotion=createBoard('1r5k/P7/8/8/8/8/8/7K w - - 0 1')
  move(promotion,'a7a8q')
  assert.deepEqual(loss(promotion,'w'),[])
  move(promotion,'b8a8')
  assert.deepEqual(loss(promotion,'w'),['wQ'])
})

for(const view of ['3d','immersive']) test(view+' · piezas retiradas al restaurar, girar, retroceder y deshacer',async t=>{
  const profile=fresh()
  profile.match={color:'w',level:3,moves:['e2e4','d7d5','e4d5','d8d5']}
  const ui=await activity(t,profile)
  ui.click({mode:'play'})
  // Substitute only the WebGL renderer. Observe the actual position supplied
  // by the view, including the opponent's captures at the displayed ply.
  const hooks=registerHooks({
    resolve(specifier,ctx,next) {
      if(specifier!=='./'+(view==='3d'?'board3d':'immersive')+'.js') return next(specifier,ctx)
      return {url:'data:text/javascript,export function createScene({canvas}){return {update(b){canvas.losses=b.losses;canvas.captures=b.captures}}}',shortCircuit:true}
    }
  })
  try {ui.click({view});await tick()} finally {hooks.deregister()}
  const canvas=ui.get('scene')
  assert.deepEqual(canvas.losses,['wP'])
  assert.deepEqual(canvas.captures,['bP'])
  ui.click({action:'flip'})
  assert.deepEqual(canvas.losses,['wP'])
  assert.deepEqual(canvas.captures,['bP'])
  ui.click({ply:'3'})
  assert.deepEqual(canvas.losses,[])
  assert.deepEqual(canvas.captures,['bP'])
  ui.click({ply:'4'})
  assert.deepEqual(canvas.losses,['wP'])
  assert.deepEqual(canvas.captures,['bP'])
  ui.click({action:'undo'})
  assert.deepEqual(canvas.losses,[])
  assert.deepEqual(canvas.captures,[])
  ui.click({mode:'learn'})
  assert.equal(canvas.losses,undefined)
  assert.equal(canvas.captures,undefined)
  ui.click({mode:'puzzles'})
  assert.equal(canvas.losses,undefined)
  assert.equal(canvas.captures,undefined)
})

test('Jugar solicita pantalla completa nativa y vuelve al tablero al salir desde el navegador',async t=>{
  const ui=await activity(t)
  const modes=new Set()
  document.body.classList={
    contains:name=>modes.has(name),
    toggle(name,on){if(on)modes.add(name);else modes.delete(name)}
  }
  let requests=0,exits=0
  document.documentElement={async requestFullscreen(){
    requests++
    document.fullscreenElement=this
    document.dispatchEvent(new Event('fullscreenchange'))
  }}
  document.exitFullscreen=async()=>{
    exits++
    document.fullscreenElement=null
    document.dispatchEvent(new Event('fullscreenchange'))
  }
  ui.click({mode:'play'})
  ui.click({square:'d2'})
  const initial=ui.state.version
  const toggle=()=>ui.click({ui:'fullscreen'})
  toggle()
  await tick()
  assert.equal(requests,1)
  assert.ok(modes.has('board-full'))
  assert.equal(document.fullscreenElement,document.documentElement)
  document.fullscreenElement=null
  document.dispatchEvent(new Event('fullscreenchange'))
  assert.ok(!modes.has('board-full'))
  assert.equal(exits,0)
  assert.equal(ui.state.board.selected,'d2')
  toggle()
  await tick()
  toggle()
  assert.equal(exits,1)
  assert.ok(!modes.has('board-full'))
  document.documentElement.requestFullscreen=async()=>{throw Error('blocked')}
  toggle()
  await tick()
  assert.ok(modes.has('board-full'))
  assert.match(ui.get('scene-status').textContent,/ventana/)
  toggle()
  assert.ok(ui.get('scene-status').hidden)
  assert.equal(exits,1)
  const pending=Promise.withResolvers()
  document.documentElement.requestFullscreen=()=>pending.promise
  toggle()
  toggle()
  document.fullscreenElement=document.documentElement
  pending.resolve()
  await tick()
  assert.equal(exits,2)
  assert.ok(!modes.has('board-full'))
  assert.equal(ui.state.version,initial)
})

test('Pantalla completa mantiene el turno y la selección, y Esc recupera la vista ampliada',async t=>{
  const ui=await activity(t)
  const modes=new Set()
  document.body.classList={
    contains:name=>modes.has(name),
    toggle(name,on){if(on)modes.add(name);else modes.delete(name)}
  }
  assert.match(ui.get('tools').innerHTML,/data-ui="fullscreen"/)
  ui.click({square:'e2'})
  const {fen,version}=ui.state
  ui.click({ui:'expand'})
  ui.click({ui:'fullscreen'})
  assert.ok(modes.has('board-full'))
  assert.equal(ui.get('window-button')['aria-label'],'Salir de pantalla completa')
  const escape=()=>document.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'}))
  escape()
  assert.ok(!modes.has('board-full')&&modes.has('expanded'))
  assert.equal(ui.state.fen,fen)
  assert.equal(ui.state.version,version)
  assert.equal(ui.state.board.selected,'e2')
  escape()
  assert.ok(!modes.has('expanded'))
  ui.click({ui:'fullscreen'})
  ui.click({square:'e4'})
  assert.ok(ui.state.lesson.complete)
  assert.ok(!modes.has('board-full'))
  assert.equal(ui.get('window-button')['aria-label'],'Pantalla completa')
})

test('Evaluar avisa antes de pedir pista y oculta tema y origen en vista, entrenador y tablero ampliado',async t=>{
  const ui=await activity(t)
  ui.click({mode:'puzzles'})
  ui.click({track:'learn'})
  assert.match(ui.panel,/data-track="learn" aria-pressed="true"/)
  assert.match(ui.panel,/sin cambiar tu nivel/)
  ui.click({track:'assess'})
  assert.equal(ui.state.puzzle.rated,true)
  assert.match(ui.panel,/data-track="assess" aria-pressed="true"/)
  assert.match(ui.get('meta').innerHTML,/Todos los temas/)
  const hidden=()=>{
    assert.doesNotMatch(ui.panel,/lichess\.org|Lichess| puntos/)
    for(const html of [ui.panel,ui.get('arena-brief').textContent])
      assert(!html.includes(ui.state.puzzle.theme))
  }
  hidden()
  assert.match(ui.panel,/una pista, tu nivel puede bajar[\s\S]*aria-describedby="puzzle-note"/)
  ui.click({ui:'coach'})
  hidden()
  assert.match(ui.panel,/una pista, tu nivel puede bajar[\s\S]*aria-describedby="trainer-note"/)
  ui.click({action:'hint'})
  assert.equal(ui.state.puzzle.rated,false)
  assert.doesNotMatch(ui.panel,/puede bajar|lichess\.org/)
  ui.click({action:'trainerClose'})
  assert.doesNotMatch(ui.panel,/puede bajar|lichess\.org/)
  ui.app.dispatch('theme','Clavada')
  assert.equal(ui.state.puzzle.rated,false)
  assert.match(ui.panel,/Para puntuar, elige Todos los temas y Mi nivel/)
  assert.match(ui.panel,/lichess\.org/)
  ui.click({track:'assess'})
  assert.equal(ui.state.puzzle.filter,'Todos')
  assert.equal(ui.state.puzzle.rated,true)
})

test('El nivel visible respeta el orden de los nueve rivales sin cambiar los identificadores antiguos',async t=>{
  const profile=fresh()
  profile.match={color:'w',level:8,moves:[]}
  const ui=await activity(t,profile)
  ui.click({mode:'play'})
  assert.match(ui.panel,/Nivel 3[\s\S]*Aficionado avanzado/)
  ui.click({ui:'game'})
  const html=ui.get('modal').innerHTML
  const ids=[...html.matchAll(/<option value="(\d+)"[^>]*>(\d+) · /g)].map(m=>[+m[1],+m[2]])
  assert.deepEqual(ids,[[1,1],[2,2],[8,3],[3,4],[9,5],[4,6],[5,7],[6,8],[7,9]])
  assert.match(html,/value="8" selected/)
  assert.match(html,/5 · Stockfish · En desarrollo/)
})

test('El progreso distingue ejercicios dominados, evaluaciones e intentos, y la sesión empieza por una posición propia',async t=>{
  const profile=fresh()
  addChallenges(profile,[{fen:standard,played:'a2a3',answer:'e2e4',line:['e2e4'],ply:1}])
  const examples=puzzles.filter(p=>p.theme==='Clavada').slice(0,2)
  for(const [i,p] of examples.entries()) profile.records[p.id]={
    attempts:2,correct:1,prior:0,retried:0,hints:0,solved:true,reviewed:i===0,rated:i===1,due:0,stage:0
  }
  const ui=await activity(t,profile)
  ui.click({mode:'progress'})
  const html=ui.get('progress').innerHTML
  assert.match(html,/4 intentos registrados/)
  assert.match(html,/Ejercicios evaluados<\/span><span><\/span><b>1<\/b>/)
  assert.match(html,/Clavada<progress[^>]*value="2".*\s*<td>2 \/ \d+<\/td><td>1<\/td>/)
  ui.click({ui:'plan'})
  const session=ui.get('modal').innerHTML
  assert.match(session,/data-task="personal"[\s\S]*Jugada 1 de tu partida/)
  assert.ok(session.indexOf('data-task="personal"')<session.indexOf('data-task="lesson"'))
})

test('La interfaz en inglés localiza vista, accesibilidad, filtros y fechas sin traducir las claves',async t=>{
  const get=page(t)
  location.search='?lang=en'
  // Load a second module graph because the locale is chosen once at startup.
  const hooks=registerHooks({
    resolve(specifier,context,next) {
      const result=next(specifier,context)
      if(context.parentURL?.endsWith('?ui-en')&&specifier.startsWith('./'))
        return {...result,url:result.url+'?ui-en'}
      return result
    }
  })
  t.after(()=>hooks.deregister())
  const {render}=await import('../dist/view.js?ui-en')
  const {academy}=await import('../dist/academy.js?ui-en')
  const {lessons}=await import('../dist/lessons.js?ui-en')
  const {reviewTime}=await import('../dist/study-view.js?ui-en')
  const now=new Date(2026,11,31,23,55)
  assert.equal(reviewTime(new Date(2027,0,1,7,30).getTime(),now),'tomorrow at 07:30')
  const app=academy({lessons,puzzles,render})
  const panel=get('panel')
  assert.match(get('nav').innerHTML,/Play[\s\S]*Learn[\s\S]*Puzzles[\s\S]*Progress/)
  assert.match(get('tools').innerHTML,/White to move/)
  assert.match(get('board').children[7].children[3]['aria-label'],/d1, White queen/)
  assert.match(panel.innerHTML,/Your goal/)
  const {html}= (await import('../dist/course-view.js?ui-en')).courseView(
    {items:lessons,index:0},{esc:String,icon:()=>'',select:(name,label,options)=>options})
  assert.match(html,/Starting out[\s\S]*Choose any level[\s\S]*Search by title[\s\S]*Completed/)
  assert.doesNotMatch(html,/Todos los niveles|Pendientes|Lección recomendada/)
  app.dispatch('mode','puzzles')
  app.dispatch('theme','Clavada')
  assert.match(get('meta').innerHTML,/value="Clavada" selected>Pin/)
  assert.match(panel.innerHTML,/<h1>Pin<\/h1>/)
  app.dispatch('track','assess')
  app.dispatch('trainerOpen')
  assert.match(panel.innerHTML,/Close coach[\s\S]*Assessment[\s\S]*can lower your rating[\s\S]*Get a hint/)
  app.dispatch('mode','play')
  assert.match(panel.innerHTML,/New game|Moves in algebraic notation/)
  app.dispatch('mode','progress')
  assert.match(get('progress').innerHTML,/Today’s training[\s\S]*Mastered[\s\S]*Study data/)
})

test('Temario agrupado y serie de tres prácticas desde una lección completada',async t=>{
  const ui=await activity(t)
  assert.doesNotMatch(ui.panel,/practiceLesson/)
  ui.move('e2e4')
  assert.match(ui.panel,/data-action="practiceLesson"[\s\S]*Practicar la idea · 3[\s\S]*Avances de peón/)
  assert.match(ui.panel,/data-ui="workshop"/)
  ui.click({ui:'library'})
  const index=ui.get('modal').innerHTML
  assert.match(index,/name="unit"/)
  assert.match(index,/data-ui="workshop"/)
  assert.match(index,/1 de \d+ completadas/)
  const first=lessons.flatMap((l,i)=>l.stage===lessons[0].stage?[i]:[])
  const topics=new Set(first.map(i=>lessons[i].section))
  const options=index.match(/name="unit"[^>]*>([\s\S]*?)<\/select>/)[1]
  assert.equal(options.split('<option ').length-1,topics.size+1)
  for(const name of topics) assert.ok(options.includes(name))
  const list=index.split('class="course-rows"')[1]
  assert.deepEqual([...list.matchAll(/data-index="(\d+)"/g)].map(m=>+m[1]),first.slice(0,10))
  assert.match(index,/data-index="0" aria-current="true"/)
  ui.click({ui:'close'})
  ui.click({action:'practiceLesson'})
  for(let i=1;i<=3;i++) {
    assert.ok(ui.panel.includes('Práctica '+i+' de 3 · Avances de peón'))
    assert.doesNotMatch(ui.panel,/data-track|name="band"/)
    assert.equal(ui.state.puzzle.rated,false)
    if(i<3) ui.click({action:'nextPuzzle'})
  }
  const item=puzzles.find(p=>p.id===ui.state.puzzle.id)
  for(let i=1;i<item.moves.length;i+=2) ui.move(item.moves[i])
  assert.match(ui.panel,/Volver a la lección/)
  ui.click({ui:'coach'})
  assert.match(ui.panel,/Volver a la lección/)
  ui.click({action:'nextPuzzle'})
  assert.equal(ui.state.mode,'learn')
  assert.equal(ui.state.lesson.index,0)
  assert.equal(ui.state.lesson.complete,true)
})

test('Volver a la lección en curso desde Temario conserva la posición y las pistas, y repetir la completada las reinicia',async t=>{
  const ui=await activity(t)
  const index=lessons.findIndex(item=>item.id==='torre')
  const enter=()=>{
    ui.click({ui:'library'})
    ui.click({index:String(index)})
    assert.equal(ui.get('modal').open,false)
  }
  enter()
  ui.move(lessons[index].steps[0].answer)
  ui.click({action:'hint'})
  const before=ui.state.fen
  assert.equal(ui.state.lesson.step,1)
  assert.equal(ui.state.lesson.hints,1)
  enter()
  assert.match(ui.get('modal').innerHTML,/Reanudar · Paso 2 de 2/)
  assert.equal(ui.state.fen,before)
  assert.equal(ui.state.lesson.hints,1)
  ui.move(lessons[index].steps[1].answer)
  assert.ok(ui.state.lesson.complete)
  enter()
  assert.equal(ui.state.lesson.step,0)
  assert.equal(ui.state.lesson.hints,0)
  assert.equal(ui.state.lesson.complete,false)
  assert.ok(ui.state.lesson.items[index].done)
})

test('El taller ignora una carga tardía y aísla los clics del tablero de la academia',async t=>{
  const ui=await activity(t)
  const grid=ui.get('.lab-board')
  ui.get('workshop').querySelector=ui.get
  ui.click({ui:'library'})
  ui.click({ui:'workshop'})
  ui.click({ui:'close'})
  await import('../dist/workshop.js')
  await tick()
  assert.equal(grid.children.length,0)
  ui.click({ui:'workshop'})
  await tick()
  assert.equal(grid.children.length,64)
  assert.equal(grid.children.filter(cell=>cell.tabIndex===0).length,1)
  const before=ui.state.fen
  const original=ui.get('.lab-line').textContent
  ui.get('.advance').onclick()
  assert.notEqual(ui.get('.lab-line').textContent,original)
  ui.move('e2e4')
  assert.equal(ui.state.fen,before)
  ui.click({ui:'close'})
  ui.move('e2e4')
  assert.notEqual(ui.state.fen,before)
})

test('La vista muestra el turno real, la columna de cada color y el paso actual del historial',async t=>{
  const get=page(t)
  const {render}=await import('../dist/view.js?regression')
  const profile=fresh()
  profile.match={color:'b',level:3,moves:['e2e4','e7e5','g1f3']}
  const app=academy({lessons,puzzles,profile,render})
  assert.match(get('tools').innerHTML,/Juegan blancas/)
  app.dispatch('mode','play')
  assert.match(get('tools').innerHTML,/Juegan negras/)
  const history=()=>[...get('panel').innerHTML.split('class="timeline"')[0].matchAll(
    /<button data-ply="(\d+)"([^>]*)>([^<]+)<\/button>/g
  )].map(([,ply,attrs,san])=>[Number(ply),san,attrs.includes('aria-current="step"')])
  assert.deepEqual(history(),[[1,'e4',false],[2,'e5',false],[3,'Cf3',true]])
  app.dispatch('jump',2)
  assert.deepEqual(history(),[[1,'e4',false],[2,'e5',true],[3,'Cf3',false]])
  assert.equal(app.bridge.read().turn,'w')
})

test('El laboratorio admite mover a mano, pero no evaluar mientras hay una partida con un amigo',t=>{
  const get=page(t)
  install(t,{Option:class {constructor(text,value){this.text=text;this.value=value}}})
  const b=new Chess()
  laboratory({querySelector:get},{fen:b.fen(),version:1,board:{flipped:false},historyKeys:[key(b)],
    roomHelpBlocked:true},{evaluate:()=>assert.fail('No debe enviar la línea')})
  get('select').value='e2e4'
  get('form').onsubmit({preventDefault(){},stopPropagation(){}})
  assert.match(get('.lab-line').textContent,/e4/)
  assert.equal(get('.evaluate').disabled,true)
  get('.evaluate').onclick()
})

test('Deshacer en el laboratorio retira la quinta aparición de la posición, sin alterar la partida',t=>{
  const get=page(t)
  install(t,{Option:class {constructor(text,value){this.text=text;this.value=value}}})
  const b=new Chess(), keys=[key(b)]
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  for(let i=0;i<3;i++) for(const move of cycle) {
    b.move(move)
    keys.push(key(b))
  }
  const before=keys.slice()
  laboratory({querySelector:get},{fen:b.fen(),version:1,board:{flipped:false},historyKeys:keys},{})
  const play=uci=>{
    const select=get('select')
    assert(select.children.some(o=>o.value===uci))
    select.value=uci
    get('form').onsubmit({preventDefault(){},stopPropagation(){}})
  }
  for(const move of cycle) play(move)
  assert.match(get('.lab-line').textContent,/quíntuple repetición/)
  assert(get('.lab-choices').hidden)
  get('.back').onclick()
  assert.match(get('.lab-line').textContent,/Mueven negras/)
  assert(!get('.lab-choices').hidden)
  play('f6g8')
  assert.match(get('.lab-line').textContent,/quíntuple repetición/)
  assert.deepEqual(keys,before)
})

async function boot(t) {
  const get=page(t)
  t.mock.timers.enable({apis:['Date','setInterval','setTimeout'],now:Date.UTC(2026,1,1,12)})
  const p=fresh()
  addChallenges(p,[{fen:standard,played:'a2a3',answer:'e2e4',line:['e2e4'],ply:1}])
  Object.assign(p.challenges[0],{solved:true,stage:1,due:Date.now()+10000})
  let app,state
  install(t,{
    fetch:async path=>{assert.equal(path,'./puzzles.json');return {ok:true,json:async()=>puzzles}},
    createAcademy(options) {return app=academy({...options,profile:p})},
    watchVisibility,
    recordState(s) {state=s}
  })
  await withImports('app.js?'+encodeURIComponent(t.name),{
    './academy.js':'export const academy=globalThis.createAcademy, watchVisibility=globalThis.watchVisibility',
    './view.js':'export const render=globalThis.recordState, preferences=()=>({}), applyPreferences=()=>{}, revealActivity=()=>{}',
    './profile.js':'export const fresh=()=>({}), connect=async()=>({read:async()=>undefined}), decode=()=>{}'
  })
  await tick()
  assert(app && state)
  return {app,get,get state(){return state}}
}

test('Con Progreso visible, un reto vence y enciende el contador antes de la actualización de 30 segundos',async t=>{
  const ui=await boot(t)
  ui.app.dispatch('mode','progress')
  assert.equal(ui.state.training.nextDue,Date.now()+10000)
  t.mock.timers.tick(9999)
  assert.equal(ui.state.training.due,0)
  assert.equal(ui.state.challenges[0].review,false)
  t.mock.timers.tick(1)
  assert.equal(ui.state.training.due,1)
  assert.equal(ui.state.challenges[0].review,true)
  assert.equal(ui.state.training.nextDue,0)
})

test('Una autorización externa caduca a los 15 segundos, incluso si se retrasa el temporizador',async t=>{
  const ui=await boot(t)
  ui.app.dispatch('mode','learn')
  const dialog=ui.get('#decision')
  const hint=()=>ui.app.bridge.hint(ui.app.bridge.read().version)
  let now=1000
  t.mock.method(performance,'now',()=>now)
  const pending=hint()
  assert.match(ui.get('#question').textContent,/caduca en 15 segundos/)
  t.mock.timers.tick(14999)
  assert(dialog.open)
  t.mock.timers.tick(1)
  assert.equal(dialog.open,false)
  await assert.rejects(pending,/cancelada/)
  const delayed=hint()
  now+=15000
  dialog.close('yes')
  await assert.rejects(delayed,/cancelada/)
  assert.equal(ui.state.lesson.hints,0)
  const approved=hint()
  now+=14999
  dialog.close('yes')
  await approved
  assert.equal(ui.state.lesson.hints,1)
})

async function interactiveScene(t,onDrop,animated=false) {
  let scene
  t.after(()=>scene?.dispose())
  const get=page(t)
  const three=new URL('vendor/three.module.min.js',dist).href
  const {createScene}=await withImports('board3d.js?regression',{
    './vendor/three.module.min.js':`export * from '${three}'
      export class WebGLRenderer {
        constructor({canvas}) {this.canvas=canvas}
        shadowMap={};setClearColor(){}setSize(){}dispose(){}
        render(scene,camera) {Object.assign(this.canvas,{scene,camera})}
      }`,
    './table.js':`export const studioMap=()=>({dispose(){}}),polishMap=studioMap
      export const createTable=()=>({clear(){},contact(){},setSide(){},dispose(){}})
      export const markers=()=>({reset(){},put(){},dispose(){}})`
  })
  let draw
  const frame=(now=performance.now())=>{const f=draw;draw=null;f?.(now)}
  install(t,{devicePixelRatio:1,requestAnimationFrame:f=>{draw=f;return 1},
    matchMedia:()=>({matches:!animated,addEventListener(){}}),ResizeObserver:class {observe(){}disconnect(){}}})
  const captures=new Set()
  const canvas=Object.assign(get('scene'),{
    ownerDocument:document,clientWidth:600,clientHeight:600,parentElement:get('gallery'),
    getContext:()=>({}),setPointerCapture:id=>captures.add(id),
    hasPointerCapture:id=>captures.has(id),releasePointerCapture:id=>captures.delete(id),
    getBoundingClientRect:()=>({left:0,top:0,width:600,height:600})
  })
  const selected=[],drops=[]
  scene=createScene({canvas,pick:s=>selected.push(s),tilt:get('tilt'),reset:get('reset'),inspect:get('inspect'),
    drop:d=>{drops.push(d);onDrop?.(d)},failure:assert.fail})
  let flipped
  function show(game,version='v1',locked=false,learning=false) {
    flipped=game.flipped
    scene.update({...boardView(game,locked),learning},true,{version})
    frame()
  }
  function pointer(type,sq,{height=0,id=1,touch=false,dx=0,...extra}={}) {
    const [x,z]=center(sq,flipped)
    const point=new Vector3(x,height,z).project(canvas.camera)
    const event=Object.assign(new Event(type,{cancelable:true}),{
      button:0,isPrimary:id===1,pointerId:id,pointerType:touch?'touch':'mouse',
      clientX:(1+point.x)*300+dx,clientY:(1-point.y)*300,...extra
    })
    canvas.dispatchEvent(event)
    return event
  }
  function pose(sq) {
    for(const mesh of canvas.scene.children.filter(m=>m.isInstancedMesh)) {
      const i=mesh.userData.squares.indexOf(sq)
      if(i<0 || i>=mesh.count) continue
      const matrix=mesh.matrix.clone()
      mesh.getMatrixAt(i,matrix)
      const {x,y,z}=new Vector3().setFromMatrixPosition(matrix)
      return {x,y,z,heading:Math.atan2(matrix.elements[8],matrix.elements[0])}
    }
    assert.fail('Falta la pieza de '+sq)
  }
  show(createBoard())
  return {canvas,scene,show,pointer,selected,drops,frame,pose,get,captures}
}

test('Volver a la casilla de origen tras girar la cámara no mueve la pieza seleccionada',async t=>{
  const {show,pointer,selected,canvas}=await interactiveScene(t)
  const game=createBoard()
  game.selected='e2'
  show(game)
  const before=canvas.camera.position.clone()
  pointer('pointerdown','e4')
  pointer('pointermove','e4',{dx:48})
  assert(!before.equals(canvas.camera.position))
  pointer('pointermove','e4')
  pointer('pointerup','e4')
  assert.deepEqual(selected,[])
  pointer('pointerdown','e4')
  pointer('pointerup','e4')
  assert.deepEqual(selected,['e4'])
})

test('3D · la lección explica destinos rechazados y distingue soltar fuera o en el origen',async t=>{
  const {pointer,show,get,drops,frame}=await interactiveScene(t,d=>ui.app.dispatch('drag',d))
  const ui=await activity(t,fresh(),get)
  ui.app.dispatch('lesson',lessons.findIndex(l=>l.id==='caballo'))
  const game=createBoard(ui.state.fen)
  function tryDrop(to,opts={}) {
    show(game,ui.state.version,false,true)
    pointer('pointerdown','b1')
    pointer('pointermove','b3')
    frame()
    assert.match(get('grip-help').textContent,/b1 → b3/)
    pointer('pointerup',to,opts)
  }
  tryDrop('b1')
  tryDrop('b3',{clientX:-50})
  assert.equal(drops.length,0)
  tryDrop('b3')
  assert.match(ui.get('arena-brief').textContent,/b1 → b3 no es legal.*caballo salta en L/)
  assert.match(ui.panel,/lesson-feedback/)
  tryDrop('a3')
  assert.match(ui.get('arena-brief').textContent,/b1 → a3 es legal.*no ataca/)
  tryDrop('c3')
  assert.equal(ui.state.lesson.complete,true)
  assert.doesNotMatch(ui.panel,/lesson-feedback/)
})

test('3D · volver a la parte alta de la pieza no juega la casilla de detrás',async t=>{
  const {pointer,show,get,drops,selected,frame}=await interactiveScene(t)
  for(const [game,from,height,tilt] of [
    [createBoard(),'e2',.83,54],
    [createBoard(lessons.find(l=>l.id==='dama').fen),'c2',1.31,64]
  ]) {
    show(game,'v1',false,true)
    get('tilt').value=String(tilt)
    get('tilt').dispatchEvent(new Event('input'))
    for(const paint of [true,false]) {
      pointer('pointerdown',from,{height})
      pointer('pointermove','d6')
      frame()
      assert.match(get('grip-help').textContent,new RegExp('^'+from+' → d6'))
      pointer('pointermove',from,{height})
      if(paint) {
        frame()
        assert.match(get('grip-help').textContent,/cancelar/)
      }
      pointer('pointerup',from,{height,dx:1})
    }
  }
  assert.deepEqual(drops,[])
  assert.deepEqual(selected,[])
})

test('3D · la pieza sube al pulsar, gira con la rueda y aterriza sin repetir el recorrido',async t=>{
  const game=createBoard()
  const {pointer,canvas,frame,show,pose,selected,drops,captures,get}=await interactiveScene(t,d=>{
    move(game,d.from+d.to)
    show(game,'v2')
  },true)
  show(game)
  const camera=canvas.camera.position.clone(),before=pose('g1')
  pointer('pointerdown','g1')
  assert(pose('g1').y>0)
  assert(pointer('wheel','g1',{deltaY:90}).defaultPrevented)
  assert.notEqual(pose('g1').heading,before.heading)
  pointer('pointermove','f3')
  frame()
  const held=pose('g1')
  assert.match(get('grip-help').textContent,/g1 → f3/)
  assert.deepEqual([held.x,held.z],center('f3',false))
  assert(held.y>0)
  pointer('pointerup','f3')
  assert.deepEqual(drops,[{from:'g1',to:'f3',version:'v1'}])
  assert.equal(captures.size,0)
  assert.deepEqual(selected,[])
  assert.equal(pose('g1').z,held.z)
  frame(performance.now()+500)
  assert.deepEqual(pose('f3'),{...held,y:0,heading:before.heading})
  assert(camera.equals(canvas.camera.position))
})

test('3D · segundo dedo gira, el primero mueve y la cámara permanece fija con negras abajo',async t=>{
  const {pointer,show,pose,canvas,drops,selected,get}=await interactiveScene(t)
  const game=createBoard()
  move(game,'e2e4')
  game.flipped=true
  show(game)
  const before=pose('b8'),camera=canvas.camera.position.clone(),touch={touch:true}
  pointer('pointerdown','b8',touch)
  assert.match(get('grip-help').textContent,/otro dedo/)
  pointer('pointerdown','e5',{...touch,id:2})
  pointer('pointermove','d5',{...touch,id:2})
  assert.notEqual(pose('b8').heading,before.heading)
  pointer('pointerup','d5',{...touch,id:2})
  pointer('lostpointercapture','d5',{...touch,id:2})
  pointer('pointermove','c6',touch)
  pointer('pointerup','c6',touch)
  assert.deepEqual(drops,[{from:'b8',to:'c6',version:'v1'}])
  assert.deepEqual(selected,[])
  assert(camera.equals(canvas.camera.position))
  pointer('pointerdown','b8',touch)
  pointer('pointerup','a6',touch)
  assert.deepEqual(drops.at(-1),{from:'b8',to:'a6',version:'v1'})
})

test('3D · cancelar, girar sin mover, perder el foco o cambiar de posición no juega ni selecciona',async t=>{
  const {pointer,show,pose,drops,selected,captures,frame}=await interactiveScene(t)
  const game=createBoard(),before=pose('e2')
  for(const cancel of [
    ()=>pointer('pointercancel','e4'),()=>pointer('lostpointercapture','e4'),
    ()=>window.dispatchEvent(new Event('blur')),
    ()=>window.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'})),
    ()=>pointer('pointerup','e4',{clientX:-1}),()=>pointer('pointerup','e5'),
    ()=>show(game,'v2'),()=>show(game,'v1',true),()=>show(createBoard())
  ]) {
    show(game)
    pointer('pointerdown','e2')
    pointer('pointermove','e4')
    frame()
    assert(pose('e2').y>0)
    cancel()
    pointer('pointerup','e4')
    assert.deepEqual(pose('e2'),before)
    assert.equal(captures.size,0)
  }
  pointer('pointerdown','e2')
  pointer('wheel','e2',{deltaY:100})
  pointer('pointerup','e2')
  assert.deepEqual(drops,[])
  assert.deepEqual(selected,[])
  pointer('pointerdown','e2')
  pointer('pointerup','e2')
  assert.deepEqual(selected,['e2'])
})

test('3D · el caballo rival de f6 sigue bloqueando Axf7+ al arrastrar, incluso sin selección previa',async t=>{
  const {show,pointer,drops,canvas}=await interactiveScene(t)
  const game=createBoard()
  for(const m of ['e2e4','e7e5','g1f3','b8c6','f1c4','g8f6']) move(game,m)
  show(game)
  const camera=canvas.camera.position.clone()
  pointer('pointerdown','f6')
  pointer('pointermove','f7')
  pointer('pointerup','f7')
  assert(camera.equals(canvas.camera.position))
  pointer('pointerdown','c4')
  pointer('pointermove','f7')
  pointer('pointerup','f6',{height:1.12})
  assert.deepEqual(drops,[])
  pointer('pointerdown','c4')
  pointer('pointermove','f6')
  pointer('pointerup','f7')
  assert.deepEqual(drops,[{from:'c4',to:'f7',version:'v1'}])
})

test('3D · el arrastre respeta enroque, al paso, promoción, clavadas y el modo de exposición',async t=>{
  const {show,pointer,drops,get}=await interactiveScene(t)
  const drag=(from,to)=>{
    pointer('pointerdown',from)
    pointer('pointermove',to)
    pointer('pointerup',to)
  }
  for(const [fen,from,to] of [
    ['4k3/8/8/8/8/8/8/4K2R w K - 0 1','e1','g1'],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2','e5','d6'],
    ['4k3/P7/8/8/8/8/8/4K3 w - - 0 1','a7','a8']
  ]) {
    show(createBoard(fen))
    drag(from,to)
    assert.deepEqual(drops.splice(0),[{from,to,version:'v1'}])
  }
  show(createBoard('4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1'))
  drag('e2','d2')
  const game=createBoard()
  show(game,'v1',true)
  drag('e2','e4')
  show(game)
  get('inspect').dispatchEvent(new Event('click'))
  drag('e2','e4')
  assert.deepEqual(drops,[])
})
