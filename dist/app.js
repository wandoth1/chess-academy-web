import {atStake} from './rooms-view.js'
import {render,preferences,applyPreferences,revealActivity} from './view.js'
import {lessons} from './lessons.js'
import {academy,watchVisibility} from './academy.js'
import {Engine} from './engine.js'
import {connect,decode,fresh} from './profile.js'
import {registerTutor} from './mcp.js'
import {language,tr,saveLanguage,translatePage} from './language.js'
import {download} from './download.js'
import {newMatch} from './sessions.js'

translatePage()
function changeLanguage(code,mode) {
  const url=new URL(location.href)
  if(saveLanguage(code)) url.searchParams.delete('lang')
  else url.searchParams.set('lang',code)
  url.hash=mode==='welcome'||mode==='welcome-home'?mode:mode==='home'?'home':'resume-'+mode
  if(url.search===location.search) {
    history.replaceState(null,'',url)
    location.reload()
  } else location.replace(url)
}

let deciding=false
const io={
  download,
  loadExplorer:async()=> (await import('./explorer-view.js')).openExplorer,
  revealActivity,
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
  let reviewTimer,current,homeOpen=!invite && !/^#resume-(play|puzzles|learn|progress)$/.test(location.hash) && location.hash!=='#welcome'
  const savedMatch=()=>!!profile.match?.moves?.length&&!newMatch(profile.match).over
  const canContinue=()=>!!current?.rooms?.resume || ['active','waiting'].includes(current?.rooms?.current?.state) ||
    (current?.mode==='play'&&!current.rooms?.current&&current.play?.history?.length&&!current.play.over) || savedMatch()
  // Once per load: a clock keeps running while the home page covers it.
  let openClocked=true
  function display(state,dispatch) {
    current=state
    const restored=state.rooms?.current
    if(openClocked && homeOpen && restored?.clock && ['waiting','active'].includes(restored.state) &&
       !state.rooms.archived && !state.rooms.open) leaveHome()
    const visibleState=homeOpen&&state.rooms?.open?{...state,rooms:{...state.rooms,open:false}}:state
    render(visibleState,dispatch)
    if(homeOpen) {
      const resumeButton=document.querySelector('[data-home="continue"]')
      if(resumeButton)resumeButton.hidden=!canContinue()
      document.querySelectorAll?.('#nav [aria-current]').forEach(button=>button.removeAttribute('aria-current'))
    }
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
  const welcome=location.hash==='#welcome'||location.hash==='#welcome-home'
  const welcomeHome=location.hash==='#welcome-home'
  const homeResume=location.hash==='#home'
  if(resume || welcome || homeResume) history.replaceState(null,'',location.pathname+location.search)
  homeOpen=(!resume&&!welcome&&!invite)||homeResume||welcomeHome
  const home=document.getElementById('home')
  const canWatch=document.querySelector('meta[name="chess-rooms"]')?.content==='sites'
  function showHome() {
    if(!home)return
    home.innerHTML=`<div class="home-hero">
      <div class="home-copy"><p class="home-kicker">Chess Academy</p>
        <h1 id="home-title" tabindex="-1">${tr('Tu próxima jugada empieza aquí','Your next move starts here')}</h1>
        <p>${tr('Descubre el juego, mejora con cada partida y comparte el tablero con tus amigos.','Discover the game, improve with every match and share the board with friends.')}</p>
        <button class="primary home-continue" data-home="continue" ${canContinue()?'':'hidden'}>${tr('Continuar partida','Continue game')}</button>
      </div>
      <div class="home-art" role="img" aria-label="${tr('Tablero de ajedrez en un castillo medieval','Chessboard in a medieval castle')}"></div>
    </div>
    <div class="home-choices"><h2>${tr('¿Qué te apetece hacer?','What would you like to do?')}</h2>
      <div class="home-cards">
        <button data-home="play"><span class="home-card-icon" aria-hidden="true">♞</span><strong>${tr('Contra la máquina','Play the computer')}</strong><span>${tr('Elige tu rival y juega a tu ritmo.','Choose an opponent and play at your own pace.')}</span><span class="home-card-action" aria-hidden="true">${tr('Elegir rival','Choose opponent')}</span></button>
        <button data-home="friend" ${createRooms?'':'disabled'}><span class="home-card-icon" aria-hidden="true">♚</span><strong>${tr('Con un amigo','Play a friend')}</strong><span>${createRooms?tr('Crea una invitación o entra con un código.','Create an invitation or join with a code.'):tr('Disponible con conexión.','Available online.')}</span><span class="home-card-action" aria-hidden="true">${tr('Jugar juntos','Play together')}</span></button>
        <button data-home="learn"><span class="home-card-icon" aria-hidden="true">♙</span><strong>${tr('Aprender','Learn')}</strong><span>${tr('Lecciones y ejercicios para mejorar tu juego.','Lessons and puzzles to improve your game.')}</span><span class="home-card-action" aria-hidden="true">${tr('Explorar lecciones','Explore lessons')}</span></button>
        <button data-home="spectate" ${canWatch?'':'disabled'}><span class="home-card-icon" aria-hidden="true">♜</span><strong>${tr('Ver una partida','Watch a game')}</strong><span>${canWatch?tr('Abre el enlace de espectador que te han compartido.','Open the spectator link someone shared with you.'):tr('Disponible en la academia en línea.','Available in the online academy.')}</span><span class="home-card-action" aria-hidden="true">${tr('Entrar como espectador','Watch as a spectator')}</span></button>
      </div>
    </div>`
    home.hidden=false
    document.body.classList.add('home-active')
    document.querySelectorAll('#nav [aria-current]').forEach(button=>button.removeAttribute('aria-current'))
  }
  function leaveHome() {
    if(!homeOpen)return
    homeOpen=false
    openClocked=false
    if(home)home.hidden=true
    document.body?.classList?.remove('home-active')
    document.querySelector?.('#nav [data-mode="'+current.mode+'"]')?.setAttribute('aria-current','page')
  }
  const app=academy({lessons,puzzles,profile,store,engine,render:display,io,initialNotice,recovery,blocked,
    initialMode:resume??'play',createRooms})
  if(homeOpen)showHome()
  const tourDialog=document.getElementById('tour')
  let returnHomeAfterTour=false
  if(tourDialog && typeof MutationObserver!=='undefined') {
    const observer=new MutationObserver(()=>{
      if(tourDialog.open && homeOpen) {
        returnHomeAfterTour=true
        leaveHome()
      } else if(!tourDialog.open && returnHomeAfterTour) {
        returnHomeAfterTour=false
        if(current.mode==='play') {homeOpen=true;showHome()}
      }
    })
    observer.observe(tourDialog,{attributes:true,attributeFilter:['open']})
    window.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect()})
  }
  document.addEventListener('click',async event=>{
    if(event.target.closest?.('[data-home-open]')) {
      if(!homeOpen) {
        homeOpen=true
        showHome()
        window.scrollTo({top:0,behavior:'instant'})
        document.getElementById('home-title')?.focus?.({preventScroll:true})
      }
      return
    }
    const choice=event.target.closest?.('[data-home]')?.dataset.home
    if(choice) {
      // These two leave a friend game whose clock may be running.
      const room=current.rooms?.current
      if((choice==='learn'||choice==='spectate') && room?.clock && room.state==='active' &&
        atStake(room) && !current.rooms.archived && !await io.confirm(tr(
          'El reloj de tu partida no se detiene aunque salgas y puedes perderla. ¿Salir?',
          'The clock in your game does not stop while you are away and you can lose it. Leave?'))) return
      if(!homeOpen) return
      if(choice==='spectate') {
        const button=event.target.closest('[data-home]')
        button.disabled=true
        try {
          const saved=await app.flush()
          if(!homeOpen||!button.isConnected)return
          if(!saved && !await io.confirm(tr(
            'El progreso no se ha guardado. Al salir podrías perder los cambios sin guardar. ¿Continuar?',
            'Progress was not saved. Leaving may discard unsaved changes. Continue?'))) return
          if(!homeOpen||!button.isConnected)return
          const target=new URL('./spectator.html',location.href)
          target.searchParams.set('lang',language)
          location.assign(target.href)
        } finally {button.disabled=false}
        return
      }
      leaveHome()
      if(choice==='learn')app.dispatch('mode','learn')
      else if(choice==='friend') {app.dispatch('mode','play');app.dispatch('roomsOpen')}
      else {
        // A friend game with a running clock is shown, never left silently.
        const clocked=!!room?.clock && room.state==='active' && !current.rooms.archived
        if(choice==='play'&&current.rooms&&!clocked)app.dispatch('roomsLeave')
        app.dispatch('mode','play')
        if(choice==='play'&&!clocked)document.querySelector('[data-ui="game"]')?.click()
      }
      window.scrollTo({top:0,behavior:'instant'})
      document.getElementById('main')?.focus({preventScroll:true})
      return
    }
    if(homeOpen&&event.target.closest?.('#nav button[data-mode],button.coach'))leaveHome()
  },true)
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
        changeLanguage(tr('en','es'),homeOpen?'home':finished?'learn':current.mode)
      } finally {toggle.disabled=false}
    }
    prepareTour({
      existing,blocked:blocked||recovery!==undefined||!!resume||!!invite,welcome,lessons,puzzles,
      read:()=>current,deciding:()=>deciding||toggle.disabled,
      switchLanguage:()=>changeLanguage(tr('en','es'),returnHomeAfterTour?'welcome-home':'welcome'),
      startLesson:index=>{leaveHome();app.dispatch('lesson',index)}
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
