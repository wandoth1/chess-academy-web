import {render} from './view.js'
import {lessons} from './lessons.js'
import {academy} from './academy.js'
import {Engine} from './engine.js'
import {connect,decode,fresh} from './profile.js'
import {registerTutor} from './mcp.js'

const io={
  download(filename,text,type) {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([text],{type}))
    a.download=filename
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  },
  confirm:text=>window.confirm(text),
  async copy(text) {
    try { await navigator.clipboard.writeText(text); return true }
    catch { window.prompt('Copia el contexto para usarlo en ChatGPT.',text); return false }
  }
}

async function start() {
  const response=await fetch('./puzzles.json')
  if (!response.ok) throw Error('No se pudieron cargar los ejercicios.')
  const puzzles=await response.json()
  let profile=fresh(),store,initialNotice
  try {
    store=await connect()
    const saved=await store.read()
    if (saved!==undefined) profile=decode(saved,lessons,puzzles)
  } catch {
    store=null
    initialNotice={type:'error',text:'No se pudo abrir el progreso local. Puedes practicar y guardar una copia en Progreso.'}
  }
  const engine=new Engine()
  const app=academy({lessons,puzzles,profile,store,engine,render,io,initialNotice})
  registerTutor(app.bridge)
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) app.show()
  })
  window.addEventListener('pagehide',e=>{ if (!e.persisted) engine.dispose() })
}
start().catch(e=>{
  console.error(e)
  document.querySelector('#main').textContent='No se pudo iniciar el tablero. Recarga la página para volver a intentarlo.'
})
