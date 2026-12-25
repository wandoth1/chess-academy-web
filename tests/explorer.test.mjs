import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Chess} from '../dist/vendor/chess.js'
import {standard,key} from '../dist/game.js'
import {newMatch} from '../dist/sessions.js'
import {lessons} from '../dist/lessons.js'
import {fresh,decode,record} from '../dist/profile.js'
import {academy} from '../dist/academy.js'
import {explorePosition,masterGames,indexTraining,searchOpenings,trainingMatches,recommendTraining} from '../dist/explorer.js'
import {games,training} from '../dist/explorer-index.js'
import {relatedStudy} from '../dist/study-view.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
indexTraining(lessons,puzzles)
const moves='e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'.split(' ')
const game=color=>newMatch({level:1,color,moves:moves.slice()})
const push=(b,m)=>b.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]})
const renderers={icon:()=>'',esc:s=>s}

test('Búsqueda bilingüe por ECO, nombres y variantes. El índice distingue turno y derechos',()=>{
  const results=searchOpenings('espanola C60')
  assert.equal(results.length,1)
  assert.equal(results[0].eco,'C60')
  assert.equal(searchOpenings('Ruy López')[0].eco,'C60')
  const board=new Chess()
  for(const uci of results[0].moves) push(board,uci)
  assert.equal(explorePosition(board.fen()).name,results[0].name)
  assert.equal(explorePosition(board.fen().replace(/\d+ \d+$/,'42 60')).name,results[0].name)
  assert.equal(explorePosition(board.fen().replace('KQkq','-')).name,'')
  assert.equal(explorePosition(board.fen().replace(' b ',' w ')).name,'')
  assert.equal(explorePosition(board.fen().replace(' - ',' c3 ')).name,'')
  results[0].moves.length=0
  assert.equal(searchOpenings('C60')[0].moves.length,5)
})

test('El recuento incluye solo la primera continuación de cada partida, también en las transposiciones',()=>{
  const expected=new Map()
  for(const game of masterGames){
    const board=new Chess()
    for(const move of game.moves) {
      const k=key(board)
      if(!expected.has(k)) expected.set(k,new Map())
      const rows=expected.get(k)
      if(!rows.has(game.id)) rows.set(game.id,[move,game.result])
      push(board,move)
    }
  }
  assert.equal(Object.keys(games).length,expected.size)
  assert.equal(explorePosition(standard).total,14)
  for(const [k,byGame] of expected) {
    const sample=explorePosition(k+' 0 1')
    assert.equal(sample.total,byGame.size)
    assert.equal(sample.total,sample.moves.reduce((n,m)=>n+m.count,0))
    assert.equal(new Set(sample.games.map(g=>g.gameId)).size,byGame.size)
    for(const row of sample.moves) {
      const results=[...byGame.values()].filter(([m])=>m===row.uci).map(([,r])=>r)
      assert.deepEqual([row.white,row.draws,row.black],['1-0','1/2-1/2','0-1'].map(r=>results.filter(s=>s===r).length))
    }
  }
})

test('El catálogo enlaza todos los turnos del alumno, incluidos los ejercicios tras la jugada preparatoria',()=>{
  const counts={lessons:0,puzzles:0}
  for(const k of Object.keys(training)) {
    const refs=trainingMatches(k+' 0 1')
    counts.lessons+=refs.lessons.length
    counts.puzzles+=refs.puzzles.length
  }
  assert.equal(counts.lessons,lessons.reduce((n,l)=>n+l.steps.length,0))
  assert.equal(counts.puzzles,puzzles.reduce((n,p)=>n+p.moves.length/2,0))
  const p=puzzles[0], b=new Chess(p.fen)
  assert.ok(!trainingMatches(b.fen()).puzzles.some(x=>x.id===p.id))
  push(b,p.moves[0])
  assert.equal(trainingMatches(b.fen()).puzzles.find(x=>x.id===p.id).step,1)
})

