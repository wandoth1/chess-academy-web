import * as T from '../vendor/three.module.min.js'
import {createHall} from './hall.js'
import {sunbeams} from './light.js'
import {createCourt} from './court.js'
import {outsideEdge} from '../captured.js'
import {homeAngle,homeYaw,elevation,orbitPose,projectOrbit,walkEye,clearance,gripPlane,slide} from './orbit.js'

const {clamp,lerp,degToRad}=T.MathUtils
const center=sq=>new T.Vector3(sq.charCodeAt(0)-100.5,0,4.5-Number(sq[1]))
function hitSquare(p) {
  const x=Math.floor(p.x+4),z=Math.floor(p.z+4)
  return x>=0&&x<8&&z>=0&&z<8?'abcdefgh'[x]+(8-z):null
}
// Keep the initial pawns and their destination dots in sight, even in portrait.
export function freeStart(white,width,height,withCaptures=false){
  // A little extra elevation on very short canvases separates nearby
  // pawn heads from the dots by more than the tap/drag threshold.
  const side=white?1:-1
  const y=(withCaptures?5.95:4.85)+clamp((260-Math.min(width*.8,height))/80,0,1.1)
  // Leave room for both outside columns, even on a tall phone.
  const halfWidth=degToRad(withCaptures?40.5:39)
  return {x:side*(withCaptures?2.8:1.8),y,z:side*(withCaptures?7.1:6.35),
    yaw:(white?Math.PI:0)+(withCaptures?.34:.35),pitch:-Math.atan2(y,withCaptures?6.17:5.42),
    fov:clamp(T.MathUtils.radToDeg(2*Math.atan(Math.tan(halfWidth)*height/width)),66,withCaptures?135:124)}
}

// A small sideways wobble on a crown must not become a move to the
// square behind it. Once dragging, aim at a visible carving or floor dot.
// Keep the displayed foot inside that same square even at shallow angles.
export function dragAim({inside,distance,front,land,at,source,start,targets,validGrip}){
  // Looking up at a tall piece from below may give no initial grip plane.
  const guard=distance<6 || (at.distanceToSquared(start)<.25**2 && ((validGrip&&land)||distance<12))
  let target=!inside?null:guard?source:front||(land&&hitSquare(land))
  // On small boards the near edge of a pawn's next square can project
  // directly behind its crown. For short drags require the painted dot.
  if(distance<10&&!front&&land&&target&&land.distanceToSquared(center(target))>.18**2)target=source
  const legal=!!target&&targets.includes(target)
  if(target){
    const base=center(target)
    if(guard||front||target===source)at.copy(base)
    else {
      at.copy(land)
      if(legal)at.lerp(base,.68)
    }
  }
  return {target,legal}
}

const easing=x=>x*x*(3-2*x)
const tau=2*Math.PI

// Parallel rays in the playing view keep the two back ranks equally legible.
export function overhead(white,x=0,z=0){
  return {x,y:10.55,z:z+(white?4.95:-4.95),
    yaw:white?Math.PI:0,pitch:-Math.atan2(10.55,4.95),fov:44}
}
export function fitBoard(cam,width,height,region,zoom,rightEdge=0,leftEdge=0){
  // Use spare lateral space before shifting the centre of the board.
  const right=Math.max(4.57,rightEdge+.2),left=Math.max(4.57,leftEdge+.2)
  const scale=Math.max((left+right)/region.w,9.14/region.h)
  const unit=scale/zoom
  const x=region.x+Math.max(0,left/scale-region.w/2)-Math.max(0,right/scale-region.w/2)
  cam.left=-x*unit
  cam.right=(width-x)*unit
  cam.top=region.y*unit
  cam.bottom=(region.y-height)*unit
  cam.updateProjectionMatrix()
}

