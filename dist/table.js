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
function surfaceMap(finish) {
  const wood=finish==='walnut'
  // 4×4 book-matched veneers, repeated in both directions. Each tile still
  // has 128 samples per edge while the generation cost is one quarter.
  const size=512,tile=size/4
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
  const base=wood?[[220,176,119],[105,56,35]]:
    finish==='alabaster'?[[211,215,216],[57,70,94]]:[[191,186,162],[20,75,73]]
  for (let y=0;y<size;y++) {
    for(let x=0;x<size;x++) {
      const col=Math.floor(x/tile),row=Math.floor(y/tile)
      const dark=(col+row)%2
      const offset=31*col+19*row
      const u=x/tile*1.54+offset,v=y/tile*1.92-offset
      const edgeX=x%tile,edgeY=y%tile
      const bevel=edgeX===0||edgeY===0?12:edgeX===tile-1||edgeY===tile-1?-18:0
      let f=4*(random()-.5)+bevel
      if(wood) {
        // Quarter-sawn strips, alternating the direction of the cut.
        const along=dark?u:v,across=dark?v:u
        const grain=across+.13*noise(across*2,along*.6)+.02*noise(across*7,along*2)
        f+=18*noise(grain*8,along*.46)+11*noise(grain*27,along*1.8)
        f+=3*Math.sin(grain*61)+2*Math.sin(grain*113)
      } else {
        const cloud=noise(u,v)+.48*noise(u*3.1,v*3.1)+.19*noise(u*9,v*9)
        const vein=Math.abs(noise(u*.62+cloud*.3,v*.7+u*.88+cloud*.4))
        f+=cloud*(dark?24:13)+Math.max(0,1-vein*38)*(dark?17:-14)
      }
      const i=(y*size+x)*4
      for(let j=0;j<3;j++) pixels.data[i+j]=base[dark][j]+f
      pixels.data[i+3]=255
    }
  }
  ctx.putImageData(pixels,0,0)
  const map=mapFrom(ctx)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.repeat.set(2,2)
  return map
}

// The grain follows local carving coordinates, so it travels with the model.
export function polishMap(finish) {
  const n=128,bytes=new Uint8Array(4*n*n)
  const wood=finish==='walnut',stone=finish==='alabaster'
  const random=rng(391)
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const u=x/n*TAU,v=y/n*TAU
    const bands=wood?Math.sin(17*u+2*Math.cos(v)+Math.sin(5*u+v)) :
      Math.cos(5*u-3*v+Math.sin(2*u+3*v)+Math.cos(v))
    const grain=(1-bands)*(wood?.079:stone?.035:.013)+random()*(wood?.08:.027)
    const i=4*(y*n+x)
    bytes[i]=255-230*grain
    bytes[i+1]=255-255*grain
    bytes[i+2]=255-(stone?200:298)*grain
    bytes[i+3]=255
  }
  const map=new T.DataTexture(bytes,n,n,T.RGBAFormat,T.UnsignedByteType)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}
