import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {lessons} from '../dist/lessons.js'
import {academy} from '../dist/academy.js'
import {fresh,decode,record,pending,gaps} from '../dist/profile.js'
import {adjudicate,createBoard,move,standard} from '../dist/game.js'
import {Chess} from '../dist/vendor/chess.js'
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
function setup(options={}) {
  const calls=[]
  let view
  const app=academy({lessons,puzzles,engine:{search(fen,opts) {
    return new Promise(resolve=>calls.push({opts,resolve}))
  }},render(s){view=s},...options})
  const act=app.dispatch
  const play=uci=>{
    act('square',uci.slice(0,2));act('square',uci.slice(2,4))
    if (uci[4]) {assert(view.board.promotion);act('promote',uci[4])}
  }
  return {act,play,calls,bridge:app.bridge,get view(){return view}}
}
test('Todas las lecciones por clics, incluidas capturas al paso, enroques y promociones',()=>{
  const ui=setup()
  for (const [i,l] of lessons.entries()) {
    ui.act('lesson',i)
    for (const s of l.steps) {
      ui.play(s.answer)
      assert.equal(ui.view.notice.type,'success',l.title)
    }
    assert.equal(ui.view.lesson.complete,true,l.title)
    assert.equal(ui.view.stats.lessons,i+1)
    if (l.steps.at(-1).alternatives?.length) {
      ui.act('retry')
      for (const s of l.steps.slice(0,-1)) ui.play(s.answer)
      ui.play(l.steps.at(-1).alternatives[0])
      assert(ui.view.lesson.complete)
    }
  }
})
test('Lecciones · distingue regla y objetivo al arrastrar, con reintento sin pistas ni avance',()=>{
  const ui=setup()
  function drag(from,to,version=ui.view.version) {ui.act('drag',{from,to,version})}
  ui.act('lesson',lessons.findIndex(l=>l.id==='caballo'))
  const {fen,version}=ui.view
  for(const [to,legal,why] of [
    ['b3',false,/no es legal.*caballo salta en L/],
    ['d2',false,/no es legal.*pieza en d2/],
    ['a3',true,/es legal.*Desde a3 el caballo no ataca a la dama de d5/]
  ]) {
    drag('b1',to)
    assert.match(ui.view.notice.text,why)
    assert.deepEqual(ui.view.board.attempt,{from:'b1',to,legal})
    assert.equal(ui.view.fen,fen)
    assert.equal(ui.view.lesson.hints,0)
    assert.equal(ui.view.stats.lessons,0)
    assert.equal(ui.view.lesson.step,0)
    assert.equal(ui.view.board.selected,null)
    assert.doesNotMatch(ui.view.notice.text,/c3/)
  }
  drag('b1','c3',version)
  assert.equal(ui.view.fen,fen)
  ui.play('b1b3')
  assert.match(ui.view.notice.text,/no es legal.*caballo salta en L/)
  ui.act('square','b1')
  assert.equal(ui.view.board.attempt,undefined)
  drag('b1','c3')
  assert.equal(ui.view.notice.type,'success')
  assert(ui.view.lesson.complete)
  assert.equal(ui.view.stats.lessons,1)
  assert.equal(ui.view.board.attempt,undefined)
})

