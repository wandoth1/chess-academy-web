import * as T from '../vendor/three.module.min.js'
import {makeArt} from './hall-art.js'

const floorY = -.13, side = 8.45, end = 14.4, bay = 4.8
const tau = 2 * Math.PI
const both = [-1, 1]
const mainWindow = {half:2.8, sill:.94, spring:6.04, rise:4.1}
const sideWindow = {half:1.55, sill:1.12, spring:4.8, rise:2.52}
const stone = 0xb7ae9f, pale = 0xd0bea4, ash = 0x918991, dark = 0x48424a
const brass = 0xc98d42, gold = 0xf2bc68, iron = 0x41323a
const uv = [[0,0],[1,0],[1,1],[0,1]]
const at = (x,y,z) => [x,y,z]
const translate = (p,x,y,z) => (u,v,w) => p(u+x,v+y,w+z)
const clamp = x => Math.max(0, Math.min(1,x))

// The structure is static. Bake the local bounce from the windows and the
// firelight into the vertices rather than running a collection of point lights.
function illumination(x,y,z) {
  x = Math.abs(x)
  z = Math.abs(z)
  const base = clamp((y + .7) * .75)
  const k = .46 + base * .25 - clamp((y-6)/6) * .35
  const hearth = (x-2.91)**2 + (z-12.67)**2
  const torch = 1/(.64 + hearth + (y-1.6)**2)
    + 1/(.62 + (x-6.88)**2 + (z-bay*Math.min(2,Math.round(z/bay)))**2 + (y-2.48)**2)
  const blue = .82/(1 + .21*(end-z)**2 + .12*x*x + .04*(y-4)**2) +
    .5/(1 + (side-x)**2 + .08*(y-4)**2) + .018*Math.max(0,x-5)
  let ao = 1
  if (y<.2) {
    const pier = (x-7.6)**2 + (z-bay*Math.round(z/bay))**2
    const buttress = (x-3.59)**2 + (z-13.76)**2
    ao -= .92/(1 + 1.45*Math.min(pier,buttress,1.8*hearth))
  }
  return [ao*(k*.72 + torch*6.4), ao*(k*.88 + torch*1.72 + .26*blue), ao*(k*1.21 + torch*.21 + blue)]
}

// Emit indexed quads to one geometry per material. Local u and depth axes
// always follow the wall, so a bay is shared by all four elevations.
class Batch {
  constructor(material, tile = 0) {
    this.material = material
    this.tile = tile
    this.positions = []
    this.uvs = []
    this.colors = []
    this.indices = []
    this.palette = new Map()
  }
  face(points,tint,coords) {
    const start = this.positions.length / 3
    if (!coords && this.tile) {
      // Dominant-plane projection keeps stone grain the same size on the
      // shafts, voussoirs and ribs, including their narrow bevels.
      const [a,b,c] = points
      const u = b[0]-a[0], v = b[1]-a[1], w = b[2]-a[2]
      const x = c[0]-a[0], y = c[1]-a[1], z = c[2]-a[2]
      const nx = Math.abs(v*z-w*y), ny = Math.abs(w*x-u*z), nz = Math.abs(u*y-v*x)
      const i = nx>nz && nx>ny ? 2 : 0, j = ny>nx && ny>nz ? 2 : 1
      coords = points.map(p=>[p[i]/this.tile,p[j]/this.tile])
    }
    for (let i=0; i<points.length; i++) {
      const p = points[i]
      const color = Array.isArray(tint) ? tint[i] : tint
      if (!this.palette.has(color)) this.palette.set(color,new T.Color(color))
      const c = this.palette.get(color)
      const [r,g,b] = this.tile ? illumination(...p) : [1,1,1]
      this.positions.push(...p)
      this.colors.push(r*c.r,g*c.g,b*c.b)
      this.uvs.push(...(coords || uv)[i])
    }
    this.indices.push(start,start+1,start+2)
    if (points.length === 4) this.indices.push(start,start+2,start+3)
  }
  mesh(name) {
    const g = new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uvs,2))
    g.setIndex(this.indices)
    if (this.tile) g.computeVertexNormals()
    // Drop the temporary JS buffers. Only the typed arrays are needed for
    // rendering or a future WebGL context restore.
    this.positions = this.uvs = this.colors = this.indices = null
    const m = new T.Mesh(g,this.material)
    m.name = name
    return m
  }
}

