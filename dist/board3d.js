import * as T from './vendor/three.module.min.js'
import {Chess} from './vendor/chess.js'
import {geometrySet} from './royal-set.js'
import {studioMap,createTable,markers,atmosphere} from './table.js'
import {center,resolveSquare,positionCamera,clamp,startAngle} from './camera.js'

const materials = () => {
  const pearl=new T.MeshStandardMaterial({color:0xffe6bc,metalness:.24,roughness:.225})
  const onyx=new T.MeshStandardMaterial({color:0x253340,metalness:.46,roughness:.22})
  const gold=new T.MeshStandardMaterial({color:0xf2bc59,metalness:.84,roughness:.23})
  const silver=new T.MeshStandardMaterial({color:0x98cbd9,metalness:.86,roughness:.24})
  const shadow=new T.MeshStandardMaterial({color:0x16121a,roughness:.4})
  return {w:[pearl,gold,shadow],b:[onyx,silver,shadow]}
}
function lightStage(scene,mobile) {
  scene.environment=studioMap()
  scene.environmentIntensity=.54
  scene.add(new T.HemisphereLight(0xfff6e5,0x41586e,.58))
  const key=new T.DirectionalLight(0xffebcf,2.72)
  key.position.set(-6.3,9.5,3.8)
  key.castShadow=true
  key.shadow.mapSize.setScalar(mobile?1024:2048)
  Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:24})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias=.012
  key.shadow.bias=-.0002
  key.shadow.radius=3
  const rim=new T.DirectionalLight(0x87edff,2.55)
  rim.position.set(2.5,1.4,-7)
  const kicker=new T.DirectionalLight(0xa6f7ff,1.3)
  kicker.position.set(6,1.2,-2.5)
  scene.add(key,rim,kicker)
}

function scenePieces(scene,table) {
  const finishes=materials(),types=new Map(),pool=[]
  function allocate(code) {
    if(!types.has(code[1])) types.set(code[1],geometrySet(code[1]))
    const root=new T.Group()
    const contact=table.contact()
    contact.scale.setScalar(code[1]==='P'?.8:1)
    types.get(code[1]).forEach((g,i)=>{
      const part=new T.Mesh(g,finishes[code[0]][i])
      part.castShadow=true
      part.receiveShadow=true
      root.add(part)
    })
    scene.add(root)
    const p={root,contact,code}
    pool.push(p)
    return p
  }
  function place(p,x,z,height=0) {
    p.root.position.set(x,height,z)
    p.contact.position.set(x,.008,z)
  }
  function arrange(board) {
    for(const p of pool) p.contact.visible=p.root.visible=false
    const position=new Map()
    for(const [sq,code] of Object.entries(board.pieces)) {
      const p=pool.find(v=>!v.root.visible && v.code===code) || allocate(code)
      p.contact.visible=p.root.visible=true
      p.root.rotation.y=code[1]==='N' ? ((code[0]==='w')!==board.flipped?-.49:Math.PI-.49) : 0
      p.root.userData.square=sq
      place(p,...center(sq,board.flipped))
      position.set(sq,p)
    }
    return position
  }
  return {place,arrange}
}

// Only interpolate moves that have already been validated and executed by the
// controller. Undo, setup changes, retries and different activities snap to state.
export function animationFrames(before,after) {
  if(!before || before.flipped!==after.flipped || before.positionId!==after.positionId) return []
  const count=after.ply-before.ply
  if((count!==1 && count!==2) || after.keys.at(-count-1)!==before.key) return []
  const moves=after.recent.slice(-count)
  const frames=[]
  let board=before
  for(const [index,uci] of moves.entries()) {
    const from=uci.slice(0,2),to=uci.slice(2,4)
    let next=after
    // Both halves of a guided turn may arrive together. The saved position
    // between them includes underpromotions, castling and en passant.
    if(index<count-1) {
      const b=new Chess(after.keys.at(-2)+' 0 1')
      const pieces={}
      for (const p of b.board().flat()) if(p) pieces[p.square]=p.color+p.type.toUpperCase()
      next={pieces,flipped:after.flipped}
    }
    const piece=board.pieces[from]
    if(!piece || !next.pieces[to]) return []
    const paths=[{from,to}]
    if (piece[1]==='K' && from[0]==='e' && ['g','c'].includes(to[0]) && from[1]===to[1]) {
      const short=to[0]==='g'
      paths.push({from:(short?'h':'a')+from[1],to:(short?'f':'d')+from[1]})
    }
    const captured=Object.keys(board.pieces).find(sq=>board.pieces[sq][0]!==piece[0] &&
      board.pieces[sq]!==next.pieces[sq])
    frames.push({board,next,paths,captured})
    board=next
  }
  return frames
}

