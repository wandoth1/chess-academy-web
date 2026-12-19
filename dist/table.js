import * as T from './vendor/three.module.min.js'

// A small, linear HDR studio map. The alternating soft boxes and dark strips
// make the turned surfaces readable even where there is no direct light.
export function studioMap() {
  const w=256,h=128
  const buffer=new Float32Array(w*h*4)
  const lights=[
    [-.64,.52,.57,.30,.68,5.4,4.9,4.1],
    [.76,.26,.61,.09,.69,3.8,5.6,7.8],
    [.58,.44,-.68,.22,.46,1.8,5.9,7.2],
    [-.80,.1,-.60,.07,.45,6.1,3.6,1.8],
    [.1,.96,-.3,.46,.32,2.4,2.8,3.5]
  ]
  for(let i=0;i<w*h;i++) {
    const a=TAU*((i%w+.5)/w-.5), b=Math.PI*((Math.floor(i/w)+.5)/h-.5)
    const x=Math.cos(b)*Math.cos(a), y=Math.sin(b), z=Math.cos(b)*Math.sin(a)
    const sky=.04+.14*Math.max(y,0)
    let r=sky,g=sky*1.18,bv=sky*1.35
    for(const [u,v,s,sx,sy,lr,lg,lb] of lights) {
      if(x*u+y*v+z*s<=0) continue
      const horizontal=Math.hypot(u,s)
      const dx=(x*s-z*u)/(sx*horizontal)
      const dy=(y*(u*u+s*s)-v*(x*u+z*s))/(sy*horizontal)
      const power=1/(1+dx**8+dy**8)
      r+=lr*power;g+=lg*power;bv+=lb*power
    }
    buffer.set([r,g,bv,1],i*4)
  }
  const map=new T.DataTexture(buffer,w,h,T.RGBAFormat,T.FloatType)
  map.mapping=T.EquirectangularReflectionMapping
  map.needsUpdate=true
  return map
}
const TAU=Math.PI*2
function rng(seed) {
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}
function canvas(w,h=w) {
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c.getContext('2d')
}
function mapFrom(ctx) {
  const map=new T.CanvasTexture(ctx.canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  return map
}
function marble() {
  const size=1024,tile=size/8
  const ctx=canvas(size),pixels=ctx.createImageData(size,size)
  const random=rng(1234)
  const table=Float32Array.from({length:65536},()=>random()-.5)
  function noise(x,y) {
    const a=Math.floor(x),b=Math.floor(y)
    let u=x-a,v=y-b
    u*=u*(3-2*u);v*=v*(3-2*v)
    const top=(a+b*256)&65535
    return (1-v)*(table[top]*(1-u)+table[(top+1)&65535]*u)+
      v*(table[(top+256)&65535]*(1-u)+table[(top+257)&65535]*u)
  }
  const base=[[188,182,156],[22,76,74]]
  for (let y=0;y<size;y++) {
    for(let x=0;x<size;x++) {
      const dark=((x>>7)+(y>>7))%2
      const offset=31*(x>>7)+19*(y>>7)
      const u=x*.012+offset,v=y*.015-offset
      const cloud=noise(u,v)+.48*noise(u*3.1,v*3.1)+.19*noise(u*9,v*9)
      const vein=Math.abs(noise(u*.62+cloud*.3,v*.7+u*.88+cloud*.4))
      const edgeX=x%tile,edgeY=y%tile
      const bevel=edgeX===0||edgeY===0?14:edgeX===127||edgeY===127?-23:0
      const f=cloud*(dark?24:13)+Math.max(0,1-vein*38)*(dark?17:-14)+4*(random()-.5)+bevel
      const i=(y*size+x)*4
      for(let j=0;j<3;j++) pixels.data[i+j]=base[dark][j]+f
      pixels.data[i+3]=255
    }
  }
  ctx.putImageData(pixels,0,0)
  return mapFrom(ctx)
}
function contactMap() {
  const ctx=canvas(128)
  const light=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [stop,alpha] of [[0,.95],[.42,.84],[.53,.39],[.7,.1],[1,0]]) light.addColorStop(stop,'rgba(8,12,17,'+alpha+')')
  ctx.fillStyle=light;ctx.fillRect(0,0,128,128)
  return mapFrom(ctx)
}
function underlight() {
  const c=canvas(512)
  // Soft bounce from the recessed light strip onto the surface under the board.
  c.strokeStyle='#52fdd6'
  c.lineWidth=5
  c.shadowColor='#12dec7'
  c.shadowOffsetX=512
  c.shadowBlur=30
  c.strokeRect(-480,32,448,448)
  c.shadowBlur=13
  c.strokeRect(-480,32,448,448)
  return mapFrom(c)
}
export function atmosphere() {
  const c=canvas(1024)
  const rand=rng(5932)
  for(let n=0;n<280;n++) {
    const x=rand()*1024,y=rand()*1024
    const warm=rand()<.4
    c.shadowBlur=6+rand()*9
    c.shadowColor=c.fillStyle=warm?'#ffd796':'#96efe7'
    c.globalAlpha=(.15+.65*rand())*Math.max(.15,1-y/1100)
    c.beginPath()
    c.arc(x,y,rand()**3*1.95+.32,0,TAU)
    c.fill()
  }
  c.canvas.className='atmosphere'
  c.canvas.setAttribute('aria-hidden','true')
  return c.canvas
}
function coordinates(flipped) {
  const c=canvas(2048),center=1024,step=2048/8.7
  c.textAlign='center';c.textBaseline='middle'
  c.fillStyle='#ffdc95'
  c.font='bold 45px Georgia, serif'
  for(let i=0;i<8;i++) {
    const v=(i-3.5)*step+center
    for(const d of [-1,1]) {
      c.fillText('abcdefgh'[flipped?7-i:i],v,center+d*step*4.156)
      c.fillText(String(flipped?i+1:8-i),center+d*step*4.156,v)
    }
  }
  return mapFrom(c)
}
export function createTable(scene) {
  const brass=new T.MeshStandardMaterial({color:0xe9ba67,metalness:.78,roughness:.27})
  const ebony=new T.MeshStandardMaterial({color:0x081b22,metalness:.55,roughness:.37})
  const glass=new T.MeshBasicMaterial({color:0x58ffe5,toneMapped:false})
  function mesh(geo,mat,y=0) {
    const obj=new T.Mesh(geo,mat)
    obj.position.y=y
    scene.add(obj)
    return obj
  }
  function layer(width,height,y,mat,bevel=.015) {
    const a=width/2-bevel,r=.09
    const s=new T.Shape()
    s.moveTo(a-r,a)
    s.lineTo(r-a,a);s.quadraticCurveTo(-a,a,-a,a-r)
    s.lineTo(-a,r-a);s.quadraticCurveTo(-a,-a,r-a,-a)
    s.lineTo(a-r,-a);s.quadraticCurveTo(a,-a,a,r-a)
    s.lineTo(a,a-r);s.quadraticCurveTo(a,a,a-r,a)
    const geo=new T.ExtrudeGeometry(s,{depth:height,bevelSize:bevel,bevelThickness:bevel,bevelSegments:3})
    return mesh(geo.rotateX(-Math.PI/2),mat,y-height)
  }
  const bounce=mesh(new T.PlaneGeometry(10.03,10.03).rotateX(-Math.PI/2),new T.MeshBasicMaterial({
    map:underlight(),transparent:true,opacity:.48,toneMapped:false,depthWrite:false
  }),-.453)
  bounce.renderOrder=-2
  layer(8.52,.135,-.288,ebony,.035)
  layer(8.66,.038,-.247,glass,.009)
  layer(8.62,.1,-.146,ebony,.028)
  layer(8.74,.026,-.12,brass,.012)
  layer(8.69,.06,-.045,ebony,.028)
  layer(8.59,.01,-.025,brass,.011)
  layer(8.53,.009,-.018,ebony,.011)
  layer(8.086,.008,-.009,brass,.005)
  const surface=mesh(new T.PlaneGeometry(8,8).rotateX(-Math.PI/2),
    new T.MeshStandardMaterial({map:marble(),roughness:.49,metalness:.11,envMapIntensity:.28}))
  surface.receiveShadow=true
  const signs=mesh(new T.PlaneGeometry(8.7,8.7).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:coordinates(false),transparent:true,depthWrite:false,toneMapped:false}),.003)
  const shadowMat=new T.MeshBasicMaterial({map:contactMap(),transparent:true,depthWrite:false,toneMapped:false})
  const contactPlane=new T.PlaneGeometry(1.34,1.34).rotateX(-Math.PI/2)
  let flipped=false
  return {
    contact:()=>mesh(contactPlane,shadowMat,.008),
    setSide(side) {
      if(side===flipped) return
      flipped=side
      signs.material.map.dispose()
      signs.material.map=coordinates(side)
    }
  }
}
function overlayMap(kind) {
  const c=canvas(128)
  const colors={selected:'#ffe388',check:'#ff454a',last:'#f6c361',mark:'#ffad34',target:'#39ffce',
    capture:'#ff7751',hover:'#fff6ce',focus:'#50cffe'}
  const color=colors[kind]
  if(kind==='target') {
    for(const [r,shade] of [[19,'#123b3b'],[14,color]]) {
      c.beginPath();c.arc(64,64,r,0,TAU);c.fillStyle=shade;c.fill()
    }
  } else {
    c.fillStyle=color
    c.globalAlpha=kind==='hover'?.12:kind==='last'?.44:.37
    c.fillRect(0,0,128,128)
    c.globalAlpha=1
    c.lineWidth=kind==='hover'?3:7
    c.shadowBlur=12;c.shadowColor=c.strokeStyle=color
    if(kind==='capture'||kind==='selected') {
      c.beginPath();c.arc(64,64,55,0,TAU);c.stroke()
    } else c.strokeRect(4,4,120,120)
  }
  return mapFrom(c)
}

export function markers(scene) {
  const geo=new T.PlaneGeometry(.995,.995).rotateX(-Math.PI/2)
  const materials=new Map()
  const items=[]
  let index=0
  return {
    reset(){index=0;for(const m of items)m.visible=false},
    put(kind,x,z) {
      if(!materials.has(kind)) materials.set(kind,new T.MeshBasicMaterial({
        map:overlayMap(kind),toneMapped:false,transparent:true,depthWrite:false
      }))
      let plane=items[index++]
      if (!plane) {
        plane=new T.Mesh(geo,materials.get(kind))
        items.push(plane);scene.add(plane)
      }
      plane.renderOrder=index
      plane.material=materials.get(kind)
      plane.visible=true
      plane.position.set(x,.012,z)
    }
  }
}
