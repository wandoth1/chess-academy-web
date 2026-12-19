import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {standard,key} from '../dist/game.js'
import {explainChoice} from '../dist/move-review.js'
import {wasmEngine} from './wasm-worker.mjs'

function after(...moves) {
  const b=new Chess()
  for (const move of moves) b.move(move)
  return b.fen()
}

function scripted(pv,value=25) {
  return {async search(fen,opts) {
    return {bestmove:pv[0],pv,score:{type:'cp',value},depth:15,nodes:opts.nodes}
  }}
}

test('Un mate legal se comprueba antes de consultar el motor, incluso en la jugada 75',async()=>{
  const fen='k1B5/n1K5/8/8/8/8/8/8 w - - 149 76'
  let calls=0
  for (const move of [null,'c8b7']) {
    const r=await explainChoice({search(){calls++}},{fen,move})
    assert.match(r.text,/Ab7#.*jaque mate/)
    assert.deepEqual(r.squares,['c8','b7'])
  }
  assert.equal(calls,0)
  const won='6k1/5ppp/8/8/8/3Q4/5PPP/4R1K1 w - - 0 1'
  const miss=await explainChoice(null,{fen:won,move:'h2h3'})
  assert.match(miss.text,/h3.+mate en una/)
  assert.match(miss.text,/Dd8#|Te8#/)
  assert.doesNotMatch(miss.text,/pierdes|derrota/)
  const alt=await explainChoice(null,{fen:won,move:'e1e8'})
  assert.match(alt.text,/Te8#/)
  assert.doesNotMatch(alt.text,/Dd8|deja pasar/)
})

test('Si una jugada permite mate se enseña una defensa concreta y legal',async()=>{
  const fen=after('f3','e5')
  const r=await explainChoice(scripted(['e2e4','b8c6','f1c4']),{fen,move:'g2g4'})
  assert.match(r.text,/g4.+mate en una con Dh4#/)
  assert.match(r.text,/e4 evita el mate inmediato/)
  assert.match(r.text,/Dh4\+.+g3/)
  assert.deepEqual(r.squares,['e2','e4'])
  const inconsistent=await explainChoice(scripted(['g2g4']),{fen,move:null})
  const b=new Chess(fen)
  b.move(inconsistent.squares.join(''))
  assert.ok(!b.moves().some(s=>s.endsWith('#')))
  assert.doesNotMatch(inconsistent.text,/propone g4/)
  const dpn='r2R4/7k/4p1p1/4PnPp/1B2p2P/pP6/P1q5/1K1R4 w - - 0 36'
  const answer=await explainChoice(scripted(['b1c2']),{fen:dpn,move:'b1a1'})
  assert.match(answer.text,/Ra1.+Db2#/)
  assert.match(answer.text,/Rxc2/)
})

test('Respeta el resultado, incluso con una quíntuple repetición al jugar o en la variante',async()=>{
  const mate=after('f3','e5','g4','Qh4#')
  assert.match((await explainChoice(null,{fen:mate})).text,/Jaque mate. Ganan las negras/)
  const stalemate='k7/8/2K5/2Q5/8/8/8/8 w - - 0 1'
  assert.match((await explainChoice(null,{fen:stalemate,move:'c5b6'})).text,/ahogado/)
  const board=new Chess()
  const keys=[key(board)]
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  for(let i=0;i<16;++i) {
    board.move(cycle[i%4])
    keys.push(key(board))
  }
  const end=await explainChoice(null,{fen:board.fen(),historyKeys:keys})
  assert.match(end.text,/quíntuple/)
  const claimable=await explainChoice(scripted(['e2e4']),{
    fen:after(...cycle,...cycle),historyKeys:keys.slice(0,9)
  })
  assert.match(claimable.text,/pueden reclamar tablas por triple repetición/)
  assert.match(claimable.text,/propone e4/)
  board.undo()
  keys.pop()
  const options={fen:board.fen(),historyKeys:keys}
  assert.match((await explainChoice(null,{...options,move:'f6g8'})).text,/quíntuple/)
  const pv=await explainChoice(scripted(['f6g8','e2e4']),options)
  assert.match(pv.text,/quíntuple/)
  assert.doesNotMatch(pv.text,/e4/)
  assert.equal(keys.length,16)
})

test('fHi8K explica el orden de los jaques sin presentar la variante como obligatoria',async()=>{
  const fen='r1b1k2r/pppp2pp/5P2/2b5/1qB5/8/PPPN1QPP/R1B2RK1 b kq - 0 11'
  const engine={search(fen,opts) {
    const line=opts.searchmove ? scripted(['g7f6','f1e1','e8d8','e1e3'],151)
      : scripted(['c5f2','f1f2','g7f6'],390)
    return line.search(fen,opts)
  }}
  const r=await explainChoice(engine,{fen,move:'g7f6'})
  assert.match(r.text,/gxf6.+jaque con Te1\+/)
  assert.match(r.text,/Axf2\+ das jaque primero. Te1\+ ya no es una respuesta legal/)
  assert.match(r.text,/posible es Axf2\+ Txf2 gxf6/)
  assert.doesNotMatch(r.text,/forzad|obligad|única/)
})

test('Un anuncio de mate exige una variante legal completa, sin cota y de la longitud indicada',async()=>{
  const fen='k7/8/2K5/8/8/3Q4/8/8 w - - 0 1'
  const pv=['d3a6','a8b8','a6b7']
  const raw={bestmove:pv[0],pv,depth:16,score:{type:'mate',value:2}}
  const ask=extra=>explainChoice({search:async()=>({...raw,...extra})},{fen})
  const correct=await ask({})
  assert.match(correct.text,/mate en 2 para las blancas/)
  assert.match(correct.text,/Da6\+ Rb8 Db7#/)
  for (const extra of [{pv:pv.slice(0,2)},{score:{...raw.score,value:3}},
    {score:{...raw.score,lowerbound:true}},{depth:1}]) {
    assert.doesNotMatch((await ask(extra)).text,/calcula mate/)
  }
})

test('Compara desde el mismo turno, explica la captura y conserva el matiz de una posición favorable',async()=>{
  const fen='1r4k1/5ppp/8/8/8/2Q5/5PPP/R5K1 w - - 0 1'
  const calls=[]
  const engine={async search(f,opts) {
    calls.push({f,...opts})
    const line=opts.searchmove ? scripted(['a1a8','b8a8','h2h3'],355) :
      scripted(['c3c7','b8e8','h2h3'],682)
    return line.search(f,opts)
  }}
  const signal=new AbortController().signal
  const r=await explainChoice(engine,{fen,move:'a1a8',gameId:53,signal})
  assert.deepEqual(calls.map(c=>c.searchmove),[undefined,'a1a8'])
  assert.ok(calls.every(c=>c.f===fen && c.signal===signal && c.gameId===53 && c.level===20))
  assert.match(r.text,/capturar la torre de a8 con Txa8/)
  assert.match(r.text,/No hay recaptura legal en a8/)
  assert.match(r.text,/ventaja para las blancas/)
  assert.doesNotMatch(r.text,/mala|pierdes|perdiste|error/)
  assert.deepEqual(r.squares,['c3','c7'])
})

test('Una recomendación legal muestra la idea y una línea corta, sin repetir la búsqueda si coincide',async()=>{
  const engine=scripted(['g1f3','g8f6','d2d4','e7e6','c2c4'])
  const r=await explainChoice(engine,{fen:standard})
  assert.match(r.text,/Stockfish propone Cf3/)
  assert.match(r.text,/d4 y e5/)
  assert.match(r.text,/Cf3 Cf6 d4 e6/)
  assert.doesNotMatch(r.text,/Nf3|c4/)
  const same=await explainChoice(engine,{fen:standard,move:'g1f3'})
  assert.match(same.text,/coincide con la propuesta/)
  assert.doesNotMatch(same.text,/Otra opción/)
})

test('Sin datos fiables no clasifica, no filtra texto del motor y no publica una respuesta cancelada',async()=>{
  const engine={async search(fen,opts) {
    const m=opts.searchmove??'e2e4'
    return {bestmove:m,pv:[m],depth:12,nodes:2000,score:{type:'cp',value:opts.searchmove?-701:501}}
  }}
  const uncertain=await explainChoice(engine,{fen:standard,move:'g1f3'})
  assert.match(uncertain.text,/no basta/)
  assert.doesNotMatch(uncertain.text,/valora mejor|ventaja|pierdes/)
  const invalid=await explainChoice(scripted(['g1f3','d1h5']),{fen:standard})
  assert.doesNotMatch(invalid.text,/Dh5|propone/)
  const bad={async search(){throw Error('detalle interno')}}
  const fallback=await explainChoice(bad,{fen:standard,move:'e2e4'})
  assert.match(fallback.text,/centrales/)
  assert.doesNotMatch(fallback.text,/detalle interno/)
  await assert.rejects(explainChoice(null,{fen:standard,move:'g1g4'}),/ilegal/)
  await assert.rejects(explainChoice(null,{fen:standard,historyKeys:['otra']}),/historial/)
  const controller=new AbortController()
  const stale={async search(fen,opts) {controller.abort();return engine.search(fen,opts)}}
  await assert.rejects(explainChoice(stale,{fen:standard,signal:controller.signal}),{name:'AbortError'})
  await assert.rejects(explainChoice(null,{fen:standard,signal:controller.signal}),{name:'AbortError'})
})

test('Stockfish WASM real explica Damiano y reconoce dos mates ganadores diferentes',async t=>{
  const {engine}=wasmEngine(t)
  // Give the same fixed node count enough wall time on a busy test machine.
  const fixed={search:(fen,opts)=>engine.search(fen,{...opts,ms:10000})}
  const damiano=await explainChoice(fixed,{fen:after('e4','e5','Nf3','f6','Nxe5'),move:'f6e5'})
  assert.match(damiano.text,/Dh5\+/)
  assert.match(damiano.text,/De7/)
  assert.deepEqual(damiano.squares,['d8','e7'])
  const fen='3R2BQ/8/8/8/5k2/8/5K2/r7 w - - 1 42'
  const winning=await explainChoice(fixed,{fen,move:'d8d4'})
  assert.match(winning.text,/Td4\+/)
  assert.match(winning.text,/mate a favor de las blancas con ambas/)
  assert.doesNotMatch(winning.text,/mala|error|pierdes|perdiste/)
})
