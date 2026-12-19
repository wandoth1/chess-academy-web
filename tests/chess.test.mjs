import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../dist/vendor/chess.js'
import { lessons } from '../dist/lessons.js'
import { beginnerMove } from '../dist/beginner.js'
import { adjudicate, boardView, createBoard, describeLine, lookup, move, sanEs, standard, undo } from '../dist/game.js'

const lesson = id => lessons.find(l => l.id===id)
const quiet = { delayMs:0, rng:() => 0.5, errorRate:0 }
function game(fen, color='w') {
  return {...createBoard(fen), color}
}

test('Perft de referencia en posiciones con enroques y al paso', () => {
  // Chessprogramming, Perft Results, posiciones 2 y 3.
  for (const [fen,nodes] of [
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48,2039,97862]],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14,191,2812]]
  ]) {
    const {b} = game(fen)
    assert.deepEqual([1,2,3].map(d => b.perft(d)), nodes)
    assert.equal(b.fen(), fen)
  }
})

test('El rey no enroca en jaque, a través de un ataque ni hacia una casilla atacada', () => {
  for (const [backRank,canShort,canLong] of [
    ['2k1r3', false, false], // e1
    ['2k2r2', false, true],  // f1
    ['2k3r1', false, true],  // g1
    ['1r2k3', true, true],   // b1 solo la cruza la torre
    ['r3k3', true, true]     // a1 está atacada
  ]) {
    const {b} = game(backRank+'/8/8/8/8/8/8/R3K2R w KQ - 0 23')
    assert.equal(Boolean(lookup(b,'e1g1')),canShort,backRank)
    assert.equal(Boolean(lookup(b,'e1c1')),canLong,backRank)
  }
  const s = game('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 23')
  for (const uci of ['h1h2','e8d8','h2h1','d8e8']) move(s,uci)
  assert.notEqual(s.keys.at(-1),s.keys[0])
  assert(!lookup(s.b,'e1g1'))
  assert(lookup(s.b,'e1c1'))
  undo(s)
  undo(s)
  assert.equal(s.keys.length,1)
  assert(lookup(s.b,'e1g1'))
})

test('Al paso y repetición distinguen solo las capturas legales, también al descubrir jaque', () => {
  const valid = game('k7/8/8/r4pP1/7K/8/8/8 w - f6 0 42')
  const pinned = game('k7/8/8/r4pPK/8/8/8/8 w - f6 0 42')
  for (const [s,legal] of [[valid,true],[pinned,false]]) {
    const without = game(s.b.fen().replace(' f6 ',' - '))
    assert.equal(s.keys[0]!==without.keys[0],legal)
    assert.equal(Boolean(lookup(s.b,'g5f6')),legal)
  }
  move(valid,'g5f6')
  assert(!valid.b.get('f5'))
  assert.equal(valid.b.get('f6').type,'p')
  undo(valid)
  assert(lookup(valid.b,'g5f6').isEnPassant())
  move(valid,'h4h3')
  move(valid,'a8b8')
  assert(!lookup(valid.b,'g5f6'))
  assert.throws(() => move(pinned,'g5f6'))
  assert.equal(pinned.moves.length,0)
})

test('La promoción necesita pieza, y convertir en dama puede ahogar donde la torre gana', () => {
  const s = game(lesson('subpromocion').fen)
  assert.throws(() => move(s,'c7c8'))
  assert.throws(() => move(s,'c7c8k'))
  s.selected = 'c7'
  assert.deepEqual(boardView(s,false).targets,['c8'])
  const outcomes = {r:null, q:'ahogado', n:'material insuficiente', b:'material insuficiente'}
  for (const [type,cause] of Object.entries(outcomes)) {
    const copy = game(s.b.fen())
    move(copy,'c7c8'+type)
    assert.equal(copy.b.get('c8').type,type)
    assert.equal(adjudicate(copy),cause?'1/2-1/2':null)
    if (cause) assert(copy.status.includes(cause))
  }
})

test('Las tablas se reclaman al tercer caso o las 50 jugadas y son automáticas al quinto caso o las 75', () => {
  for (const half of [99,100,149,150]) {
    const s = game('4k3/8/8/8/8/8/8/R3K3 w - - '+half+' 80')
    assert.equal(adjudicate(s),half===150?'1/2-1/2':null)
    assert.equal(s.claimable,half>=100 && half<150)
    if (s.claimable) {
      assert.equal(adjudicate(s,true),'1/2-1/2')
      assert.equal(s.b.getHeaders().Result,'1/2-1/2')
      assert(!s.claimable && s.over)
      assert.match(s.status,/reclamadas.*50/)
    }
  }
  const s = game(standard)
  for (let occurrence=2; occurrence<=5; occurrence++) {
    for (const uci of ['g1f3','g8f6','f3g1','f6g8']) move(s,uci)
    assert.equal(adjudicate(s),occurrence===5?'1/2-1/2':null)
    assert.equal(s.claimable,occurrence===3 || occurrence===4)
    if (occurrence===3) {
      const copy = {...game(s.b.fen()), keys:s.keys.slice()}
      assert.equal(adjudicate(copy,true),'1/2-1/2')
      assert.match(copy.status,/triple repetición/)
    }
  }
})

