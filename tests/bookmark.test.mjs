import test from 'node:test'
import assert from 'node:assert/strict'
import {makeBookmark,checkBookmark} from '../dist/bookmark.js'
import {createBoard,move,standard,traceLine} from '../dist/game.js'
import {fresh,decode,record,gaps} from '../dist/profile.js'
import {addChallenges} from '../dist/sessions.js'
import {lessons} from '../dist/lessons.js'

const now=Date.UTC(2026,5,12)
const profile=()=>({...fresh(),savedAt:now})
const item={id:'apertura',theme:'Apertura',rating:800,fen:standard,
  moves:['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6']}
const exercise=(extra={})=>({...createBoard(item.fen),item,review:false,free:false,assisted:false,...extra})
const options={filter:item.theme,band:'1200',count:12}
const puzzle=(extra={})=>makeBookmark(exercise(extra),'puzzles',options)
const check=(value,cards=[])=>checkBookmark(value,lessons,[item],cards)
const load=(raw,time=now)=>decode(JSON.parse(JSON.stringify(raw)),lessons,[item],time)
const first={fen:traceLine({fen:standard},['e2e4']).b.fen(),played:'d7d5',answer:'e7e5'}
const challenge={fen:standard,played:'a2a3',answer:'e2e4',line:['e2e4','e7e5'],ply:1}

test('Cada paso pendiente de una lección se reconstruye sin guardar una copia del tablero',()=>{
  for(const item of lessons) {
    const state={...createBoard(item.fen),item}
    for(let i=0;i<item.steps.length;i++) {
      state.step=i
      state.hints=i%4
      state.flipped=true
      const expected={mode:'learn',id:item.id,personal:false,step:i,hints:state.hints,flipped:true}
      const mark=makeBookmark(state,'learn')
      assert.deepEqual(mark,expected)
      assert.deepEqual(check({...mark,fen:'inventada',marks:['h8'],hint:'texto',moves:['b1c3']}),expected)
      const step=item.steps[i]
      move(state,step.answer)
      if(step.reply) move(state,step.reply)
    }
    state.complete=true
    assert.equal(makeBookmark(state,'learn'),null)
  }
  for(const mode of ['progress','play','otro']) assert.equal(makeBookmark(exercise(),mode),null)
  assert.equal(puzzle({complete:true}),null)
  assert.equal(makeBookmark(null,'puzzles'),null)
})

test('Conserva el primer intento legal de otro paso y descarta los datos ajenos a la variante',()=>{
  const mark=puzzle({step:2,flipped:true,hints:2,assisted:true,alternative:{...first,note:'texto'}})
  assert.deepEqual(mark,{mode:'puzzles',id:item.id,personal:false,step:2,hints:2,flipped:true,
    assisted:true,review:false,free:false,...options,alternative:first})
  const imported={...mark,fen:'inventada',moves:['a1a1'],hint:'texto',marks:['c2'],
    alternative:{...first,explanation:'texto',personal:true}}
  assert.deepEqual(check(imported),mark)
  // Retry resets the step, not the first failed attempt.
  const second={fen:traceLine({fen:standard},item.moves.slice(0,3)).b.fen(),played:'g8f6',answer:'b8c6'}
  assert.deepEqual(check(puzzle({alternative:second})).alternative,second)
  for(const patch of [{fen:standard},{played:'e7e5'},{played:'e7e4'},{played:'d7d5q'},
      {answer:'g8f6'},{answer:'e2e4'},{played:42}]) {
    assert.equal(check({...mark,alternative:{...first,...patch}}),null)
  }
})

test('Rechaza identificadores, pasos, pistas y filtros obsoletos o imposibles',()=>{
  const mark=puzzle()
  for(const extra of [{mode:'play'},{id:'retirado'},{id:standard},{personal:1},{step:0.1},
    {step:-1},{step:3},{step:1e10},{hints:-1},{hints:4},{hints:'1'},{hints:1,assisted:false},
    {flipped:'true'},{review:0},{free:1},{assisted:'no'},{count:1e11},{count:-1},
    {filter:'Desconocido'},{band:'invalida'},{version:0},{complete:true}]) {
    assert.equal(check({...mark,...extra}),null,JSON.stringify(extra))
  }
  const lesson=makeBookmark({...createBoard(),item:lessons[0]},'learn')
  assert.equal(check({...lesson,step:1}),null)
  assert.equal(check({...lesson,personal:true}),null)
  assert.equal(checkBookmark(lesson,[],[],[]),null)
  for(const moves of [['e2e4','e7e4'],['e2e4','e7e5','g1f3'],['e2e5','e7e5']]) {
    assert.equal(checkBookmark(mark,[],[{...item,moves}],[]),null)
  }
})

