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
