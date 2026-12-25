import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {readFileSync} from 'node:fs'

const dist=new URL('../dist/',import.meta.url)
const puzzles=JSON.parse(readFileSync(new URL('puzzles.json',dist)))
let page=0

function install(t,values) {
  for(const [name,value] of Object.entries(values)) {
    const previous=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{
      if(previous) Object.defineProperty(globalThis,name,previous)
      else delete globalThis[name]
    })
  }
}

// Keep the real controller, lesson catalogue, WebMCP and app entry point.
// The optional dependency can fail over loopback or wait on an explicit gate.
async function boot(t,{missing,lang='es',hash='',saved}={}) {
  const id=++page
  const entry=new URL('app.js?boot='+id,dist).href
  const optional=new URL('tour.js?boot='+id,dist).href
  const tools=new Map(),requests=[]
  const gate=Promise.withResolvers()
  const ready=Promise.withResolvers()
  const dialog={id:'tour',dataset:{},open:false,showModal(){this.open=true}}
  const toggle={disabled:false,setAttribute(){}},main={}
  const doc=Object.assign(new EventTarget(),{
    documentElement:{},hidden:false,
    querySelector:s=>s==='#language'?toggle:s==='#main'?main:null,
    getElementById:s=>s==='tour'?dialog:null,
    modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}
  })
  const fixture={gate,saved,render(state,dispatch){fixture.state=state;fixture.act=dispatch},
    install(options){fixture.options=options}}
  const fetchLocal=globalThis.fetch
  let origin
  if(missing) {
    const server=createServer((req,res)=>{
      requests.push(req.url)
      res.writeHead(404)
      res.end()
    })
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    origin='http://127.0.0.1:'+server.address().port
    t.after(()=>new Promise(resolve=>server.close(resolve)))
  }
  const loading=Promise.withResolvers()
  install(t,{
    document:doc,window:new EventTarget(),location:new URL('https://academy.example/?lang='+lang+hash),
    history:{replaceState(){}},setInterval:()=>0,
    fetch:async path=>{
      if(path==='./puzzles.json') return {ok:true,json:async()=>puzzles}
      assert.equal(path,origin+'/'+missing)
      return fetchLocal(path)
    },
    tourFixture:fixture
  })
  Object.defineProperty(dialog.dataset,'ready',{set:value=>ready.resolve(value)})
  const stub=source=>({url:'data:text/javascript,'+encodeURIComponent(source)+'#'+id,shortCircuit:true})
  const missingModule=()=>stub(`
    const response=await fetch('${origin}/${missing}')
    if(!response.ok) throw Error('HTTP '+response.status)
    export function installTour(){}
    export function tourState(){}
  `)
  const hooks=registerHooks({
    resolve(specifier,context,next) {
      if(context.parentURL===optional && specifier==='./tour-state.js' && missing==='tour-state.js')
        return missingModule()
      if(context.parentURL!==entry) return next(specifier,context)
      switch(specifier) {
        case './language.js': return {url:new URL('language.js?startup='+id,dist).href,shortCircuit:true}
        case './view.js': return stub('export const render=tourFixture.render, preferences=()=>({}), applyPreferences=()=>{}, revealActivity=()=>{}')
        case './engine.js': return stub('export class Engine {search(){throw Error("unexpected search")}}')
        case './profile.js': return stub("export {fresh,decode} from '"+new URL('profile.js',dist).href+
          "'; export const connect=async()=>({read:async()=>tourFixture.saved,write:async()=>{}})")
        case './tour.js':
          loading.resolve()
          if(missing==='tour.js') return missingModule()
          if(missing==='tour-state.js') return {url:optional,shortCircuit:true}
          return stub('await tourFixture.gate.promise; export const installTour=tourFixture.install')
        default: return next(specifier,context)
      }
    }
  })
  t.after(()=>{gate.resolve();hooks.deregister()})
  await import(entry)
  await loading.promise
  await tick()
  assert.ok(fixture.state)
  assert.equal(tools.size,9)
  const click=note=>{
    const trigger={parentElement:{querySelector:s=>s==='[data-tour-message]'?note:null}}
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:s=>s==='[data-tour-replay]'?trigger:null}})
    doc.dispatchEvent(event)
  }
  return {fixture,requests,dialog,tools,click,main,ready:ready.promise,release:()=>gate.resolve()}
}

for(const missing of ['tour.js','tour-state.js']) {
  test('Un 404 en '+missing+' conserva el tablero, las herramientas y la ayuda al repetir la visita',{timeout:6000},async t=>{
    const lang=missing==='tour.js'?'es':'en'
    const ui=await boot(t,{missing,lang})
    assert.equal(await ui.ready,'false')
    assert.deepEqual(ui.requests,['/'+missing])
    assert.equal(ui.dialog.open,false)
    assert.equal(ui.main.textContent,undefined)
    const position=ui.tools.get('chess_get_position')
    const start=await position({})
    assert.ok(start.legalMoves.includes('e2e4'))
    ui.fixture.act('square','e2')
    ui.fixture.act('square','e4')
    assert.notEqual((await position({})).fen,start.fen)
    for(const mode of ['learn','progress']) {
      ui.fixture.act('mode',mode)
      const note={hidden:true}
      ui.click(note)
      assert.equal(note.hidden,false)
      assert.match(note.textContent,lang==='es'?/visita no está disponible.*seguir practicando/i:/tour is unavailable.*keep practising/i)
      assert.equal((await position({})).mode,mode)
    }
  })
}