export function buildStage(canvas,options) {
  const events=new AbortController()
  const listen=(target,type,fn,opts)=>target.addEventListener(type,fn,{...opts,signal:events.signal})
  let disposed=false,paused=false,hoverFrame=0,pendingCarry=null
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'})
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.92
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  const scene=new T.Scene()
  scene.background=new T.Color(0x171929)
  scene.fog=new T.FogExp2(0x262439,.035)
  const perspective=new T.PerspectiveCamera(54,1,.038,65)
  const tableCam=new T.OrthographicCamera(-5,5,5,-5,3.8,50)
  const hallCam=new T.PerspectiveCamera(44,1,.038,65)
  let camera=perspective
  const main=new T.DirectionalLight(0xffdb9e,3.8)
  main.position.set(7.5,6.8,4.6)
  const shadow=main.shadow
  main.castShadow=true
  Object.assign(shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.8,far:23})
  shadow.camera.updateProjectionMatrix()
  shadow.normalBias=.009
  shadow.bias=-.0003
  shadow.intensity=.99
  const edge=new T.DirectionalLight(0x86b9ff,1.86)
  edge.position.set(-5,1.8,-1.7)
  scene.add(main,edge,new T.HemisphereLight(0xc8dfff,0xc58b71,.59))
  const low=options.quality==='low'
  let hall=createHall(scene,{low})
  let court=createCourt(scene,{low})
  const shimmer=sunbeams(scene)
  scene.environmentIntensity=.26
  const guides=makeGuides(scene), ray=new T.Raycaster(), point=new T.Vector2()
  const floor=new T.Plane(new T.Vector3(0,1,0),0)
  const keys=new Set()
  let view='portada',step=0,width=0,height=0,frame=0,lastTime=0,current,travel,move,fen='',hover,press
  let quality=options.quality,reduced=options.reduced,king='e8',lastHidden
  let white=false,losses=[],captures=[],rightEdge=0,leftEdge=0,zoom=1,panX=0,panZ=0,pinch
  let yaw=0,angle=homeAngle,landing,hoverEvent,walkCheck=false,freePose,freeMoved=false
  const onTable=()=>view==='orbita'||view==='aerea'
  const orbit=()=>orbitPose({yaw,angle,zoom,x:panX,z:panZ},width,height,options.boardArea(width,height),
    white?rightEdge:-rightEdge,white?-leftEdge:leftEdge)
  const touches=new Map()
  function renderFrame(time){
    try {draw(time)}
    catch(error){
      if(!options.failure)throw error
      options.failure(error)
    }
  }
  function redraw(){
    if(!disposed&&!paused&&!frame&&!document.hidden)frame=requestAnimationFrame(renderFrame)
  }
  function invalidate(){renderer.shadowMap.needsUpdate=true;redraw()}
  function preset(){
    const narrow=width/height<1, portrait=width/height<.74
    if(view==='portada') return {x:narrow?1.26:1.55,y:narrow?2.52:1.79,z:narrow?-6.37:-5.63,
      yaw:narrow?-.107:-.08,pitch:narrow?-.44:-.135,fov:narrow?73:55}
    if(view==='aerea') return overhead(white,panX,panZ)
    if(view==='orbita')return orbit()
    if(view==='libre'){
      if(!options.playing())return {x:.02,y:1.01,z:-1.87,yaw:-.1,pitch:-.015,fov:69}
      return freeStart(white,width,height,!!(losses.length||captures.length))
    }
    const k=center(king)
    if(options.playing())return {x:k.x,y:1.49,z:k.z,yaw:Math.atan2(-k.x,-k.z),pitch:-.31,fov:narrow?85:76}
    const angle=[portrait?.71:narrow?.56:.49,.75,portrait?-.39:narrow?-.24:.12,.3,.73][step]
    const tilt=portrait?[-.55,-.33,-.36,-.4,-.44][step]:step===2?-.28:-.32
    return {x:k.x,y:1.49,z:k.z,yaw:angle,pitch:tilt,fov:narrow?82:73}
  }
  function toView(mode,instant=false){
    stop()
    showHover(null)
    const aerial=view==='aerea'
    const wasOrbit=view==='orbita'
    if(mode==='portada'||view===mode||!options.playing()){freePose=null;freeMoved=false}
    else if(view==='libre'&&freeMoved)freePose={...(travel?.to??current)}
    view=mode
    if(onTable()){zoom=1;panX=panZ=0;angle=homeAngle;yaw=homeYaw(white)}
    const to=mode==='libre'&&freePose?{...freePose,fov:preset().fov}:preset()
    if(!current||instant||reduced||onTable()||Object.keys(to).every(key=>to[key]===current[key])){
      current=to
      travel=null
      project()
    }
    else{
      const from={...current}
      from.yaw-=Math.round((from.yaw-to.yaw)/tau)*tau
      travel={start:performance.now(),from,to,aerial,wasOrbit,k:0,duration:mode==='portada'?570:650}
      current={...to}
      for(const field in current)current[field]=from[field]
    }
    redraw()
  }
  function resize(){
    width=Math.max(1,canvas.clientWidth)
    height=Math.max(1,canvas.clientHeight)
    const cap={low:900000,normal:1900000,high:3500000}[quality]
    const ratio=Math.min(window.devicePixelRatio,quality==='high'?2:1.4,Math.sqrt(cap/(width*height)))
    if(renderer.getPixelRatio()!==ratio||canvas.width!==Math.floor(width*ratio)||canvas.height!==Math.floor(height*ratio))
      renderer.setDrawingBufferSize(width,height,ratio)
    const size={low:512,normal:1024,high:1536}[quality]
    if(shadow.mapSize.x!==size){
      shadow.map?.dispose()
      shadow.map=null
      shadow.mapSize.setScalar(size)
    }
    if(!onTable()&&view!=='libre')toView(view,true)
    else {
      stop()
      if(travel)current=travel.to
      travel=null
      if(onTable()||!freeMoved)current=preset()
      else current.fov=preset().fov
      project()
    }
    invalidate()
  }
  // Focus the playable area above the instructions instead of moving pieces
  // or changing the coordinate conversion between the two views.
  function project(){
    if(view==='orbita')current=orbit()
    const {x,y,z,yaw,pitch}=current
    camera=view==='aerea'?tableCam:perspective
    camera.position.set(x,y,z)
    camera.lookAt(x+Math.sin(yaw)*Math.cos(pitch),y+Math.sin(pitch),z+Math.cos(yaw)*Math.cos(pitch))
    if(camera===tableCam)fitBoard(camera,width,height,options.boardArea(width,height),zoom,rightEdge,leftEdge)
    else if(view==='orbita')projectOrbit(camera,current,width,height)
    else{
      camera.aspect=width/height
      camera.fov=current.fov
      camera.clearViewOffset()
      if(travel?.wasOrbit){
        camera.setViewOffset(width,height,travel.from.shiftX*(1-travel.k),travel.from.shiftY*(1-travel.k),width,height)
      }
      if(travel?.aerial){
        const region=options.boardArea(width,height)
        const scale=Math.min(region.w,region.h)
        const amount=1-travel.k
        camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(degToRad(current.fov/2))*lerp(1,height/scale,amount)))
        camera.setViewOffset(width,height,(width/2-region.x)*amount,(height/2-region.y)*amount,width,height)
      }
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    const hide=view==='rey'&&camera.position.distanceToSquared(center(king).setY(1.45))<.32
    if(lastHidden!==hide) {
      const royal=court.pieces.get(king)
      if(royal) royal.visible=!hide
      lastHidden=hide
      renderer.shadowMap.needsUpdate=true
    }
  }
  function arrange(){
    // Only reframe a pristine free view. Walking, looking around or using
    // the wheel takes ownership of that camera until the next reset.
    const reframe=view==='libre'&&!freeMoved&&Boolean(court.sidelined.length)!==Boolean(losses.length||captures.length)
    court.setFen(fen,losses,white,captures)
    rightEdge=outsideEdge(losses.length)
    leftEdge=outsideEdge(captures.length)
    if(reframe){
      if(travel)travel.to=preset()
      else current=preset()
    }
  }
  function settle(){
    if(move){
      arrange()
      walkCheck=true
      move=null
      lastHidden=null
      invalidate()
    }
  }
  function setPosition(next,index,delta,fromWhite=false,lost=[],taken=[]){
    settle()
    // A reply should not interrupt walking or a camera gesture. Never
    // retain a grip or an uncommitted click across a change of position.
    if(view==='libre'&&options.playing()&&!press?.piece){
      if(press&&!press.moved)release()
      showHover(null)
    }else stop()
    step=index
    const prev=fen,oldKing=king
    fen=next
    white=fromWhite
    losses=lost
    captures=taken
    court.board.userData.orient(white)
    king=white?'e1':'e8'
    const kingCode=white?'K':'k'
    for(const [rank,row] of fen.split(' ')[0].split('/').entries()) {
      if(row.includes(kingCode)){
        const before=row.split(kingCode)[0].replace(/[1-8]/g,n=>' '.repeat(+n))
        king='abcdefgh'[before.length]+(8-rank)
      }
    }
    if(delta && !reduced && prev!==fen && court.pieces.has(delta[0])){
      const [from,to]=delta
      const hand=landing?.from===from&&landing.to===to?landing:null
      move={from,to,a:hand?.point??center(from),b:center(to),start:performance.now(),hand,
        leap:court.pieces.get(from).userData.type==='N'}
    } else arrange()
    lastHidden=null
    if(view==='rey'&&(!options.playing()||oldKing!==king))toView('rey')
    walkCheck=true
    showHover(null)
    invalidate()
  }
  function advance(time){
    const t=clamp((time-move.start)/(move.hand?155:options.playing()?265:720),0,1)
    if(t===1){settle();return}
    const {from,to,a,b,leap,hand}=move,k=easing(t)
    const lift=hand?a.y*(1-k):(leap?1.13:.25)*Math.sin(Math.PI*k)
    if(court.pieces.has(to)&&to!==from) court.place(to,b.x,-1.7*(hand?easing(Math.min(1,t*1.6)):easing(clamp((k-.35)/.48,0,1))),b.z)
    const piece=court.place(from,lerp(a.x,b.x,k),lift,lerp(a.z,b.z,k))
    if(hand)piece.rotation.y=hand.heading+(1-k)*hand.angle
    renderer.shadowMap.needsUpdate=true
  }
  function walk(dt){
    if(view!=='libre'||press?.piece)return
    const f=Number(keys.has('KeyW'))-Number(keys.has('KeyS'))
    const l=Number(keys.has('KeyA'))-Number(keys.has('KeyD'))
    const u=Number(keys.has('KeyE'))-Number(keys.has('KeyQ'))
    const speed=dt*(keys.has('ShiftLeft')?4.8:2.55)/Math.max(1,Math.hypot(f,l,u))
    walkEye(current,court.models(),speed*f,speed*l,speed*u)
  }
  // Keep the architecture in perspective around the parallel playing surface.
  // Both views share their focus and scale at the centre of the board.
  // Draw each mesh once, without an extra render target or another shadow map.
  function renderTable(){
    hallCam.position.copy(tableCam.position)
    hallCam.quaternion.copy(tableCam.quaternion)
    const span=tableCam.top-tableCam.bottom
    hallCam.fov=T.MathUtils.radToDeg(2*Math.atan(span/(2*Math.hypot(10.55,4.95))))
    const unit=span/height
    hallCam.setViewOffset(width,height,width/2+tableCam.left/unit,height/2-tableCam.top/unit,width,height)
    const dirty=renderer.shadowMap.needsUpdate,back=scene.background
    const front=scene.children.filter(m=>m!==hall&&!m.isLight&&m.visible)
    for(const node of front)node.visible=false
    renderer.shadowMap.needsUpdate=false
    renderer.render(scene,hallCam)
    for(const node of front)node.visible=true
    hall.visible=false
    renderer.shadowMap.needsUpdate=dirty
    scene.background=null
    renderer.autoClear=false
    renderer.clearDepth()
    renderer.render(scene,tableCam)
    renderer.autoClear=true
    scene.background=back
    hall.visible=true
  }
  function draw(time){
    frame=0
    if(disposed||document.hidden)return
    if(pendingCarry&&press?.piece){
      const event=pendingCarry
      pendingCarry=null
      carry(event,true)
    }
    if(travel){
      const k=easing(clamp((time-travel.start)/travel.duration,0,1))
      travel.k=k
      for(const field in current) current[field]=lerp(travel.from[field],travel.to[field],k)
      current.y+=Math.sin(Math.PI*k)*.24
      if(k===1) travel=null
    }
    if(move) advance(time)
    if(keys.size||walkCheck){
      walk(Math.min((time-lastTime)*.001,.07))
      walkCheck=false
    }
    lastTime=time
    project()
    if(hoverEvent)sampleHover()
    if(!reduced){
      hall.userData.update?.(time/1000)
      shimmer(time/1000)
    }
    guides.group.visible=!move
    if(camera===tableCam)renderTable()
    else renderer.render(scene,camera)
    options.onFrame?.(renderer.info)
    if(move||travel||keys.size) redraw()
  }
  function sampleHover(){
    if(hoverFrame)cancelAnimationFrame(hoverFrame)
    hoverFrame=0
    const event=hoverEvent
    hoverEvent=null
    if(event&&!disposed&&!press&&!move&&!travel&&!keys.size)showHover(square(event),event)
  }
  function floorPoint(e){
    const rect=canvas.getBoundingClientRect()
    point.set((e.clientX-rect.x)/rect.width*2-1,1-(e.clientY-rect.y)/rect.height*2)
    ray.setFromCamera(point,camera)
    return ray.ray.intersectPlane(floor,new T.Vector3())
  }
  function square(e){
    const land=floorPoint(e)
    const hit=court.contactPoint(ray)
    return hit?hit.square:land&&hitSquare(land)
  }
  function showHover(sq,event){
    if(!sq)hoverEvent=null
    if(hover===sq&&!press?.piece){
      if(sq&&event&&canvas.classList.contains('ready'))options.label(sq,event)
      return
    }
    hover=sq
    const hand=sq&&options.canDrag(sq)
    canvas.classList.toggle('hit',!!sq)
    canvas.classList.toggle('ready',!!hand)
    court.highlight(hand?sq:null)
    guides.hover(sq)
    options.label(hand?sq:null,event)
    redraw()
  }
  function rotate(dx,dy){
    if(onTable()){
      if(view==='aerea'){
        view='orbita'
        yaw=white?Math.PI:0
        angle=degToRad(63)
        options.orbiting()
      }
      yaw=(yaw-dx*4.8/Math.max(500,width))%tau
      angle=elevation(angle+dy*1.65/Math.max(390,height))
      project()
    }else{
      if(view==='libre')freeMoved=true
      const scale=degToRad(current.fov)/height
      current.yaw+=dx*scale
      current.pitch+=dy*scale
      if(view==='portada'){
        const home=preset()
        current.yaw=clamp(current.yaw,home.yaw-.65,home.yaw+.65)
        current.pitch=clamp(current.pitch,-.52,.38)
      } else current.pitch=clamp(current.pitch,-1.47,1.22)
    }
    redraw()
  }
  function offset(dx,dz){
    const limit=zoom<=1?0:Math.min(4,5*(zoom-1))
    panX=clamp(panX+dx,-limit,limit)
    panZ=clamp(panZ+dz,-limit,limit)
    if(view==='aerea')current=preset()
    project()
    redraw()
  }
  function pan(from,to){
    const a=floorPoint(from),b=floorPoint(to)
    if(a&&b)offset(clamp(a.x-b.x,-1,1),clamp(a.z-b.z,-1,1))
  }
  function magnify(ratio,e){
    if(press?.piece)return
    showHover(null)
    if(travel){
      current=travel.to
      travel=null
      project()
      redraw()
    }
    if(view==='libre'){
      freeMoved=true
      const step=clamp(Math.log(ratio)*2.1,-1.4,1.4)
      // Walk in short steps so a large wheel delta cannot jump a piece.
      const count=Math.ceil(Math.abs(step)/.16)
      for(let i=0;i<count;i++)walkEye(current,court.models(),
        Math.cos(current.pitch)*step/count,0,Math.sin(current.pitch)*step/count)
      project()
      redraw()
      return
    }
    if(!onTable()){
      const base=preset().fov
      if(view!=='portada'&&ratio<1&&current.fov>=base-.01){
        options.overview()
        return
      }
      current.fov=clamp(current.fov/ratio,base*.29,base*(view==='portada'?1.32:1))
      redraw()
      return
    }
    let before=e&&floorPoint(e)
    if(e&&view==='orbita')before=court.contactPoint(ray)?.point??before
    const next=clamp(zoom*ratio,.48,5)
    zoom=(zoom>1&&next<1)||(zoom<1&&next>1)?1:next
    offset(0,0)
    if(before&&zoom>1&&Math.max(Math.abs(before.x),Math.abs(before.z))<5){
      floorPoint(e)
      const plane=new T.Plane(new T.Vector3(0,1,0),-before.y)
      const after=ray.ray.intersectPlane(plane,new T.Vector3())
      if(after)offset(before.x-after.x,before.z-after.z)
    }
  }
  function fingers(){
    const [a,b]=touches.values()
    return {span:Math.hypot(a.x-b.x,a.y-b.y),clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2}
  }
  function takePiece(sq,e){
    const piece=court.pieces.get(sq),p=press
    p.piece=sq
    p.model=piece
    p.heading=piece.rotation.y
    p.angle=0
    p.start=piece.position.clone()
    p.targets=options.preview(sq)
    p.touch=e.pointerType==='touch'
    floorPoint(e)
    p.grip=gripPlane(ray.ray,court.contactPoint(ray)?.point)
    keys.clear()
    court.highlight(sq)
    court.place(sq,p.start.x,reduced?0:.095,p.start.z)
    canvas.classList.add('holding')
    options.label(sq,e,{from:sq})
    invalidate()
  }
  function carry(e,drawing=false){
    // Resolve the release against what is visible, excluding only the held
    // mesh. An unrelated piece must never turn into a capture behind it.
    const p=press,land=floorPoint(e)
    // A hit on a retired model (null) must block a square behind it.
    const front=court.contactPoint(ray,p.model)?.square
    const distance=Math.hypot(e.clientX-p.downX,e.clientY-p.downY)
    // Pointer capture continues across the game panel. A release there
    // must not play an invisible move underneath the controls.
    const inside=front!==null&&point.x>=-1&&point.x<=1&&point.y>=-1&&point.y<=1&&
      document.elementFromPoint(e.clientX,e.clientY)===canvas
    const at=slide(ray.ray,p.grip,p.start)
    const {target,legal}=dragAim({inside,distance,front,land,at,source:p.piece,start:p.start,
      targets:p.targets,validGrip:!!p.grip.origin})
    at.x=clamp(at.x,-4.1,4.1)
    at.z=clamp(at.z,-4.1,4.1)
    const lift=clearance(court.pieces.values(),p.model,at.x,at.z,p.touch?.24:.055)
    court.place(p.piece,at.x,lift,at.z)
    guides.hover(target,legal?'good':'gold')
    options.label(target,e,{from:p.piece,legal})
    if(drawing)renderer.shadowMap.needsUpdate=true
    else invalidate()
    return target
  }
  listen(canvas,'contextmenu',e=>e.preventDefault())
  listen(canvas,'pointerdown',e=>{
    if(e.pointerType==='touch'){
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
      canvas.setPointerCapture(e.pointerId)
      if(touches.size>=2){
        release()
        pinch=fingers()
        return
      }
    }
    if(press||![0,1,2].includes(e.button))return
    if(travel){
      current=travel.to
      travel=null
      project()
      redraw()
    }
    if(move&&options.playing()){settle();project()}
    if(move)return
    e.preventDefault()
    const secondary=e.button!==0||e.shiftKey
    const source=!secondary&&view!=='portada'?square(e):null
    showHover(null)
    press={id:e.pointerId,x:e.clientX,y:e.clientY,downX:e.clientX,downY:e.clientY,
      moved:false,source,secondary}
    canvas.setPointerCapture(e.pointerId)
    if(source&&options.canDrag(source))takePiece(source,e)
  })
  listen(canvas,'pointermove',e=>{
    if(touches.has(e.pointerId)){
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
      if(pinch&&touches.size>=2){
        const next=fingers()
        if(next.span>8&&pinch.span>8){
          magnify(next.span/pinch.span,next)
          if(onTable()&&zoom>1)pan(pinch,next)
        }
        pinch=next
        return
      }
    }
    if(!press){
      if(view!=='portada'&&!travel&&!move&&!keys.size&&e.pointerType==='mouse'){
        hoverEvent=e
        if(!hoverFrame)hoverFrame=requestAnimationFrame(sampleHover)
      }
      return
    }
    if(e.pointerId!==press.id)return
    const dx=e.clientX-press.x,dy=e.clientY-press.y
    if(!press.moved&&Math.hypot(dx,dy)<5)return
    press.moved=true
    press.x=e.clientX
    press.y=e.clientY
    if(press.piece){pendingCarry=e;redraw();return}
    if(onTable()&&zoom>1&&(press.secondary||view==='aerea')){
      pan({clientX:e.clientX-dx,clientY:e.clientY-dy},e)
    }else rotate(dx,dy)
  })
  listen(canvas,'pointerup',e=>{
    if(press?.id!==e.pointerId)return
    const p=press,from=p.piece
    const tap=!p.moved&&Math.hypot(p.downX-e.clientX,p.downY-e.clientY)<5
    const to=from&&!tap?carry(e):null
    const hand=from?{from,to,point:p.model.position.clone(),heading:p.heading,
      angle:Math.atan2(Math.sin(p.angle),Math.cos(p.angle))}:null
    release()
    if(to&&to!==from&&options.canDrag(from)){
      landing=hand
      try{options.drop(from,to)}finally{landing=null}
    }else if(tap&&!p.secondary&&!p.spun&&p.source&&!move&&!travel)options.pick(p.source)
  })
  function release(){
    pendingCarry=null
    const old=press
    press=null
    if(old?.piece){
      old.model.rotation.y=old.heading
      court.place(old.piece,old.start.x,0,old.start.z)
      canvas.classList.remove('holding')
      court.highlight(null)
      guides.hover(null)
      options.label(null)
      options.preview(null)
      invalidate()
    }
  }
  listen(canvas,'pointercancel',stop)
  listen(canvas,'lostpointercapture',e=>{
    touches.delete(e.pointerId)
    if(touches.size<2)pinch=null
    if(press?.id===e.pointerId)release()
  })
  listen(canvas,'pointerleave',()=>{if(!press)showHover(null)})
  listen(canvas,'wheel',e=>{
    if(e.ctrlKey||e.metaKey||!e.deltaY)return
    e.preventDefault()
    const pixels=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?height:1)
    if(press?.piece){
      press.angle=(press.angle+clamp(pixels,-140,140)*.006)%tau
      press.model.rotation.y=press.heading+press.angle
      press.spun=true
      invalidate()
    }else magnify(Math.exp(-clamp(pixels,-300,300)*.0023),e)
  },{passive:false})
  function drive(key,active){
    if(!active)keys.delete(key)
    else if(view==='libre'&&!press?.piece){
      showHover(null)
      if(travel){current=travel.to;travel=null}
      freeMoved=true
      keys.add(key)
      redraw()
    }
  }
  function stop(){
    release()
    showHover(null)
    keys.clear()
    touches.clear()
    pinch=null
  }
  listen(document,'visibilitychange',()=>{stop();redraw()})
  listen(window,'blur',stop)
  listen(window,'resize',()=>{if(!paused)resize()})
  function freeAssets(root){
    const assets=new Set()
    root.traverse(node=>{
      if(node.isLight||node.isInstancedMesh)node.dispose?.()
      if(node.geometry)assets.add(node.geometry)
      for(const m of [node.material].flat())if(m){
        assets.add(m)
        for(const value of Object.values(m))if(value?.isTexture)assets.add(value)
      }
    })
    for(const asset of assets)asset.dispose()
    root.clear()
  }
  function changeQuality(q){
    if(q===quality)return
    if((quality==='low')!==(q==='low')){
      // Release the heavy geometry and maps before constructing the replacement.
      // Keep the camera, game, controls, renderer and current position intact.
      stop()
      settle()
      court.dispose()
      hall.removeFromParent()
      freeAssets(hall)
      const low=q==='low'
      hall=createHall(scene,{low})
      court=createCourt(scene,{low})
      scene.environmentIntensity=.26
      if(fen)court.setFen(fen,losses,white,captures)
      court.board.userData.orient(white)
      lastHidden=null
    }
    quality=q
    resize()
  }
  function dispose(){
    if(disposed)return
    disposed=true
    stop()
    cancelAnimationFrame(frame)
    cancelAnimationFrame(hoverFrame)
    events.abort()
    court.dispose()
    guides.dispose()
    freeAssets(scene)
    renderer.dispose()
    renderer.forceContextLoss?.()
  }
  resize()
  return {setPosition,toView,drive,stop,redraw,resize,magnify,dispose,
    cancel(){if(!press)return false;stop();return true},
    cancelGrip(){if(press?.piece||press&&!press.moved)release();showHover(null)},
    pause(){
      paused=true
      stop()
      cancelAnimationFrame(frame)
      frame=0
    },
    resume(){paused=false;resize()},
    forgetCamera(){freePose=null;freeMoved=false},
    turn(dx,dy){if(!press&&!travel&&onTable())rotate(dx,dy)},
    guide(markers,lines){guides.update(markers,lines);redraw()},
    quality:changeQuality,
    reduce(on){reduced=on;if(on){settle();if(travel) toView(view,true)}},
    render(){
      if(disposed||paused||document.hidden||renderer.getContext().isContextLost())return
      drawNow()
      return canvas
    },
  }
  function drawNow(){
    if(frame) cancelAnimationFrame(frame)
    draw(performance.now())
  }
}

