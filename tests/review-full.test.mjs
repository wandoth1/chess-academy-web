import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {createReviewBoard} from '../dist/review-board.js'
import {reviewFull} from '../dist/review-full.js'
import {reviewAnalysis,reviewMoments} from '../dist/review-coach.js'
import {studySession} from '../dist/review-session.js'
import {wasmEngine} from './wasm-worker.mjs'

const opening='e4 e5 Nf3 Nc6'
function room(line=opening,result='1-0',reason='resign',color='b') {
  const b=new Chess()
  const moves=line?line.split(' ').map(m=>b.move(m).lan):[]
  return {code:'ABC234',state:'finished',reason,result,color,revision:moves.length+4,
    createdAt:100,updatedAt:125,moves}
}
const review=(...args)=>createReviewBoard(room(...args))
const scholar='e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'
const signal=()=>new AbortController()

function mock(game,edit=x=>x) {
  const calls=[]
  const alternatives=['d2d4','c7c5','f1c4','g8f6']
  const engine={async search(fen,options) {
    const b=new Chess(fen)
    for(const move of options.moves) b.move(move)
    const i=game.frames.findIndex(frame=>frame.fen===b.fen())
    assert.ok(i>=0 && i<game.moves.length)
    const bestmove=options.searchmove??alternatives[i]
    const score={type:'cp',value:game.moves[i]===bestmove?-[170,315,200,30][i]:0}
    calls.push({i,bestmove,nodes:options.nodes,ms:options.ms,signal:options.signal})
    return edit({bestmove,score,pv:[bestmove],depth:14,nodes:options.nodes},i,options)
  }}
  return {calls,engine}
}

test('Full review ranks moves from both perspectives, repeats comparisons with equal work and preserves the game',async()=>{
  for(const color of ['w','b']) {
    const {game}=review(opening,'1-0','resign',color)
    const pgn=game.b.pgn()
    const {engine,calls}=mock(game)
    const steps=[]
    const report=await reviewFull(engine,game,undefined,(a,b)=>steps.push([a,b]))
    assert.deepEqual(steps,[[0,4],[1,4],[2,4],[3,4],[4,4]])
    assert.deepEqual(report.items.map(i=>i.ply),[1,2,0])
    assert.equal(report.uncertain,0)
    assert.equal(report.reviewed,4)
    assert.equal(report.truncated,false)
    const first=report.items[0]
    assert.equal(first.kind,'mistake')
    assert.equal(first.played,'e5')
    assert.equal(first.best,'c5')
    assert.match(first.text,/para las negras.+c5.+e5 \(-3,15\)/)
    assert.match(report.items[1].text,/para las blancas.+Ac4.+Cf3/)
    assert.equal(game.b.pgn(),pgn)
    for(let i=0;i<4;i++) {
      const pair=calls.filter(c=>c.i===i)
      assert.equal(pair.length,i===3?2:4)
      assert.equal(pair[0].nodes,pair[1].nodes)
      if(i<3) {
        assert.ok(pair[2].nodes>pair[0].nodes)
        assert.equal(pair[2].nodes,pair[3].nodes)
        assert.equal(pair[2].bestmove,pair[0].bestmove)
        assert.equal(pair[3].bestmove,pair[1].bestmove)
        assert.ok(pair[2].ms<=1000)
      }
    }
  }
})

test('Uncertain comparisons, mismatched colors, bounds and underestimated clock cutoffs are not mistakes',async()=>{
  const {game}=review()
  for(const tamper of [
    (r,i)=>({...r,score:{...r.score,pov:i%2?'w':'b'}}),
    r=>({...r,score:{...r.score,lowerbound:true}}),
    r=>({...r,score:{type:'mate',value:1}}),
    r=>({...r,pv:[r.bestmove,'a1a1']}),
    r=>({...r,depth:2}),
    r=>({...r,nodes:1}),
    (r,i,options)=>options.nodes<20000?r:{...r,score:{type:'cp',value:0}}
  ]) {
    const {engine}=mock(game,tamper)
    const report=await reviewFull(engine,game)
    assert.deepEqual(report.items,[])
    assert.ok(report.uncertain>=3)
    assert.equal(report.total,report.uncertain+report.reviewed)
  }
  await assert.rejects(reviewFull(null,{room:{...game.room,state:'active',reason:null,result:'*'}}))
  const empty=await reviewFull(null,review('').game)
  assert.deepEqual(empty,{total:0,reviewed:0,uncertain:0,items:[],truncated:false})
})

