import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {lessons} from '../dist/lessons.js'
import * as T from '../dist/vendor/three.module.min.js'
import {center,files,positionCamera,squareAt,startAngle,resolveSquare} from '../dist/camera.js'
import {geometrySet} from '../dist/royal-set.js'
import {animationFrames,scenePieces,qualityLevel} from '../dist/board3d.js'
import {enqueue,sample,tileAt,coords} from '../dist/visuals.js'
import {createBoard,boardView,move,undo} from '../dist/game.js'

test('El tablero 2D, el laboratorio y la animación conservan las 64 casillas al girar',()=>{
  const board=createBoard().b.board().flat()
  for(const rotated of [false,true]) {
    assert.equal(tileAt(0,rotated).sq,rotated?'h1':'a8')
    assert.equal(tileAt(63,rotated).sq,rotated?'a8':'h1')
    for(let i=0;i<64;i++){
      const {pos,file,rank,sq}=tileAt(i,rotated)
      assert.deepEqual(coords(sq,rotated),[i%8,Math.floor(i/8)])
      assert.equal(file+rank,sq)
      if(board[pos]) assert.equal(board[pos].square,sq)
    }
  }
})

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
  assert.equal(resolveSquare(b,{x:.5,z:1.5},['e2']),'e2')
  assert.equal(resolveSquare(b,{x:.5,z:1.5},[]),'e3')
})

function setupRay(quality) {
  const scene=new T.Scene()
  const models=scenePieces(scene,quality)
  const camera=new T.PerspectiveCamera(26,1,.1,65)
  const raycaster=new T.Raycaster()
  const ground=new T.Plane(new T.Vector3(0,1,0),0)
  return function project(game,angle=startAngle,ratio=1,yaw=0) {
    const b=boardView(game)
    positionCamera(camera,ratio,yaw,angle)
    models.arrange(b)
    return (sq,height=0,dx=0,dz=0)=>{
      const [x,z]=center(sq,b.flipped)
      const point=new T.Vector3(x+dx,height,z+dz).project(camera)
      raycaster.setFromCamera(point,camera)
      const hits=models.hits(raycaster)
      // Check the accelerated picker against full triangle intersections.
      const actual=raycaster.intersectObjects(scene.children.filter(m=>m.visible),true)
      assert.deepEqual(hits,actual.map(hit=>hit.object.parent.userData.square))
      const spot=raycaster.ray.intersectPlane(ground,new T.Vector3())
      return {front:hits[0],below:squareAt(spot.x,spot.z,b.flipped),pick:resolveSquare(b,spot,hits)}
    }
  }
}

for(const quality of ['high','low']) {
  test('Rayos reales en calidad '+quality+': el peón propio, el alfil y las capturas mandan sobre el suelo',()=>{
    const project=setupRay(quality)
    const g=createBoard()
    g.selected='g1'
    assert.deepEqual(project(g,56)('f2',.96),{front:'f2',below:'f3',pick:'f2'})
    assert.deepEqual(project(g,32)('f2',.7),{front:'f2',below:'f3',pick:'f2'})
    assert.equal(project(g)('f3').pick,'f3')
    const p=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url),'utf8')).find(p=>p.id==='JnWAb')
    const j=createBoard(p.fen)
    move(j,p.moves[0])
    j.flipped=true
    j.selected='e5'
    assert(boardView(j).targets.includes('c7'))
    assert.deepEqual(project(j,56)('c8',1.14),{front:'c8',below:'c7',pick:'c8'})
    const scholar=createBoard(lessons.find(x=>x.id==='pastor').fen)
    scholar.selected='h5'
    const tilted=project(scholar,56)
    assert.deepEqual(tilted('f7',.76),{front:'f7',below:'f8',pick:'f7'})
    assert.deepEqual(tilted('f6',.82),{front:'f6',below:'f7',pick:'f7'})
    for (const flipped of [true,false]) {
      scholar.flipped=flipped
      for (const aspect of [.56,1,2.1]) {
        const click=project(scholar,startAngle,aspect)
        assert.equal(click('f7').pick,'f7')
        assert.equal(click('f7',.68).pick,'f7')
      }
    }
  })

  test('Visibilidad real de e7 delante del rey en e6, calidad '+quality,()=>{
    const project=setupRay(quality)
    const g=createBoard(lessons.find(x=>x.id==='promocion').fen)
    assert.equal(project(g,56)('e7').front,'e6')
    for(const ratio of [.56,1,2.16]) {
      const click=project(g,startAngle,ratio)
      for(const height of [0,.16,.41,.69,.8]) {
        const result=click('e7',height)
        assert.equal(result.front,'e7')
        assert.equal(result.pick,'e7')
      }
    }
  })
}

test('Calidad automática, recuento por partida y reutilización al cambiar acabados',t=>{
  assert.equal(qualityLevel('auto',true),'low')
  assert.equal(qualityLevel('auto',false),'high')
  assert.equal(qualityLevel('high',true),'high')
  assert.equal(qualityLevel('low',false),'low')
  const scene=new T.Scene(),pieces=scenePieces(scene)
  const initial=boardView(createBoard())
  for(const [quality,max] of [['low',90000],['high',190000]]) {
    pieces.configure('classic',quality)
    const roots=pieces.arrange(initial)
    let triangles=0
    const resources=new Set()
    for(const {root} of roots.values()) for(const m of root.children) {
      triangles+=m.geometry.index.count/3
      resources.add(m.geometry)
    }
    const example=roots.get('e2').root.children[0]
    const material=example.material
    for(const finish of ['walnut','alabaster','classic']) {
      pieces.configure(finish,quality)
      assert.equal(example.material,material)
      assert(resources.has(example.geometry))
    }
    assert.equal(resources.size,13)
    assert.equal(scene.children.length,32)
    assert(triangles<max&&triangles>60000)
    t.diagnostic(quality+' = '+triangles+' triángulos para 32 piezas')
  }
})

test('Una respuesta rápida del rival conserva la animación en curso de las dos vistas',()=>{
  const g=createBoard()
  const start=boardView(g)
  move(g,'e2e4')
  const played=boardView(g)
  const queue=enqueue([],start,played,100)
  move(g,'e7e5')
  const end=boardView(g)
  const reply=enqueue(queue,played,end,120)
  assert.equal(reply[0],queue[0])
  assert.equal(reply[1].paths[0].from,'e7')
  assert.equal(sample(reply[0],220).k,.5)
  assert.equal(sample(reply[0],340).k,1)
  assert.deepEqual(enqueue(reply,end,boardView(createBoard()),125),[])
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
