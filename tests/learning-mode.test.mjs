import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fresh,decode,record,gaps,summary} from '../dist/profile.js'
import {lessons} from '../dist/lessons.js'
import {academy} from '../dist/academy.js'
import {addChallenges} from '../dist/sessions.js'
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const mate=puzzles.find(p=>p.id==='JnWAb')
function run(profile=fresh(),items=[mate]) {
  let s,question
  const {dispatch,bridge}=academy({puzzles:items,lessons,profile,render:state=>s=state,
    io:{confirm:text=>{question=text;return true}}})
  if(s.mode!=='puzzles') dispatch('mode','puzzles')
  return {profile,dispatch,bridge,get state(){return s},get question(){return question},
    click:m=>{dispatch('square',m.slice(0,2));dispatch('square',m.slice(2,4));if(m[4]) dispatch('promote',m[4])}}
}
test('Aprender de entrada, pedir pista, resolver mañana y dominar sin perder puntos',()=>{
  const a=run()
  assert.equal(a.state.puzzle.track,'learn')
  assert.equal(a.state.puzzle.rated,false)
  a.bridge.hint(a.bridge.read().version)
  assert.doesNotMatch(a.question,/bajar/)
  a.click(mate.moves[1])
  const p=decode(a.profile,lessons,[mate])
  const first=p.records[mate.id]
  assert.equal(first.lastPractice,first.lastMiss)
  assert.equal(first.due,first.lastPractice+gaps[0])
  assert.equal(p.rating,800)
  assert.equal(summary(p,[mate]).themes[0].mastered,0)
  record(p,mate,true,true,first.due+1)
  assert.equal(summary(p,[mate]).themes[0].mastered,1)
  assert.equal(p.rating,800)
  const copy=decode(p,lessons,[mate])
  assert.equal(summary(copy,[mate]).themes[0].mastered,1)
  record(copy,mate,false,false,copy.records[mate.id].due+1)
  assert.equal(summary(copy,[mate]).themes[0].mastered,0)
})
test('Evaluación ciega, reanudación, aviso de ayuda y un único cambio de nivel',()=>{
  const a=run()
  a.dispatch('track','assess')
  assert(a.state.puzzle.rated)
  assert(!a.bridge.read().goal.includes('Mate'))
  assert(!a.state.training)
  a.dispatch('mode','progress')
  assert.equal(a.state.training.resume.title,'Evaluación')
  const b=run(decode(a.profile,lessons,[mate]))
  assert(b.state.puzzle.rated)
  b.bridge.hint(b.bridge.read().version)
  assert.match(b.question,/bajar/)
  assert.equal(b.state.stats.rated,1)
  assert.equal(b.state.puzzle.rated,false)
  const rating=b.profile.rating
  assert(rating<800)
  b.click(mate.moves[1])
  record(b.profile,mate,true,true,b.profile.records[mate.id].due+1)
  assert.equal(b.profile.rating,rating)
})
test('Un filtro, banda elegida o sesión dirigida no infla la evaluación aunque se recargue',()=>{
  for(const [action,value] of [['theme',mate.theme],['band','700'],['daily','tactics']]) {
    const a=run()
    a.dispatch('track','assess')
    a.dispatch(action,value)
    assert.equal(a.state.puzzle.rated,false)
    const b=run(decode(a.profile,lessons,[mate]))
    assert.equal(b.state.puzzle.rated,false)
    b.click(mate.moves[1])
    assert.equal(b.state.stats.rating,800)
    assert.equal(b.state.stats.correct,1)
    assert.equal(b.state.stats.rated,0)
  }
})
test('Un cálculo inconcluso deja neutral la evaluación incluso si se pide ayuda al volver',()=>{
  const item=puzzles.find(p=>p.id==='fHi8K')
  const a=run({...fresh(),track:'assess'},[item])
  a.click('a7a6')
  assert.deepEqual(a.profile.exploring,[item.id])
  const b=run(decode(a.profile,lessons,[item]),[item])
  assert(!b.state.puzzle.rated)
  b.bridge.hint(b.bridge.read().version)
  assert.match(b.question,/sin perder puntos/)
  assert.equal(b.profile.rating,800)
  assert.equal(b.state.stats.rated,0)
  assert.equal(b.state.stats.attempts,1)
})
test('Pueden retomarse la lección y el ejercicio tras intercalar un reto personal',async()=>{
  const p=fresh(),multi=puzzles.find(item=>item.moves.length===6)
  const {fen}=lessons.find(l=>l.id==='pastor')
  addChallenges(p,[{fen,ply:7,played:'h2h3',answer:'h5f7',line:['h5f7']}])
  const a=run(p,[multi])
  a.dispatch('lesson',lessons.findIndex(l=>l.id==='intercambios'))
  a.click('c4f7')
  a.dispatch('mode','puzzles')
  a.click(multi.moves[1])
  const fenMid=a.state.fen
  await a.dispatch('challenge',0)
  const restored=decode(a.profile,lessons,[multi])
  assert.equal(restored.earlierStudy.id,'intercambios')
  const b=run(restored,[multi])
  await b.dispatch('challenge',0)
  b.click('h5f7')
  b.dispatch('continueStudy')
  assert.equal(b.state.fen,fenMid)
  b.click(multi.moves[3]);b.click(multi.moves[5])
  b.dispatch('continueStudy')
  assert.equal(b.state.mode,'learn')
  assert.equal(b.state.lesson.step,1)
})
