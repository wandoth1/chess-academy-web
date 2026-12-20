import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {decode,fresh,record,schedule} from '../dist/profile.js'
import {addChallenges,newMatch,snapshot} from '../dist/sessions.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const exchange=lessons.findIndex(l=>l.id==='intercambios')
const multi=puzzles.find(p=>p.moves.length===6 && !p.theme.startsWith('Mate'))
const mate=puzzles.find(p=>p.id==='JnWAb')
function setup({data=fresh(),items=[multi],engine={}}={}) {
  const profile=decode(data,lessons,items)
  let ui,copy
  const saves=[]
  const app=academy({lessons,puzzles:items,profile,engine,render:s=>{ui=s},
    store:{async write(v){saves.push(structuredClone(v))}},
    io:{confirm:()=>true,download:(_,text)=>{copy=JSON.parse(text)}}})
  const act=app.dispatch
  function move(uci) {
    act('square',uci.slice(0,2));act('square',uci.slice(2,4))
    if(uci.length===5) act('promote',uci[4])
  }
  return {act,move,saves,profile,bridge:app.bridge,update:app.updateTime,get ui(){return ui},
    export(){act('export');return copy},async reload(){
      await tick()
      return setup({data:saves.at(-1),items,engine})
    }}
}

test('Tras 1.e4 el motivo se lee sin la cifra. El motor y WebMCP conservan la variante y el signo',async()=>{
  let calls=0
  const u=setup({engine:{async search(){
    calls++
    return {bestmove:'e7e5',pv:['e7e5','g1f3','b8c6'],score:{type:'cp',value:-35},depth:16}
  }}})
  u.move('e2e4')
  assert.equal(calls,0)
  const full=await u.bridge.analyze(u.ui.version)
  assert.equal(calls,1)
  assert.match(u.ui.analysis,/e5.*centro/)
  assert.doesNotMatch(u.ui.analysis,/0,35|Cf3|Cc6|[+-]\d/)
  assert.match(u.ui.analysisDetail,/\+0,35.*blancas/)
  assert.match(u.ui.analysisDetail,/e5 Cf3 Cc6/)
  assert.match(full.analysis,/0,35/)
  u.act('trainerOpen')
  assert.equal(u.ui.trainer.open,true)
  assert.match(u.ui.analysisDetail,/Cf3/)
  u.act('nextLesson')
  assert.equal(u.ui.analysis,null)
  assert.equal(u.ui.analysisDetail,null)
})

test('Un detalle incoherente no deja barra de evaluación, ni marcas de una jugada ilegal',async()=>{
  let bestmove='e2e4'
  const u=setup({engine:{async search(){return {bestmove,pv:['a7a5'],score:{type:'cp',value:987},depth:18}}}})
  u.act('mode','play')
  await u.bridge.analyze(u.ui.version)
  assert.equal(u.ui.play.evaluation,null)
  assert.doesNotMatch(u.ui.analysisDetail||'',/9,87/)
  bestmove='e2e5'
  await u.bridge.analyze(u.ui.version)
  assert.deepEqual(u.ui.board.marks,[])
})