// A Gothic arch is two intersecting circular arcs. Offset the radius along
// each moulding, keeping its tip on-axis even on very narrow lancets.
function arch({half,spring,rise}, sideSign, t, offset = 0) {
  const centre = .5*(rise*rise/half-half)
  const r = half + centre + offset
  const a = t * Math.acos(centre/r)
  return [sideSign*(r*Math.cos(a)-centre),spring+r*Math.sin(a)]
}

function surfaces(art) {
  const lit = (map, tile, options) => new Batch(new T.MeshLambertMaterial({
    map, side:T.DoubleSide, vertexColors:true, ...options
  }),tile)
  const light = (map,intensity) => new Batch(new T.MeshBasicMaterial({
    map, color:new T.Color(intensity,intensity,intensity), side:T.DoubleSide, vertexColors:true
  }))
  return {
    ashlar:lit(art.wall,5.25),
    carving:lit(art.limestone,1.75),
    flags:lit(art.paving,5.4),
    brocade:lit(art.banner,1,{emissiveMap:art.banner,emissive:0x9c5e40}),
    rose:light(art.rose,1.74),
    stained:light(art.lancets,1.34),
    inlay:light(null,.87)
  }
}

export function createHall(scene,{low = false} = {}) {
  const hall = new T.Group()
  hall.name = 'Hall of the Knights'
  const art = makeArt(low)
  const batches = surfaces(art)
  const {ashlar, carving, flags, brocade, rose, stained, inlay} = batches
  const flames = []
  const round = low ? 8 : 12

  function box(p, x,y,d,w,h,b, tint) {
    const a=x-w/2, z=x+w/2, top=y+h, f=d+b
    const l=p(a,y,d), r=p(z,y,d), L=p(a,top,d), R=p(z,top,d)
    const v=p(a,y,f), w0=p(z,y,f), V=p(a,top,f), W=p(z,top,f)
    for (const q of [[v,w0,W,V],[l,v,V,L],[w0,r,R,W],[L,V,W,R],[l,r,w0,v],[l,L,R,r]])
      carving.face(q,tint)
  }

  // Profiles run bottom to top. Each level carries the material of the
  // bevel just below it. Repeated heights form the underside of an overhang.
  function turned([x,y,z],profile,n=round) {
    const ring = ([r,h]) => Array.from({length:n}, (_,i)=>{
      const a = (i+.5)*tau/n
      return [x+r*Math.cos(a),y+h,z+r*Math.sin(a)]
    })
    let last = ring(profile[0])
    for (let j=1; j<profile.length; ++j) {
      const next = ring(profile[j])
      for (let i=0; i<n; ++i) {
        const k=(i+1)%n
        carving.face([last[i],last[k],next[k],next[i]],profile[j][2])
      }
      last=next
    }
  }

  function rib(path,r,shade,n=low?4:6) {
    const pts=path.map(p=>new T.Vector3(...p))
    let previous, horizontal
    for (let i=0; i<pts.length; ++i) {
      const axis=pts[Math.min(i+1,pts.length-1)].clone().sub(pts[Math.max(0,i-1)]).normalize()
      if (!horizontal) horizontal=new T.Vector3(0,0,1)
      if (Math.abs(horizontal.dot(axis)) > .99) horizontal.set(1,0,0)
      const vertical=axis.clone().cross(horizontal).normalize()
      horizontal=vertical.clone().cross(axis).normalize()
      const current=Array.from({length:n},(_,k)=>{
        const a=tau*(k+.5)/n
        return pts[i].clone().addScaledVector(horizontal,r*Math.cos(a))
          .addScaledVector(vertical,r*Math.sin(a)).toArray()
      })
      if (previous) for (let j=0; j<n; ++j)
        carving.face([previous[j],previous[(j+1)%n],current[(j+1)%n],current[j]],shade)
      previous=current
    }
  }

  function pier([x,y,z]) {
    const centre=[x,y,z]
    turned(centre,[
      [.79,floorY], [.79,.13,ash], [.69,.25,stone], [.66,.3,dark],
      [.66,.64,ash], [.62,.71,pale], [.58,.74,dark], [.6,.8,stone],
      [.5,.9,stone], [.49,2.4,stone], [.48,4.36,stone], [.48,5.16,stone],
      [.54,5.23,pale], [.54,5.31,dark], [.53,5.35,brass],
      [.68,5.61,ash], [.73,5.7,pale], [.72,5.74,dark], [.81,5.82,pale],
      [.81,5.96,stone], [.72,6.03,dark], [.72,6.12,ash]
    ],8)
    for (let i=0; i<4; ++i) {
      const a=i*tau/4
      const pos = [x+.48*Math.cos(a),y,z+.48*Math.sin(a)]
      turned(pos,[
        [.205,.66],[.205,.83,pale],[.15,.93,ash],[.148,2.36,pale],
        [.148,5.11,pale],[.2,5.16,stone],[.2,5.24,brass],[.18,5.28,dark],
        [.24,5.57,pale],[.26,5.64,stone]
      ],low?5:8)
      if (!low) turned(pos,[[.15,3.54],[.16,3.58,brass],[.16,3.63,dark],[.15,3.66,brass]],8)
    }
  }

  function archivolt(p, spec, profile, segments, legs) {
    for (const sign of both) {
      const levels=legs?[-1]:[]
      for (let j=0; j<=segments; ++j) levels.push(j/segments)
      let last
      for (const t of levels) {
        const strip=profile.map(([extra,depth])=>{
          const [x,y] = t<0 ? [sign*(spec.half+extra),spec.sill] : arch(spec,sign,t,extra)
          return p(x,y,depth)
        })
        if (last) for (let k=1; k<strip.length; ++k) {
          const color=profile[k][2]
          const tint=color===stone && t>0 && Math.round(t*segments)%3===0 ? 0xa59c92 : color
          carving.face([last[k-1],strip[k-1],strip[k],last[k]],tint)
        }
        last=strip
      }
    }
  }

  function tracery(p,spec) {
    archivolt(p,spec,[[0,.054],[.022,.19,dark],[.056,.21,stone],[.084,.07,ash]],low?4:7,true)
  }

  function glazing(p, main, narrow=false) {
    const s=main?mainWindow:narrow?{half:.87,sill:1.03,spring:4.81,rise:1.76}:sideWindow
    const {half,sill,spring,rise}=s
    const depth=.035
    const sheet=main?rose:stained
    const t=main?0xffffff:narrow?0xb7bcda:0xd9e2ff
    const glass = pts=>sheet.face(pts.map(([x,y])=>p(x,y,depth)),t,
      pts.map(([x,y])=>[.5+.5*x/half,(y-sill)/(spring+rise-sill)]))
    glass([[-half,sill],[half,sill],[half,spring],[-half,spring]])
    const segments=low?7:13
    for (const sign of both) for (let j=0; j<segments; ++j)
      glass([[0,spring],arch(s,sign,j/segments),arch(s,sign,(j+1)/segments)])
    archivolt(p,s,[
      [0,.03],[.04,.21,dark],[.1,.24,brass],[.15,.31,pale],
      [.21,.27,ash],[.27,.39,stone],[.38,.35,stone],[.44,.01,ash]
    ],segments,true)
    box(p,0,sill-.19,.005,2*half+.98,.18,.46,stone)
    box(p,0,sill-.25,.005,2*half+.82,.06,.36,dark)
    const w=2*half, h=spring+rise-sill
    // Coordinates in the painted glass elevation.
    const dw=main?560:320, dh=main?920:640, n=main?3:2
    const bottom=sill+.01
    for(let i=0;i<n;++i) {
      const x=w*((i+.5)/n-.5)
      const spec={half:half/n-.055,sill:bottom,spring:bottom+h*(1-(main?558:322)/dh),
        rise:h*(main?110:98)/dh}
      tracery(translate(p,x,0,0),spec)
    }
    const cy=sill+h*(1-(main?336:176)/dh)
    const rx=w*(main?184:79)/dw, ry=h*(main?184:79)/dh
    const ring=(depth,r)=>Array.from({length:(main?2:1)*(low?14:22)+1},(_,i)=>{
      const a=i*tau/((main?2:1)*(low?14:22))
      return p((rx+r)*Math.cos(a),cy+(ry+r)*Math.sin(a),depth)
    })
    rib(ring(.13,0),main ? .09 : .055,dark)
    rib(ring(.18,.01),main ? .05 : .028,brass)
    if (main) {
      for (let i=0;i<12;i++){
        const a=(i+.5)*tau/12
        rib([.48,1.8].map(r=>p(r*Math.cos(a),cy+r*Math.sin(a),.12)),.026,ash,4)
      }
    }
  }

  function banner(p,w,top,bottom,d) {
    box(p,0,top,d-.08,w+.53,.075,.075,brass)
    for (const sign of both) {
      turned(p(sign*(w/2+.24),top,d-.04),
        [[.012,-.09],[.091,.02,brass],[.01,.16,gold]],6)
      box(p,sign*(w/2-.06),top-.03,0,.088,.09,d,iron)
    }
    const nx=low?18:32, ny=low?6:11
    function point(u,v) {
      const t=1-v, a=(u-.5)*Math.PI
      const x=w*(u-.5) + Math.sin(2*tau*t+.4)*.045*t
      const y=top+.03-(top-bottom)*t + Math.abs(u-.5)*w*.51*t**5 - .08*Math.cos(a)**2
      const fold=.102*Math.sin(4*tau*u + t*.81) + .043*Math.sin(7*tau*u - t*.91)
      return p(x,y,d + .05 + fold*(.52+t*.53) + .2*t*Math.cos(a))
    }
    for (let j=0;j<ny;j++) for(let i=0;i<nx;i++) {
      const coords=[[i/nx,j/ny],[(i+1)/nx,j/ny],[(i+1)/nx,(j+1)/ny],[i/nx,(j+1)/ny]]
      const tint=coords.map(([u])=>Math.sin(4*tau*u)<-.4?0xb7aabd:0xffffff)
      brocade.face(coords.map(([u,v])=>point(u,v)),tint,coords)
    }
  }

  function brazier(p, standing) {
    const y=standing?1.52:2.39
    if (standing) {
      turned(p(0,0,0),[[.51,floorY],[.51,.055,dark],[.44,.14,pale],[.38,.2,ash],
        [.33,.32,stone],[.23,.38,brass],[.21,.85,ash],[.27,.95,stone],[.27,1.04,brass]],8)
    } else {
      rib([p(0,y-.74,-.08),p(0,y-.6,.01),p(0,y-.28,.01)],.073,iron)
      box(p,0,y-.81,-.15,.18,.39,.14,brass)
    }
    const r=standing ? .39 : .254
    turned(p(0,y,0),[
      [r*.47,-.5],[r*.46,-.39,iron],[r*.72,-.34,brass],[r*.51,-.27,dark],
      [r*.9,-.15,iron],[r*1.05,-.13,brass],[r*1.05,-.07,gold],[r*.93,-.055,dark],
      [r,-.025,brass],[r,0,iron],[.03,-.05,iron]
    ],round)
    for(let i=0;i<6;i++) {
      const a=i*tau/6
      const along=(f,t)=>p(r*f*Math.cos(a),y+t,r*f*Math.sin(a))
      if (!low) rib([along(.54,-.27),along(1.09,-.09),along(1.06,.12)],.026,brass,4)
      inlay.face([along(0,.01),along(.91,.018),p(r*.91*Math.cos(a+tau/6),y+.018,r*.91*Math.sin(a+tau/6))],
        0xffc257)
    }
    flames.push({p:p(0,y+.018,0),size:standing?2.54:2.08})
  }

  function elevation(p, width) {
    const rows=[floorY,.14,.6,1.44,2.4,3.8,5.75,7.6,9.9,12.95]
    const segments=Math.ceil(width/.61)
    const grey=(i,j)=>{
      const edge= i===0 || i===segments
      if (j===0) return 0x3f3a43
      if (j===1 || edge) return 0x665f65
      return 0x988f8b
    }
    for (let j=0;j<rows.length-1;j++) for (let i=0;i<segments;i++) {
      const x=width*(i/segments-.5), right=x+width/segments
      ashlar.face([p(x,rows[j],0),p(right,rows[j],0),p(right,rows[j+1],0),p(x,rows[j+1],0)],
        [grey(i,j),grey(i+1,j),grey(i+1,j+1),grey(i,j+1)])
    }
    box(p,0,floorY,.01,width,.53,.215,ash)
    box(p,0,.4,.01,width,.092,.25,stone)
    box(p,0,.49,.01,width,.067,.2,dark)
    box(p,0,.56,.01,width,.06,.22,pale)
  }

  function chancel(p) {
    elevation(p,2*side)
    glazing(p,true)
    archivolt(p,{half:3.58,sill:.5,spring:6.16,rise:4.98},[
      [0,0],[.09,.65,ash],[.22,.75,pale],[.34,.69,stone],[.42,.02,dark]
    ],low?10:17,false)
    for (const sign of both) {
      pier(p(sign*3.59,0,.64))
      const nave=translate(p,sign*6.92,0,0)
      glazing(nave,false,true)
      const standard=translate(p,sign*4.97,0,0)
      box(standard,0,.68,0,1.63,7.9,.16,ash)
      banner(standard,1.77,7.38,1.34,.63)
      brazier(translate(p,sign*2.91,0,1.73),true)
    }
  }

  function aisle(p) {
    for(let i=-3;i<3;i++) {
      const place=translate(p,(i+.5)*bay,0,0)
      elevation(place,bay)
      if (Math.abs(i+.5)===1.5) {
        archivolt(place,sideWindow,[[0,.03],[.1,.29,dark],[.22,.39,stone],[.34,.03,ash]],8,true)
        banner(place,2.35,6.42,1.02,.54)
      } else {
        glazing(place,false)
      }
      archivolt(place,{half:2.25,spring:5.94,rise:2.66},[
        [0,0],[.04,.57,dark],[.11,.81,ash],[.2,.89,stone],[.27,.85,pale],
        [.35,.96,ash],[.57,.96,stone],[.69,0,ash]
      ],low?7:13,false)
    }
    for (let i=-3;i<=3;i++){
      pier(p(i*bay,0,.85))
      if(Math.abs(i)<3) brazier(translate(p,i*bay,0,1.57),false)
    }
  }

  function vault() {
    // Intersecting transverse and longitudinal pointed profiles. The diagonal
    // ribs and the central boss use the very same height field as the masonry.
    const span=7.6
    function point(u,v,center,drop=0) {
      const a=Math.pow(Math.max(0,1-Math.abs(u)),.58)
      const b=Math.pow(Math.max(0,1-Math.abs(v)),.58)
      return [span*u,6.05+6.32*a+2.7*(1-a)*b-drop,center+v*bay/2]
    }
    const nx=low?14:24, nz=low?6:10
    for (let k=-3;k<3;k++){
      const centre=(k+.5)*bay
      const pos=(u,v)=>point(u,v,centre)
      for(let i=0;i<nx;i++) for(let j=0;j<nz;j++) {
        const a=i*2/nx-1,b=j*2/nz-1
        ashlar.face([pos(a,b),pos(a+2/nx,b),pos(a+2/nx,b+2/nz),pos(a,b+2/nz)],0x756e76)
      }
      for(const sign of both) {
        for(const z of both) {
          const path=Array.from({length:nx/2+1},(_,i)=>{
            const q=1-2*i/nx
            return point(sign*q,z*q,centre,.117)
          })
          rib(path,.135,pale)
        }
        const path=Array.from({length:nx/2+1},(_,i)=>point(sign*(1-2*i/nx),-1,centre,.19))
        rib(path,.255,stone,8)
        if (!low) rib(path.map(([x,y,z])=>[x,y-.128,z]),.16,ash)
      }
      turned([0,11.93,centre],[
        [.04,0],[.22,.046,brass],[.35,.15,gold],[.38,.26,stone],[.27,.51,dark]
      ],8)
    }
    rib([[0,12.23,-end],[0,12.23,end]],.15,stone)
  }

  function floor() {
    const nx=low?24:40, nz=low?42:68
    const location=(i,j)=>[side*(2*i/nx-1),floorY,end*(2*j/nz-1)]
    function shade([x,,z]) {
      const dx=side-Math.abs(x), dz=end-Math.abs(z)
      if(dx<.96 || dz<.6) return 0x53494b
      if (Math.abs(x)>5.8 || Math.abs(z)>11.8) return 0x887f7f
      return 0x9b9798
    }
    for (let i=0;i<nx;++i) for(let j=0;j<nz;++j) {
      const p=[location(i,j),location(i+1,j),location(i+1,j+1),location(i,j+1)]
      flags.face(p,p.map(shade))
    }
    for (const sign of both) {
      const p = (u,y,w)=>at(sign*(5.72+w),floorY+y,u)
      box(p,0,.001,0,end*2,.002,.25,dark)
      for (const z of [.02,.202]) box(p,0,.003,z,end*2,.002,.024,brass)
    }
    for (const z of [-10.8,10.8]) {
      const strip=(u,y,v)=>at(u,floorY+y,z+v)
      box(strip,0,.001,0,11.44,.002,.25,dark)
      for(const v of [.02,.202]) box(strip,0,.003,v,11.44,.002,.024,brass)
    }
  }

  floor()
  vault()
  for (const sign of both) {
    chancel((u,y,d)=>[sign*u,y,sign*(end-d)])
    aisle((u,y,d)=>[sign*(side-d),y,sign*u])
  }
  for(const [name,batch] of Object.entries(batches)) {
    const mesh=batch.mesh('Hall · '+name)
    mesh.receiveShadow = batch===flags
    hall.add(mesh)
  }
  const fire=firelight(flames)
  hall.add(fire)
  hall.userData.update=seconds=>{fire.material.uniforms.clock.value=seconds}
  scene.add(hall)
  return hall
}

