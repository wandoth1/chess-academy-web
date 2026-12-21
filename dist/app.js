import {render,preferences,applyPreferences} from './view.js'
import {lessons} from './lessons.js'
import {academy,watchVisibility} from './academy.js'
import {Engine} from './engine.js'
import {connect,decode,fresh} from './profile.js'
import {registerTutor} from './mcp.js'
import {language,tr,saveLanguage,translatePage} from './language.js'

translatePage()
function changeLanguage(code,mode) {
  const url=new URL(location.href)
  if(saveLanguage(code)) url.searchParams.delete('lang')
  else url.searchParams.set('lang',code)
  url.hash=mode==='welcome'?'welcome':'resume-'+mode
  if(url.search===location.search) {
    history.replaceState(null,'',url)
    location.reload()
  } else location.replace(url)
}

let deciding=false
const io={
  download(filename,text,type) {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([text],{type}))
    a.download=filename
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  },
  preferences:()=>({...preferences(),language}),
  applyPreferences(values) {
    applyPreferences(values)
    if(values.language && values.language!==language) changeLanguage(values.language,'progress')
  },
  confirm(text,{expires=false}={}) {
    const dialog=document.querySelector('#decision')
    // close() removes [open] before the close event delivers the decision.
    // Never let a second request reuse the first one's pending answer.
    if(deciding || document.querySelector('dialog[open]')) return false
    const seconds=15
    document.querySelector('#question').textContent=text+(expires?tr(' La solicitud caduca en ',' This request expires in ')+seconds+tr(' segundos.',' seconds.'):'')
    dialog.returnValue='no'
    dialog.querySelectorAll('button').forEach(button=>button.onclick=()=>dialog.close(button.value))
    dialog.showModal()
    deciding=true
    const deadline=expires?performance.now()+seconds*1000:Infinity
    return new Promise(resolve=>{
      const timer=expires?setTimeout(()=>dialog.close('no'),seconds*1000):null
      dialog.addEventListener('close',()=>{
        clearTimeout(timer)
        deciding=false
        resolve(dialog.returnValue==='yes' && performance.now()<deadline && !document.getElementById('tour')?.open)
      },{once:true})
    })
  }
}

// The board, its save/restore flow and the external tutor must work even if
// the optional tour or one of its imports is missing from this deployment.
async function prepareTour(options,idle) {
  const dialog=document.getElementById('tour')
  const initial=options.read()
  const interrupt=()=>idle.abort()
  for(const name of ['pointerdown','keydown','click'])
    document.addEventListener(name,interrupt,{capture:true,signal:idle.signal})
  window.addEventListener('pagehide',interrupt,{signal:idle.signal})

  const unavailable=tr('La visita no está disponible. Puedes seguir practicando y volver a intentarlo después de recargar.',
    'The tour is unavailable. You can keep practising and try again after reloading.')
  let loading=true,waiting
  function help(event) {
    const button=event.target.closest?.('[data-tour-replay]')
    const note=button?.parentElement?.querySelector('[data-tour-message]')
    if(!note) return
    note.hidden=false
    note.textContent=loading?tr('Preparando la visita…','Preparing the tour…'):unavailable
    if(loading) waiting=note
  }
  document.addEventListener('click',help)
  try {
    const {installTour}=await import('./tour.js')
    if(!dialog?.showModal) throw Error(unavailable)
    // A late download must not put a welcome dialog on top of a student
    // who has started working, including someone using read-only WebMCP.
    const state=options.read()
    const changed=idle.signal.aborted || state.version!==initial.version || state.mode!==initial.mode
    installTour({...options,blocked:options.blocked || changed || document.hidden || options.deciding()})
    document.removeEventListener('click',help)
    if(waiting) waiting.textContent=tr('Visita lista. Pulsa de nuevo para abrirla.','Tour ready. Select it again to open it.')
    dialog.dataset.ready='true'
  } catch {
    if(dialog) dialog.dataset.ready='false'
    if(waiting) waiting.textContent=unavailable
  } finally {
    waiting=null
    loading=false
    idle.abort()
  }
}

