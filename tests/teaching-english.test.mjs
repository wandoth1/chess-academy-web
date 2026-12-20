import {test} from 'node:test'
import assert from 'node:assert/strict'

// This file runs in its own Node test process. Set the locale before loading
// the application, as a browser would on a fresh page load.
globalThis.localStorage={getItem:()=> 'en'}
const {Chess}=await import('../dist/vendor/chess.js')
const {standard,createBoard,move}=await import('../dist/game.js')
const {analysisLayers}=await import('../dist/analysis-layers.js')
const {wrongAttempt,teachingNote,guidedQuestion,threatAfter}=await import('../dist/tutor.js')
const {attackedPieces,lastMoveReview,explainChoice}=await import('../dist/move-review.js')
const {lessons}=await import('../dist/lessons.js')
const {illegalDestination,lessonRetry}=await import('../dist/tutor.js')
const fen=id=>lessons.find(l=>l.id===id).fen
const simple=(fen,bestmove)=>analysisLayers(fen,{bestmove}).simple
function after(...moves) {
  const b=new Chess()
  for (const move of moves) b.move(move)
  return b.fen()
}

test('English lessons distinguish illegal moves, unsafe kings and a legal knight jump missing its target',()=>{
  const b=new Chess(fen('caballo'))
  assert.match(illegalDestination(b,'b1','b3'),/knight moves in an L/)
  assert.match(illegalDestination(new Chess(fen('rey')),'e4','e5'),/king would be in check/)
  const moves=b.moves({verbose:true})
  assert.match(lessonRetry('caballo',moves.find(m=>m.lan==='b1a3'),moves.find(m=>m.lan==='b1c3')),
    /From a3 the knight does not attack the queen on d5/)
})
test('English notes keep international SAN, side, sign and decimal point',()=>{
  const black=analysisLayers(after('e4'),{
    bestmove:'e7e5',pv:['e7e5','g1f3','b8c6'],score:{type:'cp',value:-29}
  })
  assert.match(black.simple,/pawn on e7.*center.*d4/)
  assert.match(black.detail,/\+0\.29 for White.*e5 Nf3 Nc6/)
  const mate=analysisLayers(fen('pastor'),{bestmove:'h5f7',pv:['h5f7'],score:{type:'mate',value:1}})
  assert.match(mate.simple,/Qxf7#.*White.*checkmate.*bishop on c4 guards f7/)
  assert.match(mate.detail,/mate in 1 for White/)
  assert.match(simple(after('e4','Nf6'),'e4e5'),/attacks the knight on f6/)
  assert.match(simple(after('e4','Nf6','e5'),'f6d5'),/moves out of the attack from the pawn on e5/)
  assert.match(simple(fen('clavada'),'d1d5'),/Absolute pin.*knight on e7.*rook on e1/)
  assert.match(simple(fen('doble'),'d5c7'),/Nc7\+.*Fork.*queen on a6/)
  assert.match(simple(fen('enfilada'),'a1a7'),/Skewer/)
  assert.match(simple(fen('subpromocion'),'c7c8r'),/c8=R.*rook.*queen.*stalemate/)
  assert.match(simple(fen('enroque-largo'),'e8c8'),/castling queenside.*king on c8.*rook on d8/)
  assert.match(simple(fen('al-paso'),'e5d6'),/en passant/)
  assert.match(simple(standard,'e2e5'),/legal move/)
})

test('English feedback describes a concrete legal reply and keeps hints separate',()=>{
  const f=fen('defensa-pastor')
  assert.match(threatAfter(f,'g8f6'),/checkmate in one with Qxf7#/)
  assert.match(wrongAttempt(f,'g8f6').text,/After Nf6, your opponent.*Qxf7#/)
  assert.match(wrongAttempt('4k3/3r4/8/8/8/8/8/R5K1 w - - 0 1','a1e1').text,/block the check with Re7/)
  assert.match(wrongAttempt(after('e4','d5'),'e4d5').text,/take the pawn on d5 with Qxd5/)
  assert.match(guidedQuestion(fen('doble'),'d5c7').text,/give check and attack/)
  for(const l of lessons) {
    const b=new Chess(l.fen)
    for(const step of l.steps) {
      for(const uci of [step.answer,...step.alternatives??[]]) {
        const {text,squares}=guidedQuestion(b.fen(),uci)
        const note=teachingNote(b.fen(),uci)
        assert(text.endsWith('?'))
        assert.doesNotMatch(text+note+simple(b.fen(),uci),/undefined|null|[¿áéíóúñ]|\b(una|del|casilla|rey|torre|jugada|blancas|negras|puede|rival)\b/i)
        for(const square of [uci.slice(0,2),uci.slice(2,4)]) {
          assert(!squares.includes(square) && !text.includes(square))
        }
      }
      b.move(step.answer)
      if(step.reply) b.move(step.reply)
    }
  }
})

test('English move reviews label the mover and check a concrete defense',async()=>{
  const b=new Chess(after('e4','d5'))
  const attacks=attackedPieces(b,'w')
  assert.match(attacks.title,/One piece under attack/)
  assert.match(attacks.text,/Your pawn on e4.*pawn on d5.*None of your other pieces/)
  const state=createBoard()
  move(state,'g1f3')
  const last=await lastMoveReview(null,state)
  assert.match(last.title,/1\.Nf3.*White/)
  assert.match(last.text,/knight.*d4 and e5/)
  const engine={async search(){return {bestmove:'e2e4',pv:['e2e4','b8c6']}}}
  const choice=await explainChoice(engine,{fen:after('f3','e5'),move:'g2g4'})
  assert.match(choice.text,/mate in one with Qh4#/)
  assert.match(choice.text,/e4 avoids immediate mate.*Qh4\+.*g3/)
  const end=await explainChoice(null,{fen:after('f3','e5','g4','Qh4#')})
  assert.equal(end.text,'Checkmate. Black wins.')
})
