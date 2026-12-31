// The generated file is imported by the service worker, never by the main UI.
importScripts('./offline-list.js')
const scope=self.registration.scope
const prefix='chess-academy-web:'+scope+':'
const cacheName=prefix+'v2-'+self.edition
const urls=new Set(self.resources.map(file=>new URL(file,scope).href))
// These routes are final URLs on Sites. A plain file server may only know
// the .html names, so keep one cache key for both forms of each document.
const aliases=new Map([[scope,scope+'index.html'],[scope+'credits',scope+'credits.html'],
  [scope+'spectator',scope+'spectator.html']])
const documents=new Set(aliases.values())

function cleanDocument(response) {
  // A followed 307 cannot be returned to a navigation with redirect=manual.
  // A new Response has no redirect history and its body is already decoded.
  const headers=new Headers(response.headers)
  headers.delete('content-encoding')
  headers.delete('content-length')
  return new Response(response.body,{headers})
}
async function download(key) {
  const html=documents.has(key)
  const response=await fetch(new Request(key,{
    cache:'reload',mode:'same-origin',redirect:html?'follow':'error'
  }))
  const type=response.headers.get('content-type')||''
  if(response.status!==200 || (response.redirected && aliases.get(response.url)!==key) ||
     html!==/^text\/html\b/i.test(type) || !response.body ||
     (key.endsWith('.js') && !/^(?:text|application)\/(?:java|ecma)script\b/i.test(type)) ||
     (key.endsWith('.css') && !/^text\/css\b/i.test(type))) throw Error('Recurso inválido: '+key)
  const length=response.headers.get('content-length')
  if(length==='0' || ((!length || response.headers.has('content-encoding')) &&
    !(await response.clone().blob()).size)) throw Error('Recurso vacío: '+key)
  return response.redirected?cleanDocument(response):response
}
async function missing(cache) {
  const stored=new Set((await cache.keys()).map(r=>r.url))
  for(const key of documents) {
    const response=await cache.match(key)
    if(!response || response.redirected) stored.delete(key)
  }
  return [...urls].filter(key=>!stored.has(key))
}
async function fill(cache,keys) {
  // Wait for every write, including on failure, before discarding a partial
  // installation. This edition is never served by the previous worker.
  const writes=await Promise.allSettled(keys.map(async key=>cache.put(key,await download(key))))
  const failed=writes.find(entry=>entry.status==='rejected')
  if(failed) throw failed.reason
  if((await missing(cache)).length) throw Error('Faltan recursos')
}
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName)
    try {
      await fill(cache,[...urls])
    } catch(error) {
      await caches.delete(cacheName)
      throw error
    }
    // Broken older workers may prevent the page itself from ever loading.
    // Recovery must not depend on a message from that page.
    await self.skipWaiting()
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    await self.clients.claim()
    for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==cacheName) await caches.delete(key)
  })())
})
self.addEventListener('message',event=>{
  if(event.data?.type!=='offline-check' || !event.ports[0]) return
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName)
    const gaps=await missing(cache)
    if(gaps.length && event.data.repair===true) await fill(cache,gaps)
    return !gaps.length || event.data.repair===true
  })().catch(()=>false).then(ok=>event.ports[0].postMessage({ok})))
})
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET') return
  const url=new URL(event.request.url)
  if(event.request.mode==='navigate') {
    // Language switches use #resume-play or #welcome. Only normalize the
    // cache key so the page can still read its language and destination.
    url.search=''
    url.hash=''
  }
  const key=aliases.get(url.href) || url.href
  if(!urls.has(key)) return
  event.respondWith((async()=>{
    const cached=await caches.open(cacheName).then(store=>store.match(key)).catch(()=>null)
    if(!cached) return download(key)
    return cached.redirected && documents.has(key)?cleanDocument(cached):cached
  })())
})
