import {test} from 'node:test'
import assert from 'node:assert/strict'

// Each import is a fresh page. The language is selected once, before rendering.
let page=0
async function open(t,language,{saved=null,query='',blocked=false}={}) {
  const localStorage={getItem(key) {
    if(blocked) throw Error('Storage disabled')
    return key==='academy-language'?saved:null
  }}
  const location=new URL('https://academy.example/'+query)
  for(const [key,value] of Object.entries({window:globalThis,navigator:{language},localStorage,location})) {
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>{if(old) Object.defineProperty(globalThis,key,old); else delete globalThis[key]})
  }
  return (await import('../dist/language.js?page='+ ++page)).language
}

for(const [locale,expected] of Object.entries({
  es:'es','es-ES':'es','es-MX':'es','ES-419':'es',en:'en','en-GB':'en',
  'fr-FR':'en','de-DE':'en','ja-JP':'en','zh-Hant-TW':'en','eu-ES':'en'
})) test('Primera visita con navegador '+locale,async t=>{
  assert.equal(await open(t,locale),expected)
})

test('El idioma elegido prevalece sobre el navegador francés',async t=>{
  assert.equal(await open(t,'fr-FR',{saved:'es'}),'es')
})
test('La selección en inglés se mantiene en un navegador español',async t=>{
  assert.equal(await open(t,'es-AR',{saved:'en'}),'en')
})
test('Un enlace explícito tiene prioridad sobre la selección guardada',async t=>{
  assert.equal(await open(t,'es-ES',{saved:'es',query:'?lang=en'}),'en')
})
test('Una preferencia o un parámetro desconocidos permiten la detección automática',async t=>{
  assert.equal(await open(t,'it-IT',{saved:'xx',query:'?lang=fr'}),'en')
})
test('La detección automática funciona con el almacenamiento bloqueado',async t=>{
  assert.equal(await open(t,'pt-BR',{blocked:true}),'en')
})
