import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {fresh} from '../dist/profile.js'
import {newMatch,snapshot} from '../dist/sessions.js'
import {trainerPanel} from '../dist/trainer-panel.js'
import {attackedPieces} from '../dist/move-review.js'
import {Chess} from '../dist/vendor/chess.js'

const asset=file=>readFileSync(new URL('../dist/'+file,import.meta.url),'utf8')
const puzzles=JSON.parse(asset('puzzles.json'))
const scandinavian=['e2e4','d7d5']
const pastor=['e2e4','e7e5','f1c4','c7c5','d1h5','g8f6','h5f7']
const response={bestmove:'d7d5',pv:['d7d5'],score:{type:'cp',value:15},depth:15}
function setup({moves=scandinavian,color='w',engine={},consent=true,mode='play'}={}) {
  let view
  const prompts=[]
  const profile=fresh()
  profile.match=snapshot(newMatch({color,level:3,moves}))
  const app=academy({lessons,puzzles,profile,engine,render(s){view=s},
    io:{confirm(message){prompts.push(message);return consent}}})
  const act=app.dispatch
  act('mode',mode)
  act('trainerOpen')
  const button=(key,text,glyph,cls,disabled)=>disabled?'':key+' '+text
  return {act,profile,prompts,bridge:app.bridge,get ui(){return view},
    html:()=>trainerPanel(view,{esc:String,icon:()=>'',uiButton:button,linkButton:button})}
}

test('El entrenador funciona sin formulario de conversación ni servidor de modelos',()=>{
  const html=asset('index.html')
  assert.match(html,/connect-src 'self';/)
  assert.match(html,/aria-controls="panel">Entrenador/)
  for(const file of ['index.html','view.js','academy.js','trainer-panel.js','offline-list.js'])
    assert.doesNotMatch(asset(file),/chat-|dialogue\.js|ollama|gemma|11434|clipboard|<textarea/i)
  assert.doesNotMatch(setup().html(),/<input|<form|<textarea|Copiar posición/)
})

test('Sin permiso no se calcula, no se marca ni se registra ayuda',async()=>{
  let calls=0
  const a=setup({consent:false,engine:{search(){calls++}}})
  for(const action of ['showAttacks','explainLast']) {
    await a.act(action)
    assert.equal(a.ui.trainer.report,null)
    assert.equal(a.ui.play.helped,false)
    assert.equal(a.profile.match.helped,false)
    assert.deepEqual(a.ui.board.marks,[])
  }
  assert.equal(calls,0)
  assert.equal(a.prompts.length,2)
})

test('El rival ataca e4, la última jugada fue d5 y el tablero sigue intacto',async()=>{
  const seen=[]
  const a=setup({engine:{async search(fen){seen.push(fen);return response}}})
  const original=a.ui.fen
  a.bridge.mark(['a3'],a.ui.version)
  await a.act('showAttacks')
  assert.deepEqual(a.ui.board.marks,['e4'])
  assert.deepEqual(a.bridge.read().marks,['e4'])
  assert.match(a.ui.trainer.report.text,/peón de e4.*del peón de d5/)
  assert.equal(a.profile.match.helped,true)
  await a.act('explainLast')
  assert.match(a.ui.trainer.report.title,/1…d5.*negras/)
  const before=new Chess()
  before.move('e4')
  assert.deepEqual(seen,[before.fen()])
  assert.deepEqual(a.ui.board.marks,['d7','d5'])
  assert.equal(a.prompts.length,1)
  a.act('trainerClose')
  assert.equal(a.ui.fen,original)
  assert.deepEqual(a.ui.board.marks,['a3'])
  assert.deepEqual(a.profile.match.moves,scandinavian)
  assert.equal(a.ui.trainer.report,null)
})

test('En el historial, el peón vulnerable al paso se marca donde está y solo si la captura es legal',async()=>{
  const a=setup({color:'b',moves:['e2e4','g7g6','e4e5','d7d5','e5d6']})
  a.act('jump',4)
  await a.act('showAttacks')
  assert.deepEqual(a.ui.board.marks,['d5'])
  assert.match(a.ui.trainer.report.text,/e5.*capturar al paso.*d5.*d6/)
  const pinned=new Chess('4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 10')
  assert(!attackedPieces(pinned,'b').squares.includes('d5'))
  const reverse=new Chess('4k3/8/8/8/3Pp3/8/8/4K3 b - d3 0 10')
  assert.deepEqual(attackedPieces(reverse,'w').squares,['d4'])
  assert.match(attackedPieces(reverse,'w').text,/e4.*al paso.*d4.*d3/)
})