function contactMap() {
  const ctx=canvas(128)
  const light=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [stop,alpha] of [[0,.74],[.42,.54],[.53,.24],[.7,.07],[1,0]]) light.addColorStop(stop,'rgba(8,12,17,'+alpha+')')
  ctx.fillStyle=light;ctx.fillRect(0,0,128,128)
  return mapFrom(ctx)
}
function felt() {
  const c=canvas(256),random=rng(1278)
  const pixels=c.createImageData(256,256)
  for(let i=0;i<pixels.data.length;i+=4) {
    const l=183+Math.floor(random()*62)
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=l
    pixels.data[i+3]=255
  }
  c.putImageData(pixels,0,0)
  const map=mapFrom(c)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.repeat.set(24,24)
  return map
}
function occlusion() {
  const c=canvas(512)
  c.fillStyle='#030509'
  c.shadowColor='#030509'
  c.shadowBlur=25
  c.fillRect(48,48,416,416)
  return mapFrom(c)
}
// Four strips sharing a single two-row glyph atlas instead of a transparent
// 2048-square canvas. Only the two text rows change when rotating the board.
function coordinates() {
  const c=canvas(1536,112)
  const map=mapFrom(c)
  const pos=[],uv=[],indices=[]
  function label(x,z,i,j) {
    const k=pos.length/3,dx=.144,dz=.145
    pos.push(x-dx,0,z-dz,x+dx,0,z-dz,x-dx,0,z+dz,x+dx,0,z+dz)
    indices.push(k,k+2,k+1,k+1,k+2,k+3)
    const center=(i+.5)/8,half=28/1536
    const v=1-j*.5
    uv.push(center-half,v,center+half,v,center-half,v-.5,center+half,v-.5)
  }
  for(let i=0;i<8;i++) for(const d of [-1,1]) {
    label(i-3.5,d*4.156,i,0)
    label(d*4.156,i-3.5,i,1)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  let current
  function redraw(flipped) {
    if(flipped===current) return
    current=flipped
    c.clearRect(0,0,c.canvas.width,c.canvas.height)
    c.textAlign='center';c.textBaseline='middle'
    c.fillStyle='#ffedbf'
    c.strokeStyle='#181811'
    c.lineWidth=4
    c.font='bold 46px Arial, sans-serif'
    for(let i=0;i<8;i++) {
      const x=(i+.5)*192
      for(const [text,y] of [['abcdefgh'[flipped?7-i:i],25],[String(flipped?i+1:8-i),86]]) {
        c.strokeText(text,x,y)
        c.fillText(text,x,y)
      }
    }
    map.needsUpdate=true
  }
  redraw(false)
  return {geo,map,redraw}
}
const palettes={
  classic:{cloth:0x11393b,frame:0x091b22,edge:0xe9ba67},
  walnut:{cloth:0x4c2b1f,frame:0x432318,edge:0xe5ac67},
  alabaster:{cloth:0x263552,frame:0x172039,edge:0xb1c3de}
}
export function createTable(scene,finish='classic',low=false) {
  const palette=palettes[finish]
  const brass=new T.MeshStandardMaterial({color:palette.edge,metalness:.78,roughness:.27})
  const ebony=new T.MeshStandardMaterial()
  function finishFrame(name) {
    const wood=name==='walnut'
    ebony.color.setHex(palettes[name].frame)
    ebony.metalness=wood?.08:.55
    ebony.roughness=wood?.44:.37
    brass.roughness=wood?.32:.27
  }
  finishFrame(finish)
  const feltMat=new T.MeshStandardMaterial({map:felt(),color:palette.cloth,
    roughness:1,metalness:0,envMapIntensity:.12})
  const surfaces=new Map()
  function veneer(name) {
    if(!surfaces.has(name)) surfaces.set(name,surfaceMap(name))
    return surfaces.get(name)
  }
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
    const geo=new T.ExtrudeGeometry(s,{depth:height,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2,curveSegments:5})
    return mesh(geo.rotateX(-Math.PI/2),mat,y-height)
  }
  const desk=mesh(new T.PlaneGeometry(60,60).rotateX(-Math.PI/2),feltMat,-.475)
  desk.receiveShadow=true
  const shade=mesh(new T.PlaneGeometry(10.64,10.64).rotateX(-Math.PI/2),new T.MeshBasicMaterial({
    map:occlusion(),transparent:true,opacity:.84,toneMapped:false,depthWrite:false
  }),-.47)
  shade.renderOrder=-2
  layer(8.52,.135,-.288,ebony,.035)
  layer(8.66,.038,-.247,brass,.009)
  layer(8.62,.1,-.146,ebony,.028)
  layer(8.74,.026,-.12,brass,.012).castShadow=true
  layer(8.69,.06,-.045,ebony,.028)
  layer(8.59,.01,-.025,brass,.011)
  layer(8.53,.009,-.018,ebony,.011)
  layer(8.086,.008,-.009,brass,.005)
  // Four inlaid corner lozenges sit flush with the numbered surround.
  const diamonds=new T.InstancedMesh(new T.OctahedronGeometry(.098),brass,4)
  for(let i=0;i<4;i++) {
    const x=(i%2?1:-1)*4.15,z=(i>1?1:-1)*4.15
    diamonds.setMatrixAt(i,new T.Matrix4().makeScale(1,.17,1).setPosition(x,-.004,z))
  }
  scene.add(diamonds)
  const surface=mesh(new T.PlaneGeometry(8,8).rotateX(-Math.PI/2),
    new T.MeshStandardMaterial({map:veneer(finish),roughness:finish==='walnut'?.61:.49,metalness:finish==='walnut'?.03:.11,envMapIntensity:.28}))
  surface.receiveShadow=true
  const labels=coordinates()
  mesh(labels.geo,new T.MeshBasicMaterial({map:labels.map,transparent:true,depthWrite:false,toneMapped:false}),.003)
  const shadowMat=new T.MeshBasicMaterial({map:contactMap(),transparent:true,depthWrite:false,toneMapped:false})
  const contactPlane=new T.PlaneGeometry(1.34,1.34).rotateX(-Math.PI/2)
  const contacts=new T.InstancedMesh(contactPlane,shadowMat,32)
  contacts.count=0
  contacts.frustumCulled=false
  scene.add(contacts)
  const matrix=new T.Matrix4()
  return {
    setSide:labels.redraw,
    clear(){contacts.count=0},
    contact(x,z,scale,height=0,base=0) {
      // As a piece lifts, the crisp contact shadow shrinks and the lit
      // surface receives the more distant directional shadow.
      const size=scale*Math.max(.1,1-height*1.6)
      matrix.makeScale(size,1,size).setPosition(x,base+.008,z)
      contacts.setMatrixAt(contacts.count++,matrix)
      contacts.instanceMatrix.needsUpdate=true
    },
    configure(next,compact) {
      if(next===finish && low===compact) return
      const p=palettes[next]
      if(next!==finish) {
        brass.color.setHex(p.edge)
        finishFrame(next)
        feltMat.color.setHex(p.cloth)
      }
      finish=next
      low=compact
      surface.material.map=veneer(finish)
      surface.material.roughness=finish==='walnut'?.61:.49
      surface.material.metalness=finish==='walnut'?.03:.11
    },
    dispose() {
      for(const map of surfaces.values()) if(map!==surface.material.map) map.dispose()
    }
  }
}
function overlayMap(kind) {
  const c=canvas(128)
  const colors={selected:'#ffe388',check:'#ff454a',last:'#f6c361',mark:'#ffad34',target:'#39ffce',
    capture:'#ff7751',hover:'#fff6ce',focus:'#50cffe',drop:'#39ffce',retry:'#ffc14d',illegal:'#ff725e'}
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
    dispose() {
      for(const plane of items) scene.remove(plane)
      for(const mat of materials.values()){mat.map.dispose();mat.dispose()}
      geo.dispose()
    },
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
