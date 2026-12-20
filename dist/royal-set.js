import * as T from './vendor/three.module.min.js'

const TAU=Math.PI*2
// Keep the index buffers. Flattening the lathed profiles into triangle soup
// used roughly five copies of every vertex and normal on the GPU.
function combine(parts) {
  const count=parts.reduce((n,g)=>n+g.attributes.position.count,0)
  const faces=parts.reduce((n,g)=>n+(g.index?.count??g.attributes.position.count),0)
  const pos=new Float32Array(count*3),norm=new Float32Array(count*3)
  const indices=count>65535?new Uint32Array(faces):new Uint16Array(faces)
  let offset=0,index=0
  for(const part of parts) {
    const {position,normal}=part.attributes
    pos.set(position.array,offset*3)
    norm.set(normal.array,offset*3)
    const source=part.index?.array
    for(let i=0;i<(source?.length??position.count);i++) indices[index++]=offset+(source?source[i]:i)
    offset+=position.count
    part.dispose()
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(pos,3))
  geo.setAttribute('normal',new T.BufferAttribute(norm,3))
  const uv=new Float32Array(count*2)
  for(let i=0;i<count;i++) {
    const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2]
    uv[i*2]=x+.39*z+.21*y
    uv[i*2+1]=y-.26*z
  }
  geo.setAttribute('uv',new T.BufferAttribute(uv,2))
  geo.setIndex(new T.BufferAttribute(indices,1))
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  return geo
}

