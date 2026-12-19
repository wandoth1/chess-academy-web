import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../dist/vendor/chess.js'
import { createBoard, move, adjudicate } from '../dist/game.js'
import { newMatch } from '../dist/sessions.js'
import { finishReview } from '../dist/finish-review.js'

const c5='e4 e5 Bc4 c5 Qh5 Nf6 Qxf7#'
const classical='e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'
const reversed='e4 e5 Nc3 Bc5 a3 Qh4 Nf3 Qxf2#'
function game(line,color='w',fen,claim=false) {
  const b=new Chess(fen)
  const moves=line.split(' ').map(m=>b.move(m).lan)
  let s
  if(fen) {
    s=createBoard(fen)
    s.color=color
    for(const uci of moves) move(s,uci)
    adjudicate(s,claim)
  } else s=newMatch({moves,color,level:2,claimed:claim})
  return {mode:'play',moves,color,fen:b.fen(),frames:s.frames,historyKeys:s.keys,over:s.over,status:s.status}
}

function review(c) {
  const before=structuredClone(c)
  const result=finishReview(c)
  assert(result?.title && result.text)
  assert.deepEqual(result,finishReview(c))
  assert.deepEqual(c,before)
  assert.deepEqual(Object.keys(result).sort(),['squares','text','title'])
  assert.doesNotMatch(result.text,/undefined|null|\uFFFD|la mejor|inevitable/)
  const b=new Chess(c.fen)
  for(const s of result.squares) assert(b.get(s),'Marca en una casilla vacía del tablero final: '+s)
  assert.equal(result.squares.length,new Set(result.squares).size)
  return result
}

test('Si dos piezas protegen la dama, se marca la que figura en la explicación',()=>{
  const r=review(game('Qxg7#','w','7k/R5p1/6Q1/5K2/8/2B5/8/8 w - - 0 1'))
  assert.match(r.text,/torre de a7/)
  assert.deepEqual(r.squares.sort(),['a7','g7','h8'])
})

