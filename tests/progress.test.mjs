import {test} from 'node:test'
import assert from 'node:assert/strict'
import {connect, fresh, schedule, record} from '../dist/profile.js'
import {evaluation, dailyPlan, startingPool} from '../dist/training.js'
import {readFileSync} from 'node:fs'

test('El calendario usa 10 minutos, 1, 3 y 7 días reales. Un fallo reinicia el intervalo',()=>{
  const now=1735000000000
  for(const stage of [0,1,2,3,4]){
    const card={stage}
    schedule(card,false,now)
    assert.deepEqual(card,{stage:0,due:now+600000})
    for(const [i,ms] of [86400000,259200000,604800000,0].entries()){
      const at=card.due
      schedule(card,true,at)
      assert.equal(card.stage,i+1)
      assert.equal(card.due,ms?at+ms:0)
    }
  }
})
test('Dos conexiones con la misma revisión no pueden sobrescribir el progreso ni su copia de recuperación',async t=>{
  // Only the asynchronous events used by the profile store, with one shared revision.
  const data=new Map()
  const db={transaction(){
    const tx={objectStore(){return {
      get(key){
        const req={result:data.get(key)}
        queueMicrotask(()=>req.onsuccess?.())
        return req
      },
      put(value,key){data.set(key,value)}
    }},abort(){this.aborted=true;this.onabort()}}
    setImmediate(()=>{if(!tx.aborted) tx.oncomplete()})
    return tx
  }}
  const previous=globalThis.indexedDB
  t.after(()=>{if(previous)globalThis.indexedDB=previous;else delete globalThis.indexedDB})
  globalThis.indexedDB={open(){
    const req={result:db}
    queueMicrotask(()=>req.onsuccess())
    return req
  }}
  const a=await connect(), b=await connect()
  await a.read();await b.read()
  await a.write({rating:899},{old:'original'})
  await assert.rejects(b.write({rating:1234},{old:'otra'}),/conflict/)
  assert.deepEqual(await b.read(),{rating:899})
  assert.deepEqual(b.recovery,{old:'original'})
  assert.equal(data.get('revision'),1)
})
test('Inicio progresivo en ocho ejercicios y reinicio local de la sesión a medianoche',()=>{
  const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
  const profile=fresh()
  for(let i=0;i<8;i++){
    const pool=startingPool(profile,puzzles)
    assert(pool.length>0)
    assert(pool.every(p=>p.rating<=750&&p.theme===(i<4?'Mate en 1':'Pieza sin defensa')))
    record(profile,pool[0],true,true)
  }
  assert.deepEqual(startingPool(profile,puzzles),[])
  const lessons=[{id:'uno'}]
  dailyPlan(profile,lessons,new Date(2026,1,28,23,58))
  Object.assign(profile.day,{turns:3,tactics:['a','b'],lesson:true})
  assert(dailyPlan(profile,lessons,new Date(2026,1,28,23,59)).every(t=>t.done))
  assert(dailyPlan(profile,lessons,new Date(2026,2,1,0,0)).every(t=>!t.done))
})
test('La barra expresa la ventaja del lado correcto tanto en peones como en mates',()=>{
  assert.equal(evaluation('b',{value:105,type:'cp'}).label,'-1,05 para blancas')
  assert.equal(evaluation('w',{value:-3,type:'mate'}).label,'Mate en 3 para negras')
  assert.equal(evaluation('b',{value:-3,type:'mate'}).width,100)
  assert.equal(evaluation('w',null),null)
})