test('Una marca dañada o de un perfil antiguo no invalida progreso, preferencias ni la otra marca',()=>{
  const raw=profile()
  raw.rating=1250
  raw.preferences={finish:'classic',quality:'auto',audio:false,view:'2d'}
  raw.lessons=[lessons[0].id]
  raw.match={color:'b',level:2,moves:['d2d4'],helped:false,claimed:false}
  const original=load(raw)
  const pausedStudy=makeBookmark({...createBoard(),item:lessons[2],step:1},'learn')
  for(const bookmark of [null,[],'no',{},{...puzzle(),id:'retirado'},puzzle({step:2,alternative:{...first,played:'x'}})]) {
    assert.deepEqual(load({...raw,bookmark,pausedStudy}),{...original,bookmark:pausedStudy})
  }
  const bookmark=puzzle({step:1})
  assert.deepEqual(load({...raw,bookmark,pausedStudy}),{...original,bookmark,pausedStudy})
  assert.deepEqual(load({...raw,bookmark,pausedStudy:puzzle({step:0})}),{...original,bookmark})
  const legacy=load({...raw,version:1,bookmark,pausedStudy})
  assert.equal(legacy.bookmark,undefined)
  assert.equal(legacy.pausedStudy,undefined)
  assert.equal(legacy.rating,1250)
  assert.equal(legacy.version,2)
})

test('Una marca no concede otro intento puntuable ni vuelve a cobrar una pista',()=>{
  const raw=profile()
  record(raw,item,false,false,now,'hint')
  raw.bookmark=puzzle({hints:2,assisted:true,step:1})
  const restored=load(raw)
  assert.deepEqual(restored.bookmark,raw.bookmark)
  assert.deepEqual(restored.records,raw.records)
  assert.equal(restored.rating,raw.rating)
  const unrecorded=load({...profile(),bookmark:raw.bookmark})
  assert.equal(unrecorded.bookmark.free,true)
  assert.deepEqual(unrecorded.records,{})
  raw.bookmark=puzzle({review:true,step:1})
  assert.equal(load(raw).bookmark.free,true)
  const earlier=load(raw,now-3600000)
  assert.equal(earlier.bookmark.free,true)
  assert.equal(earlier.records[item.id].due,now-3600000+gaps[0])
  assert.equal(load(raw,now+gaps[0]).bookmark.free,false)
  raw.bookmark.free=true
  assert.equal(load(raw,now+gaps[0]).bookmark.free,true)
})

test('Un intento sin evaluar conserva su tratamiento neutral al reanudar',()=>{
  const raw={...profile(),bookmark:puzzle({alternative:first})}
  assert.equal(load(raw).bookmark.free,true)
  raw.exploring=[item.id]
  const restored=load(raw)
  assert.equal(restored.bookmark.free,false)
  assert.deepEqual(restored.bookmark.alternative,first)
  record(restored,item,true,true,now)
  assert.equal(restored.records[item.id].retried,1)
  assert.equal(restored.records[item.id].correct,0)
  assert.equal(restored.rating,raw.rating)
})

test('Cambiar la respuesta de un reto no invalida el punto de reanudación ni recupera la variante antigua',()=>{
  const raw=profile()
  addChallenges(raw,[challenge])
  const card=raw.challenges[0]
  const alternative={fen:card.fen,played:card.played,answer:card.answer}
  const mark=puzzle({card,flipped:true,hints:2,alternative})
  assert.equal(mark.alternative,undefined)
  card.due=now+gaps[0]
  raw.bookmark={...mark,alternative}
  card.answer='d2d4'
  card.line=[card.answer]
  assert.deepEqual(load(raw).bookmark,mark)
})

test('El reto exige una tarjeta válida y vigente. Su identificador no sirve para cargar una FEN arbitraria',()=>{
  const raw=profile()
  addChallenges(raw,[challenge])
  const card=raw.challenges[0]
  const mark=puzzle({card})
  assert.equal(mark.id,card.fen)
  assert.equal(mark.personal,true)
  assert.equal(check(mark),null)
  assert.equal(check({...mark,step:1},[card]),null)
  assert.equal(check(mark,[{...card,played:card.answer}]),null)
  assert.deepEqual(check(mark,[card]),mark)
  raw.bookmark=mark
  assert.deepEqual(load(raw).bookmark,mark)
  card.due=now+gaps[0]
  assert.equal(load(raw).bookmark.free,true)
  assert.equal(load(raw,card.due).bookmark.free,false)
  card.stage=4
  card.solved=true
  card.due=0
  assert.equal(load(raw).bookmark.free,true)
  const removed=load({...raw,challenges:[]})
  assert.equal(removed.bookmark,undefined)
  assert.equal(removed.rating,raw.rating)
})
