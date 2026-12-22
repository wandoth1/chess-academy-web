import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'

const root=new URL('../dist/',import.meta.url)
const read=name=>readFileSync(new URL(name,root),'utf8')
function sandbox({base='/club/',redirect=true,fail}={}) {
  const scope='https://academy.example'+base
  const prefix='chess-academy-web:'+scope+':'
  const handlers={},deleted=[],saved=new Map(),events=[],requests=[]
  const old=prefix+'1a71c5051b439bfc0a84'
  const other='chess-academy-web:https://academy.example/other/:keep'
  let online=true
  const self={registration:{scope},clients:{claim(){events.push('claim')}},
    skipWaiting(){events.push('skip')},addEventListener(name,fn){handlers[name]=fn}}
  const urls=new Map([[scope+'index.html',scope],[scope+'credits.html',scope+'credits']])
  async function fetch(req) {
    requests.push(req)
    if(!online) throw Error('sin red')
    assert(req.url.startsWith(scope))
    assert.equal(req.cache,'reload')
    assert.equal(req.mode,'same-origin')
    const name=req.url.slice(scope.length)
    const headers={'content-type':name.endsWith('.html')?'text/html; charset=utf-8':
      name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'application/octet-stream'}
    if(fail==='mime' && name==='app.js') return new Response('Error',{headers:{'content-type':'text/plain'}})
    if(fail==='empty' && name==='app.js') return new Response(new Uint8Array(0),{headers})
    if(fail==='http' && name==='app.js') return new Response('Error',{status:503})
    if(fail==='portal' && name==='app.js') return new Response('Login',{headers:{'content-type':'text/html'}})
    if(redirect && urls.has(req.url)) {
      // Model the response AFTER fetch followed the same 307s as the host.
      const target=fail==='login'?scope+'login':urls.get(req.url)
      const hop=Response.redirect(target,307)
      assert.equal(req.redirect,'follow')
      const final=new Response(name,{headers:{...headers,'content-encoding':'br'}})
      Object.defineProperties(final,{redirected:{value:true},url:{value:hop.headers.get('location')}})
      return final
    }
    return new Response(name,{headers})
  }
  const caches={
    async keys(){return [old,prefix+'v2-'+self.edition,'another-site',other]},
    async delete(key){events.push('delete');deleted.push(key);if(key===prefix+'v2-'+self.edition) saved.clear()},
    async open(key){
      assert.equal(key,prefix+'v2-'+self.edition)
      return {
        async put(key,value){
          if(key===scope+'vendor/stockfish.wasm') await tick()
          if(fail==='quota' && key===scope+'credits.html') throw Error('quota')
          if(fail==='lost' && key===scope+'puzzles.json') return
          events.push('put')
          saved.set(key,value)
        },
        async keys(){return [...saved.keys()].map(url=>({url}))},
        async match(key){return saved.get(key)}
      }
    }
  }
  const context={URL,Headers,Response,Request,self,caches,fetch,importScripts(file){runInNewContext(read(file),{self})}}
  runInNewContext(read('sw.js'),context)
  function dispatch(type,extra={}) {
    let promise
    handlers[type]({...extra,waitUntil(p){promise=p},respondWith(p){promise=p}})
    return promise
  }
  async function check(repair=false) {
    let result
    await dispatch('message',{data:{type:'offline-check',repair},ports:[{postMessage(m){result=m.ok}}]})
    return result
  }
  const get=(url,mode='cors',method='GET')=>dispatch('fetch',{request:{url,method,mode}})
  return {dispatch,get,scope,saved,deleted,events,old,requests,check,
    online(value){online=value}}
}
for(const base of ['/','/club/']) for(const redirect of [false,true]) {
  test('Instalación completa en '+base+(redirect?' con 307 en ambos HTML':' con archivos directos'),async()=>{
    const worker=sandbox({base,redirect})
    const {scope,get,dispatch,saved,deleted,events,old,requests}=worker
    await dispatch('install')
    const files=readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
    assert.equal(saved.size,files.length-2)
    assert.equal(events.at(-1),'skip')
    assert.equal(await worker.check(),true)
    assert.deepEqual(deleted,[])
    for(const response of saved.values()) assert.equal(response.redirected,false)
    // The broken edition cannot load the UI to request activation.
    await dispatch('activate')
    assert.deepEqual(events.slice(-3),['skip','claim','delete'])
    assert.deepEqual(deleted,[old])
    const loads=requests.length
    for(const online of [true,false]) {
      worker.online(online)
      for(const path of ['','?inicio=1','index.html','credits','credits?licencias','credits.html',
        '#resume-play','?lang=en#resume-learn','?lang=es#welcome']) {
        const response=await get(scope+path,'navigate')
        assert.equal(response.redirected,false)
        assert.equal(response.headers.get('content-encoding'),null)
        assert.equal(await response.clone().text(),path.startsWith('credits')?'credits.html':'index.html')
      }
      for(const name of ['vendor/stockfish.wasm','puzzles.json','board3d.js','manifest.webmanifest','tutor.js']) {
        assert.equal(await (await get(scope+name)).clone().text(),name)
      }
    }
    assert.equal(requests.length,loads)
    assert.equal(get(scope+'index.html','cors','POST'),undefined)
    assert.equal(get(scope+'ajeno.js'),undefined)
    assert.equal(get('https://other.example/club/index.html'),undefined)
  })
}
test('Los iconos de instalación coinciden con el manifiesto',()=>{
  for(const icon of JSON.parse(read('manifest.webmanifest')).icons){
    const data=readFileSync(new URL(icon.src,root))
    assert.equal(data.readUInt32BE(0),0x89504e47)
    assert.equal(data.readUInt32BE(16)+'x'+data.readUInt32BE(20),icon.sizes)
  }
})
test('Si la instalación falla a medias se esperan las escrituras y solo se descarta la caché nueva',async()=>{
  for(const fail of ['quota','http','portal','login','lost','empty','mime']) {
    const {events,dispatch,saved,deleted,old}=sandbox({fail})
    await assert.rejects(dispatch('install'))
    assert.ok(events.includes('put'))
    assert.equal(events.at(-1),'delete')
    assert.equal(saved.size,0)
    assert.equal(deleted.length,1)
    assert.ok(!deleted.includes(old))
    assert.ok(!events.includes('skip') && !events.includes('claim'))
  }
})
test('Detecta una copia incompleta, conserva lo útil y recupera solo lo que falta',async()=>{
  const worker=sandbox()
  const {scope,dispatch,get,saved,requests,check}=worker
  await dispatch('install')
  await dispatch('activate')
  const count=saved.size
  saved.delete(scope+'index.html')
  worker.online(false)
  assert.equal(await check(),false)
  assert.equal(await check(true),false)
  assert.equal(saved.size,count-1)
  worker.online(true)
  const response=await get(scope,'navigate')
  assert.equal(response.redirected,false)
  assert.equal(await response.text(),'index.html')
  const loads=requests.length
  assert.equal(await check(true),true)
  assert.equal(requests.length,loads+1)
  assert.equal(saved.size,count)
  worker.online(false)
  assert.equal(await check(),true)
  assert.equal(await (await get(scope,'navigate')).text(),'index.html')
})
