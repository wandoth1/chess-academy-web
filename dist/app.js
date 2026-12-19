import {render,preferences,applyPreferences} from './view.js'
import {lessons} from './lessons.js'
import {academy} from './academy.js'
import {Engine} from './engine.js'
import {connect,decode,fresh} from './profile.js'
import {registerTutor} from './mcp.js'

let deciding=false
const io={
  download(filename,text,type) {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([text],{type}))
    a.download=filename
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  },
  preferences,applyPreferences,
  confirm(text,{expires=false}={}) {
    const dialog=document.querySelector('#decision')
    // close() removes [open] before the close event delivers the decision.
    // Never let a second request reuse the first one's pending answer.
    if(deciding || document.querySelector('dialog[open]')) return false
    const seconds=15
    document.querySelector('#question').textContent=text+(expires?' La solicitud caduca en '+seconds+' segundos.':'')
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
        resolve(dialog.returnValue==='yes' && performance.now()<deadline)
      },{once:true})
    })
  }
}

async function start() {
  const response=await fetch('./puzzles.json')
  if (!response.ok) throw Error('No se pudieron cargar los ejercicios.')
  const puzzles=await response.json()
  let profile=fresh(),store,initialNotice,recovery,blocked=false
  try {
    store=await connect()
    const saved=await store.read()
    if(saved!==undefined) {
      try {
        const report={}
        profile=decode(saved,lessons,puzzles,Date.now(),report)
        if(report.retired || report.damaged) {
          recovery=saved
          initialNotice={type:'info',text:(report.match?'No se pudo recuperar la partida guardada. ':'')+
            'Se ha recuperado el progreso compatible. Puedes descargar el archivo anterior en Progreso.'}
        }
      } catch {
        // Keep the original until the student explicitly restores a valid copy.
        recovery=saved
        blocked=true
        initialNotice={type:'error',text:'No se pudo leer el progreso. El original sigue disponible en Progreso.'}
      }
    }
  } catch {
    store=null
    initialNotice={type:'error',text:'No se pudo abrir el progreso local. Puedes practicar y guardar una copia en Progreso.'}
  }
  const engine=new Engine()
  let reviewTimer
  function display(state,dispatch) {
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
  const app=academy({lessons,puzzles,profile,store,engine,render:display,io,initialNotice,recovery,blocked})
  registerTutor(app.bridge)
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) app.show()
  })
  setInterval(()=>{ if(!document.hidden) app.updateTime() },30000)
  window.addEventListener('pagehide',e=>{ if (!e.persisted) engine.dispose() })
}
start().catch(e=>{
  console.error(e)
  document.querySelector('#main').textContent='No se pudo iniciar el tablero. Recarga la página para volver a intentarlo.'
})