test('El orden de la apertura se obtiene de las jugadas y las marcas solo señalan el mate',()=>{
  const first=review(game(c5))
  assert.equal(first.title,'Mate del pastor')
  assert.match(first.text,/Diste mate con Dxf7#.*alfil de c4.*dama en f7.*rey de e8.*Tras Dh5, tu rival.*Cf6/)
  assert.deepEqual(first.squares.sort(),['c4','e8','f7'])
  const second=review(game('e4 e5 Qh5 c5 Bc4 Nf6 Qxf7#'))
  assert.match(second.text,/Tras Ac4, tu rival.*Cf6/)
  assert.doesNotMatch(second.text,/Tras Dh5/)
  const before=new Chess(game(c5).frames.at(-3).fen)
  assert.deepEqual(before.attackers('f7','w').sort(),['c4','h5'])
  before.move('Nf6')
  assert(before.attackers('h5','b').includes('f6'))
  assert.equal(before.move('Qxf7#').san,'Qxf7#')
  assert(before.attackers('f7','w').includes('c4'))
  assert(before.isCheckmate())
})

test('De7 cubre f7 en las dos aperturas. La diferencia entre c5 y Cc6 importa si se prueba g6',()=>{
  for(const line of [c5,classical]) {
    const c=game(line), {text}=review(c)
    assert.match(text,/Cf6.*En su lugar, De7 defendía f7.*Dxf7\+.*negras.*Dxf7.*capturar la dama/)
    assert.doesNotMatch(text,/única|forzada/)
    const b=new Chess(c.frames.at(-3).fen)
    b.move('Qe7')
    assert(b.attackers('f7','b').includes('e7'))
    assert(!b.moves().some(m=>m.endsWith('#')))
    const develop=new Chess(b.fen())
    develop.move('Nf3')
    assert(develop.attackers('e5','w').includes('f3'))
    assert(!develop.moves().some(s=>s.endsWith('#')))
    assert.equal(b.move('Qxf7+').san,'Qxf7+')
    const take=b.move('Qxf7')
    assert.equal(take.from,'e7')
    assert.equal(take.captured,'q')
    const other=new Chess(c.frames.at(-3).fen)
    other.move('g6')
    assert.equal(other.move('Qxe5+').san,'Qxe5+')
    const recaptures=other.moves({verbose:true}).filter(m=>m.to==='e5' && m.captured==='q')
    if(line===c5) {
      assert.equal(other.get('c5').type,'p')
      assert.equal(other.get('b8').type,'n')
      assert.equal(recaptures.length,0)
      assert.doesNotMatch(text,/Cc6|Cxe5/)
    } else assert.equal(recaptures[0].from,'c6')
  }
})

test('La orientación se mantiene al dar y al recibir el mate con ambos colores',()=>{
  for(const [line,winner,mate,slip,defense] of [[c5,'w','Dxf7#','Cf6','De7'],[reversed,'b','Dxf2#','Cf3','De2']]) {
    const win=review(game(line,winner))
    assert(win.text.includes('Diste mate con '+mate))
    assert(win.text.includes('tu rival atacó la dama con '+slip))
    const loss=review(game(line,winner==='w'?'b':'w'))
    assert(loss.text.includes('Tu rival dio mate con '+mate))
    assert(loss.text.includes('atacaste la dama con '+slip))
    assert(win.text.includes(defense) && loss.text.includes(defense))
  }
  const b=new Chess(game(reversed).frames.at(-3).fen)
  b.move('Qe2')
  assert(!b.moves().some(s=>s.endsWith('#')))
  assert.equal(b.move('Qxf2+').san,'Qxf2+')
  assert.equal(b.move('Qxf2').captured,'q')
})

test('Una defensa ante el mate del loco se verifica antes de g4 sin atribuir otro patrón',()=>{
  const c=game('f3 e5 g4 Qh4#')
  const {title,text,squares}=review(c)
  assert.doesNotMatch(title+text,/pastor|Dxf7|Dxf2/)
  assert.match(text,/Tu rival dio mate con Dh4#.*dama de h4.*jugaste g4.*e4.*Dh4\+.*g3/)
  assert.deepEqual(squares.sort(),['e1','h4'])
  const b=new Chess(c.frames.at(-3).fen)
  b.move('e4')
  assert(!b.moves().some(s=>s.endsWith('#')))
  b.move('Qh4+')
  b.move('g3')
  assert(!b.inCheck())
})

test('Se identifican los atacantes reales en una descubierta, un jaque doble o un salto de caballo',()=>{
  const start='6rk/8/5K1B/8/8/8/8/7R w - - 0 1'
  const discovered=review(game('Bg5#','w',start))
  assert.match(discovered.text,/Ag5#.*torre de h1/)
  assert.deepEqual(discovered.squares.sort(),['h1','h8'])
  const double=review(game('Bg7#','w',start))
  assert.match(double.title,/jaque doble/)
  assert.deepEqual(double.squares.sort(),['g7','h1','h8'])
  assert.match(double.text,/alfil de g7.*torre de h1/)
  const knight=review(game('Nd6#','w','r1bqkb1r/pp1npppp/2p2n2/8/4N3/5N2/PPPPQPPP/R1B1KB1R w KQkq - 3 6'))
  assert.match(knight.text,/Cd6#.*caballo de d6.*no se puede tapar/)
})

test('No sugiere una defensa ficticia cuando todas las jugadas pierden o solo hay una',()=>{
  const forced=review(game('Kg1 Qg2#','b','8/8/8/8/8/5K2/1Q6/7k b - - 1 1'))
  assert.match(forced.text,/única jugada legal/)
  const fen='8/8/8/8/8/5K2/1Q5k/8 b - - 1 1'
  const multiple=review(game('Kh3 Qh8#','b',fen))
  const options=new Chess(fen).moves({verbose:true})
  assert.equal(options.length,3)
  assert(options.every(m=>new Chess(m.after).moves().some(s=>s.endsWith('#'))))
  assert.match(multiple.text,/todas las jugadas legales.*permitían mate/)
  assert.doesNotMatch(forced.text+multiple.text,/En su lugar/)
})

test('El ahogado, material insuficiente y repeticiones se verifican en el historial',()=>{
  const fen='8/k1P5/2K5/8/8/8/8/8 w - - 0 55'
  const stale=review(game('c8=Q','w',fen))
  assert.match(stale.title,/ahogado/)
  assert.match(stale.text,/c8=D.*a7.*no está en jaque.*ninguna jugada/)
  assert.match(review(game('c8=B','w',fen)).title,/material insuficiente/)
  const cycle='Nf3 Nf6 Ng1 Ng8 '
  const third=game(cycle.repeat(2).trim(),'w',undefined,true)
  assert.match(review(third).title,/triple repetición/)
  const fifth=game(cycle.repeat(4).trim())
  assert.match(review(fifth).title,/quíntuple repetición/)
  assert.match(review(fifth).text,/5 veces/)
  const rule=game('Ra2','w','4k3/8/8/8/8/8/8/R3K3 w - - 149 76')
  assert.match(review(rule).title,/75 jugadas/)
})

test('Solo se informa del final real. No se difunden soluciones en lecciones, ejercicios o vistas previas',()=>{
  const c=game(c5)
  for(const mode of ['learn','puzzles','progress']) assert.equal(finishReview({...c,mode}),null)
  for(const data of [{locked:true},{browsing:true},{preview:true},{over:false},{color:'x'},
    {moves:c.moves.slice(1)},{fen:c.frames[1].fen},{fen:'inválida'},{historyKeys:[]}])
    assert.equal(finishReview({...c,...data}),null)
  const altered=structuredClone(c)
  altered.moves[0]='d2d4'
  assert.equal(finishReview(altered),null)
  const untrusted=structuredClone(c)
  untrusted.status='Ganan las negras'
  untrusted.frames.at(-1).es='Ta6'
  assert.deepEqual(finishReview(untrusted),finishReview(c))
  const ongoing=game('e4 e5 Bc4 c5 Qh5 Nf6')
  assert.equal(finishReview(ongoing),null)
  assert.equal(finishReview({...ongoing,over:true}),null)
  assert.equal(finishReview(null),null)
})
