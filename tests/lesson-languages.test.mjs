import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// Each Node test file runs in its own process. Choose English before loading
// the same catalogue and controller that the browser uses.
globalThis.localStorage={getItem:key=>key==='academy-language'?'en':null}
const {lessons,spanishLessons}=await import('../dist/lessons.js')
const {englishText}=await import('../dist/lessons-en.js')
const {Chess}=await import('../dist/vendor/chess.js')
const {academy}=await import('../dist/academy.js')
const {decode,fresh}=await import('../dist/profile.js')
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))

const prose=l=>[l.title,l.description,...l.steps.flatMap(s=>[s.prompt,s.hint,s.explanation]),l.summary]
const references=text=>[...new Set(text.match(/[a-h][1-8]|\b\d+\b/g)??[])].sort()
function compare(es,en) {
  assert.equal(en.id,es.id)
  assert.equal(en.fen,es.fen)
  assert.equal(en.steps.length,es.steps.length)
  for(const [i,s] of es.steps.entries()) {
    for(const key of ['answer','alternatives','reply']) assert.deepEqual(en.steps[i][key],s[key],es.id)
  }
  const lines=prose(es)
  for(const [i,line] of prose(en).entries()) {
    assert.equal(typeof line,'string',es.id)
    assert(line.trim() && line!==lines[i],es.id)
    assert.doesNotMatch(line.replace(/\b(Réti|Maróczy)\b/g,''),/[¿¡áéíóúñ]|\b(casilla|rey|torre|caballo|dama|blancas|negras|jaque|peones|puede|jugada)\b/i)
    assert.deepEqual(references(line),references(lines[i]),es.id+' '+line)
  }
}
test('Both catalogues refer to the same squares and numbers and share all accepted moves',()=>{
  assert.equal(lessons.length,300)
  assert.deepEqual(lessons.map(l=>l.id),spanishLessons.map(l=>l.id))
  assert.equal(lessons.flatMap(l=>l.steps.flatMap(s=>[s.answer,...s.alternatives??[]])).length,761)
  assert.deepEqual(new Set(lessons.map(l=>l.section)),new Set(
    ['Start here','Before you practice','First steps','Openings','Tactics','Endgames','Strategy','Mating patterns','Calculation','Defence']))
  assert.deepEqual(new Set(lessons.map(l=>l.level)),new Set(['Basic','Beginner','Intermediate','Starting out','First games','Tactics and endgames','Planning and defence','Calculation and strategy','Tournament play']))
  const original=lessons.filter(l=>!/^(case|plan)-/.test(l.id))
  assert.equal(original.filter(l=>l.section==='Openings').length,6)
  assert.equal(original.filter(l=>l.section==='Endgames').length,9)
  for(const [i,en] of lessons.entries()) {
    const es=spanishLessons[i]
    compare(es,en)
    const source=englishText[es.id]
    assert.deepEqual(Object.keys(source).sort(),['description','steps','summary','title'])
    assert.equal(source.steps.length,es.steps.length)
    for(const step of source.steps) assert.deepEqual(Object.keys(step).sort(),['explanation','hint','prompt'])
  }
  const [origin]=spanishLessons
  for(const change of [
    l=>l.steps[0].prompt=l.steps[0].prompt.replace('e4','e3'),
    l=>l.steps[0].answer='e2e3',
    l=>l.summary=origin.summary
  ]) {
    const changed=structuredClone(lessons[0])
    change(changed)
    assert.throws(()=>compare(origin,changed),assert.AssertionError)
  }
})

test('All English lessons accept clicks and show the matching explanation after each example reply',()=>{
  let view
  const {dispatch,bridge}=academy({lessons,puzzles,render(state){view=state}})
  for(const [i,l] of lessons.entries()) {
    for(const last of [l.steps.at(-1).answer,...l.steps.at(-1).alternatives??[]]) {
      dispatch('lesson',i)
      const board=new Chess(l.fen)
      assert.equal(bridge.read().fen,l.fen)
      for(const s of l.steps) {
        const uci=s===l.steps.at(-1)?last:s.answer
        dispatch('square',uci.slice(0,2))
        dispatch('square',uci.slice(2,4))
        if(uci[4]) dispatch('promote',uci[4])
        board.move(uci)
        if(s.reply) board.move(s.reply)
        assert.equal(bridge.read().fen,board.fen(),l.id)
        assert.equal(view.notice.type,'success',l.id)
        assert.equal(view.notice.text,s.explanation,l.id)
      }
      assert.equal(view.lesson.complete,true,l.id)
      assert.equal(view.stats.lessons,i+1)
    }
  }
})

test('Existing progress survives the new order and a language switch',()=>{
  const existing=['primera-jugada','pastor','doble-jaque','promocion','mate-torre','subpromocion']
  const profile=fresh()
  profile.lessons=existing.slice()
  const restored=decode(profile,lessons,puzzles)
  const ordered=lessons.map(l=>l.id).filter(id=>existing.includes(id))
  assert.equal(ordered.length,existing.length)
  assert.deepEqual(restored.lessons,ordered)
  assert.deepEqual(decode(restored,spanishLessons,puzzles).lessons,ordered)
})
