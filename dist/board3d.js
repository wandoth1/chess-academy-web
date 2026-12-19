import * as T from './vendor/three.module.min.js'
import {enqueue,sample} from './visuals.js'
export {animationFrames} from './visuals.js'
import {geometrySet} from './royal-set.js'
import {studioMap,createTable,markers,atmosphere} from './table.js'
import {center,resolveSquare,positionCamera,clamp,startAngle} from './camera.js'

const finishes={
  classic:{light:0xffe6bc,dark:0x253340,trim:0xf2bc59,inlay:0x98cbd9,rim:0x97e9f8,metal:.23,satin:.25},
  walnut:{light:0xffd498,dark:0x48241b,trim:0xefad54,inlay:0xd9a66c,rim:0xf5c38b,metal:.07,satin:.36},
  alabaster:{light:0xf8f5e8,dark:0x223151,trim:0xd7b67b,inlay:0xc2d6ed,rim:0xd0dbff,metal:.14,satin:.31}
}
export function qualityLevel(preference,modest) {
  return preference==='low'||(preference!=='high'&&modest)?'low':'high'
}

function lightStage(scene) {
  scene.environment=studioMap()
  scene.environmentIntensity=.58
  scene.add(new T.HemisphereLight(0xfff6e5,0x59798b,.68))
  const key=new T.DirectionalLight(0xffedda,2.52)
  key.position.set(-6.3,9.5,3.8)
  key.castShadow=true
  Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:24})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias=.012
  key.shadow.bias=-.0002
  key.shadow.radius=3
  const rim=new T.DirectionalLight(0x87edff,2.35)
  rim.position.set(2.5,1.4,-7)
  const kicker=new T.DirectionalLight(0xa6f7ff,1.1)
  kicker.position.set(6,1.2,-2.5)
  scene.add(key,rim,kicker)
  return (palette,low)=>{
    const size=low?1024:2048
    if(key.shadow.mapSize.x!==size) {
      key.shadow.map?.dispose()
      key.shadow.map=null
      key.shadow.mapSize.setScalar(size)
    }
    rim.color.setHex(palette.rim)
    kicker.color.setHex(palette.rim)
  }
}

// Use the same meshes for the renderer and picking. Reject the empty space
// around a model with a cached world-space box before intersecting triangles.
export function scenePieces(scene,quality='high') {
  const pearl=new T.MeshStandardMaterial(),onyx=new T.MeshStandardMaterial()
  const gold=new T.MeshStandardMaterial({metalness:.84,roughness:.23})
  const silver=new T.MeshStandardMaterial({metalness:.83,roughness:.24})
  const shadow=new T.MeshStandardMaterial({color:0x16121a,roughness:.4})
  const materials={w:[pearl,gold,shadow],b:[onyx,silver,shadow]}
  const types=new Map(),pool=[]
  function configure(finish,next) {
    const p=finishes[finish]
    pearl.color.setHex(p.light)
    onyx.color.setHex(p.dark)
    pearl.metalness=p.metal
    onyx.metalness=p.metal*1.8
    pearl.roughness=onyx.roughness=p.satin
    gold.color.setHex(p.trim)
    silver.color.setHex(p.inlay)
    if(quality===next) return
    quality=next
    for(const [type,old] of types) {
      const replacement=geometrySet(type,quality)
      types.set(type,replacement)
      for(const {root,code} of pool) {
        if(code[1]===type) root.children.forEach((mesh,i)=>mesh.geometry=replacement[i])
      }
      old.forEach(g=>g.dispose())
    }
  }
  function allocate(code) {
    if(!types.has(code[1])) types.set(code[1],geometrySet(code[1],quality))
    const root=new T.Group()
    types.get(code[1]).forEach((g,i)=>{
      const part=new T.Mesh(g,materials[code[0]][i])
      part.castShadow=true
      part.receiveShadow=true
      root.add(part)
    })
    scene.add(root)
    const p={root,code,box:new T.Box3()}
    pool.push(p)
    return p
  }
  function arrange(board) {
    for(const p of pool) p.root.visible=false
    const position=new Map()
    for(const [sq,code] of Object.entries(board.pieces)) {
      const p=pool.find(v=>!v.root.visible && v.code===code) || allocate(code)
      p.root.visible=true
      p.root.rotation.y=code[1]==='N' ? ((code[0]==='w')!==board.flipped?-.49:Math.PI-.49) : 0
      p.root.userData.square=sq
      const [x,z]=center(sq,board.flipped)
      p.root.position.set(x,0,z)
      p.root.scale.setScalar(1)
      p.box.setFromObject(p.root)
      position.set(sq,p)
    }
    return position
  }
  function contacts(table) {
    table.clear()
    for(const {root,code} of pool) {
      if(!root.visible) continue
      const {x,z}=root.position
      table.contact(x,z,(code[1]==='P'?.8:1)*root.scale.y)
    }
  }
  const candidates=[],intersections=[]
  function hits(raycaster) {
    candidates.length=intersections.length=0
    for(const {root,box} of pool) {
      if(root.visible && raycaster.ray.intersectsBox(box)) candidates.push(root)
    }
    raycaster.intersectObjects(candidates,true,intersections)
    return intersections.map(hit=>hit.object.parent.userData.square)
  }
  return {arrange,contacts,hits,configure}
}

