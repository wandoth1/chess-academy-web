import * as T from '../vendor/three.module.min.js'
import {geometrySet} from '../royal-set.js'
import {besideBoard,captureScale} from '../captured.js'
import {courtMaterials} from './court-materials.js'
import {makeBoard} from './court-board.js'

const start='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
const widths={P:.83,N:.99,B:.96,R:1,Q:1.04,K:1.08}

// Emboss a row of alternating long and short diamonds on the turned foot.
// The added facets share the existing metal draw and follow its stone profile.
function decorate(trim,width) {
  const {position,normal,uv}=trim.attributes
  const n=20,added=n*12
  const pos=new Float32Array((position.count+added)*3)
  const norm=new Float32Array(pos.length),tex=new Float32Array((position.count+added)*2)
  const indices=new Uint16Array(trim.index.count+added)
  pos.set(position.array); norm.set(normal.array); tex.set(uv.array)
  indices.set(trim.index.array)
  let k=position.count
  for(let i=0;i<n;i++) {
    const theta=i*2*Math.PI/n
    const point=(d,y,r)=>new T.Vector3(Math.sin(theta+d)*width*r,y,Math.cos(theta+d)*width*r)
    const tip=point(0,.146,.36)
    const corners=[point(0,.092,.331),point(.109,.14,.342),
      i%2?point(0,.18,.312):point(0,.201,.277),point(-.109,.14,.342)]
    for(let j=0;j<4;j++) {
      const a=corners[j],b=corners[(j+1)%4]
      const face=new T.Triangle(a,b,tip).getNormal(new T.Vector3())
      for(const v of [a,b,tip]) {
        v.toArray(pos,k*3)
        face.toArray(norm,k*3)
        tex[k*2]=v.x+.39*v.z+.21*v.y
        tex[k*2+1]=v.y-.26*v.z
        indices[trim.index.count+k-position.count]=k
        k++
      }
    }
  }
  trim.setAttribute('position',new T.BufferAttribute(pos,3))
  trim.setAttribute('normal',new T.BufferAttribute(norm,3))
  trim.setAttribute('uv',new T.BufferAttribute(tex,2))
  trim.setIndex(new T.BufferAttribute(indices,1))
  trim.computeBoundingBox()
  trim.computeBoundingSphere()
}

// Only the placement field belongs to the scene. The lesson owns the game
// rules. Parse everything before touching a running tableau.
function placement(fen) {
  const rows=fen.trim().split(/\s/,1)[0].split('/')
  const result=[]
  if(rows.length!==8) throw new RangeError('FEN')
  rows.forEach((row,index)=>{
    let file=0
    for(const code of row) {
      if(/[1-8]/.test(code)) file+=Number(code)
      else if(/[prnbqk]/i.test(code)) {
        result.push({code,square:'abcdefgh'[file]+(8-index),x:file-3.5,z:index-3.5})
        file++
      } else throw new RangeError('FEN')
    }
    if(file!==8) throw new RangeError('FEN')
  })
  return result
}