export function createScene({canvas,pick,failure,tilt,reset}) {
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  if(!context) throw Error('WebGL 2 no está disponible')
  const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true})
  const mobile=matchMedia('(pointer:coarse)').matches
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.78
  renderer.setClearColor(0,0)
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(26,1,.1,65)
  const raycaster=new T.Raycaster()
  const plane=new T.Plane(new T.Vector3(0,1,0),0)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const events=new AbortController()
  const options={signal:events.signal}
  lightStage(scene,mobile)
  const table=createTable(scene)
  const pieces=scenePieces(scene,table)
  const signs=markers(scene)
  const dust=atmosphere()
  canvas.before(dust)
  let current,active=false,destroyed=false
  let yaw=0,pitch=startAngle,aspect=1
  let hover=null,focused=null,pointer=null
  let position=new Map(),bodies=[],motion=[],frame=0
  function paints() {
    signs.reset()
    if(!current) return
    const add=(sq,name)=>{if(sq) signs.put(name,...center(sq,current.flipped))}
    if(motion.length) {
      const {from,to}=motion[0].paths[0]
      add(from,'last'); add(to,'last')
      return
    }
    current.last.forEach(s=>add(s,'last'))
    current.marks.forEach(s=>add(s,'mark'))
    add(current.check,'check')
    add(current.selected,'selected')
    current.targets.forEach(s=>add(s,current.pieces[s]?'capture':'target'))
    add(hover,'hover')
    add(focused,'focus')
  }
  function layout(b) {
    position=pieces.arrange(b)
    bodies=Array.from(position.values(),p=>p.root)
    renderer.shadowMap.needsUpdate=true
  }
  function animate(now) {
    const step=motion[0]
    // Use the original mesh up to arrival. A pawn becomes its chosen
    // promotion only when we switch to the next validated position.
    const t=clamp((now-step.start)/230,0,1)
    if(t===1) {
      layout(step.next)
      motion.shift()
      if(motion.length) motion[0].start=now+65
      paints()
      return
    }
    if(step.captured && t>.57) {
      const target=position.get(step.captured)
      target.root.visible=target.contact.visible=false
    }
    const k=t*t*(3-2*t)
    for (const {from,to} of step.paths) {
      const piece=position.get(from)
      const [x,z]=center(from,current.flipped),[endX,endZ]=center(to,current.flipped)
      const castleRook=step.paths.length>1 && piece.code[1]==='R'
      const height=piece.code[1]==='N'?.44:.125
      // Route the rook around the king on the outer side, clear of the pawn rank.
      const arc=castleRook?Math.sign(z)*.86*Math.sin(Math.PI*t):0
      pieces.place(piece,x+(endX-x)*k,z+(endZ-z)*k+arc,Math.sin(Math.PI*t)*height)
    }
    renderer.shadowMap.needsUpdate=true
  }
  function draw(now) {
    frame=0
    if(!active || destroyed) return
    try {
      if(motion.length) animate(now)
      renderer.render(scene,camera)
      if(motion.length) schedule()
    } catch (error) { failure(error) }
  }
  function schedule() {
    if(!frame && active && !destroyed) frame=requestAnimationFrame(draw)
  }
  function lens() {
    positionCamera(camera,aspect,yaw,pitch)
    tilt.value=String(Math.round(pitch))
    tilt.setAttribute('aria-valuetext',Math.round(pitch)+' grados')
    schedule()
  }
  function resize() {
    if(!active) return
    const width=canvas.clientWidth,height=canvas.clientHeight
    if(!width || !height) return
    const scale=Math.min(2,Math.max(1.4,devicePixelRatio),Math.sqrt((mobile?1200000:2500000)/(width*height)))
    const w=Math.round(width*scale),h=Math.round(height*scale)
    if(canvas.width!==w || canvas.height!==h) renderer.setSize(w,h,false)
    aspect=width/height
    lens()
  }
  function update(b,visible) {
    if(destroyed) return
    const was=active
    active=visible
    if(!visible) {
      current=null;motion=[];hover=null;focused=null;release()
      cancelAnimationFrame(frame);frame=0
      return
    }
    if(!was) resize()
    if(!current || b.positionId!==current.positionId || b.ply!==current.ply ||
        b.flipped!==current.flipped || b.key!==current.key) {
      table.setSide(b.flipped)
      hover=null
      motion=reduced.matches?[]:animationFrames(current,b)
      if(motion.length) motion[0].start=performance.now()
      layout(motion[0]?.board || b)
    }
    current=b
    paints();schedule()
  }
  function hit(e) {
    const rect=canvas.getBoundingClientRect()
    const point=new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2)
    raycaster.setFromCamera(point,camera)
    const spot=raycaster.ray.intersectPlane(plane,new T.Vector3())
    const hits=raycaster.intersectObjects(bodies,true)
    return resolveSquare(current,spot,hits.map(hit=>hit.object.parent.userData.square))
  }
  function highlight(sq) {
    if(hover===sq) return
    hover=sq
    canvas.classList.toggle('over-square',Boolean(sq))
    paints();schedule()
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!active || !e.isPrimary || e.button!==0) return
    if(motion.length) {
      motion=[];layout(current);paints()
      cancelAnimationFrame(frame);draw(performance.now())
    }
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,drag:false,board:current}
    canvas.setPointerCapture(e.pointerId)
  },options)
  canvas.addEventListener('pointermove',e=>{
    if(!active || !e.isPrimary) return
    if(!pointer) {
      if(e.pointerType==='mouse' && !current.locked && !motion.length) highlight(hit(e))
      return
    }
    if(pointer.id!==e.pointerId) return
    const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y
    if(!pointer.drag && Math.hypot(dx,dy)<6) return
    pointer.drag=true
    highlight(null)
    canvas.classList.add('orbiting')
    yaw=clamp(pointer.yaw-120*dx/canvas.clientWidth,-42,42)
    pitch=clamp(pointer.pitch+90*dy/canvas.clientHeight,32,78)
    lens()
  },options)
  function release() {pointer=null;canvas.classList.remove('orbiting')}
  canvas.addEventListener('pointerup',e=>{
    if(!pointer || pointer.id!==e.pointerId) return
    const select=!pointer.drag && current===pointer.board && !current.locked
    release()
    if(select) {
      const sq=hit(e)
      highlight(null)
      if(sq) pick(sq)
    }
  },options)
  canvas.addEventListener('lostpointercapture',release,options)
  canvas.addEventListener('pointercancel',release,options)
  canvas.addEventListener('pointerleave',()=>highlight(null),options)
  tilt.addEventListener('input',()=>{pitch=Number(tilt.value);lens()},options)
  reset.addEventListener('click',()=>{yaw=0;pitch=startAngle;lens()},options)
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault()
    failure(Error('Se ha perdido el contexto gráfico.'))
  },options)
  const resizeObserver=new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  window.addEventListener('resize',resize,options)
  function dispose() {
    if(destroyed) return
    destroyed=true
    cancelAnimationFrame(frame)
    events.abort()
    dust.remove()
    resizeObserver.disconnect()
    const assets=new Set([scene.environment])
    scene.traverse(node=>{
      if(node.isLight) node.dispose?.()
      if(node.isMesh) {
        assets.add(node.geometry);assets.add(node.material)
        if(node.material.map) assets.add(node.material.map)
      }
    })
    assets.forEach(a=>a.dispose())
    renderer.dispose()
  }
  return {update,dispose,focus(sq) {focused=sq;paints();schedule()}}
}
