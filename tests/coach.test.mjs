import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {standard} from '../dist/game.js'
import {assessMove,compareMoves,describeAnalysis,explainMove,reviewGame,structuredAnalysis,verifyChallenge} from '../dist/coach.js'
import {wasmEngine} from './wasm-worker.mjs'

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

test('Jaque con varias defensas, jaque forzado y mate regalado en DPNxl',async()=>{
  assert.match(explainMove('7k/8/6K1/8/8/8/8/R7 w - - 0 1','a1h1'),/única respuesta legal es Rg8/)
  const many = explainMove('4k3/P7/8/8/8/8/8/4K3 w - - 0 1','a7a8r')
  assert.match(many,/tiene que mover el rey/)
  assert.doesNotMatch(many,/única respuesta/)
  const mixed = explainMove(fenAfter('e2e4','e7e5','g1f3','f7f6','f3e5','f6e5'),'d1h5')
  assert.match(mixed,/jaque/)
  assert.doesNotMatch(mixed,/única|tiene que mover el rey/)
  const fen = 'r2R4/7k/4p1p1/4PnPp/1B2p2P/pP6/P1q5/1K1R4 w - - 0 36'
  assert.match(explainMove(fen,'b1a1'),/mate con Db2#/)
  const result = await assessMove(null,{fen,played:'b1a1',answer:'b1c2'})
  assert.equal(result.verdict,'worse')
  assert.match(result.explanation,/Db2#/)
})

test('Se practica el mate omitido incluso si se conserva la ventaja',async()=>{
  const fen = '6k1/5ppp/8/8/8/3Q4/5PPP/4R1K1 w - - 0 1'
  const [card] = await reviewGame(null,{fen,moves:['h2h3'],color:'w'})
  assert.equal(card.kind,'mateInOne')
  assert.ok(new Chess(fen).move(card.answer).san.endsWith('#'))
  assert.match(card.explanation,/mate en 1/)
  assert.doesNotMatch(card.explanation,/pierdes|perdiste|derrota/)
  const alt = card.answer==='e1e8' ? 'd3d8' : 'e1e8'
  assert.equal((await verifyChallenge(null,{...card,answer:alt})).answer,alt)
  const input = {fen,answer:card.answer,original:card.played}
  assert.equal((await assessMove(null,{...input,played:alt})).verdict,'equivalent')
  assert.equal((await assessMove(null,{...input,played:'h2h3'})).verdict,'worse')
  assert.deepEqual(await reviewGame(null,{fen,moves:[alt],color:'w'}),[])
})

function measured(scores,depth=12) {
  return {async search(fen,{searchmove,ms}) {
    const bestmove=searchmove??'e2e4'
    const value=scores[bestmove]
    const cp=Array.isArray(value)?value[ms>200?1:0]:value
    return {bestmove,pv:[bestmove],score:cp===null?null:{type:'cp',value:cp},depth}
  }}
}

test('Comparaciones acotadas. Una búsqueda dudosa, superficial o abortada no produce un fallo',async()=>{
  const options = {fen:standard,played:'g1f3',answer:'e2e4'}
  for (const [cp,verdict] of [
    [35,'equivalent'],[-15,'equivalent'],[-16,'unclear'],[-64,'unclear'],[-65,'worse'],
    [[-180,20],'unclear'],[[15,-175],'unclear'],[null,'unclear']
  ]) {
    const actual = await assessMove(measured({g1f3:cp,e2e4:35}),options)
    assert.equal(actual.verdict,verdict,String(cp))
    assert.doesNotMatch(actual.explanation,/e4/)
  }
  const scores = {g1f3:-300,e2e4:100}
  assert.equal((await assessMove(measured(scores,3),options)).verdict,'unclear')
  assert.equal((await assessMove(null,options)).verdict,'unclear')
  const partial = measured({g1f3:0,e2e4:200,a2a3:-200})
  const improved = await assessMove(partial,{...options,original:'a2a3'})
  assert.equal(improved.verdict,'unclear')
  const controller = new AbortController()
  const engine = {async search() {controller.abort();throw Error('tardío')}}
  await assert.rejects(assessMove(engine,{...options,signal:controller.signal}),{name:'AbortError'})
})

test('No inventa fallos si la jugada del alumno conserva una evaluación claramente favorable',async()=>{
  const engine = measured({e2e4:750,g1f3:350})
  const options = {fen:standard,answer:'e2e4',played:'g1f3'}
  assert.deepEqual(await reviewGame(engine,{moves:['g1f3'],color:'w'}),[])
  assert.equal(await verifyChallenge(engine,{...options,ply:1}),null)
  assert.equal((await assessMove(engine,options)).verdict,'unclear')
})

test('A-02. Reabrir mantiene una respuesta válida y compara la jugada de la partida',async()=>{
  const engine = measured({e2e4:70,g1f3:52,a2a3:-170})
  const item = {fen:standard,answer:'g1f3',played:'a2a3',ply:1,solved:true,stage:3,due:123456789}
  const copy = structuredClone(item)
  const checked = await verifyChallenge(engine,item)
  assert.deepEqual(item,copy)
  assert.equal(checked.answer,'g1f3')
  assert.equal(checked.punishment[0],'a2a3')
  const {explanation}=await compareMoves(engine,{...item,personal:true})
  assert.match(explanation,/En la partida jugaste a3/)
  assert.doesNotMatch(explanation,/Una línea posible era a3\./)
  assert.match(explanation,/Con la solución del reto/)
  assert.doesNotMatch(explanation,/tu alternativa/i)
  const invalid = await verifyChallenge(measured({e2e4:70,g1f3:-150,a2a3:-170}),item)
  assert.equal(invalid.answer,'e2e4')
})

// Give the production node budget enough wall time even when Node runs all
// test files concurrently. Timed searches are exercised in test-tools.mjs.
function nodeBudgetEngine(t) {
  const {engine}=wasmEngine(t)
  return {search(fen,options) {
    assert.ok(options.nodes>0)
    return engine.search(fen,{...options,ms:10000})
  }}
}

test('Stockfish WASM real. Acepta dos mates distintos y conserva la alternativa al reabrir el reto',async t=>{
  const engine=nodeBudgetEngine(t)
  const fen='3R2BQ/8/8/8/5k2/8/5K2/r7 w - - 1 42'
  const options={fen,original:'h8e5',answer:'h8f6'}
  for (const played of ['h8h6','d8d4']) {
    const result=await assessMove(engine,{...options,played})
    assert.equal(result.verdict,'equivalent',played)
    assert.match(result.explanation,/mate/)
  }
  const card={fen:'r3kb1r/p1p2p1p/2p2p2/4p3/4q3/1P2B3/P4PPP/R2Q1RK1 b kq - 0 14',
    played:'e4e3',answer:'h7h5',ply:28}
  const reopened=await verifyChallenge(engine,card)
  assert.equal(reopened.answer,card.answer)
})

test('Stockfish WASM real. Damiano ofrece un reto a las negras y una réplica legal',async t=>{
  const engine=nodeBudgetEngine(t)
  const moves=['e2e4','e7e5','g1f3','f7f6','f3e5','f6e5','d1h5','g7g6','h5e5','d8e7','e5h8']
  const cards=await reviewGame(engine,{moves,color:'b'})
  const card=cards.find(c=>c.played==='f6e5')
  assert.ok(card)
  assert.equal(card.kind,'improvement')
  assert.equal(card.punishment[0],card.played)
  assert.ok(card.punishment.length>=2)
  for (const line of [card.line,card.punishment]) {
    const b=new Chess(card.fen)
    assert.equal(b.turn(),'b')
    for (const uci of line) b.move(uci)
  }
})

test('Stockfish WASM real. Alternativas de desarrollo y momento correcto de la captura en fHi8K',async t=>{
  const engine=nodeBudgetEngine(t)
  const position = 'rnbqkbnr/pp3ppp/8/2pPp3/8/2N5/PPPP1PPP/R1BQKBNR w KQkq c6 0 4'
  const development = await assessMove(engine,{
    fen:position,played:'g1f3',answer:'f1b5',original:'d1g4'
  })
  assert.equal(development.verdict,'equivalent')
  // gxf6 is the reference move only after 11...Bxf2+ 12.Rxf2.
  const fen='r1b1k2r/pppp2pp/5P2/2b5/1qB5/8/PPPN1QPP/R1B2RK1 b kq - 0 11'
  const early=await assessMove(engine,{fen,played:'g7f6',answer:'c5f2'})
  assert.equal(early.verdict,'worse')
})

test('fHi8K con el 12 % de los nodos queda sin puntuar aunque la búsqueda alcance profundidad 8',async t=>{
  const engine=nodeBudgetEngine(t)
  let observed=false
  const slow={async search(fen,options) {
    const result=await engine.search(fen,{...options,nodes:Math.round(options.nodes*0.12)})
    if (options.searchmove==='g7f6') {
      observed=true
      assert.ok(result.nodes>0 && result.nodes<options.nodes)
      assert.ok(result.depth>=8)
    }
    return result
  }}
  const fen='r1b1k2r/pppp2pp/5P2/2b5/1qB5/8/PPPN1QPP/R1B2RK1 b kq - 0 11'
  const result=await assessMove(slow,{fen,played:'g7f6',answer:'c5f2'})
  assert.ok(observed)
  assert.equal(result.verdict,'unclear')
})

test('Stockfish WASM real. Perder una torre sin recaptura merece un reto aunque se conserve ventaja',async t=>{
  const engine=nodeBudgetEngine(t)
  const fen='1r4k1/5ppp/8/8/8/2Q5/5PPP/R5K1 w - - 0 1'
  const [card]=await reviewGame(engine,{fen,moves:['a1a8','b8a8'],color:'w'})
  assert.equal(card.kind,'improvement')
  assert.deepEqual(card.punishment.slice(0,2),['a1a8','b8a8'])
  assert.match(card.explanation,/Txa8/)
  assert.doesNotMatch(card.explanation,/pierdes la partida|derrota/)
  const reopened=await verifyChallenge(engine,card,{gameId:'new-session'})
  assert.equal(reopened.answer,card.answer)
})

test('Una caída de valoración sin captura confirmada o con recaptura inmediata no basta si se sigue ganando',async()=>{
  const engine={async search(fen,{searchmove,nodes}) {
    const bestmove=searchmove??(fen.includes('2Q5/8/8/8')?'c6c7':'c3c7')
    return {bestmove,depth:16,nodes,pv:searchmove?['a1a8','b8a8']:[bestmove],
      score:{type:'cp',value:searchmove?350:750}}
  }}
  const fen='1r4k1/5ppp/2Q5/8/8/8/5PPP/R5K1 w - - 0 1'
  const b=new Chess(fen)
  b.move('a1a8'); b.move('b8a8')
  assert.ok(b.moves().some(san=>san.startsWith('Qxa8')))
  assert.deepEqual(await reviewGame(engine,{fen,moves:['a1a8','b8a8'],color:'w'}),[])
  const lost='1r4k1/5ppp/8/8/8/2Q5/5PPP/R5K1 w - - 0 1'
  const unconfirmed={async search(fen,opts) {
    const r=await engine.search(fen,opts)
    if (opts.searchmove && opts.ms>100) r.pv=['a1a8','b8f8']
    return r
  }}
  assert.deepEqual(await reviewGame(unconfirmed,{fen:lost,moves:['a1a8','b8a8'],color:'w'}),[])
})

test('No se guarda como reto una jugada que permite al rival reclamar la tercera repetición',async()=>{
  const fen='8/8/8/k7/3B4/P2B1P2/P1N2P1P/R2K3R w - - 19 38'
  const moves=['h1g1','a5a4','g1h1','a4a5','d3e4','a5a6']
  const b=new Chess(fen)
  for (const move of moves) b.move(move)
  const before=b.fen()
  assert.equal(before,'8/8/k7/8/3BB3/P4P2/P1N2P1P/R2K3R w - - 25 41')
  b.move('e4d3')
  assert.ok(!b.isThreefoldRepetition())
  b.move('a6a5')
  assert.ok(b.isThreefoldRepetition())
  // Isolate the draw-history filter from differences in search time.
  const engine={async search(fen,{searchmove}) {
    const bestmove=searchmove??'h2h3'
    return {bestmove,pv:[bestmove],score:{type:'cp',value:bestmove==='e4d3'?0:400}}
  }}
  const game=await reviewGame(engine,{fen,moves:[...moves,'e4d3'],color:'w'})
  assert.deepEqual(game,[])
  const isolated=await reviewGame(engine,{fen:before,moves:['e4d3'],color:'w'})
  assert.equal(isolated.length,1)
})