const cycle=['g1f3','g8f6','f3g1','f6g8']
test('Reclamar tablas borra ambos niveles del análisis, la barra y las marcas',async()=>{
  const data=fresh()
  data.match=snapshot(newMatch({color:'w',level:3,moves:[...cycle,...cycle]}))
  const u=setup({data,engine:{async search(){
    return {bestmove:'e2e4',pv:['e2e4'],score:{type:'cp',value:15}}
  }}})
  u.act('mode','play')
  await u.bridge.analyze(u.ui.version)
  assert(u.ui.analysisDetail && u.ui.play.evaluation && u.ui.play.claimable)
  u.act('claim')
  assert(u.ui.play.over)
  assert.equal(u.ui.analysis,null)
  assert.equal(u.ui.analysisDetail,null)
  assert.equal(u.ui.play.evaluation,null)
  assert.deepEqual(u.ui.board.marks,[])
})
test('WebMCP también corta la variante al llegar a la quinta repetición',async()=>{
  const data=fresh()
  data.match=snapshot(newMatch({color:'b',level:3,moves:[...cycle,...cycle,...cycle,...cycle.slice(0,3)]}))
  const u=setup({data,engine:{async search(){
    return {bestmove:'f6g8',pv:['f6g8','e2e4'],score:{type:'cp',value:202}}
  }}})
  u.act('mode','play')
  const line=await u.bridge.analyze(u.ui.version)
  assert.match(u.ui.analysis,/repetición/)
  assert.equal(line.result.score,null)
  assert.deepEqual(line.result.pv,['f6g8'])
})
test('Alternar dos ejercicios en curso conserva el repaso, incluso después de volver a la práctica',async()=>{
  const data=fresh()
  const review=puzzles.find(p=>p.id==='RkeyX')
  const practice=puzzles.find(p=>p.id==='igbMD')
  const u=setup({data,items:[practice,review]})
  const started=u.ui.puzzle.id===review.id?review:practice
  const other=started===practice?review:practice
  u.act('mode','puzzles')
  u.move(started.moves[1])
  const original=u.ui.fen
  record(u.profile,other,false,false,Date.now()-620000)
  u.act('mode','progress')
  u.act('reviewDue')
  u.move(other.moves[1])
  u.act('flip')
  const {fen,board}=u.ui
  u.act('mode','progress')
  u.act('continueStudy')
  assert.equal(u.ui.fen,original)
  const v=await u.reload()
  v.act('mode','progress')
  v.act('reviewDue')
  assert.equal(v.ui.fen,fen)
  assert.equal(v.ui.puzzle.step,1)
  assert.equal(v.ui.board.flipped,board.flipped)
})
test('La sesión de hoy y los dos accesos a repasar conservan el paso y el giro del mismo ejercicio',()=>{
  const data=fresh()
  record(data,multi,false,false,Date.now()-620000)
  const u=setup({data})
  u.act('mode','progress')
  u.act('reviewDue')
  u.move(multi.moves[1])
  u.act('flip')
  const {fen,board}=u.ui
  for(const [cmd,arg] of [['daily','tactics'],['review'],['reviewDue']]) {
    u.act('mode','progress')
    u.act(cmd,arg)
    assert.equal(u.ui.fen,fen)
    assert.equal(u.ui.puzzle.step,1)
    assert.equal(u.ui.board.flipped,board.flipped)
    assert.equal(u.profile.bookmark.step,1)
  }
})

test('Continuar conserva posición, paso, pista y orientación al abrir de nuevo y al importar',async()=>{
  const u=setup()
  u.act('lesson',exchange)
  u.move('c4f7')
  u.act('hint');u.act('hint')
  u.act('flip')
  const before=u.ui
  assert.equal(before.lesson.step,1)
  u.act('mode','progress')
  assert.equal(u.ui.training.resume.title,'Cuenta el intercambio')
  assert.match(u.ui.training.resume.detail,/Paso 2 de 2/)
  const copy=u.export()
  const restored=setup()
  restored.act('mode','progress')
  await restored.act('import',{size:1000,text:async()=>JSON.stringify(copy)})
  restored.act('continueStudy')
  for(const a of [await u.reload(),restored]) {
    assert.equal(a.ui.fen,before.fen)
    assert.equal(a.ui.board.flipped,before.board.flipped)
    assert.equal(a.ui.lesson.hint,before.lesson.hint)
    assert.equal(a.ui.lesson.hints,2)
    assert.deepEqual(a.ui.board.marks,before.board.marks)
    assert.equal(a.ui.stats.lessons,0)
    a.move('d4b5')
    assert.equal(a.ui.stats.lessons,1)
    assert.equal(a.profile.bookmark,undefined)
    assert.equal(a.ui.lesson.complete,true)
  }
})

test('La primera lección pendiente sirve para empezar, incluso con un perfil anterior sin marcador',()=>{
  const data=fresh()
  data.lessons=lessons.slice(0,3).map(l=>l.id)
  const u=setup({data})
  u.act('mode','progress')
  assert.equal(u.ui.training.resume.title,lessons[3].title)
  assert.equal(u.ui.training.resume.started,false)
  u.act('continueStudy')
  assert.equal(u.ui.lesson.index,3)
  data.lessons=lessons.map(l=>l.id)
  const a=setup({data})
  a.act('mode','progress')
  assert.equal(a.ui.training.resume.mode,'puzzles')
  a.act('continueStudy')
  assert.equal(a.ui.mode,'puzzles')
})

