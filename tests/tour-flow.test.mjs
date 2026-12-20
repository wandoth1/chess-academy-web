import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {setImmediate as tick,setTimeout as wait} from 'node:timers/promises'
import {installTour} from '../dist/tour.js'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {fresh} from '../dist/profile.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const selectors=['#nav [data-mode="learn"]','#nav [data-mode="puzzles"]','#nav [data-mode="play"]',
  '.mast .coach','#nav [data-mode="progress"]','#nav [data-mode="progress"]','#tools [data-ui="settings"]']

// The academy, controller, lessons and tour views are real. Only browser
// primitives are simulated. The offline browser test also checks the actual DOM.
class Element extends EventTarget {
  children=[]
  dataset={}
  style={}
  classList={toggle(){}}
  hidden=true
  open=false
  offsetWidth=288
  offsetHeight=468
  setAttribute(name,value) {this[name]=value}
  removeAttribute(name) {if(name==='style') this.style={}}
  append(...items) {this.children.push(...items)}
  replaceChildren(...items) {this.children=items;this.innerHTML=''}
  focus() {document.activeElement=this}
  showModal() {this.open=true}
  close() {this.open=false}
  remove() {this.removed=true}
  scrollIntoView() {}
  querySelector() {return new Element()}
}

async function setup(t,options={}) {
  const d=new Element(),win=new Element(),modal=new Element(),invite=new Element(),shade=new Element()
  const main=new Element(),tab=new Element(),demo=new Element(),box=new Element(),toggle=new Element()
  const viewport={clientWidth:1366,clientHeight:768}
  let top=0,highlight,frame,profile=fresh(),state,asked=false
  const get=()=>state
  const local=new Map(),storage={getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)}
  const writes=[]
  const app=academy({lessons,puzzles,profile,initialMode:options.initialMode,store:{write:value=>writes.push(value)},render:s=>{state=s}})
  const globals={document:d,window:win,localStorage:storage,sessionStorage:undefined,
    requestAnimationFrame:cb=>{frame=cb;return 1},cancelAnimationFrame:()=>{frame=null}}
  for(const [name,value] of Object.entries(globals)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{if(old) Object.defineProperty(globalThis,name,old);else delete globalThis[name]})
  }
  win.scrollTo=()=>{}
  d.createElement=()=>new Element()
  d.documentElement=viewport
  d.getElementById=id=>({tour:modal,'tour-shade':shade,'tour-invite':invite,main})[id]
  d.querySelector=selector=>{
    if(selector==='dialog[open]') return null
    highlight=selector
    return tab
  }
  tab.getBoundingClientRect=()=>({top,bottom:top+44,left:5,right:95,width:90,height:44})
  tab.scrollIntoView=()=>{top=0}
  demo.firstElementChild=box
  demo.isConnected=true
  box.querySelector=selector=>selector==='button'?toggle:selector==='canvas'?box:new Element()
  modal.querySelector=selector=>{
    if(selector==='#tour-demo') return modal.innerHTML.includes('id="tour-demo"')?demo:null
    return new Element()
  }
  const fire=(receiver,button)=>{
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>button}})
    receiver.dispatchEvent(event)
  }
  function click(tour,level) {
    assert.ok(modal.open && modal.innerHTML.includes('data-tour="'+tour+'"'),tour)
    if(level) assert.ok(modal.innerHTML.includes('data-level="'+level+'"'))
    fire(modal,{dataset:{tour,level}})
  }
  async function ready() {
    for(let i=0;i<200&&!modal.innerHTML?.includes('data-tour="start"');i++) await wait(10)
    assert.ok(modal.open && modal.innerHTML.includes('data-tour="start"'))
  }
  const replay=()=>fire(d,{parentElement:invite})
  installTour({existing:false,blocked:false,lessons,puzzles,read:get,deciding:()=>asked,
    switchLanguage:()=>assert.fail('unexpected language change'),startLesson:i=>app.dispatch('lesson',i),...options})
  return {modal,invite,app,profile,local,writes,ready,click,replay,get,highlight:()=>highlight,
    permission:value=>{asked=value},escape:()=>modal.dispatchEvent(new Event('cancel')),
    async full() {
      await ready()
      click('start')
      for(let step=0;step<7;step++) {
        assert.ok(modal.innerHTML.includes((step+1)+'/7'))
        assert.equal(highlight,selectors[step])
        click('next')
      }
    },
    shrink() {
      top=58
      Object.assign(viewport,{clientWidth:320,clientHeight:568})
      win.dispatchEvent(new Event('scroll'))
      win.dispatchEvent(new Event('resize'))
      frame()
      assert.equal(top,0)
      assert.equal(shade.style.top,'-3px')
      assert.equal(modal.style.maxHeight,'492px')
    },toggle,box}
}

