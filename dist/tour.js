import {tr} from './language.js'
import {rivals} from './sessions.js'
import {tourState} from './tour-state.js'

// Only the destination of an explicit "Start lesson" leaves the tour.
// No step dispatches a mode change, asks for a hint or selects a real square.
const targets=['#nav [data-mode="learn"]','#nav [data-mode="puzzles"]','#nav [data-mode="play"]',
  '.mast .coach','#nav [data-mode="progress"]','#nav [data-mode="progress"]','#tools [data-ui="settings"]']
export function tourBusy(s) {
  return !!(s.stats.restoring || s.analyzing || s.comparing || s.trainer.busy || s.play.reviewing ||
    s.play.thinking || s.puzzle.checking || s.puzzle.assessing || s.board.promotion)
}
export function canStartLesson(s,firstGame=false) {
  if(s.doingPlan || s.trainer.open || s.stats.conflict || s.stats.blocked || tourBusy(s)) return false
  if(s.mode==='play') return firstGame && !s.play.history.length && !s.play.browsing && !s.board.selected
  return s.mode==='learn' && (s.lesson.complete ||
    (!s.lesson.hints && !s.lesson.step && !s.board.ply && !s.board.selected))
}

const center=(extent,size)=>Math.round((extent-size)/2)
export function tourPlacement(width,height,w,h,rect) {
  const x=center(width,w),y=center(height,h)
  // scrollIntoView can round the scroll offset to a physical pixel.
  if(!rect || rect.width<1 || rect.height<1 || rect.top<=-1 || rect.bottom>=height+1 ||
      rect.left<=-1 || rect.right>=width+1) return {x,y}
  const above=rect.top-32,below=height-rect.bottom-32
  const down=below>=above
  const room=Math.floor(Math.max(above,below))
  if(room<Math.min(230,h)) return {x,y}
  const placed=Math.min(h,room)
  const left=Math.round(Math.max(16,Math.min(width-w-16,rect.left+(rect.width-w)/2)))
  const top=Math.round(down?rect.bottom+16:rect.top-placed-16)
  return {x:left,y:top,room}
}

// A fixed ring lights the actual control. Native modality keeps the page behind
// it inert, including keyboard shortcuts and all the real board's controls.
function positionTour(dialog,shade,step,reframe=false) {
  const target=Number.isInteger(step)?document.querySelector(targets[step]):null
  const {clientWidth:w,clientHeight:h}=document.documentElement
  if(reframe) {
    // Drop the previous constraint before measuring the new layout. Realign
    // on step/viewport changes only, never on a student's own scroll.
    dialog.style.maxHeight=''
    if(target) {
      const r=target.getBoundingClientRect()
      const tight=r.top>0 && h-r.bottom>=r.top && h-r.bottom-32<dialog.offsetHeight
      if(r.height && (r.top<0 || r.bottom>h || tight ||
          (step===6 && Math.max(r.top,h-r.bottom)<315)))
        target.scrollIntoView({block:'start',behavior:'instant'})
    }
  }
  const rect=target?.getBoundingClientRect()
  const {x,y,room}=tourPlacement(w,h,dialog.offsetWidth,dialog.offsetHeight,rect)
  dialog.style.left=x+'px'
  dialog.style.top=y+'px'
  dialog.style.maxHeight=room?room+'px':''
  shade.classList.toggle('tour-spot',!!room)
  if(room) {
    Object.assign(shade.style,{left:rect.left-3+'px',top:rect.top-3+'px',
      width:rect.width+6+'px',height:rect.height+6+'px'})
  } else shade.removeAttribute('style')
}

