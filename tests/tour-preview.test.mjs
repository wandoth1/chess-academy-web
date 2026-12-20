import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'

// Stand-ins for the opt-in button and its small preview area. Deliberately
// provide no canvas context, mimicking a browser where WebGL is disabled.
function mount(preview) {
  const button={}
  const canvas={getContext:()=>null}
  const box={firstElementChild:{focus(){}},querySelector:selector=>selector==='canvas'?canvas:button}
  const root={firstElementChild:box,isConnected:true}
  return {button,box,cleanup:preview(root)}
}

test('La visita 2D no importa Three.js. La falta de WebGL permite continuar y salir antes de cargar no crea una escena',async()=>{
  const graphics=[]
  const hooks=registerHooks({resolve(specifier,context,next) {
    if(/(board3d|camera|three\.module\.min)\.js$/.test(specifier)) graphics.push(specifier)
    return next(specifier,context)
  }})
  try {
    await Promise.all(['tour','tour-chess','tour-view'].map(name=>import('../dist/'+name+'.js')))
    const {preview}=await import('../dist/tour-preview.js')
    const first=mount(preview)
    assert.deepEqual(graphics,[])
    const loading=first.button.onclick()
    const before=first.box.innerHTML
    first.cleanup()
    await loading
    assert.equal(first.box.innerHTML,before)
    assert.ok(graphics.some(f=>f.includes('three.module.min.js')))
    const second=mount(preview)
    await second.button.onclick()
    assert.match(second.box.innerHTML,/role="status"[^>]*>[^<]+2D/)
    second.cleanup()
  } finally {hooks.deregister()}
})
