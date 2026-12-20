import {test} from 'node:test'
import assert from 'node:assert/strict'

test('English explanations, SAN, comparisons, practice goals and engine errors use the same locale',async t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=> 'en'}})
  t.after(()=>{
    if(old) Object.defineProperty(globalThis,'localStorage',old)
    else delete globalThis.localStorage
  })
  const {explainMove,describeAnalysis,compareMoves,assessMove,reviewGame}=await import('../dist/coach.js')
  const {Engine}=await import('../dist/engine.js')
  const {standard}=await import('../dist/game.js')
  const castled=explainMove('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1','e1c1')
  assert.match(castled,/Queenside castling.+king goes to c1 and the rook to d1/)
  const answer={bestmove:'g1f3',pv:['g1f3','g8f6'],depth:15,score:{type:'cp',value:25}}
  assert.match(describeAnalysis(standard,answer),/Stockfish suggests Nf3.+knight.+Nf3 Nf6.+\+0\.25 for White/)
  const engine={async search(fen,{searchmove,nodes}) {
    return {...answer,bestmove:searchmove,pv:[searchmove,'g8f6'],nodes}
  }}
  const options={fen:standard,played:'g1f3',answer:'e2e4',personal:true}
  const report=await compareMoves(engine,options)
  assert.match(report.simple,/In the game you played Nf3.+In the challenge.+e4.+similarly/)
  assert.match(report.detail,/Stockfish estimates \+0\.25 for White/)
  assert.match((await assessMove(engine,options)).explanation,/Stockfish rates Nf3/)
  const fen='6k1/5ppp/8/8/8/3Q4/5PPP/4R1K1 w - - 0 1'
  const [card]=await reviewGame(null,{fen,color:'w',moves:['h2h3']})
  assert.match(card.explanation,/You played h3.+checkmate in one.+[RQ][de]8#/)
  const local=new Engine()
  await assert.rejects(local.search(standard,{nodes:0}),/Invalid search parameters/)
  await assert.rejects(local.search(standard,{signal:AbortSignal.abort()}),/Search cancelled/)
})