test('Jugar al entrar deja el tablero libre y permite abrir la visita y elegir una lección',async t=>{
  const f=await setup(t,{initialMode:'play'})
  assert.equal(f.modal.open,false)
  assert.equal(f.invite.hidden,false)
  assert.equal(f.get().mode,'play')
  f.replay()
  await f.full()
  f.click('level','regular')
  assert.equal(f.writes.length,0)
  f.click('go')
  assert.equal(f.get().mode,'learn')
  assert.equal(lessons[f.get().lesson.index].id,'doble')
})

for(const [level,id] of Object.entries({new:'primera-jugada',rules:'sin-defensa',regular:'doble',advanced:'doble-jaque'})) {
  test('Empezar lección abre y guarda exactamente la recomendada · '+level,async t=>{
    const f=await setup(t)
    await f.full()
    f.click('level',level)
    const expected=lessons.find(l=>l.id===id)
    assert.ok(f.modal.innerHTML.includes('<h3>'+expected.title+'</h3>'))
    assert.equal(f.writes.length,0)
    f.click('go')
    await f.app.flush()
    assert.equal(f.modal.open,false)
    assert.equal(lessons[f.get().lesson.index].id,id)
    assert.equal(f.get().fen,expected.fen)
    assert.equal(f.writes.length,1)
    assert.equal(f.writes[0].bookmark.id,id)
    assert.equal(f.writes[0].rating,800)
    assert.deepEqual(f.writes[0].lessons,[])
  })
}

test('Invitación, permisos y recuperación respetan el perfil real',async t=>{
  const f=await setup(t,{existing:true})
  assert.equal(f.invite.hidden,false)
  assert.equal(f.modal.open,false)
  f.permission(true)
  f.replay()
  assert.equal(f.modal.open,false)
  f.permission(false)
  for(const s of [{analyzing:true},{board:{promotion:true}},{stats:{restoring:true}}]) {
    const before={...f.get()}
    Object.assign(f.get(),s)
    f.replay()
    assert.equal(f.modal.open,false)
    Object.assign(f.get(),before)
  }
  f.app.dispatch('hint')
  await f.app.flush()
  const before=structuredClone(f.profile),board=f.app.bridge.read(),writes=f.writes.length
  assert.ok(board.hint)
  f.replay()
  await f.full()
  f.click('level','advanced')
  assert.ok(!f.modal.innerHTML.includes('data-tour="go"'))
  f.click('finish')
  await f.app.flush()
  assert.deepEqual(f.app.bridge.read(),board)
  assert.deepEqual(f.profile,before)
  assert.equal(f.writes.length,writes)
})
test('La visita solo promete guardado local mientras se puede guardar el progreso',async t=>{
  const f=await setup(t)
  await f.ready()
  assert.match(f.modal.innerHTML,/Progreso guardado en este navegador/)
  for(const stats of [{saved:false},{saved:true,blocked:true},{saved:true,blocked:false,conflict:true}]) {
    f.click('skip')
    Object.assign(f.get().stats,stats)
    f.replay()
    await f.ready()
    assert.match(f.modal.innerHTML,/Sin guardado local. Exporta una copia desde Progreso/)
    assert.doesNotMatch(f.modal.innerHTML,/Progreso guardado en este navegador/)
  }
})
test('No oculta el aviso de recuperación ni al volver de cambiar el idioma',async t=>{
  const f=await setup(t,{blocked:true,welcome:true})
  assert.equal(f.modal.open,false)
  assert.equal(f.invite.hidden,true)
  assert.equal(f.local.size,0)
})
test('Escape durante la carga recuerda la salida y no reabre la bienvenida',async t=>{
  const f=await setup(t)
  f.escape()
  await tick()
  assert.equal(f.modal.open,false)
  assert.equal(f.local.get('academy-tour-seen'),'1')
  assert.equal(f.writes.length,0)
})
test('Al rotar, reencuadra Aprender y Mis retos sin reiniciar el paso',async t=>{
  const f=await setup(t)
  await f.ready()
  f.click('start')
  f.shrink()
  for(let i=0;i<4;i++) f.click('next')
  f.shrink()
  assert.ok(f.modal.innerHTML.includes('5/7'))
  f.escape()
})
test('Al salir de la vista 3D se libera la escena aunque se vuelva atrás o se salte la visita',async t=>{
  const hooks=registerHooks({resolve(s,ctx,next) {
    if(ctx.parentURL?.endsWith('/tour-preview.js') && s==='./board3d.js')
      return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
        'export function createScene({canvas}){return {update(){canvas.started=true},dispose(){canvas.disposals=(canvas.disposals??0)+1}}}')}
    return next(s,ctx)
  }})
  t.after(()=>hooks.deregister())
  const f=await setup(t)
  await f.ready()
  f.click('start')
  for(let i=0;i<6;i++) f.click('next')
  await f.toggle.onclick()
  assert.ok(f.box.started)
  f.click('back')
  assert.equal(f.box.disposals,1)
  f.click('next')
  await f.toggle.onclick()
  f.click('skip')
  assert.equal(f.box.disposals,2)
})
