import {tr} from './language.js'
let status='',busy=false,updated=false,watched
const scope=new URL('./',location.href).href
// Restricted storage can disable this API. The board still needs to start.
let workers
try {workers=navigator.serviceWorker} catch {}
const ours=worker=>worker?.scriptURL===scope+'sw.js'
const ready=tr('Academia disponible sin conexión.','The academy is ready offline.')
const update=tr('Nueva versión sin conexión disponible. Recarga la página cuando termines para usarla.','An offline update is ready. Reload when you finish to use it.')
const failed=tr('No se pudo completar la descarga. Comprueba la conexión y el espacio disponible.','Download failed. Check your connection and free storage.')
function refresh() {
  const button=document.querySelector('[data-ui="offline"]')
  const note=document.querySelector('#offline-state')
  if(!button || !note) return
  const supported=!!workers && window.isSecureContext
  button.disabled=busy||!supported
  note.textContent=supported?status||tr('Descarga la academia completa, incluido el motor local (unos 9 MB).','Download the full academy, including the local engine (about 9 MB).'):
    tr('El modo sin conexión requiere HTTPS o un servidor local y un navegador compatible.','Offline mode requires a compatible browser and HTTPS or a local server.')
}
function waitForActivation(worker) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(false),120000)
    const finish=ok=>{
      clearTimeout(timer)
      worker.removeEventListener('statechange',done)
      if(ok) resolve()
      else reject(Error(tr('Descarga incompleta','Incomplete download')))
    }
    const done=()=>{
      if(worker.state==='activated' || worker.state==='redundant') finish(worker.state==='activated')
    }
    worker.addEventListener('statechange',done)
    done()
  })
}
// A registration can survive eviction of its cache. Only the active worker
// knows which edition and which assets it needs to serve the next visit.
function complete(worker,repair=false) {
  return new Promise(resolve=>{
    const {port1,port2}=new MessageChannel()
    const timer=setTimeout(()=>finish(false),repair?120000:6000)
    function finish(ok) {
      clearTimeout(timer)
      port1.close()
      resolve(ok)
    }
    port1.onmessage=event=>finish(event.data?.ok===true)
    try {worker.postMessage({type:'offline-check',repair},[port2])}
    catch {finish(false)}
  })
}
function announce() {
  status=update
  if(updated) return refresh()
  updated=true
  // Keep the open board and any unsaved progress. Never force a reload.
  const note=document.createElement('p')
  note.className='notice info'
  note.setAttribute('role','status')
  note.textContent=update
  document.querySelector('#main')?.prepend(note)
  refresh()
}
function watch(reg) {
  if(reg===watched || reg?.scope!==scope) return
  watched=reg
  function found() {
    const worker=reg.installing || reg.waiting
    if(!ours(worker) || !ours(reg.active)) return
    status=tr('Descargando una actualización de la academia…','Downloading an academy update…')
    refresh()
    waitForActivation(worker).then(announce,()=>{
      status=tr('No se pudo completar la actualización. Vuelve a intentarlo con conexión.','Could not complete the update. Try again when online.')
      refresh()
    })
  }
  reg.addEventListener('updatefound',found)
  found()
}
async function observe() {
  const reg=await workers.getRegistration(scope)
  if(reg?.scope!==scope || !ours(reg.active)) return
  watch(reg)
  if(!status && !busy) {
    const ok=await complete(reg.active)
    if(!status && !busy) {
      status=ok?ready:tr('Comprueba la conexión y vuelve a preparar la academia sin conexión.','Check your connection and set up offline access again.')
      refresh()
    }
  }
}
if(workers && window.isSecureContext) {
  let controlled=ours(workers.controller)
  workers.addEventListener('controllerchange',()=>{
    if(controlled && ours(workers.controller)) announce()
    controlled=ours(workers.controller)
  })
  // Only watch existing installations. Preparing a new copy is opt-in.
  observe().catch(()=>{})
}
export async function offlineButton(start) {
  if(!start || busy || !workers || !window.isSecureContext) return refresh()
  busy=true
  status=tr('Descargando actividades, tableros y Stockfish…','Downloading activities, boards and Stockfish…')
  refresh()
  try {
    const registration=await workers.register('./sw.js',{scope:'./',updateViaCache:'none'})
    if(registration.scope!==scope) throw Error()
    watch(registration)
    if(!registration.installing && !registration.waiting && registration.active) await registration.update()
    const worker=registration.installing || registration.waiting || registration.active
    if(!ours(worker)) throw Error()
    await waitForActivation(worker)
    if(!await complete(worker,true)) throw Error()
    let persistent=false
    try {persistent=await navigator.storage?.persist?.()} catch {}
    status=(updated?update:ready)+(persistent?tr(' Almacenamiento persistente concedido.',' Persistent storage granted.'):
      tr(' Exporta tu progreso para tener una copia adicional.',' Export your progress as an extra backup.'))
  } catch {
    status=failed
  } finally {busy=false;refresh()}
}
