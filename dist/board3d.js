import * as T from './vendor/three.module.min.js'
import {enqueue,sample} from './visuals.js'
export {animationFrames} from './visuals.js'
import {geometrySet} from './royal-set.js'
import {besideBoard,captureScale,outsideEdge} from './captured.js'
import {tr} from './language.js'
import {dragTargets} from './game.js'
import {studioMap,createTable,markers,polishMap} from './table.js'
import {center,squareAt,resolveSquare,positionCamera,clamp,startAngle,playMinimum,displayMinimum,tapSquare} from './camera.js'

const finishes={
  classic:{light:0xf4deba,dark:0x253340,trim:0xf2bc59,inlay:0x98cbd9,rim:0x97e9f8,metal:.23,satin:.25},
  walnut:{light:0xf8d5a4,dark:0x48241b,trim:0xefad54,inlay:0xd9a66c,rim:0xffbe80,metal:.07,satin:.36},
  alabaster:{light:0xecebe3,dark:0x223151,trim:0xd7b67b,inlay:0xc2d6ed,rim:0xd0dbff,metal:.14,satin:.31}
}
export function qualityLevel(preference,modest) {
  return preference==='low'||(preference!=='high'&&modest)?'low':'high'
}

function lightStage(scene) {
  scene.environment=studioMap()
  const fill=new T.HemisphereLight(0xfff6ec,0x698092,.52)
  scene.add(fill)
  const key=new T.DirectionalLight(0xffedd7,2.28)
  key.position.set(-5.3,9.8,4.7)
  key.castShadow=true
  Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:24})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias=.008
  key.shadow.intensity=.7
  key.shadow.bias=-.0002
  key.shadow.radius=3
  const rim=new T.DirectionalLight(0x87edff,2.05)
  rim.position.set(2.5,1.4,-7)
  const kicker=new T.DirectionalLight(0xa6f7ff,.94)
  kicker.position.set(6,1.2,-2.5)
  scene.add(key,rim,kicker)
  return (palette,low)=>{
    const size=low?768:1536
    if(key.shadow.mapSize.x!==size) {
      key.shadow.map?.dispose()
      key.shadow.map=null
      key.shadow.mapSize.setScalar(size)
    }
    // Warm sky and reflected light from the desk, reusing the same HDR map.
    const warm=palette===finishes.walnut
    scene.environmentIntensity=warm?.42:.53
    fill.color.setHex(warm?0xffead2:0xfff6ec)
    fill.groundColor.setHex(warm?0xab6949:0x698092)
    key.color.setHex(warm?0xffe5c7:0xffedd7)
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
  const shapes=new Map(),batches=new Map(),polishes=new Map(),pool=[]
  function geometry(type) {
    const key=type+quality
    if(!shapes.has(key)) shapes.set(key,geometrySet(type,quality))
    return shapes.get(key)
  }
  function batch(code) {
    if(!batches.has(code)) {
      // A single draw per type, side and finish. Keep picking proxies outside
      // the scene so the rendered mesh need not raycast every instance.
      batches.set(code,geometry(code[1]).map((geo,i)=>{
        const mesh=new T.InstancedMesh(geo,materials[code[0]][i],16)
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        mesh.frustumCulled=false
        mesh.userData.squares=[]
        mesh.castShadow=i===0||code[1]==='K'||code[1]==='Q'
        mesh.receiveShadow=true
        mesh.count=0
        scene.add(mesh)
        return mesh
      }))
    }
    return batches.get(code)
  }
  function configure(finish,next) {
    const p=finishes[finish]
    if(!polishes.has(finish)) polishes.set(finish,polishMap(finish))
    pearl.map=onyx.map=polishes.get(finish)
    pearl.color.setHex(p.light)
    onyx.color.setHex(p.dark)
    pearl.metalness=p.metal
    onyx.metalness=p.metal*1.8
    // Broaden highlights only on ivory to keep the carved collars legible.
    pearl.roughness=p.satin+.07
    onyx.roughness=p.satin
    gold.color.setHex(p.trim)
    silver.color.setHex(p.inlay)
    if(quality===next) return
    quality=next
    for(const [code,parts] of batches) {
      const replacement=geometry(code[1])
      parts.forEach((mesh,i)=>mesh.geometry=replacement[i])
      for(const part of pool) {
        if(part.code===code) part.root.children.forEach((mesh,i)=>mesh.geometry=replacement[i])
      }
    }
  }
  function allocate(code) {
    const root=new T.Group()
    for(const mesh of batch(code)) root.add(new T.Mesh(mesh.geometry,mesh.material))
    const p={root,code,box:new T.Box3()}
    pool.push(p)
    return p
  }
  function arrange(board) {
    for(const p of pool) p.root.visible=false
    const position=new Map()
    function stand(code,sq,x,y,z,scale) {
      const p=pool.find(v=>!v.root.visible && v.code===code) || allocate(code)
      p.root.visible=true
      const heading=code[1]==='N' ? ((code[0]==='w')!==board.flipped?-.49:Math.PI-.49) : 0
      p.root.rotation.set(0,heading,0)
      p.root.userData.square=sq
      p.root.position.set(x,y,z)
      p.root.scale.setScalar(scale)
      p.box.setFromObject(p.root)
      if(sq)position.set(sq,p)
    }
    for(const [sq,code] of Object.entries(board.pieces)) {
      const [x,z]=center(sq,board.flipped)
      stand(code,sq,x,0,z,1)
    }
    function retire(code,i,right) {
      const [x,z]=besideBoard(i,right)
      stand(code,null,x,-.47,z,captureScale)
    }
    board.losses?.forEach((code,i)=>retire(code,i,true))
    board.captures?.forEach((code,i)=>retire(code,i,false))
    sync()
    return position
  }
  function sync() {
    for(const parts of batches.values()) for(const m of parts) m.count=0
    for(const {root,code} of pool) {
      if(!root.visible) continue
      root.updateMatrix()
      for(const m of batches.get(code)) {
        m.setMatrixAt(m.count,root.matrix)
        m.userData.squares[m.count++]=root.userData.square
      }
    }
    for(const parts of batches.values()) for(const m of parts) {
      m.visible=!!m.count
      m.instanceMatrix.needsUpdate=true
      m.boundingSphere=null
    }
  }
  function contacts(table) {
    table.clear()
    for(const {root,code} of pool) {
      if(!root.visible) continue
      const {x,y,z}=root.position
      const base=root.userData.square?0:y
      table.contact(x,z,(code[1]==='P'?.8:1)*root.scale.y,y-base,base)
    }
  }
  const candidates=[],intersections=[]
  function hits(raycaster,ignore) {
    candidates.length=intersections.length=0
    for(const {root,box} of pool) {
      if(root.visible && root!==ignore && raycaster.ray.intersectsBox(box)) candidates.push(root)
    }
    raycaster.intersectObjects(candidates,true,intersections)
    return intersections.map(hit=>hit.object.parent.userData.square)
  }
  function dispose() {
    for(const parts of batches.values()) for(const m of parts) {scene.remove(m);m.dispose()}
    for(const geos of shapes.values()) geos.forEach(g=>g.dispose())
    for(const texture of polishes.values()) texture.dispose()
    for(const m of new Set([...materials.w,...materials.b])) m.dispose()
  }
  return {arrange,contacts,hits,configure,sync,dispose}
}

