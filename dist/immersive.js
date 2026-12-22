import {buildStage} from './immersive/stage.js'
import {dragTargets} from './game.js'
import {tr} from './language.js'

// This is a view onto the academy's live board. The controller still owns
// turns, prompts, promotions, analysis, the opponent and the student's record.
const cameras={
  orbita:tr('Órbita','Orbit'),libre:tr('Libre','Free'),
  rey:tr('Rey','King'),aerea:tr('Ver todo','Overview')
}
const movement={
  KeyW:['↑',tr('Avanzar','Forward')],KeyA:['←',tr('Izquierda','Left')],
  KeyS:['↓',tr('Retroceder','Back')],KeyD:['→',tr('Derecha','Right')],
  KeyQ:['−',tr('Bajar','Descend')],KeyE:['+',tr('Subir','Ascend')]
}
const resolution=q=>q==='high'?'high':'low'
export function markers(board,from,targets,focus){
  const marks={}
  for(const sq of board.last)marks[sq]='gold'
  for(const sq of board.marks)marks[sq]='good'
  if(from)marks[from]='gold'
  for(const sq of targets)marks[sq]=board.pieces[sq]?'take':'move'
  if(board.attempt?.to)marks[board.attempt.to]=board.attempt.legal?'gold':'bad'
  if(board.check)marks[board.check]='bad'
  if(focus)marks[focus]='focus'
  return marks
}