test('El mate prevalece a las 75 jugadas y no basta contar piezas menores', () => {
  const s = game('k1B5/n1K5/8/8/8/8/8/8 w - - 149 76')
  assert.equal(adjudicate(s),null)
  move(s,'c8b7')
  assert.equal(adjudicate(s),'1-0')
  assert.equal(s.b.getHeaders().Result,'1-0')
  assert.match(s.status,/Jaque mate.*blancas/)
  assert.equal(adjudicate(game('k7/8/8/8/8/8/2b5/1B5K w - - 0 37')),'1/2-1/2')
  assert.equal(adjudicate(game('k7/8/8/8/8/8/3b4/1B5K w - - 0 37')),null)
})

test('SAN en pantalla conserva las desambiguaciones, promociones, jaques y enroques', () => {
  const pairs = [
    ['Nbd2','Cbd2'], ['N1xd2','C1xd2'], ['Kxd7','Rxd7'], ['R1a4','T1a4'],
    ['Qh4e1+','Dh4e1+'], ['Bxf7#','Axf7#'], ['e8=Q+','e8=D+'], ['c8=N+','c8=C+'],
    ['bxa8=R#','bxa8=T#'], ['g1=B','g1=A'], ['O-O-O+','O-O-O+'], ['O-O','O-O'], ['exd6','exd6']
  ]
  for (const [san,es] of pairs) assert.equal(sanEs(san),es)
  const s = game(standard)
  for (const m of ['e2e4','e7e5','g1f3','b8c6','f1c4']) move(s,m)
  assert.deepEqual(s.b.history().map(sanEs), ['e4','e5','Cf3','Cc6','Ac4'])
  assert.deepEqual(s.b.history(), ['e4','e5','Nf3','Nc6','Bc4'])
  assert.match(s.b.pgn(),/Nf3 Nc6 3\. Bc4/)
})

test('Los centipeones siempre se muestran para blancas y el signo del mate se refiere al turno de la raíz', () => {
  for (const turn of ['w','b']) {
    const b = new Chess()
    if (turn==='b') b.move('e4')
    const before = b.fen()
    const pv = turn==='w'?['g1f3','g8f6']:['g8f6','g1f3']
    for (const sign of [-1,1]) {
      const good = (turn==='w')===(sign===1)?'blancas':'negras'
      const result = {pv,score:{type:'cp',value:sign*135}}
      const text = describeLine(b,result)
      assert(text.includes(good==='blancas'?'+1,35':'-1,35'),text)
      assert(text.includes(turn==='w'?'Cf3 Cf6':'Cf6 Cf3'))
      assert(describeLine(b,result,{locale:'en'}).includes(turn==='w'?'Nf3 Nf6':'Nf6 Nf3'))
      const mate = describeLine(b,{pv,score:{type:'mate',value:sign*3}})
      assert(mate.includes('mate en 3 para las '+good),mate)
    }
    assert.throws(() => describeLine(b,{pv:[]}))
    assert.throws(() => describeLine(b,{pv:[pv[0],pv[0]]}))
    assert.equal(b.fen(),before)
  }
})

test('Los dos rivales locales juegan legalmente sin modificar el tablero ni el historial', async () => {
  for (const level of [1,2]) {
    const b = new Chess()
    b.move('e4')
    const input = [b.fen(),b.pgn(),b.hash()]
    const {bestmove} = await beginnerMove(b,level,quiet)
    assert(lookup(b,bestmove))
    assert.deepEqual([b.fen(),b.pgn(),b.hash()],input)
    const mate = new Chess(lesson('pastor').fen)
    assert.equal((await beginnerMove(mate,level,quiet)).bestmove,'h5f7')
    mate.move('Qxf7#')
    assert.deepEqual(await beginnerMove(mate,level,quiet), {bestmove:null})
    const only = new Chess(lesson('bloqueo').fen)
    assert.equal((await beginnerMove(only,level,quiet)).bestmove,'f2f1')
    const promo = new Chess(lesson('subpromocion').fen)
    assert.equal((await beginnerMove(promo,level,quiet)).bestmove,'c7c8r')
    promo.move('c8=Q')
    assert.equal((await beginnerMove(promo,level,quiet)).bestmove,null)
  }
})

test('La dama puede caer en una trampa del rival principiante y el aficionado calcula la recaptura',async () => {
  const trap = new Chess('4k3/8/4p3/3r4/8/8/8/3Q2K1 w - - 0 27')
  assert.equal((await beginnerMove(trap,1,quiet)).bestmove,'d1d5')
  assert.notEqual((await beginnerMove(trap,2,quiet)).bestmove,'d1d5')
  const slip = await beginnerMove(trap,2,{...quiet,errorRate:1})
  assert.equal(slip.bestmove,'d1d5')
  trap.move('Qxd5')
  assert(trap.moves().includes('exd5'))
})

test('Los rivales locales aceptan cancelación antes y durante el turno y rechazan valores inválidos',async () => {
  const b = new Chess()
  const controller = new AbortController()
  const signal = controller.signal
  const pending = beginnerMove(b,1,{delayMs:1000,signal})
  controller.abort()
  await assert.rejects(pending,{name:'AbortError'})
  await assert.rejects(beginnerMove(b,2,{signal}),{name:'AbortError'})
  await assert.rejects(beginnerMove(b,3),TypeError)
  await assert.rejects(beginnerMove(b,1,{errorRate:1.1}),TypeError)
  assert.equal(b.fen(),standard)
})
