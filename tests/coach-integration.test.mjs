import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createBoard,move,standard} from '../dist/game.js'
import {explainMove,compareMoves,structuredAnalysis} from '../dist/coach.js'
import {lastMoveReview} from '../dist/move-review.js'
import {registerTutor} from '../dist/mcp.js'
import {trainerPanel} from '../dist/trainer-panel.js'

test('El estudio por WebMCP y el entrenador identifican la pieza que da el jaque descubierto',async t=>{
  const fen='3k4/8/8/8/8/8/3B4/3R2K1 w - - 0 1'
  const tools=new Map()
  globalThis.document={modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}}
  const close=registerTutor({read:()=>({version:'v',mode:'play',fen,color:'w'}),status(){}})
  t.after(()=>{close();delete globalThis.document})
  const study=await tools.get('chess_study_move')({version:'v',move:'d2e3'})
  assert.equal(study.san,'Be3+')
  assert.match(study.explanation,/alfil va de d2 a e3\. La torre de d1 da jaque/)
  assert.match(study.note,/torre de d1 da jaque/)
  assert.match(explainMove(fen,'d2g5'),/alfil de g5 y la torre de d1 dan jaque doble/)
})

test('El historial respeta el turno de la FEN y no confunde el rey de una etiqueta ya traducida con una torre',async()=>{
  const history=createBoard('6k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 3 19')
  move(history,'g8f8')
  const expected='19…Rf8 · Desde el lado de las negras'
  assert.equal((await lastMoveReview(null,history)).title,expected)
  delete history.frames[1].san
  assert.equal((await lastMoveReview(null,history)).title,expected)
})

test('Al comparar, una puntuación con el punto de vista contrario no se puede atribuir a las blancas',async()=>{
  const mock={async search(fen,{searchmove,nodes}) {
    return {bestmove:searchmove,pv:[searchmove],nodes,depth:20,score:{type:'cp',value:900,pov:'b'}}
  }}
  assert.equal(structuredAnalysis(standard,await mock.search(standard,{searchmove:'g1f3'})).score,null)
  const report=await compareMoves(mock,{fen:standard,played:'g1f3',answer:'e2e4'})
  assert.match(report.simple,/Probaste Cf3.+La jugada del ejercicio es e4.+no basta/)
  assert.doesNotMatch(report.detail,/9,00|Nf3/)
  const html=trainerPanel({mode:'puzzles',board:{turn:'w'},trainer:{},play:{},challenges:[],
    puzzle:{complete:true,theme:'Clavada',comparison:report.simple,comparisonDetail:report.detail}},
    {icon:()=>'',esc:String,uiButton:()=>'',linkButton:()=>''})
  assert.match(html,/Comparación.+Probaste Cf3.+Ver comparación avanzada/s)
  assert.match(html,/credits\.html\?lang=es/)
})
