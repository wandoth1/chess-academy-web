// Manual integration test. Serve the real build on a clean loopback origin
// with the same HTML redirects as Sites. No write access to dist or user data.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {extname,resolve,sep} from 'node:path'

const dist=fileURLToPath(new URL('./dist/',import.meta.url))
const port=Number(process.argv[2]||4287)
const origin='http://127.0.0.1:'+port
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.woff2':'font/woff2','.wasm':'application/wasm','.txt':'text/plain','.png':'image/png'}
const page=String.raw`<!doctype html><meta charset="utf-8"><title>Prueba de instalación</title>
<h1>Reapertura de la academia</h1><pre id="result"></pre>
<script type="module">
const log=text=>document.querySelector('#result').textContent+=text+'\n'
const check=(ok,text)=>{if(!ok) throw Error(text);log('OK · '+text)}
async function mode(state) {
  const r=await fetch('/server/'+state,{method:'POST',headers:{'X-Local-Test':'1'}})
  if(!r.ok) throw Error('Servidor de prueba no disponible')
}
async function load(path,tour=false) {
  const frame=document.createElement('iframe')
  frame.width=580;frame.height=390
  try {
    await new Promise((ok,fail)=>{
      const timer=setTimeout(()=>fail(Error('No se pudo abrir '+path)),12000)
      frame.onload=()=>{clearTimeout(timer);ok()}
      frame.src=path
      document.body.append(frame)
    })
    for(let i=0;i<60;i++) {
      const doc=frame.contentDocument
      const lang=new URL(path,location.href).searchParams.get('lang')
      if(lang && doc?.documentElement.lang!==lang) {await new Promise(r=>setTimeout(r,80));continue}
      if(path.includes('credits') ? doc?.querySelector('main:not([hidden]) h1')?.textContent===
        (doc?.documentElement.lang==='en'?'Credits and licences':'Créditos y licencias') :
        doc?.querySelectorAll('#board [role=gridcell]').length===64) {
        if(path.includes('credits')) return true
        const dialog=doc.getElementById('tour')
        if(dialog.dataset.ready!=='true') {await new Promise(r=>setTimeout(r,80));continue}
        if(!tour) return true
        // The previous language may already have saved a lesson bookmark.
        // A returning player can start a recommendation from an idle lesson.
        check(doc.body.dataset.mode==='play','Inicio en Jugar · '+lang)
        doc.querySelector('#nav [data-mode="learn"]').click()
        doc.querySelector('#tools [data-action="retry"]').click()
        if(!dialog.open) {
          doc.querySelector('#tools [data-ui="settings"]').click()
          doc.querySelector('dialog[open] [data-tour-replay]').click()
        }
        for(let attempt=0;attempt<50&&!dialog.querySelector('[data-tour="start"]');attempt++)
          await new Promise(r=>setTimeout(r,80))
        const click=key=>dialog.querySelector('[data-tour="'+key+'"]').click()
        click('start')
        for(let step=0;step<7;step++) {
          if(!dialog.querySelector('.tour-index')?.textContent.startsWith((step+1)+'/7')) return false
          if([0,3,4].includes(step) && !dialog.querySelector('.lab-board')) return false
          click('next')
        }
        dialog.querySelector('[data-level="rules"]').click()
        const title=dialog.querySelector('.tour-recommend h3')?.textContent
        if(!title) return false
        click('go')
        check(!dialog.open && doc.querySelector('#panel h1')?.textContent===title,'Abre la lección recomendada · '+title)
        const replay=doc.querySelector('.mast [data-tour-replay]')
        const label=lang==='en'?'Guided tour':'Visita guiada'
        check(replay?.nextElementSibling?.matches('.coach') && replay.getAttribute('aria-label')===label &&
          replay.getBoundingClientRect().height>=44,'Cabecera · '+label)
        replay.focus()
        replay.click()
        check(dialog.open && !!dialog.querySelector('[data-tour="start"]'),'Reabre la bienvenida · '+label)
        click('skip')
        check(!dialog.open && doc.activeElement===replay && doc.querySelector('#panel h1')?.textContent===title,
          'Vuelve a la misma lección y recupera el foco · '+label)
        // A second visit from Progress must leave the current activity intact.
        doc.querySelector('#nav [data-mode="progress"]').click()
        doc.querySelector('#progress [data-tour-replay]').click()
        click('skip')
        if(dialog.open || doc.getElementById('progress').hidden) return false
        check(!doc.querySelector('[data-action="roomsOpen"]'),'Edición estática sin salas · '+lang)
        // Exercise the real dynamic import with the server unavailable.
        doc.querySelector('.mast [data-ui="music"]').click()
        for(let attempt=0;attempt<50&&!doc.querySelector('[data-music-toggle]');attempt++)
          await new Promise(r=>setTimeout(r,80))
        const toggle=doc.querySelector('[data-music-toggle]')
        check(toggle?.textContent.trim()===(lang==='en'?'Play':'Reproducir') &&
          doc.querySelectorAll('input[name="music-track"]').length===4,
          'Cuatro ambientes en pausa sin red · '+lang)
        return true
      }
      await new Promise(r=>setTimeout(r,80))
    }
    return false
  } finally {frame.remove()}
}
try {
  const sw=navigator.serviceWorker
  check(!!sw,'Service Worker disponible')
  await mode('online')
  const reg=await sw.register('/club/sw.js',{scope:'/club/',updateViaCache:'none'})
  await reg.update()
  let worker=reg.installing||reg.waiting||reg.active
  for(let i=0;i<300&&worker?.state!=='activated'&&worker?.state!=='redundant';i++) await new Promise(r=>setTimeout(r,100))
  check(worker?.state==='activated','Versión activada')
  const keys=(await caches.keys()).filter(k=>k.startsWith('chess-academy-web:'+location.origin+'/club/:'))
  check(keys.length===1,'Una sola edición disponible')
  const cache=await caches.open(keys[0])
  const cached=(await cache.keys()).map(request=>request.url).sort()
  const manifest=await (await fetch('/club/offline-list.js')).text()
  const all=JSON.parse(manifest.split('self.resources=')[1]).map(path=>location.origin+'/club/'+path).sort()
  check(JSON.stringify(cached)===JSON.stringify(all),cached.length+' recursos exactos')
  for(const key of all.filter(key=>key.endsWith('.html'))){
    const response=await cache.match(key)
    check(response?.status===200 && !response.redirected, key+' sin redirección')
  }
  check(await load('/club/'),'Reabrir con red')
  await mode('offline')
  for(const path of ['/club/','/club/index.html','/club/?inicio','/club/credits.html','/club/credits',
      '/club/?lang=en','/club/credits?lang=en','/club/?lang=es','/club/credits?lang=es']) {
    const tour=path.includes('/?lang=')
    check(await load(path,tour),'Sin servidor '+path+(tour?' · visita completa':''))
  }
  log('PRUEBA COMPLETA')
} catch(err) {log('FALLO · '+err.message)}
finally {await mode('online')}
</script>`
let offline=false
const server=createServer(async(req,res)=>{
  const finish=(status,body,headers={})=>{res.writeHead(status,{'Cache-Control':'no-store',...headers});res.end(body)}
  try {
    if(req.headers.host!=='127.0.0.1:'+port) return finish(403)
    const {pathname}=new URL(req.url,origin)
    if(pathname==='/') return finish(200,page,{'Content-Type':types['.html']})
    if(req.method==='POST' && req.headers.origin===origin && req.headers['x-local-test']==='1' && ['/server/offline','/server/online'].includes(pathname)){
      offline=pathname.endsWith('offline')
      return finish(204)
    }
    if(!pathname.startsWith('/club/'))return finish(404)
    if(offline) return finish(503)
    const path=pathname.slice(6)
    if(path==='index.html'||path==='credits.html')return finish(307,'',{Location:path==='index.html'?'/club/':'/club/credits'})
    const file=resolve(dist,path==='credits'?'credits.html':path||'index.html')
    const type=types[extname(file)]
    if(!type||!file.startsWith(dist.endsWith(sep)?dist:dist+sep))return finish(404)
    return finish(200,await readFile(file),{'Content-Type':type})
  } catch {return finish(404)}
})
server.listen(port,'127.0.0.1',()=>console.log(origin+'/'))
let pending=''
process.stdin.setEncoding('utf8').on('data',chunk=>{
  const lines=(pending+chunk).split('\n')
  pending=lines.at(-1)
  if(lines.some(line=>line.trim()==='stop')) {
    process.stdin.destroy()
    server.close()
  }
})
