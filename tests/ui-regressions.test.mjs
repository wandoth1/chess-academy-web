import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { setImmediate as tick } from 'node:timers/promises'
import { Chess } from '../dist/vendor/chess.js'
import { PerspectiveCamera, Vector3 } from '../dist/vendor/three.module.min.js'
import { center, positionCamera, startAngle } from '../dist/camera.js'
import { academy } from '../dist/academy.js'
import { lessons } from '../dist/lessons.js'
import { laboratory } from '../dist/lab.js'
import { key, standard } from '../dist/game.js'
import { fresh } from '../dist/profile.js'
import { addChallenges } from '../dist/sessions.js'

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

async function activity(t,profile=fresh()) {
  const get=page(t)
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
  assert.match(get('nav').innerHTML,/Learn[\s\S]*Puzzles[\s\S]*Play[\s\S]*Progress/)
  assert.match(get('tools').innerHTML,/White to move/)
  assert.match(get('board').children[7].children[3]['aria-label'],/d1, White queen/)
  assert.match(panel.innerHTML,/Your goal/)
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
  assert.equal(index.split('<section ').length-1,new Set(lessons.map(l=>l.section)).size)
  assert.deepEqual([...index.matchAll(/data-index="(\d+)"/g)].map(m=>+m[1]).sort((a,b)=>a-b),lessons.map((_,i)=>i))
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
    recordState(s) {state=s}
  })
  await withImports('app.js?'+encodeURIComponent(t.name),{
    './academy.js':'export const academy=globalThis.createAcademy',
    './view.js':'export const render=globalThis.recordState, preferences=()=>({}), applyPreferences=()=>{}',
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

test('Volver a la casilla de origen tras girar la cámara no mueve la pieza seleccionada',async t=>{
  const get=page(t)
  const three=new URL('vendor/three.module.min.js',dist).href
  const {createScene}=await withImports('board3d.js?regression',{
    './vendor/three.module.min.js':`export * from '${three}'
      export class WebGLRenderer {shadowMap={};setClearColor(){}setSize(){}dispose(){}}`,
    './table.js':`export const studioMap=()=>({dispose(){}}),polishMap=studioMap
      export const createTable=()=>({clear(){},contact(){},setSide(){},dispose(){}})
      export const markers=()=>({reset(){},put(){},dispose(){}})`
  })
  install(t,{devicePixelRatio:1,requestAnimationFrame:()=>1,ResizeObserver:class {observe(){}disconnect(){}}})
  const canvas=Object.assign(get('scene'),{
    ownerDocument:document,clientWidth:600,clientHeight:600,
    getContext:()=>({}),setPointerCapture(){},
    getBoundingClientRect:()=>({left:0,top:0,width:600,height:600})
  })
  const selected=[]
  const scene=createScene({canvas,pick:s=>selected.push(s),tilt:get('tilt'),reset:get('reset')})
  try {
    scene.update({pieces:{e2:'wP'},turn:'w',selected:'e2',targets:['e4'],last:[],marks:[],flipped:false},true)
    const camera=new PerspectiveCamera(26,1,.1,65)
    positionCamera(camera,1,0,startAngle)
    const [x,z]=center('e4',false)
    const point=new Vector3(x,0,z).project(camera)
    const pointer=(type,dx=0)=>canvas.dispatchEvent(Object.assign(new Event(type),{
      button:0,isPrimary:true,pointerId:1,clientX:(1+point.x)*300+dx,clientY:(1-point.y)*300
    }))
    pointer('pointerdown')
    pointer('pointermove',48)
    pointer('pointermove')
    pointer('pointerup')
    assert.deepEqual(selected,[])
    pointer('pointerdown')
    pointer('pointerup')
    assert.deepEqual(selected,['e4'])
  } finally {scene.dispose()}
})
