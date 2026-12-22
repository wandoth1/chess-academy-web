import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.module.min.js'
import {createBoard,boardView,move} from '../dist/game.js'
import {material} from '../dist/training.js'
import {animationFrames,scenePieces} from '../dist/board3d.js'
import {positionCamera,startAngle} from '../dist/camera.js'
import {besideBoard,outsideEdge,captureScale} from '../dist/captured.js'
import {capturedRows,playerLosses} from '../dist/study-view.js'
import {createCourt} from '../dist/immersive/court.js'
import {homeAngle,homeYaw,orbitPose,projectOrbit,walkEye} from '../dist/immersive/orbit.js'
import {fitBoard,overhead,freeStart} from '../dist/immersive/stage.js'

const lost=color=>[...'PPNBPRPQPBPPRNP'].map(type=>color+type)
const bothKings='4k3/8/8/8/8/8/8/4K3'
const down=new T.Vector3(0,-1,0)

test('Una captura de caballo retira el peón a la derecha y deshacer devuelve el modelo al tablero',()=>{
  const court=createCourt(new T.Scene(),{low:true})
  const game=createBoard()
  for(const uci of ['e2e4','g8f6','d2d3'])move(game,uci)
  const before=game.b.fen()
  court.setFen(before)
  const geometry=court.pieces.get('e4').children[0].geometry
  move(game,'f6e4')
  const losses=playerLosses({color:'w',material:material(game)})
  assert.deepEqual(losses,['wP'])
  for(const white of [true,false]){
    court.setFen(game.b.fen(),losses,white)
    assert.equal(court.pieces.get('e4').userData.code,'n')
    assert.equal(court.pieces.size,31)
    assert.equal(court.sidelined.length,1)
    const pawn=court.sidelined[0]
    assert.equal(pawn.children[0].geometry,geometry)
    assert.equal(pawn.userData.code,'P')
    assert.equal(pawn.userData.square,null)
    assert.equal(pawn.scale.x,captureScale)
    assert.ok(pawn.position.x*(white?1:-1)>4.4)
    const ray=new T.Raycaster(pawn.position.clone().setY(3),down)
    assert.equal(court.contactPoint(ray).square,null)
    assert.equal(court.pick(ray),null)
    assert.ok(pawn.children.at(-1).visible)
  }
  court.setFen(before)
  assert.equal(court.sidelined.length,0)
  assert.equal(court.pieces.get('e4').scale.x,1)
  assert.equal(court.pieces.size,32)
  court.dispose()
})

test('Una repetición de dos medias jugadas respeta las pérdidas de cada turno',()=>{
  const game=createBoard()
  const snapshot=color=>({...boardView(game),...capturedRows({color,material:material(game)})})
  move(game,'e2e4')
  move(game,'d7d5')
  const w=snapshot('w'),b=snapshot('b')
  move(game,'e4d5')
  move(game,'d8d5')
  for(const [color,initial,expected] of [['w',w,[]],['b',b,['bP']]]){
    const [first,second]=animationFrames(initial,snapshot(color))
    assert.deepEqual(first.next.losses,expected)
    assert.deepEqual(first.next.captures,color==='w'?['bP']:[])
    assert.deepEqual(second.next.losses,[color+'P'])
    assert.deepEqual(second.next.captures,[color==='w'?'bP':'wP'])
  }
})

