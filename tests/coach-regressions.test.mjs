import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as tick } from 'node:timers/promises'
import { Chess } from '../dist/vendor/chess.js'
import { academy } from '../dist/academy.js'
import { analysisLayers } from '../dist/analysis-layers.js'
import { beginnerMove } from '../dist/beginner.js'
import { standard } from '../dist/game.js'
import { lessons } from '../dist/lessons.js'
import { attackedPieces, explainChoice } from '../dist/move-review.js'
import { decode, fresh, schedule } from '../dist/profile.js'
import { addChallenges, rivals } from '../dist/sessions.js'
import { firstReview, todayTraining } from '../dist/study-session.js'
import { dailyPlan } from '../dist/training.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const initial={fen:standard,played:'a2a3',answer:'e2e4',line:['e2e4','e7e5'],ply:1}

// Se aíslan los umbrales de comparación del tiempo de cálculo del equipo.
// En UCI ambos resultados se miden desde el bando al que le toca jugar.
async function compare(fen,played,best,playedScore,bestScore) {
  const calls=[]
  const engine={async search(root,{searchmove,nodes}) {
    calls.push({root,searchmove})
    const bestmove=searchmove??best
    return {bestmove,pv:[bestmove],score:{type:'cp',value:searchmove?playedScore:bestScore},depth:16,nodes}
  }}
  const {text}=await explainChoice(engine,{fen,move:played})
  assert.deepEqual(calls,[{root:fen,searchmove:undefined},{root:fen,searchmove:played}])
  return text
}

test('El entrenador distingue una diferencia pequeña de una pérdida de dos peones en ambos turnos',async()=>{
  const black=new Chess()
  black.move('e4')
  for(const [fen,played,best,label] of [[standard,'a2a3','e2e4','e4'],[black.fen(),'a7a6','e7e5','e5']]) {
    const similar=await compare(fen,played,best,-20,10)
    assert.match(similar,/parecida/)
    const clear=await compare(fen,played,best,-165,35)
    assert.doesNotMatch(clear,/parecida/)
    assert(clear.includes('valora mejor '+label+'.'),clear)
    const reversed=await compare(fen,played,best,35,-165)
    assert.doesNotMatch(reversed,/valora mejor|parecida/)
  }
})

test('Un apoyo nuevo debe partir de la casilla de llegada y alcanzar la pieza nombrada',()=>{
  for(const [uci,target] of [['b1a3','c2'],['g1h3','f2']]) {
    const fen='6k1/8/8/8/8/3pp3/2P2P2/1N2K1N1 w - - 0 1'
    const b=new Chess(fen)
    const m=b.move(uci)
    assert.deepEqual(b.attackers(target,'w').filter(s=>s===m.to),[m.to])
    const {simple}=analysisLayers(fen,{bestmove:uci,pv:[uci]})
    assert(b.isAttacked(target,'b'))
    assert.doesNotMatch(analysisLayers(standard,{bestmove:uci}).simple,/protege/)
    assert(simple.includes('protege el peón de '+target),simple)
  }
})

test('El caballo de c3 cambia la defensa del peón atacado en e4',()=>{
  const b=new Chess()
  b.move('e4')
  b.move('d5')
  assert.deepEqual(b.attackers('e4','w'),[])
  assert.match(attackedPieces(b,'w').text,/e4.*Ninguna otra pieza tuya cubre/)
  b.move('Nc3')
  b.move('e6')
  assert.deepEqual(b.attackers('e4','w'),['c3'])
  const report=attackedPieces(b,'w')
  assert.deepEqual(report.squares,['e4'])
  assert.match(report.text,/e4.*Otra pieza tuya cubre/)
  assert.doesNotMatch(report.text,/ninguna otra/i)
})

test('Volver a revisar una posición conserva el calendario aunque cambie la respuesta del motor',()=>{
  const p=fresh()
  addChallenges(p,[initial])
  const card=p.challenges[0]
  card.solved=true
  schedule(card,true,p.savedAt)
  schedule(card,true,card.due)
  const {due,stage,solved}=card
  assert.equal(stage,2)
  assert(due>p.savedAt)
  addChallenges(p,[{...initial,answer:'d2d4',line:['d2d4','d7d5']}])
  assert.equal(p.challenges.length,1)
  assert.equal(p.challenges[0],card)
  assert.equal(card.answer,'d2d4')
  assert.deepEqual({due:card.due,stage:card.stage,solved:card.solved},{due,stage,solved})
})

test('Un reto futuro solo entra en los repasos y en el plan al vencer exactamente su plazo',()=>{
  const p=fresh()
  addChallenges(p,[initial])
  const card=p.challenges[0]
  card.solved=true
  schedule(card,true,p.savedAt)
  for(const offset of [-1,0,1]) {
    const now=card.due+offset
    const training=todayTraining(p,{due:0,nextDue:0},lessons,puzzles,now)
    assert.equal(training.due,Number(offset>=0))
    assert.equal(training.nextDue,offset<0?card.due:0)
    assert.deepEqual(firstReview(p,now),offset<0?null:{index:0,due:card.due})
    assert.equal(dailyPlan(p,lessons,new Date(now)).some(task=>task.type==='personal'),offset>=0)
  }
})

test('Una copia rechaza tanto el turno incoherente como una posición con el rey rival ya en jaque',()=>{
  const p=fresh()
  addChallenges(p,[initial])
  const valid=p.challenges[0]
  assert.equal(decode(p,lessons,puzzles).challenges.length,1)
  const invalid=[
    {...valid,ply:2},
    {...valid,fen:'4k3/8/8/8/8/8/P7/4R1K1 w - - 0 1',played:'e1d1',answer:'e1f1',line:['e1f1']},
    {...valid,line:['d2d4']},
    {...valid,played:valid.answer},
    {...valid,stage:2,solved:false,due:p.savedAt+1000},
    {...valid,stage:1,solved:true,due:0}
  ]
  for(const item of invalid) {
    const copy={...p,challenges:[item]}
    assert.throws(()=>decode(copy,lessons,puzzles))
    const report={}
    assert.deepEqual(decode(copy,lessons,puzzles,p.savedAt,report).challenges,[])
    assert(report.damaged)
  }
})

test('Aficionado suele tomar una dama gratis y también puede equivocarse con su configuración normal',async()=>{
  const b=new Chess('7k/8/8/1q3p2/3N4/5r2/6PP/6K1 w - - 0 29')
  let takes=0
  // Muestra uniforme reproducible sin sobrescribir la probabilidad de error.
  for(let i=0;i<20;i++) {
    const {bestmove}=await beginnerMove(b,2,{delayMs:0,rng:()=>(i+.5)/20})
    if(bestmove==='d4b5') takes++
  }
  assert(takes>=12 && takes<20,'Capturó la dama '+takes+' de 20 veces')
})

test('Los niveles de Stockfish llegan al motor en orden creciente y con más tiempo',async()=>{
  const calls=[]
  const engine={async search(fen,{level,ms}) {
    calls.push({level,ms})
    return {bestmove:'e2e4'}
  }}
  const app=academy({lessons,puzzles,engine,render(){}})
  const levels=rivals.map((title,i)=>title.startsWith('Stockfish')?i+1:null).filter(Boolean)
  assert(levels.length>=5)
  for(const level of levels) {
    app.dispatch('newGame',{color:'b',level})
    await tick()
    assert.deepEqual(app.bridge.read().history,['e4'])
  }
  assert.equal(calls.length,levels.length)
  for(let i=1;i<calls.length;i++) {
    assert(calls[i].level>calls[i-1].level)
    assert(calls[i].ms>=calls[i-1].ms)
  }
})
