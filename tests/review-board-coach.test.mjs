import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {standard,traceLine} from '../dist/game.js'
import {createReviewBoard} from '../dist/review-board.js'
import {checkedEngine,reviewAnalysis,reviewMoments} from '../dist/review-coach.js'
import {wasmEngine} from './wasm-worker.mjs'

const pastor='e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'.split(' ')
const cycle=['g1f3','g8f6','f3g1','f6g8']
const ended=(overrides={})=>({state:'finished',code:'ABCD23',revision:10,updatedAt:250,
  moves:pastor,result:'1-0',reason:'checkmate',color:'b',...overrides})
const cp=value=>({type:'cp',value})
const report=(pv,score=cp(23))=>({bestmove:pv[0],pv,depth:18,score})
const mock=answer=>({search:async()=>answer})

test('Local Stockfish reviews both sides, a verified defense, and the actual mating move without changing play',async t=>{
  const {engine,requests}=wasmEngine(t)
  const review=createReviewBoard(ended())
  const pgn=review.game.b.pgn()
  review.change('jump',6)
  const advice=await reviewAnalysis(engine,review.position(),[])
  assert.equal(advice.result.bestmove,'h5f7')
  assert.deepEqual(advice.marks,['h5','f7'])
  assert.match(advice.analysis,/Dxf7#.*mate/i)
  review.change('move','h5f7')
  review.change('arrow','c4f7')
  const before=review.snapshot()
  const progress=[]
  const moments=await reviewMoments(engine,review.game,undefined,(n,total)=>progress.push([n,total]))
  assert.deepEqual(progress,[[0,3],[1,3],[2,3],[3,3]])
  assert.equal(moments.length,3)
  for(const {ply,played,best,text} of moments) {
    const b=new Chess(review.game.frames[ply].fen)
    assert.equal(played,review.game.frames[ply+1].san)
    if(best) assert.ok(b.moves().includes(best))
    assert.doesNotMatch(text,/ABCD23|Stockfish estima mate en 0/)
  }
  const mistake=moments.find(m=>m.ply===5)
  assert.equal(mistake.played,'Nf6')
  assert.match(mistake.text,/Cf6.+Dxf7#/)
  assert.match(mistake.text,/evita el mate inmediato/)
  const defense=new Chess(review.game.frames[5].fen)
  defense.move(mistake.best)
  assert.ok(!defense.moves().some(san=>san.endsWith('#')))
  const mate=moments.find(m=>m.ply===6)
  assert.equal(mate.played,'Qxf7#')
  assert.match(mate.text,/Dxf7#.+mate.+alfil de c4.+f7/)
  assert.deepEqual(review.snapshot(),before)
  assert.equal(review.game.b.pgn(),pgn)
  assert.equal(requests.length,1)
})

test('Analysis carries the reversible tail into Stockfish and separates hypothetical marks and SAN from the diagram',async()=>{
  const board=createReviewBoard(ended())
  board.change('jump',5)
  const start=board.snapshot()
  const engine={async search(fen,options) {
    assert.equal(fen,board.game.frames[2].fen)
    assert.deepEqual(options.moves,[...pastor.slice(2,5),'g7g6'])
    assert.equal(options.level,20)
    options.moves.length=0
    return {...report(['h5f3','g8f6']),extra:'private'}
  }}
  const line=await reviewAnalysis(engine,board.position(),['g7g6'])
  assert.deepEqual(line.san,['g6'])
  assert.match(line.analysis,/Has probado g6\..+Df3/)
  assert.equal(line.terminal,null)
  assert.deepEqual(line.marks,[])
  assert.equal(line.result.extra,undefined)
  assert.deepEqual(line.result.score,cp(23))
  assert.deepEqual(board.snapshot(),start)
  assert.equal(line.fen,traceLine(board.position(),['g7g6']).b.fen())
  const black=await reviewAnalysis(mock(report(['g7g6','h5f3'])),board.position())
  assert.match(black.analysis,/g6.+corta.+f7.+-0,23 para las blancas/)
  assert.deepEqual(black.marks,['g7','g6'])
  assert.deepEqual(black.result.score,cp(23))
})

test('An automatic finish short-circuits the engine. A hypothetical line cannot play on after one',async()=>{
  const board=createReviewBoard(ended())
  let count=0
  const forbidden={async search(){count++;throw Error('engine unexpectedly used')}}
  const end=await reviewAnalysis(forbidden,board.position())
  assert.equal(end.terminal,'checkmate')
  assert.deepEqual(end.marks,[])
  assert.equal(end.result,null)
  assert.match(end.analysis,/Jaque mate/)
  board.change('jump',6)
  const trial=await reviewAnalysis(forbidden,board.position(),['h5f7'])
  assert.equal(trial.terminal,'checkmate')
  assert.deepEqual(trial.san,['Qxf7#'])
  assert.match(trial.analysis,/Dxf7#/)
  await assert.rejects(reviewAnalysis(forbidden,board.position(),['h5f7','e8f7']))
  board.change('jump',0)
  board.change('move','e2e4')
  await assert.rejects(reviewAnalysis(forbidden,board.position(),Array(24).fill('a7a5')))
  assert.equal(count,0)

  const repetitions=createReviewBoard(ended({moves:[...cycle,...cycle,...cycle,...cycle],
    reason:'fivefold',result:'1/2-1/2'}))
  repetitions.change('jump',12)
  const drawn=await reviewAnalysis(forbidden,repetitions.position(),cycle)
  assert.equal(drawn.terminal,'fivefold')
  assert.equal(count,0)
  const possible=await reviewAnalysis(mock(report(['g1f3'])),repetitions.position())
  assert.equal(possible.result.score,null)
  await assert.rejects(reviewAnalysis(mock(report([...cycle,'a2a3'])),repetitions.position()))
})

test('A later pawn move cannot hide a prior fifty-move draw claim inside the engine line',async()=>{
  const pv=['h1h2','e8e7','a2a3']
  for(const clock of [97,99]) {
    const fen='4k3/8/8/8/8/8/P7/4K2R w - - '+clock+' 100'
    const root={fen,start:fen,moves:[],historyKeys:traceLine({fen},[]).keys,check(){}}
    const engine=checkedEngine(mock(report(pv)),root,Symbol())
    const result=await engine.search(fen,{})
    assert.deepEqual(result.pv,pv)
    if(clock===99) assert.equal(result.score,null)
    else assert.equal(result.score?.value,23)
  }
})

test('Unverified boards, stale replies, mismatched lines, bogus mates and scores from the wrong side stay out',async()=>{
  const board=createReviewBoard(ended())
  board.change('jump',5)
  await assert.rejects(reviewAnalysis(mock(report(['g7g6'])),{...board.position()}))
  const forged=board.position()
  forged.fen=standard
  await assert.rejects(reviewAnalysis(mock(report(['e2e4'])),forged))
  for(const answer of [report(['e2e4']),report(['g7g6','e1e8']),
    {...report(['d8e7']),bestmove:'g7g6'},null]) {
    await assert.rejects(reviewAnalysis(mock(answer),board.position()))
  }
  for(const score of [{...cp(500),pov:'w'},{...cp(500),lowerbound:true},{type:'mate',value:1},
    {type:'mate',value:9},{type:'mate',value:-1},{type:'cp',value:Infinity}]) {
    const data=await reviewAnalysis(mock(report(['g7g6'],score)),board.position())
    assert.equal(data.result.score,null)
    assert.doesNotMatch(data.analysis,/Stockfish estima|Stockfish calcula mate|5,00/)
  }
  const late=Promise.withResolvers()
  const job=reviewAnalysis({search:()=>late.promise},board.position())
  board.change('move','g7g6')
  late.resolve(report(['g7g6']))
  await assert.rejects(job)
})

test('Engine cancellation never publishes partial moments or analysis, and zero-move resignations need no search',async()=>{
  const game=createReviewBoard(ended({reason:'resign',moves:[]})).game
  const progress=[]
  assert.deepEqual(await reviewMoments(null,game,undefined,(...p)=>progress.push(p)),[])
  assert.deepEqual(progress,[[0,0]])
  await assert.rejects(reviewMoments(null,{room:ended({state:'active',reason:null,result:'*',moves:[]})}))
  const board=createReviewBoard(ended())
  board.change('jump',0)
  const stop=new AbortController()
  let calls=0
  const engine={async search(){calls++;stop.abort();return report(['e2e4'])}}
  await assert.rejects(reviewAnalysis(engine,board.position(),[],stop.signal),{name:'AbortError'})
  await assert.rejects(reviewMoments(engine,board.game,stop.signal),{name:'AbortError'})
  assert.equal(calls,1)
  const other=new AbortController()
  await assert.rejects(reviewMoments(null,board.game,other.signal,n=>{if(n===1)other.abort()}),{name:'AbortError'})
})
