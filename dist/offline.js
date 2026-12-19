let status='',busy=false
function refresh() {
  const button=document.querySelector('[data-ui="offline"]')
  const note=document.querySelector('#offline-state')
  if(!button || !note) return
  const supported=!!navigator.serviceWorker && window.isSecureContext
  button.disabled=busy||!supported
  note.textContent=supported?status||'Descarga la academia completa, incluido el motor local (unos 9 MB).':
    'El modo sin conexión requiere HTTPS o un servidor local y un navegador compatible.'
}
function waitForInstall(worker) {
  return new Promise((resolve,reject)=>{
    const done=()=>{
      if(!['installed','activating','activated','redundant'].includes(worker.state)) return
      worker.removeEventListener('statechange',done)
      if(worker.state==='redundant') reject(Error('Descarga incompleta'))
      else resolve()
    }
    worker.addEventListener('statechange',done)
    done()
  })
}
export async function offlineButton(start) {
  if(!start || busy) {
    refresh()
    if(!status && navigator.serviceWorker) {
      try {
        const scope=new URL('./',location.href).href
        const current=await navigator.serviceWorker.getRegistration(scope)
        if(!status && current?.scope===scope && current.active?.scriptURL===scope+'sw.js') {
          status='Modo sin conexión activado para este navegador.'
          refresh()
        }
      } catch {}
    }
    return
  }
  busy=true
  status='Descargando actividades, tableros y Stockfish…'
  refresh()
  try {
    const registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
    if(registration.installing) await waitForInstall(registration.installing)
    if(!registration.active && !registration.waiting) await navigator.serviceWorker.ready
    let persistent=false
    try {persistent=await navigator.storage?.persist?.()} catch {}
    status=(registration.waiting?'Cierra las pestañas de la academia y vuelve a abrirla para actualizar.':
      'Academia disponible sin conexión.')+(persistent?' Almacenamiento persistente concedido.':
      ' Exporta tu progreso para tener una copia adicional.')
  } catch {
    status='No se pudo completar la descarga. Comprueba la conexión y el espacio disponible.'
  } finally {busy=false;refresh()}
}