test('Missed mates, preventable mate and the actual checkmate are decided on the board, even without the engine',async()=>{
  const {game}=review(scholar,'1-0','checkmate')
  const full=await reviewFull(null,game)
  assert.equal(full.total,7)
  const [problem,finish]=full.items
  assert.equal(problem.kind,'allowsMate')
  assert.equal(problem.ply,5)
  assert.equal(problem.played,'Nf6')
  assert.match(problem.text,/Cf6.+Dxf7#/)
  const b=new Chess(game.frames[problem.ply].fen)
  b.move(problem.best)
  assert.ok(b.moves().every(m=>!m.endsWith('#')))
  assert.equal(finish.kind,'mate')
  assert.equal(finish.played,'Qxf7#')
  const highlights=await reviewMoments(null,game)
  assert.equal(highlights.length,3)
  assert.deepEqual(highlights.map(m=>m.kind),['example','allowsMate','mate'])
  const missed=await reviewFull(null,review('e4 e5 Bc4 Nc6 Qh5 Nf6 Qd1').game)
  assert.equal(missed.items[0].kind,'missedMate')
  assert.equal(missed.items[0].best,'Qxf7#')
  assert.match(missed.items[0].text,/Dd1.+mate en una.+Dxf7#/)
  const black=await reviewFull(null,review('f3 e5 g4 Qh4#','0-1','checkmate').game)
  assert.equal(black.items.at(-1).played,'Qh4#')
  assert.match(black.items.at(-1).text,/Dh4#.+mate/)
})

test('A complete review can stop at any point, including during a delayed engine search',async()=>{
  const {game}=review()
  const {engine,calls}=mock(game)
  const controller=signal()
  await assert.rejects(reviewFull(engine,game,controller.signal,n=>{if(n===1)controller.abort()}),{name:'AbortError'})
  assert.equal(calls.length,4)
  assert.ok(calls.every(c=>c.signal===controller.signal))
  const began=Promise.withResolvers(),reply=Promise.withResolvers()
  let activity=0
  const study=studySession({room:game.room,rooms:{},changed(){activity++},engine:{
    search(fen,settings){began.resolve(settings.signal);return reply.promise}
  }})
  const pending=study.dispatch('full')
  const token=await began.promise
  assert.equal(study.state().busy,'full')
  assert.equal(study.state().progress,'0 / 4')
  study.dispatch('stop')
  assert.equal(token.aborted,true)
  const prior=activity
  reply.resolve({bestmove:'e2e4'})
  await pending
  assert.equal(activity,prior)
  assert.equal(study.state().busy,null)
  assert.equal(study.state().report,null)
  study.dispose()
})

test('A broken worker cannot keep restarting, and a fabricated engine preference cannot recommend allowing mate',async()=>{
  let attempts=0
  const failing={async search(){attempts++;throw Error('offline')}}
  const scan=await reviewFull(failing,review(scholar,'1-0','checkmate').game)
  assert.equal(attempts,2)
  assert.equal(scan.total,7)
  assert.deepEqual(scan.items.map(item=>item.kind),['allowsMate','mate'])
  const unsafe=review('e4 e5 Bc4 Nc6 Qh5 g6').game
  const lying={async search(fen,options) {
    const b=new Chess(fen)
    for(const uci of options.moves) b.move(uci)
    const ply=unsafe.frames.findIndex(frame=>frame.fen===b.fen())
    const bestmove=options.searchmove??(ply===5?'g8f6':unsafe.moves[ply])
    return {bestmove,pv:[bestmove],score:{type:'cp',value:bestmove==='g8f6'?900:0},depth:16}
  }}
  const result=await reviewFull(lying,unsafe)
  assert.deepEqual(result.items,[])
  assert.equal(result.uncertain,1)
})

test('Every decision is processed even when only twelve examples fit. Mutating the public frames is harmless',async()=>{
  const {game}=review('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O')
  const original=game.moves.slice()
  const fake={async search(fen,options){
    const b=new Chess(fen)
    for(const uci of options.moves) b.move(uci)
    const ply=(b.moveNumber()-1)*2+Number(b.turn()==='b')
    const suggested=b.moves({verbose:true}).find(m=>m.lan!==original[ply]).lan
    const bestmove=options.searchmove??suggested
    return {bestmove,pv:[bestmove],depth:15,score:{type:'cp',value:bestmove===suggested?200:0}}
  }}
  game.moves.length=0
  game.frames[1].san='Bxf7#'
  const result=await reviewFull(fake,game)
  assert.equal(result.total,16)
  assert.equal(result.reviewed,16)
  assert.equal(result.items.length,12)
  assert.equal(result.truncated,true)
  assert.equal(result.items[0].played,'e4')
})

test('A score beyond a claimable threefold draw cannot condemn a move or reach WebMCP',async()=>{
  const board=review('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 d5')
  const engine={async search(fen,options) {
    const b=new Chess(fen)
    for(const move of options.moves) b.move(move)
    const i=board.game.frames.findIndex(frame=>frame.fen===b.fen())
    const bestmove=options.searchmove??(i===7?'f6g8':board.game.moves[i])
    const pv=i===7 && bestmove==='f6g8'?[bestmove,'d2d4']:[bestmove]
    return {bestmove,pv,depth:14,nodes:options.nodes,score:{type:'cp',value:bestmove==='f6g8'?500:0}}
  }}
  board.change('jump',7)
  const line=await reviewAnalysis(engine,board.position())
  assert.equal(line.result.score,null)
  assert.doesNotMatch(line.analysis,/5,00/)
  const result=await reviewFull(engine,board.game)
  assert.deepEqual(result.items,[])
  assert.equal(result.uncertain,1)
})

test('R-2. Local Stockfish finds the quiet 9...b6 oversight at the exact audit FEN',async t=>{
  // A legal path to the reported FEN. Timings are intentionally excluded
  // from the assertions. Give the local WASM extra headroom on slow CI.
  const {game}=review('e4 Nf6 e5 Nd5 f4 Nb4 a3 d6 a4 dxe5 Nc3 Qd5 Nce2 Qd7 fxe5 Qd8 Nd4 b6')
  assert.equal(game.frames[17].fen,'rnbqkb1r/ppp1pppp/8/4P3/Pn1N4/8/1PPP2PP/R1BQKBNR b KQkq - 2 9')
  const {engine}=wasmEngine(t)
  const fixed={search:(fen,options)=>engine.search(fen,{...options,ms:10_000})}
  const result=await reviewFull(fixed,game)
  const item=result.items.find(row=>row.ply===17)
  assert.equal(result.total,18)
  assert.equal(item?.kind,'mistake')
  assert.equal(item.played,'b6')
  assert.equal(item.best,'Qxd4')
  assert.match(item.text,/negras.+Dxd4.+b6/)
  assert.match(item.text,/caballo de d4.+sin defensa/)
  assert.doesNotMatch(item.text,/mate|forzado/)
})
