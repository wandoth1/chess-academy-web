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
  geo.setIndex(new T.BufferAttribute(indices,1))
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  return geo
}

// Small details require fewer segments than the body. Preserve every feature
// (including the bishop's slit, mane and metal accents) at either resolution.
function profiles(low) {
  const lathe=low?24:44
  const orb=(x,y,z,rx,ry=rx,rz=rx)=>{
    const n=rx<.07?(low?7:12):rx<.14?(low?12:18):(low?16:26)
    return new T.SphereGeometry(1,n,Math.ceil(n*.625)).scale(rx,ry,rz).translate(x,y,z)
  }
  const turn=(profile,scale=1)=>new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(scale*r,y)),lathe)
  const band=(r,h,w)=>new T.TorusGeometry(r,w,low?4:6,low?20:36).rotateX(Math.PI/2).translate(0,h,0)
  const raised=(shape,depth,bevel=.012)=>new T.ExtrudeGeometry(shape,{
    depth,bevelThickness:bevel,bevelSize:bevel,bevelSegments:low?1:2,curveSegments:low?6:10
  }).translate(0,0,-depth/2)
  const cut=(points,depth,bevel)=>raised(new T.Shape(points.map(([x,y])=>new T.Vector2(x,y))),depth,bevel)
  return {low,orb,turn,band,raised,cut}
}
function horse(body,trim,detail,{low,orb,raised}) {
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
  const neck=new T.BufferGeometry()
  neck.setAttribute('position',new T.Float32BufferAttribute(points,3))
  neck.setIndex(indices)
  neck.computeVertexNormals()
  body.push(neck)
  const face=orb(0,0,0,.24,.125,.117).rotateZ(.69).translate(-.19,.88,0)
  body.push(face,orb(-.324,.76,0,.105,.094,.116))
  const mane=new T.Shape()
  mane.moveTo(.014,1.104)
  mane.bezierCurveTo(.222,1.066,.254,.849,.29,.69)
  mane.lineTo(.255,.702);mane.lineTo(.306,.59);mane.lineTo(.256,.612)
  mane.lineTo(.30,.493);mane.lineTo(.132,.525)
  mane.lineTo(.108,.881);mane.closePath()
  body.push(raised(mane,.092,.02))
  for (const side of [-1,1]) {
    const ear=new T.ConeGeometry(.072,.215,10).scale(.78,1,.62)
    body.push(ear.rotateZ(.19).translate(-.077,1.115,side*.074))
    trim.push(orb(-.17,.975,side*.124,.029,.026,.016))
    detail.push(orb(-.359,.781,side*.103,.024,.016,.009))
    const cheek=new T.CatmullRomCurve3([
      new T.Vector3(-.03,1.073,.089*side),new T.Vector3(-.058,.891,.155*side),
      new T.Vector3(-.176,.844,.129*side),new T.Vector3(-.292,.718,.108*side)
    ])
    trim.push(new T.TubeGeometry(cheek,low?10:18,.010,low?4:6,false),orb(-.058,.89,.16*side,.025))
  }
}
function bishop(body,trim,{low,orb,band}) {
  // Two closed hemispheres taper into a mitre. Open the slit only above
  // the shoulder so its diagonal is still visible from a tilted camera.
  for(const side of [-1,1]) {
    const start=side===1?0:Math.PI/2
    const shell=new T.SphereGeometry(1,low?20:32,low?8:14,0,TAU,start,Math.PI/2)
    const cap=new T.CircleGeometry(1,low?20:32).rotateX(side*Math.PI/2)
    for (const geo of [shell,cap]) {
      geo.rotateZ(-.95)
      const xyz=geo.attributes.position
      for (let i=0;i<xyz.count;i++) {
        const x=xyz.getX(i), y=xyz.getY(i), z=xyz.getZ(i)
        const slit=Math.max(0,Math.min(1,(y+.19)*6))*.022*side
        const width=.203*(1-.38*y)
        xyz.setXYZ(i,x*width+slit,1.03+.266*y+slit*.48,width*z)
      }
      geo.computeVertexNormals()
      body.push(geo)
    }
  }
  body.push(orb(0,1.302,0,.059))
  trim.push(band(.171,.789,.016))
}
function tower(body,trim,{low,turn,cut,band}) {
  body.push(turn([[.19,.636],[.25,.693],[.263,.72],[.263,.747],[.28,.764],[.28,.806],[.259,.822],[.175,.822],[.165,.812],[.165,.8],[0,.8]]))
  for(let i=0;i<6;i++) {
    const a=TAU*i/6
    const points=[]
    for(let j=-4;j<=4;j+=low?2:1) points.push([.266*Math.cos(a+.078*j),.266*Math.sin(a+.078*j)])
    for(let j=4;j>=-4;j-=low?2:1) points.push([.185*Math.cos(a+.078*j),.185*Math.sin(a+.078*j)])
    body.push(cut(points,.124,.01).rotateX(-Math.PI/2).translate(0,.881,0))
  }
  trim.push(band(.261,.739,.011))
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
