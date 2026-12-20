import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.module.min.js'
import {freeStart,dragAim} from '../dist/immersive/stage.js'
import {createCourt} from '../dist/immersive/court.js'
import {gripPlane,slide} from '../dist/immersive/orbit.js'
import {boardView,createBoard,dragTargets,standard} from '../dist/game.js'
import {markers} from '../dist/immersive.js'

function camera(w,h,eye) {
  const {x,y,z,yaw,pitch,fov}=eye
  const cam=new T.PerspectiveCamera(fov,w/h,.038,65)
  cam.position.set(x,y,z)
  cam.lookAt(x+Math.sin(yaw)*Math.cos(pitch),y+Math.sin(pitch),z+Math.cos(yaw)*Math.cos(pitch))
  cam.updateMatrixWorld()
  return cam
}
const ground=new T.Plane(new T.Vector3(0,1,0),0)
function grab(court,cam,w,h,from,level,targets){
  const ray=new T.Raycaster(),held=court.pieces.get(from)
  const start=held.position.clone(),point=start.clone().setY(level).project(cam)
  assert.ok(Math.max(Math.abs(point.x),Math.abs(point.y))<=1,from)
  ray.setFromCamera(point,cam)
  const first=court.contactPoint(ray)
  assert.equal(first?.square,from)
  const grip=gripPlane(ray.ray,first.point)
  return dest=>{
    ray.setFromCamera(dest,cam)
    const land=ray.ray.intersectPlane(ground,new T.Vector3())
    const at=slide(ray.ray,grip,start)
    const result=dragAim({source:from,targets,start,at,land,front:court.pick(ray,held),
      validGrip:!!grip.origin,distance:Math.hypot((point.x-dest.x)*w,(point.y-dest.y)*h)/2,
      inside:Math.max(Math.abs(dest.x),Math.abs(dest.y))<=1})
    return {...result,at}
  }
}
function dot(sq){return new T.Vector3(sq.charCodeAt(0)-100.5,.017,4.5-Number(sq[1]))}

test('Libre deja jugar las 20 aperturas de ambos bandos apuntando a sus marcas en móvil y escritorio',()=>{
  const court=createCourt(new T.Scene(),{low:true})
  for(const white of [true,false]){
    const b=boardView(createBoard(white?standard:standard.replace(' w ',' b ')),false)
    for(const [w,h] of [[1280,720],[598,500],[390,844],[289,255],[280,235],[268,175]]){
      const cam=camera(w,h,freeStart(white,w,h))
      for(const x of [-3.88,3.88])for(const z of [-3.88,3.88])for(const height of [0,1.08]){
        const corner=new T.Vector3(x,height,z).project(cam)
        assert.ok(Math.max(Math.abs(corner.x),Math.abs(corner.y))<1,'Torre fuera del encuadre')
      }
      let n=0
      for(const from of Object.keys(b.pieces)){
        const targets=dragTargets(b,from)
        if(!targets.length)continue
        const aim=grab(court,cam,w,h,from,.71,targets)
        for(const target of targets){
          const expected=dot(target)
          const release=aim(expected.clone().project(cam))
          assert.equal(release.target,target,w+'×'+h+' '+from+target)
          assert.ok(release.legal)
          assert.ok(release.at.distanceTo(expected)<.1)
          n++
        }
      }
      assert.equal(n,20)
    }
  }
  court.dispose()
})

test('Un temblor lateral al agarrar un peón por la cabeza no juega una casilla por detrás',()=>{
  const court=createCourt(new T.Scene(),{low:true})
  for(const [w,h] of [[1280,720],[280,235],[289,255],[268,175]])for(const white of [true,false]){
    const cam=camera(w,h,freeStart(white,w,h))
    for(const file of 'abcdefgh'){
      const from=file+(white?2:7)
      const aim=grab(court,cam,w,h,from,.71,[file+(white?3:6),file+(white?4:5)])
      const up=dot(from).setY(.71).project(cam)
      for(const dx of [-7,7]){
        const release=aim(up.clone().setX(up.x+2*dx/w))
        assert.equal(release.legal,false,from+' → '+release.target+' en '+w+'×'+h)
      }
    }
  }
  court.dispose()
})

test('A ras del mármol se puede tocar la cabeza de e2 mirando hacia arriba y soltar en e4',()=>{
  const court=createCourt(new T.Scene(),{low:true})
  court.setFen('7k/8/8/8/8/8/4P3/K7 w - - 0 1')
  const eye={...freeStart(true,1280,720),y:.46,pitch:-.016}
  const cam=camera(1280,720,eye)
  const aim=grab(court,cam,1280,720,'e2',.71,['e3','e4'])
  assert.equal(aim(dot('e4').project(cam)).target,'e4')
  assert.equal(aim(new T.Vector3(2,2,0)).target,null)
  court.dispose()
})

test('No se puede capturar la pieza de detrás de otra ni soltar a través de un panel',()=>{
  const params={inside:true,distance:90,front:'f6',land:dot('f7'),start:dot('c4'),
    at:dot('f7'),source:'c4',targets:['f7'],validGrip:true}
  assert.deepEqual(dragAim(params),{target:'f6',legal:false})
  assert.deepEqual(dragAim({...params,inside:false,front:'f7'}),{target:null,legal:false})
})

test('El castillo conserva las señales de la lección, el jaque y el foco de teclado',()=>{
  const board={last:['g8','f6'],marks:['f7'],check:'e8',attempt:{to:'h4',legal:false},pieces:{f7:'bP'}}
  const marks=markers(board,'h5',['f7','f5'],'d1')
  assert.deepEqual(marks,{g8:'gold',f6:'gold',f7:'take',h5:'gold',f5:'move',e8:'bad',h4:'bad',d1:'focus'})
  assert.equal(markers(board,null,[],null).f7,'good')
})