test('Retomar el segundo paso de un ejercicio no repite la penalización ni aplaza el repaso',async()=>{
  const u=setup()
  u.act('mode','puzzles')
  u.act('theme',multi.theme)
  u.act('band','1200')
  u.move(multi.moves[1])
  u.act('hint');u.act('hint')
  const {rating,attempts}=u.ui.stats
  const due=u.profile.records[multi.id].due
  assert.equal(attempts,1)
  u.act('mode','progress')
  assert.equal(u.ui.training.nextDue,due)
  assert.equal(u.ui.training.due,0)
  assert.match(u.ui.training.resume.detail,/Paso 2/)
  const a=await u.reload()
  assert.equal(a.ui.mode,'puzzles')
  assert.equal(a.ui.puzzle.step,1)
  assert.equal(a.ui.puzzle.hints,2)
  assert.equal(a.ui.puzzle.assisted,true)
  assert.equal(a.ui.puzzle.free,false)
  assert.equal(a.ui.puzzle.filter,multi.theme)
  assert.equal(a.ui.puzzle.band,'1200')
  assert.deepEqual(a.ui.board.marks,[multi.moves[3].slice(0,2)])
  a.move(multi.moves[3]);a.move(multi.moves[5])
  assert.equal(a.ui.puzzle.complete,true)
  assert.equal(a.ui.stats.attempts,attempts)
  assert.equal(a.ui.stats.rating,rating)
  assert.equal(a.profile.records[multi.id].due,due)
})

test('Un ejercicio sin ayuda reanudado a mitad de variante solo puntúa una vez',async()=>{
  const u=setup()
  u.act('mode','puzzles')
  u.move(multi.moves[1])
  const a=await u.reload()
  assert.equal(a.ui.fen,u.ui.fen)
  assert.deepEqual(a.ui.historyKeys,u.ui.historyKeys)
  assert.match(a.ui.notice.text,/retomado el paso 2 de 3/)
  assert.ok(a.ui.notice.text.includes(a.ui.board.turn==='w'?'Las negras':'Las blancas'))
  assert.equal(a.ui.stats.attempts,0)
  a.move(multi.moves[3]);a.move(multi.moves[5])
  assert.equal(a.ui.stats.attempts,1)
  assert.equal(a.ui.stats.correct,1)
  assert.equal(a.profile.records[multi.id].stage,1)
  assert.equal(a.profile.bookmark,undefined)
})

test('Un repaso vencido interrumpe la lección y devuelve al alumno al paso exacto',async()=>{
  const data=fresh()
  record(data,mate,false,false,Date.now()-620000)
  const u=setup({data,items:[mate]})
  u.act('lesson',exchange)
  u.move('c4f7')
  const before=u.ui.fen
  u.act('mode','progress')
  assert.equal(u.ui.training.due,1)
  assert.equal(u.ui.training.nextDue,0)
  u.act('reviewDue')
  assert.equal(u.ui.puzzle.review,true)
  const a=await u.reload()
  a.act('mode','progress')
  assert.equal(a.ui.training.resume.title,'Cuenta el intercambio')
  a.act('reviewDue')
  a.move(mate.moves[1])
  assert(a.ui.puzzle.complete)
  a.act('mode','progress')
  assert.equal(a.ui.training.due,0)
  assert.equal(a.ui.training.nextDue,a.profile.records[mate.id].due)
  a.act('continueStudy')
  assert.equal(a.ui.fen,before)
  assert.equal(a.ui.lesson.step,1)
})

test('El calendario compara retos de partida y ejercicios. Primero abre el que lleva más tiempo pendiente',async()=>{
  const data=fresh()
  const now=Date.now()
  record(data,mate,false,false,now-601000)
  const {fen}=lessons.find(l=>l.id==='pastor')
  addChallenges(data,[{fen,ply:7,played:'h2h3',answer:'h5f7',line:['h5f7']}])
  schedule(data.challenges[0],false,now-610000)
  const u=setup({data,items:[mate]})
  u.act('mode','progress')
  assert.equal(u.ui.training.due,2)
  await u.act('reviewDue')
  assert.equal(u.ui.puzzle.personal,true)
  u.move('h5f7')
  assert(u.ui.puzzle.complete)
  u.act('mode','progress')
  assert.equal(u.ui.training.due,1)
  assert.equal(u.ui.training.nextDue,u.profile.challenges[0].due)
  u.act('reviewDue')
  assert.equal(u.ui.puzzle.id,mate.id)
})

test('Un error asistido que vence mientras la página está abierta ofrece una revisión nueva',async t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const u=setup({items:[mate]})
  u.act('mode','puzzles')
  u.act('hint')
  u.act('mode','progress')
  assert.equal(u.ui.training.due,0)
  assert.equal(u.ui.training.nextDue,now+600000)
  now+=600000
  u.update()
  assert.equal(u.ui.training.due,1)
  assert.equal(u.ui.training.nextDue,0)
  assert.equal(u.ui.training.resume.mode,'learn')
  u.act('reviewDue')
  assert(!u.ui.puzzle.assisted && !u.ui.puzzle.free)
  u.move(mate.moves[1])
  assert.equal(u.ui.stats.attempts,2)
  assert.equal(u.ui.stats.correct,1)
})