test('Treinta piezas retiradas caben a ambos lados, sin solaparse ni contar como piezas jugables',()=>{
  for(const low of [true,false]){
    const court=createCourt(new T.Scene(),{low})
    const scene=new T.Scene(),classic=scenePieces(scene,low?'low':'high')
    for(const white of [true,false]){
      const losses=lost(white?'w':'b')
      const captures=lost(white?'b':'w')
      court.setFen(bothKings,losses,white,captures)
      court.root.updateMatrixWorld(true)
      assert.equal(court.sidelined.length,30)
      assert.equal(new Set(court.sidelined.map(p=>p.position.x)).size,4)
      const board=classic.arrange({pieces:{e1:'wK',e8:'bK'},flipped:!white,losses,captures})
      assert.equal(board.size,2)
      let total=0
      classic.contacts({clear(){},contact(){total++}})
      assert.equal(total,32)
      const boxes=[]
      for(const [i,p] of court.sidelined.entries()){
        const right=i<15
        assert.equal(p.userData.color,white===right?'w':'b')
        assert.equal(p.userData.square,null)
        const box=new T.Box3()
        for(const mesh of p.children.slice(0,-1))box.expandByObject(mesh,true)
        assert.ok(white===right?box.min.x>4.4:box.max.x< -4.4)
        assert.ok(boxes.every(prev=>!box.intersectsBox(prev)))
        boxes.push(box)
        const [x,z]=besideBoard(i%15,right)
        const ray=new T.Raycaster(new T.Vector3(x,3,z),down)
        assert.equal(classic.hits(ray)[0],null)
        const eye={x:p.position.x,y:.46,z:p.position.z,yaw:0}
        walkEye(eye,court.models(),0,0,0)
        assert.ok(Math.hypot(eye.x-p.position.x,eye.z-p.position.z)>.33)
      }
    }
    court.dispose()
    classic.dispose()
  }
})

test('Girar a ras de las piezas retiradas no hace saltar el centro del tablero',()=>{
  const w=600,h=530,region={w,h,x:w/2,y:h/2}
  for(const white of [true,false])for(const degrees of [13,20,26,32,40,49]){
    const edge=outsideEdge(15)*(white?1:-1)
    let last
    for(let i=0;i<=360;i++){
      const pose=orbitPose({yaw:homeYaw(white)+i*Math.PI/180,angle:degrees*Math.PI/180,zoom:1,x:0,z:0},w,h,region,edge,-edge)
      const cam=look(new T.PerspectiveCamera(pose.fov,w/h,.038,65),pose)
      projectOrbit(cam,pose,w,h)
      const p=new T.Vector3().project(cam)
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<1)
      if(last)assert.ok(last.distanceTo(p)<.08,'Salto al girar un grado con la cámara a '+degrees+'°')
      last=p
    }
  }
})

function look(cam,pose){
  const {x,y,z,yaw,pitch}=pose
  cam.position.set(x,y,z)
  cam.lookAt(x+Math.sin(yaw)*Math.cos(pitch),y+Math.sin(pitch),z+Math.cos(yaw)*Math.cos(pitch))
  cam.updateMatrixWorld()
  return cam
}

test('El encuadre incluye ambos lados incluso si solo un bando ha capturado, con y sin giro',()=>{
  for(const [w,h] of [[360,350],[565,475],[1280,720],[320,520],[390,844],[320,875],[256,185]])for(const white of [true,false]){
    const region={x:w/2,y:h/2,w,h},side=white?1:-1
    for(const [lostCount,takenCount] of [[1,0],[0,8],[0,15],[15,0],[8,15],[15,15]]){
      const right=outsideEdge(lostCount),left=outsideEdge(takenCount)
      const table=look(new T.OrthographicCamera(-5,5,5,-5,3.8,50),overhead(white))
      fitBoard(table,w,h,region,1,right,left)
      const classic=new T.PerspectiveCamera(26,w/h,.1,65)
      positionCamera(classic,w/h,0,startAngle,right,left)
      const pose=orbitPose({yaw:homeYaw(white),angle:homeAngle,zoom:1,x:0,z:0},w,h,region,right*side,-left*side)
      const orbit=look(new T.PerspectiveCamera(pose.fov,w/h,.038,65),pose)
      projectOrbit(orbit,pose,w,h)
      const start=freeStart(white,w,h,true)
      const free=look(new T.PerspectiveCamera(start.fov,w/h,.038,65),start)
      for(const cam of [table,classic,orbit,free])for(let i=0;i<lostCount+takenCount;i++){
        const own=i<lostCount
        const [x,z]=besideBoard(own?i:i-lostCount,own===(cam===classic||white))
        const floor=cam===classic?-.47:-.125
        for(const dx of [-.3,.3])for(const dz of [-.3,.3])for(const y of [floor,floor+1.21]){
          const p=new T.Vector3(x+dx,y,z+dz).project(cam)
          assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<1,
            [w,h,white,lostCount,takenCount,i,[table,classic,orbit,free].indexOf(cam),p.x,p.y].join(' '))
        }
      }
    }
  }
})