test('Ataque de una pieza clavada no implica que la captura sea legal',()=>{
  const b=new Chess('4k3/4n3/8/5P2/8/8/8/K3R3 b - - 0 1')
  const r=attackedPieces(b,'w')
  assert.deepEqual(r.squares,['f5'])
  assert.match(r.text,/caballo de e7.*no garantiza/)
  assert(!b.moves({verbose:true}).some(m=>m.lan==='e7f5'))
  assert.deepEqual(attackedPieces(new Chess(),'b').squares,[])
})

test('Un análisis tardío no pisa las casillas seleccionadas después por WebMCP',async()=>{
  let finish
  const a=setup({engine:{search(){return new Promise(resolve=>{finish=resolve})}}})
  const pending=a.bridge.analyze(a.ui.version)
  await tick()
  a.bridge.mark(['a3'],a.ui.version)
  finish({...response,bestmove:'e4d5',pv:['e4d5']})
  await pending
  assert.match(a.ui.analysis,/exd5/)
  assert.deepEqual(a.bridge.read().marks,['a3'])
  assert.deepEqual(a.ui.board.marks,['a3'])
})

test('Cerrar, cancelar, saltar o cambiar de actividad descarta una explicación tardía',async()=>{
  for(const [action,value] of [['trainerClose'],['cancel'],['jump',1],['mode','learn'],['newGame',{color:'w',level:3}]]) {
    let finish,signal
    const a=setup({engine:{search(fen,opts){signal=opts.signal;return new Promise(resolve=>{finish=resolve})}}})
    const pending=a.act('explainLast')
    await tick()
    assert.equal(a.ui.trainer.busy,true)
    assert.match(a.html(),/Cancelar/)
    a.act(action,value)
    assert(signal.aborted,action)
    finish(response)
    await pending
    assert.equal(a.ui.trainer.report,null)
    assert.equal(a.ui.play.helped,false)
    assert.equal(a.ui.trainer.busy,false)
  }
})

test('Final real del pastor, posición anterior y regreso al mate sin alterar la partida',async()=>{
  const a=setup({moves:pastor})
  const last=a.ui.fen
  assert.match(a.html(),/Mate del pastor.*Dxf7#.*c4.*Cf6.*De7.*Dxf7\+.*Dxf7/s)
  assert.doesNotMatch(a.html(),/Analizar posición|Piezas atacadas|Explicar última jugada/)
  assert.deepEqual(a.bridge.read().marks.slice().sort(),['c4','e8','f7'])
  a.bridge.mark(['d8','e7'],a.ui.version)
  assert.deepEqual(a.bridge.read().marks,a.ui.board.marks)
  assert.deepEqual(a.ui.board.marks,['d8','e7'])
  a.act('jump',6)
  assert.equal(a.ui.trainer.report,null)
  assert.match(a.html(),/Tras 3… Cf6.*Volver al final.*Explicar última jugada/s)
  await a.act('explainLast')
  assert.match(a.ui.trainer.report.text,/Cf6.*Dxf7#.*De7.*Dxf7\+.*Dxf7/s)
  assert.deepEqual(a.ui.board.marks,['g8','f6'])
  a.act('jump',7)
  assert.equal(a.ui.fen,last)
  assert.match(a.html(),/Mate del pastor/)
  assert.equal(a.prompts.length,0)
  assert.equal(a.ui.play.helped,false)
})

test('Pistas progresivas en la actividad pendiente, sin revelar recomendaciones del motor',async()=>{
  for(const mode of ['learn','puzzles']) {
    const a=setup({mode})
    assert.match(a.html(),/Pedir pista/)
    for(const action of ['showAttacks','explainLast']) await a.act(action)
    assert.equal(a.prompts.length,0)
    assert.doesNotMatch(a.html(),/Analizar posición|Probar variante|Piezas atacadas|Explicar última jugada/)
    for(let i=1;i<=3;i++) {
      a.act('hint')
      assert(a.html().includes('Pista '+i+' de 3'))
    }
    const marks=a.ui.board.marks
    assert.equal(marks.length,2)
    a.act('trainerClose')
    assert.deepEqual(a.ui.board.marks,marks)
    a.act('trainerOpen')
    assert(a.html().includes('Pista 3 de 3'))
    if(mode==='learn') {
      a.act('square','e2')
      a.act('square','e4')
      assert.match(a.html(),/Siguiente lección.*Analizar posición.*Probar variante/s)
      assert.doesNotMatch(a.html(),/Pista 3 de 3/)
    } else assert.equal(a.ui.puzzle.assisted,true)
    a.act('mode','progress')
    a.act('trainerOpen')
    assert.equal(a.ui.trainer.open,false)
  }
})
