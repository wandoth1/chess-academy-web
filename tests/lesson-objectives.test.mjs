import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {lessons} from '../dist/lessons.js'
import {adjudicate,createBoard,move} from '../dist/game.js'

const lesson=id=>lessons.find(l=>l.id===id)
const legal=b=>b.moves({verbose:true})
const answers=step=>[step.answer,...step.alternatives??[]].sort()
const attacks=(m,target)=>new Chess(m.after).attackers(target,m.color).includes(m.to)
const reaches=(from,target)=>m=>m.from===from && attacks(m,target)
const advance=from=>m=>m.from===from && m.piece==='p' && !m.captured
const develops=(piece,target)=>m=>m.piece===piece && attacks(m,target)
const givesCheck=m=>m.san.endsWith('+')
const captures=m=>!!m.captured
const controls=(b,square,color,expected)=>assert.deepEqual(b.attackers(square,color).sort(),expected.sort())

// Match objectives independently of the stored solution, including possible
// alternatives. Keep the descriptive claims tied to positions before and
// after each example reply.
function play(id,...goals) {
  const l=lesson(id)
  const b=new Chess(l.fen)
  assert.equal(l.steps.length,goals.length,id)
  const positions=[new Chess(b.fen())]
  for(const [i,s] of l.steps.entries()) {
    const matches=legal(b).filter(goals[i]).map(m=>m.lan).sort()
    assert.deepEqual(matches,answers(s),id+' step '+(i+1))
    b.move(s.answer)
    positions.push(new Chess(b.fen()))
    if(s.reply) {
      b.move(s.reply)
      positions.push(new Chess(b.fen()))
    }
  }
  return positions
}

test('Española y Escocesa comparten la posición, con distintos objetivos tras 2…Cc6',()=>{
  const [start,bishop,a6,retreat,knight,castle]=play('apertura-espanola',
    reaches('f1','c6'),m=>m.to[0]==='a' && reaches('b5','c6')(m),m=>m.isKingsideCastle())
  controls(start,'e5','b',['c6'])
  assert.equal(bishop.get('d7').type,'p')
  controls(a6,'b5','b',['a6'])
  controls(retreat,'c6','w',['a4'])
  controls(knight,'e4','b',['f6'])
  castle.move('Nxe4')
  castle.move('Re1')
  controls(castle,'e4','w',['e1'])
  const [scotch,center,taken,recaptured,bc5,be3]=play('apertura-escocesa',
    reaches('d2','e5'),m=>m.piece==='n' && m.captured==='p',reaches('c1','d4'))
  assert.equal(scotch.fen(),start.fen())
  assert(center.moves().includes('exd4'))
  assert(taken.moves().includes('Qxd4'))
  controls(recaptured,'d4','w',['d1'])
  controls(bc5,'d4','b',['c5','c6'])
  controls(be3,'d4','w',['d1','e3'])
  be3.move('Bxd4')
  assert(be3.moves().includes('Bxd4'))
})

test('Francesa y Caro-Kann disputan d5 con peones de apoyo distintos',()=>{
  const [french,d5,e5,c5,c3,nc6]=play('defensa-francesa',
    m=>m.from==='d7' && m.isBigPawn(), reaches('c7','d4'), reaches('b8','d4'))
  controls(french,'d5','b',['e6'])
  controls(d5,'e4','b',['d5'])
  controls(e5,'e5','w',['d4'])
  controls(c5,'d4','b',['c5'])
  controls(c3,'d4','w',['c3','d1'])
  controls(nc6,'d4','b',['c5','c6'])
  const [caro,,nc3,,nxe4,bf5]=play('defensa-caro-kann',
    m=>m.piece==='p' && m.to==='d5',m=>m.from==='d5' && m.captured==='p',reaches('c8','e4'))
  controls(caro,'d5','b',['c6'])
  controls(nc3,'e4','w',['c3'])
  assert.equal(nxe4.get('e7').type,'p')
  for(const square of ['d7','e6','f5']) assert(!nxe4.get(square))
  controls(bf5,'e4','b',['f5'])
  assert(bf5.moves().includes('Ng3'))
})

test('En el gambito de dama la clavada es relativa. En la Alekhine se puede recapturar con dos piezas',()=>{
  const [,offer,declined,nc3,nf6,bg5]=play('gambito-dama',
    reaches('c2','d5'), develops('n','d5'), reaches('c1','f6'))
  assert(offer.moves().includes('dxc4'))
  assert(declined.attackers('d5','b').includes('e6'))
  controls(nc3,'d5','w',['c3','c4'])
  assert(nf6.attackers('d5','b').includes('f6'))
  const jumps=legal(bg5).filter(m=>m.from==='f6')
  assert(jumps.length)
  for(const jump of jumps) controls(new Chess(jump.after),'d8','w',['g5'])
  const [aleck,e5,,d4,d6,knight]=play('defensa-alekhine',
    reaches('e4','f6'), reaches('d2','e5'), develops('n','e5'))
  controls(aleck,'e4','b',['f6'])
  controls(e5,'d6','w',['e5'])
  controls(e5,'f6','w',['e5'])
  controls(d4,'e5','w',['d4'])
  controls(d6,'e5','b',['d6'])
  controls(knight,'e5','w',['d4','f3'])
  knight.move('dxe5')
  assert.deepEqual(legal(knight).filter(m=>m.to==='e5').map(m=>m.san).sort(),['Nxe5','dxe5'])
})