export function createCourt(scene,{low=false}={}) {
  const root=new T.Group(),pieces=new Map(),assets=new Set()
  const pool=new Map(),shapes=new Map(),contact=new WeakMap()
  const sidelined=[]
  const own=asset=>{assets.add(asset); return asset}
  const m=courtMaterials(scene,low,own)
  const board=makeBoard(m,own)
  const lit=new Map()
  for(const finish of [m.white,m.black]){
    const glow=own(finish.clone())
    glow.emissive.setHex(0xf7a746)
    glow.emissiveIntensity=finish===m.white?.29:.21
    lit.set(finish,glow)
  }
  let highlighted=null
  function highlight(square){
    const target=pieces.get(square)
    if(highlighted===target)return
    if(highlighted)highlighted.children[0].material=highlighted.userData.finish
    if(target)target.children[0].material=lit.get(target.userData.finish)
    highlighted=target
  }
  const disk=own(new T.PlaneGeometry(1.48,1.48).rotateX(-Math.PI/2))
  root.name='Court'
  root.add(board)
  scene.add(root)

  function make(code) {
    const type=code.toUpperCase(),white=code===type
    if(!shapes.has(type)) {
      const set=geometrySet(type,low?'low':'high').map(own)
      decorate(set[1],widths[type])
      for(const shape of set)shape.computeBoundingBox()
      shapes.set(type,set)
    }
    const finish=white?[m.white,m.gold,m.steel]:[m.black,m.steel,m.gold]
    const group=new T.Group()
    group.userData={type,color:white?'w':'b',code,finish:finish[0],
      height:Math.max(...shapes.get(type).map(shape=>shape.boundingBox.max.y))}
    shapes.get(type).forEach((shape,i)=>{
      const part=new T.Mesh(shape,finish[i])
      part.castShadow=i===0||type==='K'||type==='Q'
      part.receiveShadow=!low
      group.add(part)
    })
    const shade=new T.Mesh(disk,m.contact)
    shade.renderOrder=-2
    shade.raycast=()=>{}
    group.add(shade)
    contact.set(group,shade)
    return group
  }

  function place(square,x,y,z) {
    const piece=pieces.get(square)
    if(!piece) return
    piece.position.set(x,y,z)
    const shade=contact.get(piece)
    shade.visible=y>=0&&y<.45
    shade.position.y=.002-y
    shade.scale.setScalar(widths[piece.userData.type]*Math.max(0,1-y/.45))
    return piece
  }

  function setFen(fen,losses=[],white=true,captures=[]) {
    const layout=placement(fen)
    highlight(null)
    const used=new Map()
    for(const piece of pieces.values()) root.remove(piece)
    for(const piece of sidelined) root.remove(piece)
    pieces.clear()
    sidelined.length=0
    // Share the original models and materials. Only live pieces have a square.
    function take(code,square) {
      const count=used.get(code)??0
      used.set(code,count+1)
      if(!pool.has(code)) pool.set(code,[])
      const group=pool.get(code)[count]??=make(code)
      group.userData.square=square
      group.name=code+' · '+(square??'captured')
      group.visible=true
      group.scale.setScalar(1)
      group.rotation.set(0,group.userData.type==='N'?(code==='N'?-.93:Math.PI-.93):0,0)
      root.add(group)
      return group
    }
    for(const {square,code,x,z} of layout) {
      pieces.set(square,take(code,square))
      place(square,x,0,z)
    }
    function retire([color,type],i,positiveX){
      const group=take(color==='w'?type:type.toLowerCase(),null)
      const [x,z]=besideBoard(i,positiveX)
      group.position.set(x,-.125,z)
      group.scale.setScalar(captureScale)
      const shade=contact.get(group)
      shade.visible=true
      shade.position.y=.002
      shade.scale.setScalar(widths[type])
      sidelined.push(group)
    }
    losses.forEach((code,i)=>retire(code,i,white))
    captures.forEach((code,i)=>retire(code,i,!white))
  }
  function* models(){
    yield* pieces.values()
    yield* sidelined
  }

  // Only test solid parts. In particular Three's raycaster does not skip
  // hidden groups automatically when the camera sits inside the king.
  const solids=[],hits=[]
  function contactPoint(raycaster,ignore) {
    if(!root.visible) return null
    solids.length=hits.length=0
    root.updateWorldMatrix(true,true)
    for(const piece of models()) if(piece.visible&&piece!==ignore) {
      for(const part of piece.children) if(part.visible&&part!==contact.get(piece)) solids.push(part)
    }
    raycaster.intersectObjects(solids,false,hits)
    // A captured piece can still be in the scene while it sinks through a tile.
    const hit=hits[0]
    if(!hit)return null
    const square=hit.object.parent.userData.square
    return square&&hit.point.y<0?null:{square,point:hit.point}
  }
  function pick(raycaster,ignore){
    return contactPoint(raycaster,ignore)?.square??null
  }

  function dispose() {
    root.removeFromParent()
    m.reset()
    for(const asset of assets) asset.dispose()
    assets.clear()
    pool.clear()
    shapes.clear()
    pieces.clear()
    sidelined.length=0
    solids.length=hits.length=0
    root.clear()
  }

  setFen(start)
  return {root,board,pieces,sidelined,models,setFen,place,pick,contactPoint,highlight,dispose}
}