test('La primera pantalla es Jugar, incluso con una lección guardada y una partida a medias',async t=>{
  const {fresh}=await import('../dist/profile.js')
  const saved=fresh()
  saved.match={color:'b',level:2,moves:['d2d4'],helped:false,claimed:false}
  saved.bookmark={mode:'learn',id:'primera-jugada',step:0,hints:1,flipped:false,personal:false}
  const ui=await boot(t,{saved})
  ui.release()
  await ui.ready
  const f=ui.fixture
  assert.equal(f.state.mode,'play')
  assert.deepEqual(f.state.play.history,['d4'])
  assert.equal(f.state.play.color,'b')
  assert.equal(f.state.board.turn,'b')
  f.act('mode','learn')
  assert.equal(f.state.lesson.hints,1)
  assert.equal(f.state.lesson.items[f.state.lesson.index].id,'primera-jugada')
  f.act('mode','play')
  assert.deepEqual(f.state.play.history,['d4'])
})

test('Al recargar con el rival al turno, continúa la partida y vuelve el turno del alumno',{timeout:5000},async t=>{
  const {fresh}=await import('../dist/profile.js')
  const saved=fresh()
  saved.match={color:'w',level:1,moves:['e2e4'],helped:false,claimed:false}
  const ui=await boot(t,{saved})
  assert.equal(ui.fixture.state.mode,'play')
  ui.release()
  await ui.ready
  await t.waitFor(()=>assert.equal(ui.fixture.state.play.history.length,2))
  assert.equal(ui.fixture.state.board.turn,'w')
  assert.equal(ui.fixture.state.play.thinking,false)
  assert.equal(ui.fixture.state.play.history[0],'e4')
})

for(const mode of ['learn','puzzles','progress']) {
  test('Cambiar idioma conserva la sección '+mode,async t=>{
    const ui=await boot(t,{lang:'en',hash:'#resume-'+mode})
    assert.equal(ui.fixture.state.mode,mode)
    ui.release()
    await ui.ready
    assert.equal(ui.fixture.options.blocked,true)
  })
}

for(const action of ['idle','board','WebMCP','early replay','resume']) {
  test('Importación lenta de la visita sin interrumpir al alumno · '+action,{timeout:6000},async t=>{
    const ui=await boot(t,{hash:action==='resume'?'#resume-play':''})
    const {fixture,tools}=ui
    assert.equal(fixture.options,undefined)
    const note={hidden:true}
    assert.equal(fixture.state.mode,'play')
    if(action==='board') fixture.act('square','e2')
    if(action==='WebMCP') await tools.get('chess_get_position')({})
    if(action==='early replay') {
      ui.click(note)
      assert.match(note.textContent,/Preparando la visita/)
    }
    const {mode,fen,version}=fixture.state
    ui.release()
    assert.equal(await ui.ready,'true')
    assert.equal(fixture.options.existing,false)
    assert.equal(fixture.options.blocked,action!=='idle')
    assert.equal(fixture.options.read().mode,mode)
    assert.equal(fixture.state.fen,fen)
    assert.equal(fixture.state.version,version)
    assert.equal((await tools.get('chess_get_position')({})).version,version)
    if(action==='early replay') assert.match(note.textContent,/Visita lista/)
    const nextNote={hidden:true}
    ui.click(nextNote)
    assert.equal(nextNote.hidden,true)
  })
}

test('Un perfil guardado se reconoce aunque aún no tenga lecciones. Empezar abre el índice recomendado exacto',async t=>{
  const {fresh}=await import('../dist/profile.js')
  const ui=await boot(t,{saved:fresh()})
  ui.release()
  assert.equal(await ui.ready,'true')
  const f=ui.fixture
  assert.equal(f.options.existing,true)
  assert.equal(f.options.blocked,false)
  assert.notEqual(f.state.lesson.index,7)
  f.options.startLesson(7)
  assert.equal(f.state.mode,'learn')
  assert.equal(f.state.lesson.index,7)
  assert.equal(f.state.lesson.items[7].id,f.options.lessons[7].id)
})

test('Un perfil ilegible evita la bienvenida y conserva visible el aviso del controlador',async t=>{
  const ui=await boot(t,{saved:{version:999}})
  ui.release()
  assert.equal(await ui.ready,'true')
  assert.equal(ui.fixture.options.existing,true)
  assert.equal(ui.fixture.options.blocked,true)
  assert.equal(ui.fixture.state.stats.blocked,true)
  assert.match(ui.fixture.state.notice.text,/No se pudo leer el progreso/)
})
