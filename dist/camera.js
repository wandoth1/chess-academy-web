import * as T from './vendor/three.module.min.js'
import {captureDepth,captureScale} from './captured.js'

export const files='abcdefgh'
// In the promotion lesson a steeper default keeps e7 clear of the king on e6.
export const startAngle=64
export const playMinimum=54,displayMinimum=24
export const clamp=(n,min,max)=>Math.min(max,Math.max(min,n))
export function center(square,flipped) {
  const d=flipped?-1:1
  return [(files.indexOf(square[0])-3.5)*d,(4.5-Number(square[1]))*d]
}
export function squareAt(x,z,flipped) {
  const file=Math.floor(x+4),rank=Math.floor(z+4)
  if (file<0 || file>7 || rank<0 || rank>7) return null
  return files[flipped?7-file:file]+(flipped?rank+1:8-rank)
}
export function resolveSquare(board,spot,hits) {
  // The closest mesh always occludes everything behind it. In particular,
  // a click on the knight on f6 must never capture the pawn on f7.
  const first=hits[0]
  if(first) return board.pieces[first]?.[0]===board.turn || board.targets.includes(first) ? first : null
  return spot?squareAt(spot.x,spot.z,board.flipped):null
}
export function tapSquare(pointer,event,board,inspect,releaseSquare) {
  if(!pointer || inspect || board.locked || pointer.board!==board ||
      pointer.id!==event.pointerId || pointer.drag ||
      Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>=6) return null
  return releaseSquare===pointer.square ? releaseSquare : null
}
export function positionCamera(camera,aspect,azimuth,elevation,right=0,left=0) {
  const pitch=T.MathUtils.degToRad(elevation)
  const orbit=T.MathUtils.degToRad(azimuth)
  const distance=32
  camera.position.set(distance*Math.cos(pitch)*Math.sin(orbit),distance*Math.sin(pitch),
    distance*Math.cos(pitch)*Math.cos(orbit))
  camera.lookAt(0,.35,0)
  camera.aspect=aspect
  camera.zoom=1
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  // Keep the entire plinth and the king's cross in frame. A constant envelope
  // means that capturing a tall piece cannot change the camera or the hit map.
  const box=new T.Box3()
  for (const [radius,height] of [[4.39,-.45],[4.39,0],[3.86,1.63]]) {
    for(const x of [-radius,radius]) for (const z of [-radius,radius]) {
      box.expandByPoint(new T.Vector3(x,height,z).project(camera))
    }
  }
  for(const edge of [right,-left])if(edge)for(const z of [-captureDepth,captureDepth]) {
    for(const y of [-.475,1.63*captureScale-.47]) box.expandByPoint(new T.Vector3(edge,y,z).project(camera))
  }
  const span=box.getSize(new T.Vector3())
  const mid=box.getCenter(new T.Vector3())
  camera.zoom=Math.min(1.91/span.x,1.92/span.y)
  camera.updateProjectionMatrix()
  camera.projectionMatrix.elements[8]=mid.x*camera.zoom
  camera.projectionMatrix.elements[9]=mid.y*camera.zoom
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