export function createScene({canvas,pick,drop,failure,names,quality,nativeScreen,screenshotButton=''}){
  const events=new AbortController()
  const listen=(target,type,fn,opts)=>target.addEventListener(type,fn,{...opts,signal:events.signal})
  const gallery=canvas.parentElement
  const panel=document.createElement('div')
  panel.className='castle-panel'
  const enter=tr('Entrar en el castillo a pantalla completa (H)','Enter full-screen castle (H)')
  const leave=tr('Salir de pantalla completa','Exit full screen')
  panel.innerHTML=`
    <div class="castle-cameras" role="group" aria-label="${tr('Cámara del castillo','Castle camera')}">
      ${Object.entries(cameras).map(([key,title])=>`<button type="button" data-camera="${key}">${title}</button>`).join('')}
      <button type="button" class="castle-enter" aria-label="${enter}" title="${enter}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M7 17l10-10m-7 0h7v7"/></svg></button>
    </div>
    <div class="castle-help"></div>
    <div class="castle-walk" hidden>${Object.entries(movement).map(([key,[arrow,text]])=>
      `<button type="button" data-walk="${key}" aria-label="${text}" title="${text}">${arrow}</button>`).join('')}</div>
    <span class="castle-label" aria-hidden="true" hidden></span>
    <div class="castle-info" aria-hidden="true"></div>
    <div class="castle-recover">
      ${screenshotButton}
      <button type="button" data-camera="libre">${cameras.libre}</button>
      <button type="button" data-camera="aerea">${cameras.aerea}</button>
    </div>
    <button type="button" class="castle-leave" aria-label="${leave}" title="${leave} (Esc)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4m11-5v5h5m0 6h-5v5M4 15h5v5"/></svg>${tr('Salir','Exit')}</button>`
  const tag=panel.querySelector('.castle-label')
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let b,visible=false,version,heldVersion,focus=null,camera='orbita',full=false,grab=null
  let level=resolution(quality)
  const canDrag=s=>visible&&!b.locked&&b.pieces[s]?.[0]===b.turn
  function paint(){
    if(!visible)return
    stage.guide(markers(b,grab?.from??b.selected,grab?.targets??b.targets,focus),[])
  }
  function preview(from){
    if(from)heldVersion=version
    grab=from?{from,targets:dragTargets(b,from)}:null
    paint()
    return grab?.targets??[]
  }
  function label(square,e,hand){
    if(!e||!visible||(!square&&!hand)){tag.hidden=true;return}
    const from=hand?.from??square
    const code=b.pieces[from]
    if(!code){tag.hidden=true;return}
    tag.textContent=hand&&square!==from?(hand.legal?from+' → '+square:
      square&&b.learning?from+' → '+square+tr(' · Revisar',' · Check'):tr('Cancelar','Cancel')):
      names[code[1]]+' · '+from
    const rect=canvas.getBoundingClientRect()
    const x=e.clientX-rect.x,y=e.clientY-rect.y
    tag.hidden=false
    tag.style.transform='translate('+Math.max(4,Math.min(x+12,rect.width-tag.offsetWidth-5))+'px,'+
      (y<65?y+18:y-(e.pointerType==='touch'?62:42))+'px)'
  }
  const stage=buildStage(canvas,{
    quality:level,reduced:reduced.matches,playing:()=>true,failure,
    boardArea:(w,h)=>({x:w/2,y:h/2,w,h}),canDrag,preview,label,
    pick:sq=>{if(visible&&!b.locked)pick(sq)},
    drop:(from,to)=>{
      if(heldVersion===version&&canDrag(from)&&(b.learning||dragTargets(b,from).includes(to)))
        drop({from,to,version:heldVersion})
    },
    overview:()=>change('aerea'),orbiting:()=>display('orbita')
  })
  gallery.append(panel)
  function display(next){
    camera=next
    for(const button of panel.querySelectorAll('[data-camera]'))
      button.setAttribute('aria-pressed',String(button.dataset.camera===next))
    panel.querySelector('.castle-walk').hidden=next!=='libre'
    panel.querySelector('.castle-help').textContent=next==='libre'?
      tr('WASD caminar · Q/E altura · Arrastra para mirar','WASD walk · Q/E height · Drag to look'):
      tr('Arrastra piezas o el fondo · Rueda para acercarte','Drag pieces or the background · Scroll to zoom')
  }
  function change(next,instant=false){
    display(next)
    stage.toView(next,instant)
  }
  let fullOpener
  function immerse(on,opener='.castle-enter'){
    if(on)fullOpener=opener
    full=on
    document.body.classList.toggle('castle-full',on)
    nativeScreen?.(on)
    if(visible){
      stage.resize()
      const button=on?panel.querySelector('.castle-leave'):document.querySelector(fullOpener)
      button?.focus({preventScroll:true})
    }
  }
  listen(panel,'click',e=>{
    const button=e.target.closest('button')
    if(!button)return
    if(button.dataset.camera)change(button.dataset.camera)
    if(button.matches('.castle-enter,.castle-leave'))immerse(!full)
  })
  for(const btn of panel.querySelectorAll('[data-walk]')){
    listen(btn,'pointerdown',e=>{
      e.preventDefault()
      btn.setPointerCapture(e.pointerId)
      stage.drive(btn.dataset.walk,true)
    })
    listen(btn,'lostpointercapture',()=>stage.drive(btn.dataset.walk,false))
    listen(btn,'keydown',e=>{if(e.key===' '||e.key==='Enter')stage.drive(btn.dataset.walk,true)})
    listen(btn,'keyup',()=>stage.drive(btn.dataset.walk,false))
    listen(btn,'blur',()=>stage.drive(btn.dataset.walk,false))
  }
  listen(window,'keydown',e=>{
    if(!visible||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||
      e.target.closest?.('input,textarea,select,[contenteditable=true]')||document.querySelector('dialog[open]'))return
    if(e.key==='Escape'){
      if(!stage.cancel()){
        if(!full)return
        immerse(false)
      }
    }else if(e.code==='KeyH'&&!e.repeat)immerse(!full)
    else if(e.code==='KeyR'&&!e.repeat)change('aerea')
    else if(camera==='libre'&&Object.hasOwn(movement,e.code))stage.drive(e.code,true)
    else if(e.key==='+'||e.key==='-')stage.magnify(e.key==='+'?1.35:1/1.35)
    else return
    e.preventDefault()
  },{capture:true})
  listen(window,'keyup',e=>stage.drive(e.code,false))
  listen(window,'pagehide',stage.stop)
  listen(document,'focusin',e=>{if(e.target.closest?.('dialog'))stage.stop()})
  listen(reduced,'change',()=>stage.reduce(reduced.matches))
  listen(canvas,'webglcontextlost',e=>{
    e.preventDefault()
    failure(Error(tr('Se perdió el contexto del castillo.','Castle graphics context lost.')))
  })
  const observer=new ResizeObserver(()=>{if(visible)stage.resize()})
  observer.observe(canvas)
  function update(board,show,settings){
    const changed=!b||b.positionId!==board.positionId||b.flipped!==board.flipped
    const moved=changed||b.ply!==board.ply||b.key!==board.key
    if(changed||!show||b?.locked!==board.locked||b?.selected!==board.selected||version!==settings.version){
      if(changed||!show)stage.stop()
      else stage.cancelGrip()
    }
    const old=b
    b=board
    version=settings.version
    visible=show
    if(!show){
      if(full)immerse(false)
      b=null
      stage.pause()
      return
    }
    panel.querySelector('.castle-info').textContent=settings.brief
    if(full&&settings.finished)immerse(false)
    const q=resolution(settings.quality)
    if(level!==q){level=q;stage.quality(level)}
    if(changed){
      stage.forgetCamera()
      stage.resume()
    }
    if(moved){
      const animate=!changed&&b.ply===old.ply+1&&b.last.length===2
      stage.setPosition(settings.fen,0,animate?b.last:null,!b.flipped,b.losses,b.captures)
    }
    if(changed)change(camera,true)
    paint()
  }
  function dispose(){
    visible=false
    if(full)immerse(false)
    observer.disconnect()
    events.abort()
    stage.dispose()
    panel.remove()
  }
  return {update,dispose,render:stage.render,enterFull(){immerse(true,'#window-button')},
    leaveFull(){if(full)immerse(false)},focus(sq){focus=sq;paint()}}
}