export function installTour({existing,blocked,welcome,lessons,puzzles,read,deciding,switchLanguage,startLesson}) {
  const dialog=document.getElementById('tour')
  if(!dialog?.showModal) return
  const shade=document.getElementById('tour-shade')
  const invite=document.getElementById('tour-invite')
  const memory=tourState()
  const firstVersion=!existing && !blocked && read().mode==='play'?read().version:null
  const mayStart=s=>canStartLesson(s,firstVersion!==null && firstVersion===s.version)
  const counts={lessons:lessons.length,puzzles:puzzles.length,rivals:rivals.length}
  let source,run,page,selected,origin,initial,cleanup,observer,frame
  let reframe=false
  const place=(align=false)=>positionTour(dialog,shade,page,align)
  const schedule=event=>{
    if(event?.type==='resize') reframe=true
    if(!dialog.open || frame) return
    frame=requestAnimationFrame(()=>{
      frame=0
      if(dialog.open) place(reframe)
      reframe=false
    })
  }
  function stopDemo() {
    cleanup?.()
    cleanup=null
  }
  function leave(lessonIndex) {
    if(!run) return
    run.abort()
    run=null
    observer?.disconnect()
    cancelAnimationFrame(frame)
    frame=0
    reframe=false
    stopDemo()
    shade.hidden=true
    dialog.close()
    dialog.replaceChildren()
    const go=Number.isInteger(lessonIndex)
    if(go) startLesson(lessonIndex)
    const focus=!go && origin?.focus?.isConnected && !origin.focus.closest('[hidden]')?origin.focus:
      document.getElementById('main')
    focus.focus({preventScroll:true})
    window.scrollTo({left:go?0:origin.x,top:go?0:origin.y,behavior:'instant'})
  }
  function render(next,keepFocus=false) {
    stopDemo()
    const choice=selected?source.recommend(selected,lessons):null
    page=next
    const state=read(),{saved,conflict,blocked}=state.stats
    dialog.innerHTML=source.tourView({page,counts,level:selected,recommendation:choice,
      saved:saved&&!blocked&&!conflict,maySwitch:initial,canStart:mayStart(state)})
    const root=dialog.querySelector('#tour-demo')
    if(root) cleanup=page===6?source.preview(root):source.mountDemo(root,page)
    dialog.scrollTop=0
    place(true)
    const active=keepFocus?dialog.querySelector('[data-level="'+selected+'"]'):null
    ;(active||dialog.querySelector('#tour-title'))?.focus({preventScroll:true})
    if(active) {
      dialog.querySelector('.tour-recommend')?.scrollIntoView({block:'nearest',behavior:'instant'})
      active.scrollIntoView({block:'nearest',behavior:'instant'})
    }
  }
  function action(event) {
    const button=event.target.closest('button[data-tour]')
    if(!button || button.disabled || !dialog.open) return
    const {tour,level}=button.dataset
    if(tour==='skip') {memory.seen();return leave()}
    if(!source) return
    switch(tour) {
      case 'language':
        if(initial) switchLanguage()
        break
      case 'start': render(0);break
      case 'back': render(page==='level'?6:page===0?'welcome':page-1);break
      case 'next': render(page===6?'level':page+1);break
      case 'level':
        if(source.recommend(level,lessons)) {selected=level;render('level',true)}
        break
      case 'go': {
        const to=source.recommend(selected,lessons)
        const i=lessons.findIndex(l=>l.id===to?.id)
        if(i<0 || !mayStart(read())) return
        memory.choose(selected)
        leave(i)
        break
      }
      case 'finish':
        if(selected) memory.choose(selected)
        leave()
        break
    }
  }
  async function open(first=false,trigger) {
    if(run || dialog.open || deciding()) return
    if(tourBusy(read())) {
      const note=trigger?.parentElement?.querySelector('[data-tour-message]')
      if(note) {
        note.hidden=false
        note.textContent=tr('Termina la acción actual y vuelve a abrir la visita.','Finish the current action and try the tour again.')
      }
      return
    }
    const modal=document.querySelector('dialog[open]')
    if(modal) {
      if(modal.dataset.dialog!=='settings' || !modal.contains(trigger)) return
      modal.close()
    }
    const session=run=new AbortController()
    const {signal}=session
    initial=first
    selected=memory.level()
    origin={focus:document.activeElement===document.body?null:document.activeElement,x:window.scrollX,y:window.scrollY}
    shade.hidden=false
    invite.hidden=true
    // Keep an exit available even if a stale page cannot load its new modules.
    dialog.style.maxHeight=''
    page='welcome'
    dialog.innerHTML='<div class="tour-loading"><h2 id="tour-title" role="status">'+tr('Preparando la visita…','Preparing the tour…')+
      '</h2><button class="secondary" type="button" data-tour="skip">'+tr('Cerrar','Close')+'</button></div>'
    dialog.addEventListener('cancel',e=>{e.preventDefault();memory.seen();leave()},{signal})
    dialog.addEventListener('close',()=>{if(!dialog.open) leave()},{signal})
    dialog.addEventListener('click',action,{signal})
    dialog.showModal()
    place()
    window.addEventListener('resize',schedule,{signal})
    window.addEventListener('scroll',schedule,{passive:true,signal})
    window.addEventListener('pagehide',()=>leave(),{signal})
    if(typeof ResizeObserver==='function') {
      observer=new ResizeObserver(schedule)
      observer.observe(dialog)
      observer.observe(document.querySelector('.mast'))
    }
    try {
      if(!source) {
        const [view,chess,scene]=await Promise.all([import('./tour-view.js'),import('./tour-chess.js'),import('./tour-preview.js')])
        if(signal.aborted) return
        source={tourView:view.tourView,mountDemo:chess.mountDemo,recommend:chess.recommend,preview:scene.preview}
      }
      render('welcome')
      memory.seen()
    } catch(error) {
      if(signal.aborted) return
      console.warn('Tour',error)
      dialog.querySelector('#tour-title').textContent=tr('La visita no está disponible. Puedes seguir practicando.','The tour is unavailable. You can keep practising.')
    }
  }
  document.addEventListener('click',event=>{
    const trigger=event.target.closest('[data-tour-replay]')
    if(trigger) open(firstVersion!==null && firstVersion===read().version,trigger)
  })
  const entry=memory.entry({existing,blocked})
  if((welcome&&!blocked&&!existing)||(entry==='welcome'&&read().mode!=='play')) open(true)
  else if(entry==='invite'||entry==='welcome') {
    invite.innerHTML='<button data-tour-replay type="button" aria-haspopup="dialog">'+
      tr('Descubre la academia','Explore the academy')+' <span>'+tr('Visita guiada','Guided tour')+
      ' <span aria-hidden="true">→</span></span></button><button type="button" data-dismiss aria-label="'+
      tr('Cerrar invitación','Dismiss invitation')+'">×</button><small hidden role="status" data-tour-message></small>'
    invite.querySelector('[data-dismiss]').onclick=()=>{invite.hidden=true}
    invite.hidden=false
    memory.seen()
  }
}