export function createScene({canvas,pick,drop,failure,tilt,reset,inspect,preview=false}) {
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  if(!context) throw Error(tr('WebGL 2 no está disponible','WebGL 2 is unavailable'))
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
  let table,quality,finish,rightEdge=0,leftEdge=0
  const signs=markers(scene)
  const board=preview?null:canvas.ownerDocument.getElementById('board')
  const gripHelp=drop && canvas.ownerDocument.getElementById('grip-help')
  let inspecting=false,savedAngle=null
  let current,active=false,destroyed=false
  let yaw=preview?-20:0,pitch=preview?playMinimum:startAngle,aspect=1
  let hover=null,focused=null,pointer=null
  let version,landing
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
    const grip=pointer?.grip
    if(!grip && current.attempt) add(current.attempt.to,current.attempt.legal?'retry':'illegal')
    add(grip?pointer.square:current.selected,'selected')
    const targets=grip?.targets??current.targets
    targets.forEach(s=>add(s,current.pieces[s]?'capture':'target'))
    if(grip) add(grip.to,'drop')
    else {add(hover,'hover');add(focused,'focus')}
  }
  function layout(b) {
    position=pieces.arrange(b)
    const right=outsideEdge(b.losses?.length),left=outsideEdge(b.captures?.length)
    if(right!==rightEdge||left!==leftEdge){rightEdge=right;leftEdge=left;lens()}
    pieces.contacts(table)
    renderer.shadowMap.needsUpdate=true
  }
  function syncPieces() {
    pieces.sync()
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
      const scale=step.landing?Math.max(0,1-2*k):fade
      target.root.visible=scale>0
      target.root.scale.setScalar(Math.max(scale,.01))
    }
    for (const {from,to} of step.paths) {
      const piece=position.get(from)
      const [x,z]=center(from,current.flipped),[endX,endZ]=center(to,current.flipped)
      // The player has already carried this piece across the board. Settle
      // it from the hand, keeping the rook, capture and reply animations.
      if(step.landing?.from===from) {
        const held=step.landing
        piece.root.position.set(held.x+(endX-held.x)*k,held.y*(1-k),held.z+(endZ-held.z)*k)
        piece.root.rotation.set(0,held.heading+held.angle*(1-k),0)
        continue
      }
      const castleRook=step.paths.length>1 && piece.code[1]==='R'
      // The base of a jumping knight clears a pawn at the midpoint.
      const height=piece.code[1]==='N'?.99:step.captured?.18:.1
      // Route the rook around the king on the outer side, clear of the pawn rank.
      const arc=castleRook?Math.sign(z)*.73*lift:0
      piece.root.position.set(x+(endX-x)*k,lift*height,z+(endZ-z)*k+arc)
      if(piece.code[1]==='N') piece.root.rotation.x=(endZ-z)*.08*Math.sin(2*Math.PI*t)
    }
    syncPieces()
  }
  function draw(now) {
    frame=0
    if(!active || destroyed) return
    try {
      if(motion.length) animate(now)
      else if(pointer?.grip?.event) carry(pointer.grip.event)
      renderer.render(scene,camera)
      if(motion.length) schedule()
    } catch (error) { failure(error) }
  }
  function schedule() {
    if(!frame && active && !destroyed) frame=requestAnimationFrame(draw)
  }
  function setInspection(value,resetAngle=false) {
    release()
    if(value && !inspecting) {
      savedAngle={yaw,pitch}
      yaw=-22;pitch=27
    } else if(!value) {
      yaw=resetAngle?0:(savedAngle?.yaw??yaw)
      pitch=resetAngle?startAngle:(savedAngle?.pitch??Math.max(playMinimum,pitch))
      savedAngle=null
    }
    inspecting=value
    hover=null
    canvas.classList.remove('over-square','piece-ready')
    if(board) board.inert=value
    if(inspect) {
      inspect.setAttribute('aria-pressed',String(value))
      inspect.textContent=value?tr('Volver al juego','Back to game'):tr('Ver piezas','View pieces')
    }
    canvas.parentElement.classList.toggle('inspecting',value)
    tilt.min=String(value?displayMinimum:playMinimum)
    paints()
    lens()
  }
  function lens() {
    positionCamera(camera,aspect,yaw,pitch,rightEdge,leftEdge)
    tilt.value=String(Math.round(pitch))
    tilt.setAttribute('aria-valuetext',Math.round(pitch)+tr(' grados',' degrees'))
    schedule()
  }
  function resize() {
    if(!active) return
    const width=canvas.clientWidth,height=canvas.clientHeight
    if(pointer && (pointer.width!==width || pointer.height!==height)) release()
    if(!width || !height) return
    const low=quality==='low'
    const scale=pointer?.drag?Math.min(1,Math.sqrt((low?220000:650000)/(width*height))):
      Math.min(low?1.4:2,Math.max(low?1:1.35,devicePixelRatio),
        Math.sqrt((low?850000:2500000)/(width*height)))
    const w=Math.round(width*scale),h=Math.round(height*scale)
    if(canvas.width!==w || canvas.height!==h) renderer.setSize(w,h,false)
    aspect=width/height
    lens()
  }
  function update(b,visible,settings={}) {
    if(destroyed) return
    const was=active
    const next=qualityLevel(settings.quality,modest)
    const name=Object.hasOwn(finishes,settings.finish)?settings.finish:'classic'
    const changed=next!==quality||name!==finish
    if(pointer && (version!==settings.version || !visible || current.positionId!==b.positionId ||
        current.ply!==b.ply || current.key!==b.key || current.flipped!==b.flipped ||
        current.locked!==b.locked || current.selected!==b.selected || changed)) release()
    version=settings.version
    active=visible
    if(inspecting && (!visible || b.positionId!==current?.positionId)) setInspection(false)
    if(!visible) {
      current=null;motion=[];hover=null;focused=null;release()
      cancelAnimationFrame(frame);frame=0
      return
    }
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
      canvas.classList.remove('over-square','piece-ready')
      motion=reduced.matches||changed?[]:enqueue(motion,current,b,performance.now())
      const path=motion[0]?.paths[0]
      if(landing && path?.from===landing.from && path.to===landing.to) motion[0].landing=landing
      layout(motion[0]?.board || b)
    }
    current=b
    if(pointer) pointer.board=b
    paints();schedule()
  }
  const point=new T.Vector2(),spot=new T.Vector3()
  function rayAt(e,ignore) {
    const rect=canvas.getBoundingClientRect()
    const x=e.clientX-rect.left,y=e.clientY-rect.top
    if(x<0 || y<0 || x>=rect.width || y>=rect.height) return null
    point.set(x/rect.width*2-1,1-y/rect.height*2)
    raycaster.setFromCamera(point,camera)
    const ground=raycaster.ray.intersectPlane(plane,spot)
    const hits=pieces.hits(raycaster,ignore)
    if(hits[0]===null)return null // A piece resting on the felt blocks clicks through it.
    const floor=ground?squareAt(ground.x,ground.z,current.flipped):null
    const square=current.learning && current.selected && hits.length?hits[0]:resolveSquare(current,ground,hits)
    return {ground,front:hits[0],floor,square}
  }
  function hit(e) {return rayAt(e)?.square??null}
  function highlight(sq) {
    if(hover===sq) return
    hover=sq
    canvas.classList.toggle('over-square',Boolean(sq))
    canvas.classList.toggle('piece-ready',!!sq && current.pieces[sq]?.[0]===current.turn)
    paints();schedule()
  }
  function stopMotion() {
    if(!motion.length) return
    motion=[];layout(current);paints();schedule()
  }
  reduced.addEventListener('change',stopMotion,options)
  function trackHover() {
    hoverFrame=0
    if(active && !inspecting && pendingHover && !pointer && !current.locked && !motion.length) highlight(hit(pendingHover))
    pendingHover=null
  }
  function grab(square) {
    const {root}=position.get(square)
    pointer.grip={root,heading:root.rotation.y,angle:0,targets:dragTargets(current,square)}
    root.position.y=.24
    canvas.classList.add('holding')
    if(gripHelp) gripHelp.textContent=pointer.touch
      ?tr('Desliza otro dedo para girar la pieza','Slide a second finger to turn the piece')
      :tr('Gira la pieza con la rueda del ratón','Turn the piece with the mouse wheel')
    syncPieces();paints();schedule()
  }
  function turnPiece(delta) {
    const grip=pointer.grip
    if(!delta) return
    const a=grip.angle+delta
    grip.angle=Math.atan2(Math.sin(a),Math.cos(a))
    grip.spun=true
    grip.root.rotation.y=grip.heading+grip.angle
    syncPieces();schedule()
  }
  function atPress(e) {
    return Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)<6
  }
  function carry(e) {
    const grip=pointer.grip
    grip.event=null
    // Ignore only the piece in hand. An illegal front piece must still
    // block a legal capture behind it, even at the lowest playing angle.
    const ray=rayAt(e,grip.root)
    // At a shallow angle the top of the original piece can project onto
    // another rank. Returning to the press point must always cancel.
    const target=atPress(e)?pointer.square:ray?.front??ray?.floor??null
    const to=grip.targets.includes(target)?target:null
    if(target!==grip.over) {
      grip.over=target
      grip.to=to
      if(gripHelp) gripHelp.textContent=to
        ?pointer.square+' → '+to+tr(' · Suelta para jugar',' · Release to play')
        :current.learning && target && target!==pointer.square
          ?pointer.square+' → '+target+tr(' · Suelta para ver por qué no se puede',' · Release to see why it’s illegal')
          :tr('Suelta para cancelar','Release to cancel')
      paints()
    }
    if(!ray?.ground) return
    let x=clamp(ray.ground.x,-3.95,3.95),z=clamp(ray.ground.z,-3.95,3.95)
    if(target===pointer.square) [x,z]=center(pointer.square,current.flipped)
    if(to) {
      const [tx,tz]=center(to,current.flipped)
      const snap=ray.front?1:.32
      x+=(tx-x)*snap
      z+=(tz-z)*snap
    }
    // Clear nearby pieces with the base, and keep the landing square visible.
    let lift=pointer.touch ? .78 : .48
    for(const {root,box} of position.values()) {
      if(root===grip.root) continue
      const d=Math.hypot(x-root.position.x,z-root.position.z)
      lift=Math.max(lift,(box.max.y+.06)*clamp((1.12-d)/.55,0,1))
    }
    grip.root.position.set(x,lift,z)
    syncPieces()
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!active || e.button!==0) return
    if(pointer) {
      if(pointer.touch && pointer.grip && e.pointerType==='touch' && !e.isPrimary && !pointer.grip.twist) {
        e.preventDefault()
        pointer.grip.twist={id:e.pointerId,x:e.clientX}
        canvas.setPointerCapture(e.pointerId)
      }
      return
    }
    if(!e.isPrimary) return
    e.preventDefault()
    pendingHover=null
    // Don't pick a different piece under the final pose of a moving one.
    if(motion.length) {stopMotion();return}
    const ray=inspecting||preview?null:rayAt(e)
    const square=current.locked?null:ray?.square??null
    const occupied=ray?.front || current.pieces[ray?.floor]
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,drag:false,board:current,version,square,
      width:canvas.clientWidth,height:canvas.clientHeight,orbit:!occupied,touch:e.pointerType==='touch'}
    canvas.setPointerCapture(e.pointerId)
    highlight(null)
    if(drop && square && current.pieces[square]?.[0]===current.turn) grab(square)
  },options)
  canvas.addEventListener('wheel',e=>{
    if(!pointer?.grip || e.ctrlKey) return
    e.preventDefault()
    const delta=e.deltaY||e.deltaX
    turnPiece(clamp(e.deltaMode?delta*16:delta,-120,120)*.006)
  },{...options,passive:false})
  canvas.addEventListener('pointermove',e=>{
    if(!active) return
    if(!pointer) {
      if(!inspecting && e.pointerType==='mouse' && !current.locked && !motion.length) {
        pendingHover=e
        if(!hoverFrame) hoverFrame=requestAnimationFrame(trackHover)
      }
      return
    }
    const twist=pointer.grip?.twist
    if(twist && twist.id===e.pointerId) {
      turnPiece((e.clientX-twist.x)*2*Math.PI/Math.min(300,pointer.width))
      twist.x=e.clientX
      return
    }
    if(pointer.id!==e.pointerId) return
    const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y
    if(!pointer.drag && atPress(e)) return
    if(!pointer.drag) {
      pointer.drag=true
      if(!pointer.grip && !pointer.orbit) return
      resize()
      if(!pointer) return
    }
    if(pointer.grip) {pointer.grip.event=e;schedule();return}
    if(!pointer.orbit) return
    canvas.classList.add('orbiting')
    const angle=pointer.yaw-(inspecting?210:120)*dx/canvas.clientWidth
    yaw=inspecting?angle%360:clamp(angle,-42,42)
    pitch=clamp(pointer.pitch+90*dy/canvas.clientHeight,inspecting?displayMinimum:playMinimum,78)
    lens()
  },options)
  function release() {
    const saved=pointer
    pointer=pendingHover=null
    if(!saved) return
    const {grip}=saved
    if(grip) {
      const [x,z]=center(saved.square,saved.board.flipped)
      grip.root.position.set(x,0,z)
      grip.root.rotation.set(0,grip.heading,0)
      syncPieces();paints();schedule()
    }
    canvas.classList.remove('orbiting','holding')
    for(const id of [saved.id,grip?.twist?.id]) {
      if(id!=null && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id)
    }
    if(saved.drag && active) resize()
  }
  function endPointer(e) {
    if(!pointer) return
    if(pointer.grip?.twist?.id===e.pointerId) {pointer.grip.twist=null;return}
    if(pointer.id!==e.pointerId) return
    if(e.type!=='pointerup' || canvas.ownerDocument.querySelector?.('dialog[open]')) return release()
    const saved=pointer,{grip,square:from,version}=saved
    if(grip && (saved.drag || !atPress(e))) {
      // The final event can precede the scheduled frame, especially on mobile.
      carry(e)
      const {to,over,root,heading,angle}=grip
      const {x,y,z}=root.position
      release()
      if(to) {
        landing={from,to,x,y,z,heading,angle}
        try {drop({from,to,version})} finally {landing=null}
      } else if(current.learning && over && over!==from) {
        // Only lessons explain a rejected drop. Never convert it to a tap
        // on a different square, or count it as a puzzle attempt.
        drop({from,to:over,version})
      }
      return
    }
    release()
    if(grip?.spun) return
    const sq=tapSquare(saved,e,current,inspecting,from && !saved.drag?hit(e):null)
    if(sq) pick(sq)
  }
  for(const name of ['pointerup','lostpointercapture','pointercancel']) canvas.addEventListener(name,endPointer,options)
  canvas.addEventListener('pointerleave',()=>{pendingHover=null;highlight(null)},options)
  window.addEventListener('blur',release,options)
  window.addEventListener('pagehide',release,options)
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape' && pointer) {
      e.preventDefault();e.stopPropagation();release()
    }
  },{...options,capture:true})
  tilt.addEventListener('input',()=>{const value=Number(tilt.value);release();pitch=value;lens()},options)
  inspect?.addEventListener('click',()=>setInspection(!inspecting),options)
  reset.addEventListener('click',()=>setInspection(false,true),options)
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault()
    failure(Error(tr('Se ha perdido el contexto gráfico.','The graphics context was lost.')))
  },options)
  const resizeObserver=new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  window.addEventListener('resize',resize,options)
  function dispose(releaseContext=false) {
    if(destroyed) return
    release()
    destroyed=true
    cancelAnimationFrame(frame)
    cancelAnimationFrame(hoverFrame)
    events.abort()
    if(board) board.inert=false
    if(inspecting) setInspection(false,true)
    pieces.dispose()
    table?.dispose()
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
    if(preview||releaseContext) renderer.forceContextLoss?.()
  }
  return {update,dispose,focus(sq) {focused=sq;paints();schedule()},
    render(){
      if(!active||destroyed||context.isContextLost())return
      renderer.render(scene,camera)
      return canvas
    }}
}
