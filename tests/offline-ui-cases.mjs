import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'

const scope='https://academy.example/club/'
// Each language runs in its own node:test process, as language.js selects once at startup.
export function offlineCases(locale) {
  const english=locale==='en'
  const ready=english?/ready offline/:/disponible sin conexión/
  const failed=english?/Download failed/:/No se pudo completar/
  let unique=0
  async function setup(t,initial=false) {
    const notices=[],button={},note={},checks=[]
    let valid=true,registered=0,persisted=0
    function worker(state) {
      return Object.assign(new EventTarget(),{state,scriptURL:scope+'sw.js',
        change(state){this.state=state;this.dispatchEvent(new Event('statechange'))},
        postMessage(data,[port]){
          assert.equal(data.type,'offline-check')
          checks.push(data.repair)
          port.postMessage({ok:valid})
        }
      })
    }
    const active=initial?worker('activated'):null
    const reg=Object.assign(new EventTarget(),{scope,active,installing:null,async update(){}})
    const sw=Object.assign(new EventTarget(),{
      controller:active,
      async getRegistration(url){assert.equal(url,scope);return initial?reg:undefined},
      async register(script,options){
        registered++
        assert.equal(script,'./sw.js')
        assert.deepEqual(options,{scope:'./',updateViaCache:'none'})
        return reg
      }
    })
    function mock(target,key,value) {
      const old=Object.getOwnPropertyDescriptor(target,key)
      Object.defineProperty(target,key,{configurable:true,value})
      t.after(()=>{if(old) Object.defineProperty(target,key,old); else delete target[key]})
    }
    mock(globalThis,'location',{href:scope+'?inicio'})
    mock(globalThis,'window',{isSecureContext:true})
    mock(globalThis,'document',{
      querySelector(selector){
        if(selector==='#main') return {prepend:n=>notices.push(n.textContent)}
        if(selector==='#offline-state') return note
        if(selector==='[data-ui="offline"]') return button
      },
      createElement(){return {setAttribute(){}}}
    })
    mock(navigator,'language',english?'en-GB':'es-ES')
    mock(navigator,'serviceWorker',sw)
    mock(navigator,'storage',{async persist(){persisted++;return true}})
    mock(globalThis,'MessageChannel',class {
      port1={close(){}}
      port2={postMessage:data=>queueMicrotask(()=>this.port1.onmessage({data}))}
    })
    const {offlineButton}=await import('../dist/offline.js?test='+(++unique))
    return {reg,sw,worker,offlineButton,notices,note,button,checks,valid:value=>{valid=value},
      get registered(){return registered},get persisted(){return persisted}}
  }

  test(locale+' · El botón espera la activación y la comprobación de la caché antes de anunciar éxito',async t=>{
    const page=await setup(t)
    await page.offlineButton(false)
    assert.equal(page.registered,0)
    const worker=page.reg.installing=page.worker('installing')
    const request=page.offlineButton(true)
    await tick()
    worker.change('installed')
    await tick()
    assert.ok(page.button.disabled)
    assert.equal(page.persisted,0)
    assert.doesNotMatch(page.note.textContent,ready)
    page.reg.active=worker
    page.reg.installing=null
    worker.change('activated')
    await request
    assert.deepEqual(page.checks,[true])
    assert.equal(page.persisted,1)
    assert.equal(page.notices.length,0)
    assert.match(page.note.textContent,ready)
    assert.equal(page.button.disabled,false)
  })

  test(locale+' · Una actualización avisa sin necesidad de visitar Progreso y sin forzar recarga',async t=>{
    const page=await setup(t,true)
    await tick()
    assert.deepEqual(page.checks,[false])
    const next=page.reg.installing=page.worker('installing')
    page.reg.dispatchEvent(new Event('updatefound'))
    assert.match(page.note.textContent,english?/Downloading an academy update/:/actualización/)
    page.reg.active=page.sw.controller=next
    next.change('activated')
    page.sw.dispatchEvent(new Event('controllerchange'))
    await tick()
    assert.equal(page.registered,0)
    assert.equal(page.notices.length,1)
    assert.match(page.notices[0],english?/offline update.+Reload/:/Nueva versión.+Recarga/)
    await page.offlineButton(false)
    assert.equal(page.note.textContent,page.notices[0])
  })

  test(locale+' · Una instalación incompleta o una caché perdida no se anuncian como preparadas',async t=>{
    const page=await setup(t,true)
    await tick()
    page.valid(false)
    await page.offlineButton(true)
    assert.match(page.note.textContent,failed)
    assert.equal(page.persisted,0)
    const worker=page.reg.installing=page.worker('installing')
    const request=page.offlineButton(true)
    await tick()
    worker.change('redundant')
    await request
    assert.equal(page.persisted,0)
    assert.equal(page.notices.length,0)
    assert.match(page.note.textContent,failed)
    assert.equal(page.button.disabled,false)
  })
}
