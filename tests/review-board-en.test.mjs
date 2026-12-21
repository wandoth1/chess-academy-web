import {test} from 'node:test'
import assert from 'node:assert/strict'

test('English notes keep international SAN, show the defense for the actual position and never call it forced',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>key==='academy-language'?'en':null}})
  t.after(()=>{
    if(previous) Object.defineProperty(globalThis,'localStorage',previous)
    else delete globalThis.localStorage
  })
  const {createReviewBoard}=await import('../dist/review-board.js')
  const {reviewAnalysis,reviewMoments}=await import('../dist/review-coach.js')
  const {reviewFull}=await import('../dist/review-full.js')
  const {Chess}=await import('../dist/vendor/chess.js')
  const moves='e2e4 e7e5 f1c4 c7c5 d1h5 g8f6 h5f7'.split(' ')
  const board=createReviewBoard({state:'finished',code:'ABCD23',revision:10,updatedAt:250,
    moves,result:'1-0',reason:'checkmate',color:'w'})
  const engine={async search(start,{moves,searchmove}){
    const b=new Chess(start)
    for(const uci of moves) b.move(uci)
    const defense=b.turn()==='b' && b.get('h5')?.type==='q'
    const pv=defense?['d8e7','h5f7','e7f7']:[searchmove??b.moves({verbose:true})[0].lan]
    return {bestmove:pv[0],pv,depth:14,score:{type:'cp',value:0}}
  }}
  assert.equal((await reviewAnalysis(engine,board.position())).analysis,'Checkmate.')
  const [,...last]=await reviewMoments(engine,board.game)
  const decision=last.find(m=>m.ply===5)
  assert.equal(decision.played,'Nf6')
  assert.equal(decision.best,'Qe7')
  assert.match(decision.text,/Nf6.*mate in one.*Qxf7#/)
  assert.match(decision.text,/Qe7 avoids immediate mate.*Qxf7\+.*Qxf7/)
  assert.doesNotMatch(decision.text,/only move|forced|Dxf7|Cf6|jugada|blancas|negras/)
  board.change('jump',5)
  const response=await reviewAnalysis(engine,board.position())
  assert.match(response.analysis,/Qe7.*Qxf7\+ Qxf7/)
  board.apply({ply:5,line:response.result.pv,arrows:[],marks:[]})
  assert.deepEqual(board.position().variation,['Qe7','Qxf7+','Qxf7'])
  assert.equal(board.position().terminal,null)
  assert.equal(board.game.result,'1-0')
  const report=await reviewFull(engine,board.game)
  const error=report.items.find(m=>m.kind==='allowsMate')
  assert.match(error.text,/Nf6.*mate in one.*Qxf7#/)
  assert.equal(error.best,'Qe7')
  assert.equal(report.items.at(-1).kind,'mate')
  assert.match(report.items.at(-1).text,/Qxf7# is checkmate/)
  const quiet=createReviewBoard({state:'finished',code:'ABCD23',revision:4,updatedAt:250,
    moves:['e2e4','e7e5'],result:'1-0',reason:'resign',color:'w'})
  const simple={async search(fen,{searchmove}){
    const bestmove=searchmove??(new Chess(fen).turn()==='w'?'d2d4':'c7c5')
    return {bestmove,pv:[bestmove],depth:14,score:{type:'cp',value:searchmove==='e7e5'?-350:0}}
  }}
  const {items}=await reviewFull(simple,quiet.game)
  assert.equal(items.length,1)
  assert.match(items[0].text,/for Black, Stockfish prefers c5 .+ to e5 \(-3\.50\)/)
})
