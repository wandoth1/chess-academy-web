import {test} from 'node:test'
import assert from 'node:assert/strict'

// Each import simulates a separate page with independent module memory.
let page=0
const load=async()=> (await import('../dist/tour-state.js?page='+ ++page)).tourState()
function store() {
  const data=new Map([['academy-language','en'],['profile','preserve']])
  return {data,
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>data.set(key,String(value)),
    removeItem:key=>data.delete(key)}
}
function storage(t,local=store(),session=store()) {
  let databaseAccess=0
  for(const [name,value] of Object.entries({localStorage:local,sessionStorage:session,indexedDB:null})) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,get(){
      if(name==='indexedDB') databaseAccess++
      if(!value) throw Error('Storage disabled')
      return value
    }})
    t.after(()=>{
      if(old) Object.defineProperty(globalThis,name,old)
      else delete globalThis[name]
    })
  }
  t.after(()=>assert.equal(databaseAccess,0))
  return {local,session}
}

test('Hasta mostrar el recorrido no se guarda nada. Los perfiles existentes reciben una invitación y los bloqueados nada',async t=>{
  const {local,session}=storage(t)
  const tour=await load()
  assert.equal(tour.entry({existing:false,blocked:false}),'welcome')
  assert.equal(tour.entry({existing:true,blocked:false}),'invite')
  for(const existing of [true,false]) assert.equal(tour.entry({existing,blocked:true}),'none')
  assert.equal(tour.level(),null)
  assert.equal(local.data.size,2)
  assert.equal(session.data.size,2)
  tour.seen()
  assert.equal(tour.entry({}),'none')
  assert.equal(tour.level(),null)
  assert.equal((await load()).entry({existing:true}),'none')
  assert.equal(local.getItem('profile'),'preserve')
  assert.equal(local.getItem('academy-language'),'en')
  assert.equal(local.data.size,3)
})

test('Dos pestañas leen la elección más reciente y marcar la invitación no borra el nivel',async t=>{
  const {local}=storage(t)
  const first=await load(),second=await load()
  first.seen()
  assert.equal(second.entry({existing:false}),'none')
  for(const level of ['new','rules','regular','advanced']) {
    first.choose(level)
    second.seen()
    assert.equal(second.level(),level)
    assert.equal((await load()).level(),level)
  }
  for(const value of [false,null,{},'advanced ','New','<img>',0,undefined]) first.choose(value)
  assert.equal(second.level(),'advanced')
  assert.equal(local.data.size,4)
  second.choose('rules')
  assert.equal(first.level(),'rules')
})

test('Las preferencias corruptas no se interpretan ni se presentan al alumno',async t=>{
  const {local,session}=storage(t)
  local.setItem('academy-tour-level','<script>')
  session.setItem('academy-tour-level','untrusted')
  local.setItem('academy-tour-seen','false')
  const tour=await load()
  assert.equal(tour.level(),null)
  assert.equal(tour.entry({existing:true}),'invite')
  tour.choose('regular')
  assert.equal(tour.level(),'regular')
  assert.equal(tour.entry({}),'welcome')
})

test('Si localStorage falla al leer, sessionStorage conserva la elección al recargar la misma pestaña',async t=>{
  storage(t,null)
  const tour=await load()
  tour.seen()
  tour.choose('rules')
  const reloaded=await load()
  assert.equal(reloaded.entry({}),'none')
  assert.equal(reloaded.level(),'rules')
})

test('Una cuota agotada no resucita un nivel antiguo. Al recuperar el almacenamiento vuelve a compartirse',async t=>{
  const {local,session}=storage(t)
  const tour=await load()
  tour.choose('new')
  const normal=local.setItem
  local.setItem=()=>{throw Error('quota')}
  tour.choose('advanced')
  tour.seen()
  const reloaded=await load()
  assert.equal(reloaded.entry({existing:false}),'none')
  assert.equal(reloaded.level(),'advanced')
  local.setItem=normal
  reloaded.choose('regular')
  assert.equal(local.getItem('academy-tour-level'),'regular')
  assert.equal(session.getItem('academy-tour-level'),null)
  assert.equal((await load()).level(),'regular')
})

test('Si ambos almacenes fallan, se conserva la preferencia en memoria durante la visita',async t=>{
  const local=store()
  local.setItem=()=>{} // Some embedded environments silently ignore writes.
  storage(t,local,null)
  const {tourState}=await import('../dist/tour-state.js?memory')
  const state=tourState()
  state.seen()
  state.choose('advanced')
  assert.equal(tourState().entry({existing:true}),'none')
  assert.equal(tourState().level(),'advanced')
  assert.equal((await load()).level(),null)
})