// True world-space guides. Lines begin and end at the indicated pieces.
function makeGuides(scene){
  const group=new T.Group()
  scene.add(group)
  const palette={gold:0xffc15a,good:0x50ffc3,bad:0xff5532,move:0xffdd94,take:0xff9358,edge:0x3c210f,focus:0x63bcff}
  const cache=new Map()
  function material(color,opacity=1){
    const key=color+':'+opacity
    if(!cache.has(key))cache.set(key,new T.MeshBasicMaterial({color:palette[color],transparent:true,
      opacity,toneMapped:false,depthWrite:false,side:T.DoubleSide}))
    return cache.get(key)
  }
  const rings=new T.RingGeometry(.39,.455,48).rotateX(-Math.PI/2)
  const dot=new T.CircleGeometry(.14,32).rotateX(-Math.PI/2)
  const rim=new T.RingGeometry(.138,.182,32).rotateX(-Math.PI/2)
  const wash=new T.PlaneGeometry(.96,.96).rotateX(-Math.PI/2)
  const hover=new T.Mesh(wash,material('gold',.29))
  scene.add(hover)
  hover.visible=false
  const lines=[]
  function update(markers,edges){
    group.clear()
    for(const shape of lines)shape.dispose()
    lines.length=0
    for(const [sq,color] of Object.entries(markers)){
      for(const shape of color==='move'?[dot,rim]:[rings,wash]){
        const mesh=new T.Mesh(shape,material(shape===rim?'edge':color,shape===wash?.28:.99))
        mesh.position.copy(center(sq)).setY(shape===wash?.009:.017)
        group.add(mesh)
      }
    }
    for(const [a,b,color] of edges){
      const start=center(a).setY(.58),end=center(b).setY(.58)
      const mid=start.clone().lerp(end,.5).setY(1.09)
      const path=new T.QuadraticBezierCurve3(start,mid,end)
      for(const [width,alpha] of [[.022,.95],[.061,.21],[.092,.075]]){
        const shape=new T.TubeGeometry(path,24,width,7,false)
        lines.push(shape)
        group.add(new T.Mesh(shape,material(color,alpha)))
      }
    }
  }
  function dispose(){
    group.removeFromParent()
    hover.removeFromParent()
    for(const asset of [rings,dot,rim,wash,...cache.values(),...lines])asset.dispose()
  }
  return {group,update,dispose,hover(sq,color='gold'){
    hover.material=material(color,color==='good'?.52:.29)
    hover.visible=!!sq
    if(sq)hover.position.copy(center(sq)).setY(.012)
  }}
}
