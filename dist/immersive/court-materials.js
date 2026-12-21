import * as T from '../vendor/three.module.min.js'
import {studioMap} from '../table.js'

// Periodic, seeded noise. Rotating and offsetting each slab's UVs lets all 64
// squares share two cuts of stone without a repeating vein at every joint.
function grain() {
  let seed=34181
  const field=Float32Array.from({length:65536},()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/2147483648-1
  })
  return (u,v,n)=>{
    const x=u*n,y=v*n,i=Math.floor(x),j=Math.floor(y)
    const a=x-i,b=y-j,s=a*a*(3-2*a),t=b*b*(3-2*b)
    const left=(i+n)%n,right=(left+1)%n,top=(j+n)%n,bottom=(top+1)%n
    return (field[top*256+left]*(1-s)+field[top*256+right]*s)*(1-t)
      +(field[bottom*256+left]*(1-s)+field[bottom*256+right]*s)*t
  }
}

function texture(data,size,color=true) {
  const map=new T.DataTexture(new Uint8Array(data.buffer),size,size)
  if(color) map.colorSpace=T.SRGBColorSpace
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

// Keep only the CPU pixels, in two fixed resolutions. Every court still
// owns fresh texture wrappers and can release all of its GPU allocations.
const stonePixels=new Map()
const shadowPixels=new Map()
function minerals(size) {
  const cached=stonePixels.get(size)
  if(cached)return cached
  const noise=grain()
  const light=new Uint8ClampedArray(size*size*4),dark=light.slice(),metal=light.slice()
  for(let i=0,k=0;i<size*size;i++,k+=4) {
    const u=i%size/size,v=Math.floor(i/size)/size
    const dust=noise(u,v,241),fine=noise(u,v,89),mid=noise(u,v,33)
    const cloud=noise(u,v,5)+.52*noise(u,v,13)+.2*mid+.09*fine
    const vein=noise(u+.085*cloud,v-.062*cloud,4)+.04*fine+.013*dust
    const thread=1/(1+1050*vein*vein)
    const wisp=1/(1+60*vein*vein)
    const amber=thread*Math.max(0,cloud)
    const pale=244+cloud*9+3*dust-wisp*18-thread*24
    light[k]=pale+7*amber; light[k+1]=pale-4*amber; light[k+2]=pale-14*amber
    const deep=205+cloud*19+5*dust+wisp*19+thread*26
    dark[k]=deep+34*amber; dark[k+1]=deep+12*amber; dark[k+2]=deep-23*amber
    const shine=232+cloud*13+mid*12+fine*10+dust*8
    metal[k]=shine; metal[k+1]=shine+mid*6; metal[k+2]=shine+mid*10
    light[k+3]=dark[k+3]=metal[k+3]=255
  }
  const pixels={light,dark,metal}
  stonePixels.set(size,pixels)
  return pixels
}

// The flat, baked occlusion at the foot remains visible if shadow maps are
// disabled. It is local to each piece, never part of its picking surface.
function occlusion(base) {
  const size=base?256:96
  if(shadowPixels.has(size))return texture(shadowPixels.get(size),size,false)
  const data=new Uint8ClampedArray(size*size*4)
  for(let i=0;i<size*size;i++) {
    const x=Math.abs((i%size+.5)/size-.5),z=Math.abs((Math.floor(i/size)+.5)/size-.5)
    const d=base?Math.hypot(Math.max(0,x-.444),Math.max(0,z-.444))/.056
      :Math.max(0,(Math.hypot(x,z)-.209)/.291)
    data[i*4+3]=255*Math.exp(-6*d)
  }
  shadowPixels.set(size,data)
  return texture(data,size,false)
}

export function courtMaterials(scene,low,own) {
  const previousIntensity=scene.environmentIntensity
  const env=scene.environment?null:own(studioMap())
  if(env) {
    scene.environment=env
    scene.environmentIntensity=.43
  }
  const size=low?256:512
  const {light,dark,metal}=minerals(size)
  const ivory=own(texture(light,size)),onyx=own(texture(dark,size)),patina=own(texture(metal,size))
  function finish(color,map,roughness,metalness,extra) {
    return own(new T.MeshStandardMaterial({color,map,roughness,metalness,...extra}))
  }
  function shadow(base) {
    return own(new T.MeshBasicMaterial({map:own(occlusion(base)),transparent:true,
      opacity:base?.65:.84,depthWrite:false,toneMapped:false}))
  }
  const toolmarks=low?{}:{bumpMap:patina,bumpScale:.0015}
  const polished={envMap:scene.environment,envMapIntensity:.85,...toolmarks}
  return {
    light:finish(0xe4cfae,ivory,.46,.045,toolmarks),
    dark:finish(0x435769,onyx,.39,.17,toolmarks),
    white:finish(0xffecd0,ivory,.33,.06),
    black:finish(0x292a37,onyx,.26,.27),
    gold:finish(0xffc15c,patina,.26,.81,polished),
    steel:finish(0xc7d7e3,patina,.24,.8,polished),
    bronze:finish(0xc28740,patina,.33,.79,polished),
    edge:finish(0x25313f,onyx,.42,.52,toolmarks),
    rune:finish(0xffd482,patina,.33,.54,{emissive:0x5b330c}),
    contact:shadow(false),ground:shadow(true),
    reset() {
      if(env && scene.environment===env) {
        scene.environment=null
        scene.environmentIntensity=previousIntensity
      }
    }
  }
}
