import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Chess} from '../dist/vendor/chess.js'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {practiceFor} from '../dist/practice.js'
import {fresh,decode} from '../dist/profile.js'
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const piece={r:'torre',k:'rey',b:'alfil',q:'dama',p:'peón',n:'caballo'}
test('Cada serie contiene tres ejercicios que sí entrenan la habilidad anunciada',()=>{
  for(const l of lessons) {
    const group=practiceFor(l.id,puzzles)
    assert.ok(group,l.id)
    assert.equal(new Set(group.items).size,3)
    for(const p of group.items) {
      const b=new Chess(p.fen)
      const prev=b.move(p.moves[0])
      const check=b.inCheck()
      const m=b.move(p.moves[1]),mate=b.isCheckmate()
      const board=b.board().flat().filter(Boolean)
      const linked=new Set([
        m.captured && 'Capturas '+(m.piece==='k'?'del ':'de ')+piece[m.piece],
        mate && 'Mates con '+piece[m.piece],
        mate && 'Mate en una',
        mate && ['f7','f2'].includes(m.to) && 'Mates en f7 o f2',
        mate && /[18]/.test(m.to) && 'Mates en la primera u octava fila',
        m.piece==='p' && !m.captured && 'Avances de peón',
        check && 'Salir del jaque',
        b.inCheck() && 'Jugadas con jaque',
        ['q','r'].includes(m.captured) && 'Captura de torre o dama',
        m.captured && prev.captured && m.to===prev.to && 'Recapturas',
        board.length>24 && 'Táctica con muchas piezas',
        (prev.isKingsideCastle()||prev.isQueensideCastle()) && 'Tras el enroque rival',
        board.length<=8 && 'Táctica con pocas piezas',
        board.length<=13 && m.piece==='r' && 'Torres en el final',
        board.some(q=>q.type==='p'&&q.square[1]===(q.color==='w'?'7':'2')) && 'Posiciones con peones avanzados',
        {'Pieza sin defensa':'Piezas sin defensa','Ataque doble':'Ataques dobles',Clavada:'Clavadas',
          Enfilada:'Enfiladas','Ataque a la descubierta':'Descubiertas'}[p.theme]
      ])
      assert.ok(linked.has(group.label),l.id+' '+p.id+' '+group.label)
    }
  }
})
test('Desde una lección se practican tres posiciones sin tocar el nivel y se vuelve incluso tras recargar',()=>{
  let s
  const run=profile=>academy({lessons,puzzles,profile,render:v=>s=v}).dispatch
  let p={...fresh(),track:'assess'},act=run(p)
  const play=uci=>{act('square',uci.slice(0,2));act('square',uci.slice(2,4));if(uci[4])act('promote',uci[4])}
  act('lesson',0)
  play('e2e4')
  assert.equal(s.lesson.practiceCount,3)
  act('practiceLesson')
  for(let n=1;n<=3;n++) {
    if(n===2) {p=decode(p,lessons,puzzles);act=run(p)}
    assert.equal(s.puzzle.series.index,n)
    assert.equal(s.puzzle.rated,false)
    const item=puzzles.find(q=>q.id===s.puzzle.id)
    for(let i=1;i<item.moves.length;i+=2) play(item.moves[i])
    assert(s.puzzle.complete)
    act('nextPuzzle')
  }
  assert.equal(s.mode,'learn')
  assert.equal(s.lesson.index,0)
  assert.equal(s.lesson.complete,true)
  assert.equal(s.stats.rated,0)
  assert.equal(s.stats.solved,3)
  assert.equal(s.stats.lessons,1)
})
test('Saltar la última posición no deja una serie pendiente ni acredita aciertos',()=>{
  const p=fresh()
  let s
  const act=academy({lessons,puzzles,profile:p,render:v=>s=v}).dispatch
  act('lesson',0)
  act('square','e2')
  act('square','e4')
  act('practiceLesson')
  for(let n=0;n<3;n++) act('nextPuzzle')
  assert.equal(s.mode,'learn')
  assert.equal(s.stats.solved,0)
  assert.equal(p.bookmark,undefined)
})
test('Cambiar idioma o recargar tras acertar antes de Siguiente conserva la práctica sin puntos',()=>{
  let s
  const start=p=>academy({lessons,puzzles,profile:p,render:v=>s=v}).dispatch
  let p={...fresh(),track:'assess'},act=start(p)
  act('lesson',0)
  act('square','e2')
  act('square','e4')
  act('practiceLesson')
  for(let n=1;n<3;n++) {
    const item=puzzles.find(q=>q.id===s.puzzle.id)
    for(let i=1;i<item.moves.length;i+=2) {
      const uci=item.moves[i]
      act('square',uci.slice(0,2))
      act('square',uci.slice(2,4))
      if(uci[4]) act('promote',uci[4])
    }
    assert.equal(s.puzzle.series.index,n)
    assert.equal(s.puzzle.complete,true)
    p=decode(p,lessons,puzzles)
    act=start(p)
    assert.equal(s.mode,'puzzles')
    assert.equal(s.puzzle.series.index,n+1)
    assert.equal(s.puzzle.rated,false)
    assert.equal(s.stats.solved,n)
    assert.equal(s.stats.rated,0)
  }
})
