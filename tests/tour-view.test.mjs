import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {tourView} from '../dist/tour-view.js'

const counts={lessons:83,puzzles:2140,rivals:17}
const actions=html=>[...html.matchAll(/data-tour="([a-z]+)"/g)].map(m=>m[1])
const choice={title:'a4 <img src=x>',reason:'Practica & piensa </p><script>1</script>'}
const paragraphs=html=>[...html.matchAll(/<p>([^<]+)<\/p>/g)].map(m=>m[1])
// Keep each rating rule tied to its mode. Checking words in isolation would
// accept the opposite meaning or a swap between Learn and Assess.
const rules=html=>[...html.matchAll(/<strong>([^<]+)<\/strong><p>([^<]+)<\/p>/g)].map(m=>m.slice(1))

test('welcome keeps a single entry and exit, with language choice only when allowed',()=>{
  const welcome=maySwitch=>tourView({page:'welcome',maySwitch})
  assert.deepEqual(actions(welcome(true)),['language','skip','start'])
  assert.deepEqual(actions(welcome(false)),['skip','start'])
  assert.match(welcome(true),/lang="en"/)
  assert.match(welcome(true),/1 min/)
  const text=tourView({page:'welcome',counts,saved:true})
  assert.match(welcome(true),/Sin guardado local. Exporta una copia desde Progreso/)
  for(const value of ['83','2.140','17','Stockfish']) assert.ok(text.includes(value))
  assert.deepEqual(paragraphs(text),['Aprende paso a paso, juega a tu ritmo y revisa tus partidas con Stockfish, un potente motor de ajedrez.'])
  assert.match(text,/>Gratis · Sin cuenta · Progreso guardado en este navegador<\/small>/)
  assert.match(welcome(false),/<h2 id="tour-title" tabindex="-1">/)
})

function verifySteps(render,titles,formattedCount) {
  const pages=titles.map((title,page)=>{
    const html=render({page,counts})
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
    assert.equal(new Set(ids).size,ids.length)
    assert.equal(ids.includes('tour-demo'),[0,3,4,6].includes(page))
    assert.ok(html.includes('>'+title+'</h2>'))
    assert.match(html,/<h2 id="tour-title" tabindex="-1">/)
    assert.equal(html.match(/class="tour-done"/g).length,page+1)
    assert.ok(html.includes((page+1)+'/7'))
    assert.deepEqual(actions(html),['skip','back','next'])
    assert.doesNotMatch(html,/<button(?! type="button")|undefined|NaN|data-action=/)
    return html
  })
  assert.ok(pages[0].includes('83'))
  assert.ok(pages[1].includes(formattedCount))
  assert.ok(pages[2].includes('17'))
  assert.ok(pages[3].includes('Stockfish'))
  return pages
}

test('seven Spanish steps use real catalogue counts and leave just the four demo slots',()=>{
  const pages=verifySteps(tourView,['Aprender','Ejercicios','Jugar','Entrenador','Mis retos','Progreso','Personalización'],'2.140')
  assert.deepEqual(rules(pages[1]),[
    ['Aprender','Prueba ideas y usa pistas sin que cambie tu nivel.'],
    ['Evaluar','Con Todos los temas y Mi nivel, cuenta el primer intento de cada ejercicio nuevo. Una pista puede restar puntos.']
  ])
  assert.deepEqual(paragraphs(pages[3]),['Explora jugadas con Stockfish. En partida, el análisis cuenta como ayuda.'])
  assert.match(pages[4],/Predice y defiende.*Temario.*Progreso.*Mis retos/)
  assert.match(pages[5],/Preparar sin conexión/)
})

test('the recommendation text is escaped and only a valid, permitted choice offers to start',()=>{
  const render=(level,canStart,recommendation=choice)=>tourView({page:'level',level,recommendation,canStart})
  for(const level of ['new','rules','regular','advanced']) {
    const html=render(level,true)
    assert.equal(actions(html).filter(a=>a==='level').length,4)
    assert.equal(html.match(/aria-pressed="true"/g).length,1)
    assert.ok(html.includes('data-level="'+level+'" aria-pressed="true"'))
    assert.match(html,/data-tour="go"/)
    assert.match(html,/a4 &lt;img src=x&gt;/)
    assert.match(html,/Practica &amp; piensa/)
    assert.doesNotMatch(html,/<img|<script/)
  }
  const paused=render('new',false)
  assert.match(paused,/a4 &lt;img.*<\/h3><p>Practica &amp; piensa/)
  assert.match(paused,/Temario/)
  for(const html of [paused,render(null,true),render('unknown',true),render('new',true,null)]) {
    assert.ok(actions(html).includes('finish'))
    assert.ok(!actions(html).includes('go'))
  }
})

test('English renders all pages and explains how to return to a lesson without interrupting play',async()=>{
  // Reload the actual translation helper with the English URL preference.
  const entry=new URL('../dist/tour-view.js?en',import.meta.url).href
  const hooks=registerHooks({resolve(specifier,context,next) {
    const result=next(specifier,context)
    if(context.parentURL===entry && specifier==='./language.js') return {...result,url:result.url+'?en'}
    return result
  }})
  const prior=globalThis.location
  try {
    globalThis.location=new URL('https://localhost/?lang=en')
    const {tourView:render}=await import(entry)
    const welcome=render({page:'welcome',maySwitch:true,counts,saved:true})
    assert.match(render({page:'welcome',saved:false}),/Local saving is unavailable. Export a copy from Progress/)
    assert.match(welcome,/lang="es".*Español/)
    for(const value of ['83','2,140','17']) assert.ok(welcome.includes('<b>'+value+'</b>'))
    assert.deepEqual(paragraphs(welcome),['Learn step by step, play at your own pace and review your games with Stockfish, a powerful chess engine.'])
    assert.match(welcome,/>Free · No account needed · Progress saved in this browser<\/small>/)
    const pages=verifySteps(render,['Learn','Puzzles','Play','Coach','My challenges','Progress','Customisation'],'2,140')
    assert.deepEqual(rules(pages[1]),[
      ['Learn','Try ideas and use hints without affecting your rating.'],
      ['Assess','With All themes and My level, your first try at a new puzzle counts. A hint can cost points.']
    ])
    assert.deepEqual(paragraphs(pages[3]),['Explore moves with Stockfish. In a game, analysis counts as assistance.'])
    assert.match(pages[4],/Predict and defend.*Lessons.*Progress.*My challenges/)
    assert.match(pages[5],/Prepare for offline use/)
    const html=render({page:'level',level:'new',recommendation:choice,canStart:false})
    assert.match(html,/Lessons/)
    assert.doesNotMatch(html,/data-tour="go"|Empezar|Temario/)
  } finally {
    hooks.deregister()
    if(prior===undefined) delete globalThis.location
    else globalThis.location=prior
  }
})