async function start() {
  const response=await fetch('./puzzles.json')
  if (!response.ok) throw Error(tr('No se pudieron cargar los ejercicios.','Could not load the puzzles.'))
  const puzzles=await response.json()
  let profile=fresh(),store,initialNotice,recovery,blocked=false,existing=false
  try {
    store=await connect()
    const saved=await store.read()
    if(saved!==undefined) {
      existing=true
      try {
        const report={}
        profile=decode(saved,lessons,puzzles,Date.now(),report)
        if(report.retired || report.damaged) {
          recovery=saved
          initialNotice={type:'info',text:(report.match?tr('No se pudo recuperar la partida guardada. ','Could not restore the saved game. '):'')+
            tr('Se ha recuperado el progreso compatible. Puedes descargar el archivo anterior en Progreso.','Compatible progress was recovered. Download the previous file in Progress.')}
        }
      } catch {
        // Keep the original until the student explicitly restores a valid copy.
        recovery=saved
        blocked=true
        initialNotice={type:'error',text:tr('No se pudo leer el progreso. El original sigue disponible en Progreso.','Could not read your progress. The original is available in Progress.')}
      }
    }
  } catch {
    store=null
    initialNotice={type:'error',text:tr('No se pudo abrir el progreso local. Puedes practicar y guardar una copia en Progreso.','Could not open local progress. You can practise and export a copy in Progress.')}
  }
  // Static/offline editions work without any room server or player identity.
  let createRooms,invite
  if(['local','edge','sites'].includes(document.querySelector('meta[name="chess-rooms"]')?.content)) {
    const {browserSession}=await import('./rooms.js')
    // A link only pre-fills the form. Never claim a seat from a navigation.
    invite=location.hash.match(/^#join=([A-HJ-NP-Z2-9]{6})$/i)?.[1]?.toUpperCase()
    if(invite) history.replaceState(null,'',location.pathname+location.search)
    createRooms=changed=>browserSession(changed,{invite,download:io.download,beforeReload:()=>app.flush()})
  }
  const engine=new Engine()
  let reviewTimer,current
  function display(state,dispatch) {
    current=state
    render(state,dispatch)
    clearTimeout(reviewTimer)
    // The regular clock check is every 30 s. Wake the progress view at
    // the actual deadline too, without polling every second.
    const due=state.training?.nextDue
    if(due) {
      const delay=due-Date.now()
      if(delay<=30000) reviewTimer=setTimeout(()=>{if(!document.hidden) app.updateTime()},Math.max(1,delay))
    }
  }
  // A language switch carries its own destination. Ordinary visits start in Play.
  const resume=location.hash.match(/^#resume-(play|puzzles|learn|progress)$/)?.[1]
  const welcome=location.hash==='#welcome'
  if(resume || welcome) history.replaceState(null,'',location.pathname+location.search)
  const app=academy({lessons,puzzles,profile,store,engine,render:display,io,initialNotice,recovery,blocked,
    initialMode:resume??'play',createRooms})
  const idle=new AbortController()
  const toggle=document.querySelector('#language')
  if(toggle && document.documentElement) {
    toggle.onclick=async()=>{
      if(current.stats.restoring || toggle.disabled) return
      toggle.disabled=true
      try {
        if(!await app.flush() && !await io.confirm(tr(
          'El progreso no se ha guardado. Cambiar de idioma recargará la página y se perderán los cambios sin guardar. ¿Continuar?',
          'Progress was not saved. Switching languages reloads the page and discards unsaved changes. Continue?'))) return
        const series=current.mode==='puzzles' && current.puzzle.series
        const finished=series && current.puzzle.complete && series.index===series.total
        changeLanguage(tr('en','es'),finished?'learn':current.mode)
      } finally {toggle.disabled=false}
    }
    prepareTour({
      existing,blocked:blocked||recovery!==undefined||!!resume||!!invite,welcome,lessons,puzzles,
      read:()=>current,deciding:()=>deciding||toggle.disabled,
      switchLanguage:()=>changeLanguage(tr('en','es'),'welcome'),
      startLesson:index=>app.dispatch('lesson',index)
    },idle)
  }
  registerTutor(app.bridge,()=>idle.abort())
  watchVisibility(app,document)
  setInterval(()=>{ if(!document.hidden) app.updateTime() },30000)
  window.addEventListener('online',()=>{if(!document.hidden) app.reconnect()})
  window.addEventListener('focus',()=>{if(!document.hidden) app.reconnect('focus')})
  window.addEventListener('offline',()=>app.suspend(true))
  window.addEventListener('pagehide',e=>{if(e.persisted) app.suspend();else {app.dispose();engine.dispose()}})
  window.addEventListener('pageshow',e=>{if(e.persisted && !document.hidden) app.reconnect()})
}
start().catch(e=>{
  console.error(e)
  document.querySelector('#main').textContent=tr('No se pudo iniciar el tablero. Recarga la página para volver a intentarlo.','Could not start the board. Reload the page to try again.')
})
