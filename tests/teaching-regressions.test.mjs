import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Chess} from '../dist/vendor/chess.js'
import {analysisLayers} from '../dist/analysis-layers.js'
import {key, sanEs, standard} from '../dist/game.js'
import {lessons} from '../dist/lessons.js'
import {explainChoice} from '../dist/move-review.js'
import {wrongAttempt, teachingNote} from '../dist/tutor.js'

const lesson=id=>lessons.find(l=>l.id===id)
const simple=(fen,bestmove)=>analysisLayers(fen,{bestmove}).simple
function after(...moves) {
  const b=new Chess()
  for (const move of moves) b.move(move)
  return b.fen()
}

test('El peón de la Alekhine ataca al caballo, y la retirada del caballo evita ese ataque',()=>{
  const fen=after('e4','Nf6')
  const b=new Chess(fen)
  b.move('e5')
  assert(b.attackers('f6','w').includes('e5'))
  assert.match(simple(fen,'e4e5'),/e5.*peón de e4 avanza y ataca al caballo de f6/)
  assert.match(teachingNote(fen,'e4e5'),/ataca al caballo de f6/)
  assert.match(simple(b.fen(),'f6d5'),/caballo de f6 se aparta.*peón de e5/)
  const retreat='r2k1b1r/pp4pp/2n5/2Pn4/2Pp4/3B4/PP3PPP/RN3RK1 b - c3 0 13'
  assert.match(simple(retreat,'d5f6'),/Cf6.*se aparta del ataque del peón de c4/)
  assert.doesNotMatch(simple(retreat,'d5b6'),/se aparta/)
})

test('Un apoyo requiere una pieza atacada y nunca se aconseja proteger al rey como si fuese material',()=>{
  const fen='rnbqkbnr/ppp1pNp1/8/3p3p/8/8/PPPPPPPP/RNBQKB1R b KQkq - 0 3'
  assert.doesNotMatch(simple(fen,'c8d7'),/protege|cubre/)
  const ending='6k1/5p1p/R3p1p1/1p1bP3/1P3P2/K1R3P1/1P2r3/8 b - - 0 1'
  assert.doesNotMatch(simple(ending,'e2e1'),/protege|controla|centro/)
  const counter=lesson('doble').fen.replace('4k3','2r1k3')
  assert.doesNotMatch(simple(counter,'d5c7'),/Horquilla|tras cualquier|capturar la dama/)
  assert.match(simple(lesson('sin-defensa').fen,'d4a4'),/caballo de a4.*sin defensa/)
})