test('Lecciones · las causas concretas respetan obstáculos, rey en jaque, mate y alternativas',()=>{
  const ui=setup()
  for(const [id,uci,legal,text] of [
    ['primera-jugada','e2e5',false,/primer movimiento/],
    ['primera-jugada','e2e3',true,/dos casillas/],
    ['primera-jugada','e2d3',false,/no hay captura en d3/],
    ['primera-captura','e4e5',true,/capturar en diagonal/],
    ['alfil','c1g5',false,/e3 bloquea/],
    ['torre','d2e3',false,/filas o columnas/],
    ['rey','e4e5',false,/en jaque/],
    ['intercambios','c4b5',true,/alfiles valen unos 3 puntos/],
    ['sin-defensa','d4d6',true,/recapturar con exd6/],
    ['subpromocion','c7c8q',true,/c8 \(dama\).*ahogado/],
    ['subpromocion','c7c8n',true,/c8 \(caballo\).*material insuficiente/],
    ['subpromocion','c7c8b',true,/c8 \(alfil\).*material insuficiente/],
    ['primer-jaque','a1a2',true,/no da jaque/],
    ['defensa-pastor','g8f6',true,/mate.*Dxf7#/]
  ]) {
    ui.act('lesson',lessons.findIndex(l=>l.id===id))
    const fen=ui.view.fen
    ui.play(uci)
    assert.match(ui.view.notice.text,text,id)
    assert.equal(ui.view.board.attempt.legal,legal,id)
    assert.equal(ui.view.fen,fen)
    assert.equal(ui.view.lesson.complete,false)
  }
  ui.act('lesson',lessons.findIndex(l=>l.id==='primer-jaque'))
  ui.act('drag',{from:'a1',to:'e1',version:ui.view.version})
  assert(ui.view.lesson.complete)
  assert.equal(ui.view.notice.type,'success')
  ui.act('mode','play')
  ui.play('e2e5')
  assert.equal(ui.view.board.attempt,undefined)
  assert.equal(ui.view.board.learning,undefined)
})

test('Las marcas de la refutación pertenecen únicamente al intento activo en tablero y WebMCP',()=>{
  const ui=setup()
  ui.act('lesson',lessons.findIndex(l=>l.id==='pastor'))
  ui.play('h5g6')
  assert.deepEqual(ui.view.board.marks,['f7','g6'])
  assert.deepEqual(ui.bridge.read().marks,['f7','g6'])
  ui.act('drag',{from:'e1',to:'e8',version:ui.view.version})
  assert.equal(ui.view.board.attempt.legal,false)
  assert.deepEqual(ui.view.board.marks,[])
  assert.deepEqual(ui.bridge.read().marks,[])
  ui.play('h5g6')
  ui.bridge.mark(['a3'],ui.view.version)
  assert.deepEqual(ui.view.board.marks,['a3'])
  assert.deepEqual(ui.bridge.read().marks,['a3'])
  assert.equal(ui.view.board.attempt,undefined)
})
test('Los 1140 ejercicios completan la línea y admiten todos los mates finales',()=>{
  let alternatives=0
  for (const p of puzzles) {
    const ui=setup({puzzles:[p]})
    ui.act('mode','puzzles')
    for(let i=1;i<p.moves.length;i+=2) {
      const m=p.moves[i]
      if (i===p.moves.length-1) {
        const board=new Chess(ui.bridge.read().fen)
        for(const candidate of board.moves({verbose:true})) {
          if (candidate.san.endsWith('#') && candidate.lan!==m) {
            alternatives++
            ui.play(candidate.lan)
            assert(ui.view.puzzle.complete,p.id)
            ui.act('retry')
            for (let j=1;j<i;j+=2) ui.play(p.moves[j])
          }
        }
      }
      ui.play(m)
    }
    assert(ui.view.puzzle.complete,p.id)
    assert.equal(ui.view.stats.solved,1)
  }
  assert.equal(alternatives,12)
})
test('Pistas, repetición temprana y calendario de repasos. Se rechazan copias corruptas',()=>{
  const profile=fresh(),p=puzzles[0]
  let now=Date.now()
  record(profile,p,false,false,now)
  const r=profile.records[p.id]
  assert.equal(r.due,now+600000)
  record(profile,p,true,true,now+10)
  assert.equal(r.stage,0)
  assert.equal(r.attempts,1)
  for(const [i,t] of gaps.entries()) {
    now+=t
    assert.deepEqual(pending(profile,now-1),[])
    assert.deepEqual(pending(profile,now),[p.id])
    record(profile,p,true,true,now)
    assert.equal(r.stage,i+1)
  }
  assert.equal(r.due,0)
  assert.deepEqual(pending(profile,now+9e10),[])
  const corrupted=structuredClone(profile)
  corrupted.records[p.id].correct=999
  assert.throws(()=>decode(corrupted,lessons,puzzles))
  corrupted.records[p.id].correct=0
  assert.throws(()=>decode(corrupted,lessons,puzzles))
  assert.throws(()=>decode({version:0},lessons,puzzles))
  const old=now-20*86400000
  record(profile,p,false,false,now)
  assert.equal(r.stage,4)
  assert.equal(r.due,0)
  delete profile.records[p.id]
  record(profile,p,false,false,now)
  profile.savedAt=now
  assert.equal(decode(profile,lessons,puzzles,old).records[p.id].due,old+600000)
})
test('El objetivo de WebMCP cambia tras la primera respuesta en mate en dos',()=>{
  const p=puzzles.find(p=>p.theme==='Mate en 2')
  const ui=setup({puzzles:[p]})
  ui.act('mode','puzzles')
  assert.equal(ui.bridge.read().goal,'Mate en 2')
  ui.play(p.moves[1])
  assert.equal(ui.bridge.read().goal,'Mate en 1')
})
test('Una pista cuenta una vez y una jugada legal no evaluada no resta puntos',()=>{
  const p=puzzles.find(p=>p.theme==='Clavada')
  const ui=setup({puzzles:[p],engine:null})
  ui.act('mode','puzzles')
  const b=new Chess(ui.bridge.read().fen)
  ui.play(b.moves({verbose:true}).find(m=>m.lan!==p.moves[1]&&!new Chess(m.after).moves().some(s=>s.endsWith('#'))).lan)
  assert.equal(ui.view.stats.attempts,0)
  for(let i=0;i<3;i++) ui.act('hint')
  assert.equal(ui.view.stats.attempts,1)
  assert.equal(ui.view.stats.correct,0)
  for(let i=1;i<p.moves.length;i+=2) ui.play(p.moves[i])
  assert.equal(ui.view.stats.solved,1)
  assert.equal(ui.view.stats.correct,0)
})
test('Saltar rota los repasos y no elimina los pendientes',()=>{
  const profile=fresh()
  for(const p of puzzles.slice(0,3)) record(profile,p,false,false,Date.now()-1e6)
  const ui=setup({profile})
  ui.act('review')
  for (const i of [0,1,2,0]) {
    assert.equal(ui.view.puzzle.id,puzzles[i].id)
    assert.equal(ui.view.stats.due,3)
    ui.act('nextPuzzle')
  }
  for(const p of puzzles.slice(1,3)) delete profile.records[p.id]
  ui.act('review')
  ui.act('nextPuzzle')
  assert.notEqual(ui.view.puzzle.id,puzzles[0].id)
  assert.equal(ui.view.stats.due,1)
  assert(!ui.view.puzzle.review)
})
test('Motor tardío, deshacer, versión WebMCP y cambio de modo',async ()=>{
  const ui=setup()
  ui.act('newGame',{color:'w',level:3})
  const stale=ui.bridge.read().version
  ui.play('e2e4')
  assert.equal(ui.calls.length,1)
  assert.throws(()=>ui.bridge.move('d2d4',stale))
  ui.act('undo')
  assert(ui.calls[0].opts.signal.aborted)
  ui.calls[0].resolve({bestmove:'e7e5'})
  await tick()
  assert.equal(ui.bridge.read().fen,standard)
  ui.play('d2d4')
  ui.act('mode','learn')
  ui.calls[1].resolve({bestmove:'d7d5'})
  await tick()
  assert.equal(ui.bridge.read().fen,lessons[0].fen)
  ui.act('mode','play')
  ui.calls[2].resolve({bestmove:'g8f6'})
  await tick()
  assert.deepEqual(ui.view.play.history,['d4','Cf6'])
  assert.deepEqual(ui.bridge.read().history,['d4','Nf6'])
  ui.act('analyze')
  ui.act('newGame',{color:'b',level:4})
  assert(ui.calls[3].opts.signal.aborted)
  ui.calls[3].resolve({bestmove:'c2c4',pv:['c2c4']})
  ui.calls[4].resolve({bestmove:'e2e4'})
  await tick()
  assert.deepEqual(ui.view.play.history,['e4'])
  assert.equal(ui.view.play.analysis,null)
  assert.equal(ui.view.board.flipped,true)
})
test('Mate prevalece a 75 jugadas, alfil contra caballo y tablas reclamables frente a automáticas',()=>{
  const mate=createBoard('k1B5/n1K5/8/8/8/8/8/8 w - - 149 76')
  assert.equal(adjudicate(mate),null)
  move(mate,'c8b7')
  assert.equal(adjudicate(mate),'1-0')
  const s=createBoard()
  s.color='w'
  for(let i=1;i<=4;i++) {
    for(const m of ['g1f3','g8f6','f3g1','f6g8']) move(s,m)
    assert.equal(adjudicate(s),i===4?'1/2-1/2':null)
    assert.equal(s.claimable,i===2||i===3)
  }
})
