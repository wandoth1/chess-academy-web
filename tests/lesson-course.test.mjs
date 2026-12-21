import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {academy} from '../dist/academy.js'
import {Chess} from '../dist/vendor/chess.js'
import {courseIndex} from '../dist/course-view.js'
import {stages,courseStep} from '../dist/course-levels.js'
import {originalLessons,lessons} from '../dist/lessons.js'
import {inEnglish} from '../dist/lessons-en.js'
import {practiceFor} from '../dist/practice.js'
import {fresh,decode} from '../dist/profile.js'
import {nextLesson} from '../dist/study-session.js'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const puzzles=JSON.parse(read('dist/puzzles.json'))
const lesson=id=>lessons.find(l=>l.id==='case-'+id)
const uci=l=>l.steps.flatMap(s=>s.reply?[s.answer,s.reply]:[s.answer])

test('Six open stages of 50, real menu indices and old IDs survive the expansion',()=>{
  const profile=decode({...fresh(),lessons:originalLessons.map(l=>l.id)},lessons,puzzles)
  assert.equal(profile.lessons.length,47)
  assert.equal(nextLesson(profile,lessons),29)
  let view
  const {dispatch,bridge}=academy({lessons,puzzles,profile,render:s=>view=s})
  const menu=courseIndex(view.lesson)
  assert.deepEqual(menu.levels.map(l=>l.done),[47,29,11,7,0,0,0])
  for(const s of stages) {
    menu.update('level',s.id)
    assert.equal(menu.results().count,50)
    for(let i=0;i<5;i++){
      menu.update('page',i)
      for(const row of menu.results().rows){
        assert.equal(courseStep(row.item.id),s.id)
        dispatch('lesson',row.index)
        const state=bridge.read()
        assert.equal(state.fen,lessons[row.index].fen)
        assert.equal(row.item.title,lessons[row.index].title)
        assert.equal(view.lesson.stage,s.id)
        assert.equal(state.color,lessons[row.index].fen.split(' ')[1])
      }
    }
  }
  assert.equal(view.stats.lessons,47)
  assert.equal(nextLesson({...profile,lessons:lessons.map(l=>l.id)},lessons),-1)
})