test('El mate del pastor ofrece atacar con blancas o defender f7 con negras. Al navegar solo se sugiere la posición visible',()=>{
  const white=game('w'),black=game('b')
  assert.equal(recommendTraining(white).lesson.id,'pastor')
  assert.equal(recommendTraining(black).lesson.id,'defensa-pastor')
  assert.equal(recommendTraining(black,{moves:moves.slice(0,6)}).lesson.id,'pastor')
  assert.equal(recommendTraining(white,{moves:moves.slice(0,3)}),undefined)
  white.findings=[{ply:3,played:moves[2],fen:white.frames[2].fen}]
  assert.equal(recommendTraining(white).lesson.id,'italiana')
  assert.equal(recommendTraining(white).lesson.step,2)
  white.findings[0].played='d2d4'
  assert.equal(recommendTraining(white).lesson.id,'pastor')
})

test('El ejercicio de otro tablero se presenta como coincidencia temática y da prioridad a los pendientes',()=>{
  const match=game('w')
  // Isolate the fallback when the review confirms a missed mate outside the index.
  match.findings=[{kind:'mateInOne',ply:5,played:moves[4],fen:match.frames[4].fen}]
  const related=recommendTraining(match,null,{[puzzles[0].id]:{}})
  assert.equal(related.thematic,true)
  assert.notEqual(related.puzzle.id,puzzles[0].id)
  const html=relatedStudy({mode:'play',play:{related,history:moves}},renderers)
  assert.match(html,/mismo tema/)
  assert.match(html,/Práctica libre/)
  assert.doesNotMatch(html,/esta decisión/)
})

test('Al salir de la biblioteca se conserva la partida. Los enlaces a ejercicios son práctica libre y no puntúan',async t=>{
  const profile=fresh()
  profile.match={level:1,color:'b',moves:moves.slice()}
  profile.track='assess'
  let view,dialog
  const io={loadExplorer:async()=>options=>{dialog=options;return {close:options.onClose}}}
  const app=academy({lessons,puzzles,profile,render:s=>{view=s},io,initialMode:'play'})
  t.after(()=>app.dispose())
  await app.dispatch('explore','games')
  assert.equal(dialog.tab,'games')
  const before=app.bridge.read().fen
  app.dispatch('mode','progress')
  assert.equal(view.mode,'play')
  dialog.onClose()
  assert.equal(view.play.related.lesson.id,'defensa-pastor')
  dialog.onLesson('defensa-pastor')
  assert.equal(view.lesson.items[view.lesson.index].id,'defensa-pastor')
  assert.equal(view.mode,'learn')
  app.dispatch('mode','play')
  assert.equal(app.bridge.read().fen,before)
  await app.dispatch('explore')
  dialog.onClose()
  dialog.onPuzzle(puzzles[0].id)
  assert.equal(view.puzzle.free,true)
  assert.equal(view.puzzle.assessment,false)
  assert.equal(view.puzzle.rated,false)
  for(let i=0;i<3;i++) app.dispatch('hint')
  const answer=puzzles[0].moves[1]
  app.dispatch('square',answer.slice(0,2))
  app.dispatch('square',answer.slice(2,4))
  assert.equal(view.puzzle.complete,true)
  assert.equal(profile.rating,800)
  assert.deepEqual(profile.records,{})
  const restored=decode(structuredClone(profile),lessons,puzzles)
  assert.deepEqual(restored.exploring,[puzzles[0].id])
  record(restored,puzzles[0],true,true,Date.now(),'solved',true)
  assert.equal(restored.rating,800)
  assert.equal(!!restored.records[puzzles[0].id].rated,false)
  assert.deepEqual(profile.match.moves,moves)
})

test('Si falta el módulo opcional se recupera la partida, sin marcar ayuda ni dejar WebMCP bloqueado',async t=>{
  const profile=fresh()
  profile.match={level:1,color:'w',moves:moves.slice(0,2),helped:false}
  let view
  const io={loadExplorer:async()=>{throw Error('offline')},confirm:()=>true}
  const app=academy({lessons,puzzles,profile,render:s=>{view=s},io,initialMode:'play'})
  t.after(()=>app.dispose())
  await app.dispatch('explore')
  assert.equal(profile.match.helped,false)
  assert.equal(app.bridge.explorerState(),null)
  assert.equal(app.bridge.read().canMove,true)
  assert.match(view.notice.text,/biblioteca/)
})