test('Las tablas se reconocen por material, por repetición y por el contador de medias jugadas',()=>{
  const [,check]=play('tablas',m=>m.piece==='b' && captures(m) && givesCheck(m),
    m=>m.piece==='k' && captures(m))
  assert.deepEqual(check.moves().sort(),['Kg8','Kh7'])
  for(const r of legal(check)) {
    const b=new Chess(r.after)
    b.move('Kxe3')
    assert(b.isInsufficientMaterial())
  }
  const game=createBoard()
  game.color='w'
  for(let n=1;n<=4;n++) {
    for(const uci of ['g1f3','g8f6','f3g1','f6g8']) move(game,uci)
    assert.equal(adjudicate(game),n===4?'1/2-1/2':null)
    assert.equal(game.claimable,n===2 || n===3)
  }
  for(const [half,claimable,automatic] of [[99,false,false],[100,true,false],[149,true,false],[150,false,true]]) {
    const g=createBoard('8/8/8/3k4/8/8/8/R3K3 w - - '+half+' 80')
    g.color='w'
    assert.equal(adjudicate(g),automatic?'1/2-1/2':null)
    assert.equal(g.claimable,claimable)
  }
})

test('El rey alcanza al peón de b5, incluso si las blancas eligen otra promoción',()=>{
  const [outside,inside,,closer,,king,queen,draw]=play('cuadrado',
    m=>m.to[0]==='e' && m.to[1]==='6',
    m=>m.to[0]==='d' && m.to[1]==='7',
    m=>m.to[1]==='7' && attacks(m,'b8'), captures)
  assert.equal(outside.get('f5').type,'k')
  assert.equal(inside.get('e6').type,'k')
  assert.equal(closer.get('d7').type,'k')
  assert.equal(queen.inCheck(),true)
  assert(draw.isInsufficientMaterial())
  const promotions=legal(king).filter(m=>m.promotion)
  assert.equal(promotions.length,4)
  for(const promotion of promotions) {
    const b=new Chess(promotion.after)
    b.move('c7b8')
    assert(b.isInsufficientMaterial())
  }
})

const promote=m=>m.promotion && 'qr'.includes(m.promotion)
function checkPromotions(b) {
  for(const m of legal(b).filter(promote)) {
    const next=new Chess(m.after)
    assert(!next.isGameOver())
    assert(!legal(next).some(captures))
  }
}

test('El rey escolta al peón y la simplificación obliga a cambiar damas',()=>{
  const [,e7,kf7,kd7,kf6]=play('rey-peon',advance('e6'),
    m=>m.piece==='k' && m.to[0]==='d' && attacks(m,'e8'),promote)
  assert.deepEqual(e7.moves(),['Kf7'])
  for(const early of legal(kf7).filter(m=>m.promotion)) {
    const b=new Chess(early.after)
    assert(legal(b).some(m=>m.lan==='f7e8'))
  }
  for(const square of ['e7','e8']) assert(kd7.attackers(square,'w').includes('d7'))
  checkPromotions(kf6)
  const [,exchange,recapture,a7,kd7reply]=play('simplificar',
    m=>m.captured==='q' && givesCheck(m),advance('a6'),promote)
  assert.deepEqual(exchange.moves(),['Kxe8'])
  controls(recapture,'a6','w',['b6'])
  controls(a7,'a7','w',['b6'])
  checkPromotions(kd7reply)
})

test('Las dos torres suben una fila por turno. El mate corresponde a la línea del ejemplo',()=>{
  const [,first,,second,,mate]=play('escalera',
    m=>m.from==='b4' && m.to[1]==='6' && givesCheck(m),
    m=>m.from==='a5' && m.to[1]==='7' && givesCheck(m),
    m=>m.san.endsWith('#'))
  assert.deepEqual(first.moves().sort(),['Kd7','Ke7','Kf7'])
  assert.deepEqual(second.moves().sort(),['Kd8','Ke8','Kf8'])
  assert(mate.isCheckmate())
})

test('Una oferta de dama fuerza el ahogado tras la única respuesta legal',()=>{
  const [,offered]=play('recurso-ahogado',m=>{
    if(!givesCheck(m) || m.to[1]!=='7') return false
    const replies=legal(new Chess(m.after))
    return replies.length && replies.every(r=>new Chess(r.after).isStalemate())
  })
  assert.deepEqual(offered.moves(),['Kxe7'])
  offered.move('Kxe7')
  assert(offered.isStalemate())
  for(const square of ['g7','g8','h7']) controls(offered,square,'w',['g6'])
})

test('La torre corta la séptima fila y el rey se aproxima sin dar jaque',()=>{
  const [,cut,,king,,follow]=play('corte-torre',
    m=>m.piece==='r' && m.to[1]==='7' && !givesCheck(m),
    m=>m.piece==='k' && m.to[0]==='c' && m.to[1]==='6',
    m=>m.piece==='k' && m.to[0]==='d' && m.to[1]===m.from[1])
  assert.deepEqual(cut.moves().sort(),['Ka8','Kc8'])
  assert.deepEqual(king.moves().sort(),['Kb8','Kd8'])
  assert.deepEqual(follow.moves().sort(),['Kc8','Ke8'])
  for(const f of 'abcdefg') assert(follow.attackers(f+'7','w').includes('h7'))
  for(const f of 'cde') assert(follow.attackers(f+'7','w').includes('d6'))
})

test('Las respuestas de ejemplo y la captura al paso admiten otras decisiones legales',()=>{
  for(const [id,other] of [['bloqueo','Ra2'],['descubierta','Kf7']]) {
    const l=lesson(id)
    const b=new Chess(l.fen)
    b.move(l.steps[0].answer)
    assert(b.moves().includes(other))
    assert.match(l.steps[0].explanation,/si capturan|si se retira/)
  }
  const b=new Chess(lesson('al-paso').fen)
  assert(b.moves().includes('d4'))
  assert(legal(b).some(m=>m.isEnPassant()))
})