test('All 181 game diagrams start after the source move, separate from the rated exercises',()=>{
  const seen=new Set(puzzles.map(p=>new Chess(p.fen).move(p.moves[0]).after.split(' ')[0]))
  const ids=new Set(puzzles.map(p=>p.id))
  const rows=read('curriculum/positions.csv').trim().split(/\r?\n/).slice(1)
  assert.equal(rows.length,181)
  for(const row of rows){
    const [id,level,,fen,line,,url]=row.split(',')
    const l=lesson(id),[first,...sequence]=line.split(' ')
    const b=new Chess(fen)
    b.move(first)
    assert.equal(l.stage,+level,id)
    assert.equal(l.fen,b.fen(),id)
    assert.deepEqual(uci(l),sequence,id)
    assert.match(url,/^https:\/\/lichess\.org\/game\/[A-Za-z0-9]{8}(?:\/black)?#\d+$/)
    assert(!ids.has(id)&&!seen.has(l.fen.split(' ')[0]),id)
    seen.add(l.fen.split(' ')[0])
    ids.add(id)
    for(const s of l.steps) {
      const mates=b.moves({verbose:true}).filter(m=>m.san.endsWith('#'))
      if(mates.length) assert.deepEqual(mates.map(m=>m.lan),[s.answer],id)
      b.move(s.answer)
      if(s.reply)b.move(s.reply)
    }
  }
  const sets=lessons.map(l=>practiceFor(l.id,puzzles).items.map(p=>p.id))
  assert(new Set(sets.flat()).size>500)
})

test('A new attack, defence or block is described from its actual square in both languages',()=>{
  const counts=[0,0]
  for(const item of lessons.filter(l=>l.id.startsWith('case-'))) {
    const b=new Chess(item.fen)
    const en=inEnglish(item)
    for(const [i,step] of item.steps.entries()) {
      const m=b.move(step.answer)
      const patterns=[
        /^[^ ]+\. (?:El|La) \S+ de ([a-h][1-8]) (ataca|protege|corta)\b.*?([a-h][1-8])/,
        /^[^ ]+\. The \w+ on ([a-h][1-8]) (attacks|defends|guards|blocks)\b.*?([a-h][1-8])/
      ]
      for(const [j,s] of [step,en.steps[i]].entries()) {
        const match=s.explanation.match(patterns[j])
        if(!match) continue
        const [,source,action,target]=match
        if(m.san.endsWith('#')) {
          // In mate notes it is the supporting piece, not the checker, that guards the destination.
          assert.equal(target,m.to)
          assert(b.attackers(target,m.color).includes(source),s.explanation)
          continue
        }
        counts[j]++
        assert.equal(source,m.to,item.id+' '+s.explanation)
        if(['corta','blocks'].includes(action)) {
          const victim=s.explanation.match(/(?:sobre|on) ([a-h][1-8])\./)[1]
          assert(new Chess(m.before).attackers(victim,b.turn()).includes(target))
          assert(!b.attackers(victim,b.turn()).includes(target))
        } else {
          assert(b.attackers(target,m.color).includes(source),s.explanation)
          assert.equal(b.get(target).color===m.color,['protege','defends'].includes(action))
        }
      }
      if(step.reply)b.move(step.reply)
    }
  }
  assert.deepEqual(counts,[24,24])
})

test('Geometric statements stay true at the move they describe',()=>{
  const at=(id,n)=>{
    const l=lesson(id),b=new Chess(l.fen)
    for(const move of uci(l).slice(0,n)) b.move(move)
    return b
  }
  assert(!at('06QjG',0).attackers('h7','w').includes('f5'))
  assert(at('06QjG',1).attackers('h7','w').includes('f5'))
  assert.equal(at('0u8qV',2).get('h6').type,'p')
  assert.deepEqual(at('1Sb5n',3).moves().sort(),['Qf8','Rg8'])
  assert(at('1Pvqj',7).attackers('f4','w').includes('g3'))
  assert(at('1Uroi',5).moves().includes('Rxg1'))
  const knight=at('0iUQl',3)
  for(const sq of ['g7','f6'])assert(knight.attackers(sq,'w').includes('e8'))
  const last=at('0Xyxz',4)
  for(const item of [lesson('0Xyxz'),inEnglish(lesson('0Xyxz'))]) {
    assert.match(item.steps[2].prompt,/\bf1\b/)
    assert.match(item.steps[2].hint,/\bf1\b/)
  }
  assert.deepEqual(last.moves({verbose:true}).filter(m=>m.promotion&&m.to==='f1'&&m.san.endsWith('+')).map(m=>m.lan),['g2f1n'])
  assert(last.moves().includes('g1=Q+'))
  const end=at('0FElV',7)
  assert(end.attackers('d4','b').includes('e5'))
  end.move('Kf6')
  assert(!end.isAttacked('d4','b'))
  assert.equal(end.move('Kxd4').captured,'p')
})

test('Lesson 300 can resume in English with hints and complete once without changing puzzle rating',()=>{
  const profile=fresh()
  let view
  const start=(catalogue,data)=>academy({lessons:catalogue,puzzles,profile:data,render:s=>view=s}).dispatch
  const play=(act,s)=>{act('square',s.answer.slice(0,2));act('square',s.answer.slice(2,4))}
  const first=start(lessons,profile), last=lessons.at(-1)
  first('lesson',299)
  for(const s of last.steps.slice(0,2))play(first,s)
  first('hint')
  const before=view.fen
  const catalogue=lessons.map(inEnglish), restored=decode(profile,catalogue,puzzles)
  const resume=start(catalogue,restored)
  resume('continueStudy')
  assert.equal(view.fen,before)
  assert.equal(view.lesson.index,299)
  assert.equal(view.lesson.hint,catalogue[299].steps[2].hint)
  for(const s of last.steps.slice(2))play(resume,s)
  assert(view.lesson.complete)
  assert.equal(view.lesson.summary,catalogue[299].summary)
  assert.deepEqual(restored.lessons,[last.id])
  assert.equal(restored.rating,profile.rating)
  resume('lesson',299)
  for(const s of last.steps)play(resume,s)
  assert(view.lesson.complete)
  assert.deepEqual(restored.lessons,[last.id])
})