// Small details require fewer segments than the body. Preserve every feature
// (including the bishop's slit, mane and metal accents) at either resolution.
function profiles(low) {
  const lathe=low?20:40
  const orb=(x,y,z,rx,ry=rx,rz=rx)=>{
    const n=rx<.07?(low?7:12):rx<.14?(low?12:18):(low?16:26)
    return new T.SphereGeometry(1,n,Math.ceil(n*.625)).scale(rx,ry,rz).translate(x,y,z)
  }
  const turn=(profile,scale=1)=>new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(scale*r,y)),lathe)
  const band=(r,h,w)=>new T.TorusGeometry(r,w,low?4:6,low?18:32).rotateX(Math.PI/2).translate(0,h,0)
  const raised=(shape,depth,bevel=.012)=>new T.ExtrudeGeometry(shape,{
    depth,bevelThickness:bevel,bevelSize:bevel,bevelSegments:low?1:2,curveSegments:low?6:10
  }).translate(0,0,-depth/2)
  const cut=(points,depth,bevel)=>raised(new T.Shape(points.map(([x,y])=>new T.Vector2(x,y))),depth,bevel)
  return {low,orb,turn,band,raised,cut}
}
function smoothShell(points,indices) {
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}
function horse(body,trim,detail,{low,orb}) {
  const sides=low?16:28
  // A sequence of horizontal oval sections forms the neck, jaw, muzzle and brow.
  const path=[
    [-.02,.37,.19,.15],[-.015,.43,.244,.17],[.03,.51,.217,.151],
    [.075,.63,.156,.121],[.085,.76,.14,.12],[.024,.87,.182,.148],
    [-.023,.97,.2,.153],[-.037,1.052,.17,.124],[-.045,1.101,.113,.083],[-.045,1.12,.02,.018]
  ]
  const points=[],indices=[]
  for(let i=0;i<path.length;i++){
    const [x,y,a,b]=path[i]
    for(let j=0;j<sides;j++){
      const t=TAU*j/sides
      points.push(x+a*Math.cos(t),y,b*Math.sin(t))
      const p=i*sides+j, q=i*sides+(j+1)%sides
      if(i) indices.push(p-sides,p,q,q,q-sides,p-sides)
    }
  }
  body.push(smoothShell(points,indices))
  const face=orb(0,0,0,.24,.125,.117).rotateZ(.69).translate(-.19,.88,0)
  body.push(face,orb(-.324,.76,0,.105,.094,.116))
  // Carve an arched crest out of overlapping, swept locks. A lock narrows
  // both in profile and across the poll, rather than forming a flat cutout.
  const locks=[
    [[-.048,1.083],[.064,1.141],[.171,1.07],[.225,.98],.057],
    [[.03,1.05],[.133,1.073],[.211,.991],[.26,.889],.075],
    [[.098,.99],[.204,1.012],[.253,.896],[.292,.786],.082],
    [[.123,.905],[.211,.936],[.284,.797],[.317,.683],.088],
    [[.141,.821],[.223,.825],[.287,.703],[.318,.579],.091],
    [[.161,.721],[.23,.73],[.295,.58],[.285,.48],.098],
    [[.17,.617],[.23,.641],[.272,.479],[.216,.412],.093]
  ]
  for(const [a,b,c,d,size] of locks) {
    const curve=new T.CubicBezierCurve3(...[a,b,c,d].map(([x,y])=>new T.Vector3(x,y,0)))
    const coords=[],faces=[],steps=low?5:9,cols=low?8:12
    for(let i=0;i<=steps;i++) {
      const t=i/steps,point=curve.getPoint(t),tangent=curve.getTangent(t)
      const r=size*(.78+.22*Math.sin(Math.PI*t))*(1-.98*t**2)
      for(let j=0;j<cols;j++){
        const angle=TAU*j/cols,k=r*.74*Math.cos(angle)
        coords.push(point.x-k*tangent.y,point.y+k*tangent.x,r*Math.sin(angle))
        const p=i*cols+j,q=i*cols+(j+1)%cols
        if(i) faces.push(p-cols,q-cols,q,p-cols,q,p)
      }
    }
    body.push(smoothShell(coords,faces))
  }
  for (const side of [-1,1]) {
    const ear=orb(0,0,0,.042,.105,.032)
    body.push(ear.rotateZ(.24).rotateX(side*.14).translate(-.073,1.105,side*.076))
    // Seat the almond-shaped rim and pupil on the slope of the brow.
    const eye=(rx,ry,rz,x,y,z)=>orb(0,0,0,rx,ry,rz).rotateZ(.2)
      .rotateY(-side*.48).translate(x,y,z*side)
    trim.push(eye(.045,.032,.019,-.148,.977,.117))
    detail.push(eye(.024,.018,.012,-.156,.976,.132))
    detail.push(orb(-.359,.781,side*.103,.024,.016,.009))
    const cheek=new T.CatmullRomCurve3([
      [-.03,1.073,.094],[-.045,.996,.144],[-.058,.945,.15],[-.058,.891,.139],
      [-.112,.87,.099],[-.176,.844,.113],[-.218,.812,.11],[-.252,.77,.093],[-.292,.718,.084]
    ].map(([x,y,z])=>new T.Vector3(x,y,z*side)))
    trim.push(new T.TubeGeometry(cheek,low?12:22,.011,low?4:6,false),orb(-.058,.891,.146*side,.026))
  }
  // One continuous noseband, merged into the existing metal draw.
  const strap=[[-.252,.77,.093],[-.268,.816,.108],[-.303,.862,.091],[-.329,.894,.056]]
  const bridge=new T.CatmullRomCurve3([
    ...strap.map(([x,y,z])=>new T.Vector3(x,y,-z)),new T.Vector3(-.339,.906,0),
    ...[...strap].reverse().map(([x,y,z])=>new T.Vector3(x,y,z))
  ])
  trim.push(new T.TubeGeometry(bridge,low?12:22,.01,low?4:6,false))
}
function bishop(body,trim,{low,orb,band,turn}) {
  // The mitre is a solid, turned lower bowl and two clipped sectors. Trace
  // the oblique saw cut through each section; flat inner faces close it.
  body.push(turn([[0,.803],[.131,.803],[.157,.836],[.185,.883],[.2,.944],[.202,.958],[0,.958]]))
  const profile=[[.956,.202],[.976,.203],[1.008,.202],[1.045,.197],[1.084,.185],
    [1.124,.165],[1.162,.142],[1.197,.117],[1.226,.095],[1.249,.077],[1.267,.06],[1.282,.041],[1.291,.005]]
  for(const side of [-1,1]) {
    const pos=[],idx=[],inside=[],walls=[]
    const steps=low?16:30
    for(const [y,r] of profile) {
      const edge=.063-.57*(y-.956)+side*Math.min(.024,.005+(y-.956)*.3)
      const x=Math.min(r,Math.max(-r,edge))
      const half=Math.acos(side*x/r)
      const start=(side<0?Math.PI:0)-half
      const row=pos.length/3
      for(let i=0;i<=steps;i++) {
        const a=start+2*half*i/steps
        pos.push(r*Math.cos(a),y,r*Math.sin(a))
        if(row && i) {
          const s=row+i-1,v=s-steps-1
          idx.push(v,s,s+1,v,s+1,v+1)
        }
      }
      const z=side*Math.sqrt(Math.max(0,r*r-x*x))
      const i=inside.length/3
      inside.push(x,y,-z,x,y,z)
      if(i) walls.push(i-2,i-1,i,i-1,i+1,i)
    }
    body.push(smoothShell(pos,idx),smoothShell(inside,walls))
  }
  body.push(orb(0,1.295,0,.057))
  trim.push(band(.171,.789,.016),band(.118,.846,.012))
}
function tower(body,trim,{low,turn,cut,band}) {
  body.push(turn([[.19,.636],[.217,.675],[.252,.701],[.266,.721],[.266,.739],[.257,.749],
    [.258,.766],[.281,.78],[.283,.795],[.278,.818],[.264,.827],[.186,.827],
    [.166,.806],[.154,.749],[.147,.744],[0,.744]]))
  // The inner wall drops into a recessed parapet. Shape the merlons from
  // radial profiles, with rounded top edges on the exposed corners.
  const arc=low?3:6
  for(let i=0;i<6;i++) {
    const a=TAU*i/6+Math.PI/6
    const points=[]
    for(let j=-arc;j<=arc;j++) {
      const t=a+.295*j/arc
      points.push([.262*Math.cos(t),.262*Math.sin(t)])
    }
    for(let j=arc;j>=-arc;j--) {
      const t=a+.278*j/arc
      points.push([.189*Math.cos(t),.189*Math.sin(t)])
    }
    // The automatic polygon triangulation bridges across the crest. Pair the
    // inner and outer arcs explicitly so each shoulder slopes symmetrically.
    const block=cut(points,.12,.012).rotateX(-Math.PI/2)
    const roof=[]
    for(let j=0;j<2*arc;j++) {
      const k=points.length-1-j
      roof.push(points[j],points[j+1],points[k],points[k],points[j+1],points[k-1])
    }
    const {position:pos,normal}=block.attributes
    const tx=Math.sin(a),tz=Math.cos(a)
    let cap=0
    for(let v=0;v<pos.count;v++) {
      if(pos.getY(v)<=0) continue
      if(normal.getY(v)>.9999) {
        const [x,z]=roof[cap++]
        pos.setXYZ(v,x,pos.getY(v),-z)
      }
      const offset=Math.abs(pos.getX(v)*tx+pos.getZ(v)*tz)
      pos.setY(v,pos.getY(v)-.18*Math.max(0,offset-.015))
    }
    block.computeVertexNormals()
    body.push(block.translate(0,.881,0))
  }
  trim.push(band(.26,.755,.012),band(.14,.751,.009))
}
function queen(body,trim,{turn,orb,cut,band}) {
  body.push(turn([[.145,.939],[.174,1.022],[.208,1.108],[.239,1.165],[.225,1.202],[.148,1.25],[0,1.25]]))
  body.push(orb(0,1.228,0,.15,.13,.15))
  trim.push(band(.2,1.09,.016),orb(0,1.387,0,.065))
  for(let i=0;i<9;i++){
    const a=TAU*i/9
    const crown=cut([[-.073,1.135],[.073,1.135],[.009,1.315],[-.009,1.315]],.022,.009)
    crown.rotateX(.35).translate(0,.067,-.18).rotateY(a)
    trim.push(crown,orb(.271*Math.sin(a),1.307,.271*Math.cos(a),.037))
  }
}
function king(body,trim,{turn,cut,band}) {
  body.push(turn([[.14,.957],[.142,1.00],[.182,1.072],[.225,1.127],[.259,1.146],[.265,1.179],[.257,1.196],[.226,1.201],[.203,1.246],[.138,1.289],[.07,1.303],[0,1.305]]))
  trim.push(band(.255,1.184,.015),band(.116,1.299,.014))
  const cross=cut([[-.038,1.29],[.038,1.29],[.038,1.434],[.132,1.434],[.132,1.502],[.038,1.502],[.038,1.592],[-.038,1.592],[-.038,1.502],[-.132,1.502],[-.132,1.434],[-.038,1.434]],.084,.013)
  trim.push(cross)
}
export function geometrySet(type,quality='high') {
  const profile=profiles(quality==='low')
  const {turn,orb,band}=profile
  const body=[],trim=[],detail=[]
  const width={P:.83,N:.99,B:.96,R:1,Q:1.04,K:1.08}[type]
  const foot=[[0,.002],[.313,.002],[.341,.011],[.351,.026],[.352,.058],[.348,.07],
    [.33,.081],[.325,.104],[.33,.117],[.34,.126],[.341,.141],[.324,.169],[.291,.195],
    [.262,.206],[.252,.226],[.248,.242],[.237,.252],[.217,.264],[0,.264]]
  body.push(turn(foot,width))
  trim.push(band(.346*width,.077,.012),band(.249*width,.224,.009))
  if(type==='P') {
    body.push(turn([[.187,.236],[.176,.269],[.14,.293],[.117,.341],[.103,.409],[.109,.456],
      [.173,.479],[.186,.50],[.18,.523],[.134,.535],[.119,.574],[0,.574]]),orb(0,.676,0,.189,.19,.189))
    trim.push(band(.172,.517,.009))
  } else if(type==='N') {
    body.push(turn([[.213,.245],[.185,.299],[.187,.332],[.257,.345],[.268,.376],[.261,.407],[.196,.44],[0,.44]]))
    trim.push(band(.257,.395,.011))
    horse(body,trim,detail,profile)
  } else if(type==='R') {
    body.push(turn([[.225,.249],[.23,.281],[.214,.31],[.193,.365],[.181,.526],[.187,.658],[.201,.68],[0,.68]]))
    tower(body,trim,profile)
  } else {
    const h={K:.955,Q:.91,B:.742}[type]
    body.push(turn([[.207,.235],[.209,.271],[.22,.286],[.219,.301],[.203,.313],[.169,.348],
      [.14,.413],[.118,h*.69],[.111,h-.15],[.121,h-.083],[.154,h-.049],[.219,h-.033],[.244,h-.016],
      [.246,h],[.229,h+.021],[.157,h+.039],[.167,h+.075],[.185,h+.083],[.17,h+.108],[0,h+.108]],width))
    trim.push(band(.238*width,h+.008,.013))
    ;({K:king,Q:queen,B:bishop})[type](body,trim,profile)
  }
  return [body,trim,detail].filter(p=>p.length).map(combine)
}
