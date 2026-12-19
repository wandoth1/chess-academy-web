// The generated file is imported by the service worker, never by the main UI.
importScripts('./offline-list.js')
const scope=self.registration.scope
const prefix='chess-academy-web:'+scope+':'
const cacheName=prefix+self.edition
const urls=new Set(self.resources.map(file=>new URL(file,scope).href))
self.addEventListener('install',event=>{
  // addAll is atomic. Leave the old version active when the network fails.
  event.waitUntil(caches.open(cacheName).then(cache=>
    cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})))))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==cacheName) await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET') return
  const url=new URL(event.request.url)
  if(event.request.mode==='navigate') url.search=''
  const key=url.href===scope?scope+'index.html':url.href
  if(!urls.has(key)) return
  event.respondWith((async()=>{
    const store=await caches.open(cacheName)
    return await store.match(key) || fetch(event.request)
  })())
})