// Camera-facing flames and their soft aureoles share one draw call. All of
// the motion comes from the caller's clock, including pausing or seeking.
function firelight(flames) {
  const pos=[],sizes=[],tex=[],indices=[]
  flames.forEach(({p,size},i)=>{
    for (const corner of uv) {
      pos.push(...p)
      sizes.push(size,i*2.39)
      tex.push(...corner)
    }
    const a=4*i
    indices.push(a,a+1,a+2,a,a+2,a+3)
  })
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('flare',new T.Float32BufferAttribute(sizes,2))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
  geometry.setIndex(indices)
  const material=new T.ShaderMaterial({
    uniforms:{clock:{value:0}},
    vertexShader:`
      attribute vec2 flare;
      varying vec2 coord;
      varying float phase;
      void main() {
        vec4 p=modelViewMatrix*vec4(position,1.);
        p.xy+=(uv-vec2(.5,.4))*flare.x;
        gl_Position=projectionMatrix*p;
        coord=uv-.5;
        phase=flare.y;
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying float phase;
      uniform float clock;
      void main() {
        float t=clock*5.+phase;
        float flicker=.84+.1*sin(t*1.53)+.06*cos(t*2.28);
        float radius=length(coord);
        float halo=pow(max(0.,1.-2.*radius),4.)*.52*flicker;
        float height=(coord.y+.105)*3.3;
        float tip=clamp(height,0.,1.);
        float lip=.080*(1.-tip)*(.8+.2*sin(t+tip*16.));
        float bend=sin(tip*8.-t)*tip*.036 + cos(t*.91)*.01;
        float shaft=abs(coord.x+bend)/max(.002,lip);
        float tongue=1.-smoothstep(.72,1.08,shaft*shaft+pow(abs(height-.31)*1.69/flicker,2.));
        float ember=1.-smoothstep(.0,.13,length((coord+vec2(bend,.06))*vec2(1.38,.8)));
        vec3 heat=vec3(1.,.165,.013)+vec3(1.6,.75,.10)*tongue+vec3(1.2,1.35,.8)*ember;
        float alpha=clamp(halo + tongue*.88 + ember*.8,0.,1.);
        gl_FragColor=vec4(heat,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Hall · fire'
  mesh.renderOrder=2
  return mesh
}