export function createScene({canvas,pick,failure,tilt,reset}) {
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  if(!context) throw Error('WebGL 2 no está disponible')
  const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true})
  const modest=matchMedia('(pointer:coarse)').matches || navigator.hardwareConcurrency<=4 || navigator.deviceMemory<=4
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
  const lighting=lightStage(scene)
  const pieces=scenePieces(scene)
  let table,quality,finish
  const signs=markers(scene)
  const dust=atmosphere()
  canvas.before(dust)
  let current,active=false,destroyed=false
  let yaw=0,pitch=startAngle,aspect=1
  let hover=null,focused=null,pointer=null
  let position=new Map(),motion=[],frame=0,hoverFrame=0,pendingHover=null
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
    pieces.contacts(table)
    renderer.shadowMap.needsUpdate=true
  }
  function animate(now) {
    const step=motion[0]
    // Use the original mesh up to arrival. A pawn becomes its chosen
    // promotion only when we switch to the next validated position.
    const {t,k,lift,fade}=sample(step,now)
    if(t===1) {
      layout(step.next)
      motion.shift()
      if(motion.length) motion[0].start=now+65
      paints()
      return
    }
    if(step.captured) {
      const target=position.get(step.captured)
      target.root.visible=fade>0
      target.root.scale.setScalar(Math.max(fade,.01))
    }
    for (const {from,to} of step.paths) {
      const piece=position.get(from)
      const [x,z]=center(from,current.flipped),[endX,endZ]=center(to,current.flipped)
      const castleRook=step.paths.length>1 && piece.code[1]==='R'
      const height=piece.code[1]==='N'?.44:.125
      // Route the rook around the king on the outer side, clear of the pawn rank.
      const arc=castleRook?Math.sign(z)*.78*lift:0
      piece.root.position.set(x+(endX-x)*k,lift*height,z+(endZ-z)*k+arc)
    }
    pieces.contacts(table)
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
    const low=quality==='low'
    const scale=Math.min(low?1.4:2,Math.max(low?1:1.4,devicePixelRatio),
      Math.sqrt((low?850000:2500000)/(width*height)))
    const w=Math.round(width*scale),h=Math.round(height*scale)
    if(canvas.width!==w || canvas.height!==h) renderer.setSize(w,h,false)
    aspect=width/height
    lens()
  }
  function update(b,visible,settings={}) {
    if(destroyed) return
    const was=active
    active=visible
    if(!visible) {
      current=null;motion=[];hover=null;focused=null;release()
      cancelAnimationFrame(frame);frame=0
      return
    }
    const next=qualityLevel(settings.quality,modest)
    const name=Object.hasOwn(finishes,settings.finish)?settings.finish:'classic'
    const changed=next!==quality||name!==finish
    if(changed) {
      quality=next;finish=name
      const low=quality==='low'
      if(!table) table=createTable(scene,finish,low)
      else table.configure(finish,low)
      lighting(finishes[finish],low)
      pieces.configure(finish,quality)
      renderer.shadowMap.needsUpdate=true
    }
    if(!was||changed) resize()
    if(!current || b.positionId!==current.positionId || b.ply!==current.ply ||
        b.flipped!==current.flipped || b.key!==current.key || changed) {
      table.setSide(b.flipped)
      hover=null
      motion=reduced.matches||changed?[]:enqueue(motion,current,b,performance.now())
      layout(motion[0]?.board || b)
    }
    current=b
    paints();schedule()
  }
  const point=new T.Vector2(),spot=new T.Vector3()
  function hit(e) {
    const rect=canvas.getBoundingClientRect()
    if(!rect.width || !rect.height) return null
    point.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2)
    raycaster.setFromCamera(point,camera)
    const ground=raycaster.ray.intersectPlane(plane,spot)
    return resolveSquare(current,ground,pieces.hits(raycaster))
  }
  function highlight(sq) {
    if(hover===sq) return
    hover=sq
    canvas.classList.toggle('over-square',Boolean(sq))
    paints();schedule()
  }
  function stopMotion() {
    if(!motion.length) return
    motion=[];layout(current);paints();schedule()
  }
  reduced.addEventListener('change',stopMotion,options)
  function trackHover() {
    hoverFrame=0
    if(active && pendingHover && !pointer && !current.locked && !motion.length) highlight(hit(pendingHover))
    pendingHover=null
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!active || !e.isPrimary || e.button!==0) return
    e.preventDefault()
    pendingHover=null
    stopMotion()
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,drag:false,board:current}
    canvas.setPointerCapture(e.pointerId)
  },options)
  canvas.addEventListener('pointermove',e=>{
    if(!active || !e.isPrimary) return
    if(!pointer) {
      if(e.pointerType==='mouse' && !current.locked && !motion.length) {
        pendingHover=e
        if(!hoverFrame) hoverFrame=requestAnimationFrame(trackHover)
      }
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
  function release() {
    pointer=pendingHover=null
    canvas.classList.remove('orbiting')
  }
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
  canvas.addEventListener('pointerleave',()=>{pendingHover=null;highlight(null)},options)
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
    cancelAnimationFrame(hoverFrame)
    events.abort()
    dust.remove()
    resizeObserver.disconnect()
    signs.dispose()
    const assets=new Set([scene.environment])
    scene.traverse(node=>{
      if(node.isLight||node.isInstancedMesh) node.dispose?.()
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
