import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../dist/vendor/chess.js'
import { guidedQuestion, teachingNote, threatAfter } from '../dist/tutor.js'
import { lessons } from '../dist/lessons.js'
import { key, sanEs } from '../dist/game.js'
import { explainMove } from '../dist/coach.js'

const lesson = id => lessons.find(l=>l.id===id)
const note = id => teachingNote(lesson(id).fen,lesson(id).steps[0].answer)
const dpnxl = 'r2R4/7k/4p1p1/4PnPp/1B2p2P/pP6/P1q5/1K1R4 w - - 0 36'

test('DPNxl diferencia una salida que regala mate de la captura correcta y conserva la SAN exacta',()=>{
  const blunder = 'b1a1'
  const warning = threatAfter(dpnxl,blunder)
  assert.equal(warning,'El rival puede dar mate en una jugada con Db2#.')
  assert.equal(teachingNote(dpnxl,blunder),warning)
  assert.match(explainMove(dpnxl,blunder),/mate.*Db2#/)
  assert.equal(threatAfter(dpnxl,'b1c2'),null)
  for (const m of new Chess(dpnxl).moves({verbose:true})) {
    const threats = new Chess(m.after).moves().filter(s=>s.endsWith('#')).map(sanEs)
    const result = threatAfter(dpnxl,m.lan)
    if (!threats.length) assert.equal(result,null)
    else assert(threats.some(s=>result.endsWith(' '+s+'.')))
  }
})

test('Un mate con promoción debe citar una pieza que realmente dé mate',()=>{
  const fen = '1k6/pp6/2p2p2/4P3/4P3/7R/PPP4p/1K4rR w - - 1 35'
  const response = threatAfter(fen,'h1g1')
  assert.match(response,/hxg1=[TD]#\.$/)
  const b = new Chess(fen)
  b.move('Rxg1')
  const mates = b.moves().filter(s=>s.endsWith('#')).map(sanEs)
  assert(mates.some(s=>response.includes(s)))
})

test('Una posición terminal o un movimiento imposible nunca anuncian una réplica',()=>{
  const after = new Chess(dpnxl)
  after.move('Ka1')
  const keyAfter = key(after)
  assert.equal(threatAfter(dpnxl,'b1a1',{historyKeys:[keyAfter,keyAfter,keyAfter,keyAfter,key(new Chess(dpnxl))]}),null)
  assert.equal(threatAfter(dpnxl.replace('0 36','149 76'),'b1a1'),null)
  assert.equal(threatAfter(lesson('pastor').fen,'h5f7'),null)
  assert.equal(threatAfter(lesson('subpromocion').fen,'c7c8q'),null)
  for (const [fen,uci] of [['incorrecta','b1a1'],[dpnxl,'b1a1q'],[dpnxl,'b1b8'],[dpnxl,''],[dpnxl,0]]) {
    assert.equal(threatAfter(fen,uci),null)
    assert.equal(teachingNote(fen,uci),'')
    assert.deepEqual(guidedQuestion(fen,uci).squares,[])
  }
})

test('Una horquilla con jaque requiere la captura prometida tras todas las defensas',()=>{
  assert.match(note('doble'),/Horquilla.*c7.*capturar la dama de a6 tras cualquier defensa/)
  const counter = lesson('doble').fen.replace('4k3','2r1k3')
  const b = new Chess(counter)
  b.move('Nc7+')
  assert(b.moves().includes('Rxc7'))
  assert.doesNotMatch(teachingNote(counter,'d5c7'),/Horquilla|tras cualquier|capturar la dama/)
  const pawns = '6k1/8/2r1r3/8/3P4/8/8/6K1 w - - 0 23'
  assert.match(teachingNote(pawns,'d4d5'),/Horquilla.*peón.*c6.*e6/)
  assert.deepEqual(guidedQuestion(pawns,'d4d5').squares,['c6','e6'])
})

test('Clavar no inmoviliza necesariamente. Una torre puede seguir por la línea y capturar al atacante',()=>{
  assert.match(note('clavada'),/Clavada.*caballo de e7.*d5.*torre de e1/)
  const fen = '4k3/4r1pp/8/8/8/7P/5PP1/R5K1 w - - 0 28'
  const b = new Chess(fen)
  b.move('Re1')
  assert(b.moves().includes('Rxe1+') && b.moves().includes('Re6'))
  const result = teachingNote(fen,'a1e1')
  assert.match(result,/Clavada absoluta.*torre de e7.*no puede salir de la línea/)
  assert.doesNotMatch(result,/inmóvil|no puede moverse|ganas/)
  // La pieza detrás de la torre es ahora una dama.
  assert.doesNotMatch(teachingNote(fen.replace('4k3','4q1k1'),'a1e1'),/Clavada absoluta/)
})

test('Se distingue una enfilada de la apertura del rayo de otra pieza y del jaque doble',()=>{
  assert.match(note('enfilada'),/Enfilada.*torre de a7.*dama de h7/)
  assert.match(note('descubierta'),/descubierta.*a4.*torre de a1.*a8/)
  const b = new Chess(lesson('doble-jaque').fen)
  assert.match(explainMove(b.fen(),'d3d8'),/única respuesta legal es Rxd8\./)
  assert.match(teachingNote(b.fen(),'d3d8'),/rey solo puede ir a d8/)
  b.move('Qd8+')
  b.move('Kxd8')
  assert.match(teachingNote(b.fen(),'d2g5'),/Jaque doble.*g5.*d1.*mover el rey/)
  assert.doesNotMatch(teachingNote(b.fen(),'d2c3'),/Jaque doble/)
})

test('Recapturar, entregar una pieza sin defensa y permitir mate exigen explicaciones distintas',()=>{
  const fen = lesson('sin-defensa').fen
  assert.match(teachingNote(fen,'d4a4'),/caballo de a4 estaba sin defensa/)
  assert.match(teachingNote(fen,'d4d6'),/recapturar con exd6/)
  assert.doesNotMatch(teachingNote(fen,'d4d6'),/sin defensa/)
  assert.match(note('prevenir-mate'),/Te1\+.*Rh2/)
  assert.match(threatAfter(lesson('prevenir-mate').fen,'a2a3'),/Te1#/)
  // Aunque Re1 clava la torre de e7, la recaptura da mate y tiene prioridad.
  const punished = '4k3/4r1pp/8/8/8/8/5PPP/R5K1 w - - 0 28'
  assert.match(teachingNote(punished,'a1e1'),/mate.*Txe1#/)
})

test('Las pistas de todas las lecciones, incluidas las alternativas, ocultan la jugada completa',()=>{
  for (const l of lessons) {
    const b = new Chess(l.fen)
    for (const step of l.steps) {
      for (const uci of [step.answer,...step.alternatives??[]]) {
        const {text,squares} = guidedQuestion(b.fen(),uci)
        assert(text.includes('¿') && text.endsWith('?'), l.id+' '+text)
        assert(squares.length<=3 && squares.every(s=>/^[a-h][1-8]$/.test(s)),l.id)
        assert.equal(new Set(squares).size,squares.length)
        for (const square of [uci.slice(0,2),uci.slice(2,4)]) {
          assert(!squares.includes(square) && !text.includes(square),l.id+' '+text)
        }
        const feedback = teachingNote(b.fen(),uci)
        assert.doesNotMatch(feedback,/undefined|null|\uFFFD|Ã|Â/,l.id)
        assert.equal(threatAfter(b.fen(),uci),null,l.id)
      }
      b.move(step.answer)
      if (step.reply) b.move(step.reply)
    }
  }
})
