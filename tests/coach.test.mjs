import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {standard} from '../dist/game.js'
import {compareMoves,describeAnalysis,explainMove,reviewGame,structuredAnalysis} from '../dist/coach.js'

function fenAfter(...moves) {
  const b = new Chess()
  for (const move of moves) b.move(move)
  return b.fen()
}

test('Explicaciones verificables para enroque, promoción, captura al paso, ahogado y mate',()=>{
  assert.match(explainMove('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1','e1c1'),/rey va a c1 y la torre a d1/)
  assert.match(explainMove('4k3/P7/8/8/8/8/8/4K3 w - - 0 1','a7a8r'),/torre y da jaque/)
  const ep = fenAfter('e2e4','a7a6','e4e5','d7d5')
  assert.match(explainMove(ep,'e5d6'),/al paso el peón de d5/)
  assert.match(explainMove('k7/8/2K5/2Q5/8/8/8/8 w - - 0 1','c5b6'),/ahogado/)
  assert.match(explainMove('k1B5/n1K5/8/8/8/8/8/8 w - - 149 76','c8b7'),/Jaque mate/)
  assert.throws(()=>explainMove(standard,'b1b5'))
  assert.throws(()=>explainMove(standard,'e2e4q'))
})

test('La notación interna sigue en inglés y la evaluación muestra su perspectiva',()=>{
  const root = fenAfter('e2e4')
  const result = {
    bestmove:'g8f6', pv:['g8f6','e4e5'], score:{type:'cp',value:-40}, depth:12
  }
  const info = structuredAnalysis(root,result)
  assert.equal(info.score.pov,'b')
  assert.equal(info.bestSan,'Nf6')
  assert.deepEqual(info.pvSan,['Nf6','e5'])
  const text = describeAnalysis(root,result)
  assert.match(text,/Cf6/)
  assert.match(text,/\+0,40/)
  assert.doesNotMatch(text,/Nf6/)
  assert.throws(()=>structuredAnalysis(root,{...result,pv:['d7d5']}))
  assert.throws(()=>structuredAnalysis(root,{...result,pv:['g8f6','b1a5']}))
  const mate = fenAfter('f2f3','e7e5','g2g4','d8h4')
  assert.equal(structuredAnalysis(mate,null).terminal,'checkmate')
  assert.equal(describeAnalysis(mate,null),'Jaque mate.')
})

test('Las alternativas se analizan desde la misma raíz sin dar por mala una jugada equivalente',async()=>{
  const calls = []
  const engine = {async search(fen,opts) {
    calls.push({fen,...opts})
    return {bestmove:opts.searchmove,pv:[opts.searchmove],depth:12,score:{type:'cp',value:15}}
  }}
  const options = {fen:standard,played:'g1f3',answer:'e2e4',gameId:11}
  const {explanation} = await compareMoves(engine,options)
  assert.deepEqual(calls.map(c=>c.searchmove),['e2e4','g1f3'])
  assert.ok(calls.every(c=>c.fen===standard && c.gameId===11 && c.level===20))
  assert.match(explanation,/Cf3/)
  assert.match(explanation,/e4/)
  assert.doesNotMatch(explanation,/pierde|error|incorrecta|única|ganadora/)
  await assert.rejects(compareMoves(engine,{...options,played:'e2e5'}))
  assert.equal(calls.length,2)
})

test('Si falta una valoración, vuelve a calcular solo la jugada propuesta',async()=>{
  const calls=[]
  const engine={async search(fen,{searchmove}) {
    calls.push(searchmove)
    return {bestmove:searchmove,pv:[searchmove],score:calls.length===1?null:{type:'cp',value:45}}
  }}
  const result=await compareMoves(engine,{fen:standard,played:'g1f3',answer:'e2e4'})
  assert.deepEqual(calls,['e2e4','e2e4','g1f3'])
  assert.match(result.explanation,/0,45/)
})

// Scripted scores test selection only. Real WASM scores are tested in test-tools.mjs.
const opening = ['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6','b5a4','g8f6','e1g1','f8e7']
function simulatedEngine({color='b', confirmed=true, lowLoss=false}={}) {
  return {async search(fen,{moves,searchmove,ms}) {
    const b = new Chess(fen)
    for (const m of moves) b.move(m)
    assert.equal(b.turn(),color)
    const bestmove = searchmove ?? b.moves({verbose:true}).find(m=>!opening.includes(m.lan)).lan
    const value = !searchmove ? 0 : lowLoss || (!confirmed && ms>100) ? -35 : -221
    return {bestmove,pv:[bestmove],score:{type:'cp',value},depth:10}
  }}
}

test('Hasta tres retos legales solo del alumno y vuelta a comprobar antes de recomendar',async()=>{
  const events = []
  const options = {moves:opening,color:'b',onProgress:(done,total)=>events.push([done,total])}
  const cards = await reviewGame(simulatedEngine(),options)
  assert.deepEqual(events.at(-1),[5,5])
  assert.equal(cards.length,3)
  for (const card of cards) {
    const before = fenAfter(...opening.slice(0,card.ply-1))
    assert.equal(card.fen,before)
    assert.equal(card.played,opening[card.ply-1])
    assert.notEqual(card.answer,card.played)
    assert.equal(card.answer,card.line[0])
    const board = new Chess(before)
    assert.equal(board.turn(),'b')
    for (const uci of card.line) board.move(uci)
    assert.doesNotMatch(card.explanation,/clavada|doble ataque|ganadora|pierdes/)
  }
  assert.deepEqual(await reviewGame(simulatedEngine({confirmed:false}),options),[])
  assert.deepEqual(await reviewGame(simulatedEngine({lowLoss:true}),options),[])
})

test('Cancelar impide publicar un reto aunque el motor termine tarde',async()=>{
  const abort = new AbortController()
  let calls = 0
  const engine = {async search() {
    calls++
    abort.abort()
    return {bestmove:'b1c3',pv:['b1c3'],score:{type:'cp',value:400}}
  }}
  await assert.rejects(reviewGame(engine,{
    moves:opening,color:'w',signal:abort.signal
  }),{name:'AbortError'})
  assert.equal(calls,1)
  await assert.rejects(reviewGame(engine,{moves:['e2e5'],color:'w'}))
  await assert.rejects(compareMoves(engine,{
    fen:standard,answer:'e2e4',played:'d2d4',signal:abort.signal
  }),{name:'AbortError'})
  assert.equal(calls,1)
})
