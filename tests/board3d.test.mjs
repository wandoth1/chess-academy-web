import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {lessons} from '../dist/lessons.js'
import * as T from '../dist/vendor/three.module.min.js'
import {center,files,positionCamera,squareAt,startAngle,resolveSquare} from '../dist/camera.js'
import {geometrySet} from '../dist/royal-set.js'
import {animationFrames} from '../dist/board3d.js'
import {createBoard,boardView,move,undo} from '../dist/game.js'

test('Las 64 casillas coinciden con la cámara en ambas orientaciones y 60 encuadres',()=>{
  const camera=new T.PerspectiveCamera(26,1,.1,65)
  const ray=new T.Raycaster()
  const ground=new T.Plane(new T.Vector3(0,1,0),0)
  for(const ratio of [.56,1,1.15,2.1]) for(const yaw of [-42,-18,0,19,42]) for(const pitch of [32,startAngle,78]) {
    positionCamera(camera,ratio,yaw,pitch)
    for(const side of [true,false]) {
      for(const file of files) for(let rank=1;rank<=8;rank++) {
        const name=file+rank
        const [x,z]=center(name,side)
        const ndc=new T.Vector3(x,0,z).project(camera)
        assert(Math.abs(ndc.x)<1 && Math.abs(ndc.y)<1)
        ray.setFromCamera(ndc,camera)
        const hit=ray.ray.intersectPlane(ground,new T.Vector3())
        assert.equal(squareAt(hit.x,hit.z,side),name)
        const top=new T.Vector3(x,1.61,z).project(camera)
        assert(Math.abs(top.x)<1 && Math.abs(top.y)<1)
      }
    }
  }
  assert.equal(squareAt(-4.001,0,false),null)
  assert.equal(squareAt(0,4,true),null)
  assert.deepEqual(center('a1',false),[-3.5,3.5])
  assert.deepEqual(center('a1',true),[3.5,-3.5])
})

test('El caballo de f6 no intercepta la captura en f7 al inclinar la cámara',()=>{
  const g=createBoard('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4')
  g.selected='h5'
  const b=boardView(g)
  for (const flipped of [false,true]) {
    b.flipped=flipped
    const [x,z]=center('f7',flipped)
    assert.equal(resolveSquare(b,{x:x+.28,z:z+.32},['f6']),'f7')
    assert.equal(resolveSquare(b,{x,z},['f6','f7']),'f7')
    assert.equal(resolveSquare(b,null,['f7']),'f7')
  }
  assert.equal(resolveSquare(b,null,[]),null)
})

test('Un segundo toque sobre el peón seleccionado lo desmarca sin jugar e3',()=>{
  const g=createBoard()
  g.selected='e2'
  const b=boardView(g)
  assert.equal(resolveSquare(b,{x:.5,z:1.89},['e2']),'e2')
  assert.equal(resolveSquare(b,{x:.5,z:1.5},['e2']),'e3')
})

test('Modelos 3D con tamaño de base y altura acotados, sin vértices inválidos',()=>{
  for(const kind of 'KQRBNP') {
    const parts=geometrySet(kind)
    assert(parts.length>=2)
    for(const geo of parts) {
      geo.computeBoundingBox()
      const {min,max}=geo.boundingBox
      assert(min.y>=-.001 && max.y<=1.63,kind)
      assert(min.x>-.49 && max.x<.49 && min.z>-.49 && max.z<.49,kind)
      assert(geo.attributes.position.array.every(Number.isFinite))
      assert(geo.attributes.normal.array.every(Number.isFinite))
      geo.dispose()
    }
  }
})

test('La coronación viaja como peón y una recaptura conserva la posición intermedia',()=>{
  const pawn=createBoard('8/k1P5/2K5/8/8/8/8/8 w - - 0 55')
  const before=boardView(pawn)
  move(pawn,'c7c8r')
  const [promotion]=animationFrames(before,boardView(pawn))
  assert.equal(promotion.board.pieces.c7,'wP')
  assert.equal(promotion.next.pieces.c8,'wR')
  const double=createBoard('rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w kq - 0 9')
  const start=boardView(double)
  move(double,'d3d8');move(double,'e8d8')
  const [offer,reply]=animationFrames(start,boardView(double))
  assert.equal(offer.board.pieces.d3,'wQ')
  assert.equal(offer.next.pieces.d8,'wQ')
  assert.equal(reply.board.pieces.e8,'bK')
  assert.equal(reply.captured,'d8')
  assert.equal(reply.next.pieces.d8,'bK')
  const ep=createBoard('rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3')
  const epStart=boardView(ep)
  move(ep,'e5d6')
  assert.equal(animationFrames(epStart,boardView(ep))[0].captured,'d5')
})

test('Animación del enroque y de la respuesta automática sin movimientos ficticios al deshacer, invertir o reiniciar',()=>{
  const paths=(a,b)=>animationFrames(a,b).flatMap(f=>f.paths)
  const g=createBoard()
  g.color='w'
  const first=boardView(g)
  move(g,'e2e4');move(g,'e7e5')
  assert.deepEqual(paths(first,boardView(g)).map(x=>x.from+x.to),['e2e4','e7e5'])
  const pos=boardView(g)
  assert.deepEqual(paths(first,{...pos,flipped:true}),[])
  const other=createBoard()
  move(other,'e2e4')
  assert.deepEqual(paths(first,boardView(other)),[])
  undo(g)
  assert.deepEqual(paths(pos,boardView(g)),[])
  const castle=createBoard('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
  const before=boardView(castle)
  move(castle,'e1g1')
  assert.deepEqual(paths(before,boardView(castle)).map(x=>x.from+x.to),['e1g1','h1f1'])
  const next=boardView(castle)
  move(castle,'e8c8')
  assert.deepEqual(paths(next,boardView(castle)).map(x=>x.from+x.to),['e8c8','a8d8'])
})

test('Cada animación guiada reproduce en orden las posiciones de las lecciones y ejercicios',t=>{
  let turns=0,promotions=0,recaptures=0
  function play(game,moves) {
    const history=[boardView(game)]
    for (const uci of moves) {
      move(game,uci)
      history.push(boardView(game))
    }
    const frames=animationFrames(history[0],history.at(-1))
    assert.equal(frames.length,moves.length)
    for (const [i,frame] of frames.entries()) {
      assert.deepEqual(frame.board.pieces,history[i].pieces)
      assert.deepEqual(frame.next.pieces,history[i+1].pieces)
      const {from,to}=frame.paths[0]
      assert.equal(from+to,moves[i].slice(0,4))
      if (moves[i].length===5) {
        assert.equal(frame.board.pieces[from][1],'P')
        assert.equal(frame.next.pieces[to][1],moves[i][4].toUpperCase())
        promotions++
      }
    }
    if (moves[1] && moves[0].slice(2,4)===moves[1].slice(2,4)) {
      assert.equal(frames[1].captured,moves[0].slice(2,4))
      recaptures++
    }
    turns++
  }
  for (const lesson of lessons) {
    const game=createBoard(lesson.fen)
    for (const step of lesson.steps) play(game,[step.answer,step.reply].filter(Boolean))
  }
  const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url),'utf8'))
  for (const puzzle of puzzles) {
    const game=createBoard(puzzle.fen)
    move(game,puzzle.moves[0])
    for (let i=1;i<puzzle.moves.length;i+=2) play(game,puzzle.moves.slice(i,i+2))
  }
  t.diagnostic(turns+' turnos, '+promotions+' promociones, '+recaptures+' respuestas en la misma casilla')
})