test('Cada réplica a un intento se puede ejecutar en el tablero y se marca desde su origen real',()=>{
  const block='4k3/3r4/8/8/8/8/8/R5K1 w - - 0 1'
  const dpn='r2R4/7k/4p1p1/4PnPp/1B2p2P/pP6/P1q5/1K1R4 w - - 0 36'
  const promotion='1k6/pp6/2p2p2/4P3/4P3/7R/PPP4p/1K4rR w - - 1 35'
  for (const [fen,uci,expected] of [
    [block,'a1e1',/bloquear el jaque con Te7/],
    [block.replace('3r4','8'),'a1e1',/rey rival puede escapar/],
    [after('e4','d5'),'e4d5',/capturar el peón de d5 con Dxd5/],
    ['4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1','e2e4',/al paso el peón de e4 con dxe3/],
    [lesson('defensa-pastor').fen,'g8f6',/mate.*Dxf7#/],
    [dpn,'b1a1',/mate.*Db2#/],
    [promotion,'h1g1',/mate.*hxg1=[TD]#/]
  ]) {
    const b=new Chess(fen)
    const {text,marks}=wrongAttempt(fen,uci)
    assert.match(text,expected)
    assert.doesNotMatch(text,/mejor|solución|Rxc2|obligad/)
    assert.equal(marks.length,2)
    assert.equal(b.get(marks[0]).color,b.turn()==='w'?'b':'w')
    b.move(uci)
    const replies=b.moves({verbose:true}).filter(r=>r.from===marks[0] && r.to===marks[1])
    assert(replies.some(r=>text.includes(sanEs(r.san))),text)
  }
})

test('Un defensor clavado, una jugada imposible o un final automático no dan respuestas inventadas',()=>{
  assert.equal(wrongAttempt(lesson('clavada').fen,'d1d5'),null)
  assert.equal(wrongAttempt(lesson('pastor').fen,'h5f7'),null)
  assert.equal(wrongAttempt(standard,'e2e4'),null)
  assert.equal(wrongAttempt(standard,'e2e5'),null)
  assert.equal(wrongAttempt('sin FEN','e2e4'),null)
  assert.equal(wrongAttempt('4k3/8/8/4P3/8/8/8/4K3 w - d6 0 1','e5d6'),null)
  const fen=lesson('defensa-pastor').fen
  const b=new Chess(fen),root=key(b)
  b.move('Nf6')
  const historyKeys=[...Array(4).fill(key(b)),root]
  assert.equal(wrongAttempt(fen,'g8f6',{historyKeys}),null)
  assert.equal(wrongAttempt(fen,'g8f6',{historyKeys:['otra']}),null)
  assert.equal(wrongAttempt(fen.replace('3 3','149 76'),'g8f6'),null)
})

test('Solo se menciona el mate del cálculo en la capa inicial si la línea legal llega a ese mate',()=>{
  const fen='k7/8/2K5/8/8/3Q4/8/8 w - - 0 1'
  const pv=['d3a6','a8b8','a6b7']
  const result={bestmove:pv[0],pv,score:{type:'mate',value:2}}
  assert.match(analysisLayers(fen,result).simple,/línea calculada.*blancas dan mate/)
  for(const delta of [{pv:pv.slice(0,2)},{pv:[...pv,'b8b7']},{score:{type:'mate',value:-2}},
    {score:{type:'mate',value:2,bound:true}},{score:{type:'mate',value:3}}]) {
    assert.doesNotMatch(analysisLayers(fen,{...result,...delta}).simple,/mate/)
  }
})

test('Af3 y Re2 llevan a mate en contra en las dos líneas verificadas, aunque una resista más',async()=>{
  const fen='2kr2nr/pp3ppp/8/3B1q2/2Pb3P/8/P5P1/5K1R w - - 7 26'
  const engine={async search(f,{searchmove}) {
    const pv=searchmove?['d5f3','f5d3','f3e2','d3b1','e2d1','b1d1']:
      ['f1e2','f5c2','e2f3','c2d3','f3f4','d3e3','f4g4','h7h5','g4f5','g8h6']
    const b=new Chess(f)
    for (const uci of pv) b.move(uci)
    assert(b.isCheckmate())
    return {bestmove:pv[0],pv,score:{type:'mate',value:-pv.length/2},depth:20}
  }}
  const {text}=await explainChoice(engine,{fen,move:'d5f3'})
  assert.match(text,/mate para las negras en ambas líneas.*Af3.*mate en 3.*Re2.*5/)
  assert.doesNotMatch(text,/valora mejor/)
  const severe={async search(f,{searchmove}) {
    const bestmove=searchmove??'f1e2'
    return {bestmove,pv:[bestmove],score:{type:'cp',value:searchmove?-980:-680},depth:20}
  }}
  const cp=await explainChoice(severe,{fen,move:'d5f3'})
  assert.match(cp.text,/clara ventaja para las negras en ambas líneas/)
  assert.doesNotMatch(cp.text,/mate|pierden|valora mejor/)
})

test('La idea táctica aparece en lenguaje sencillo al recorrer los turnos del catálogo',()=>{
  const examples=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
  // Umbrales de cobertura por ejercicio, sin exigir que el primer movimiento
  // ya produzca el tema ni obligar a etiquetar casos ambiguos.
  for (const [theme,pattern,minimum] of [
    ['Clavada',/Clavada absoluta/,100],
    ['Enfilada',/Enfilada/,100],
    ['Ataque a la descubierta',/descubierta/,108]
  ]) {
    let count=0
    for (const p of examples.filter(p=>p.theme===theme)) {
      const b=new Chess(p.fen)
      for (let i=0;i<p.moves.length;i++) {
        const uci=p.moves[i]
        if (i%2 && pattern.test(simple(b.fen(),uci))) {
          count++
          break
        }
        b.move(uci)
      }
    }
    assert(count>=minimum,theme+' '+count)
  }
})
