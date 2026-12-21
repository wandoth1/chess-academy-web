import {test} from 'node:test'
import assert from 'node:assert/strict'
import {courseIndex,courseView} from '../dist/course-view.js'

function sample(index=0) {
  const items=Array.from({length:300},(_,i)=>({
    id:'unit-'+i,title:'Tema de la lección '+(i+1),stage:1+Math.floor(i/50),
    section:i%2?'Finales':'Cálculo',done:i%3===0
  }))
  items[299].title='Defensa contra una clavada'
  return {index,items,step:0,hints:0,total:2,complete:false}
}

test('Las seis etapas están abiertas y cada página conserva los índices de navegación y el avance',()=>{
  const lesson=sample(296)
  const {filter,levels,results,update}=courseIndex(lesson)
  assert.equal(levels.length,7)
  assert.equal(filter.level,6)
  assert.equal(filter.page,4)
  assert.equal(results().rows[6].index,296)
  assert.equal(results().next.index,296)
  assert.equal(levels[0].done,100)
  assert.equal(levels[0].total,300)
  for(const level of levels) {
    update('level',level.id)
    const expected=lesson.items.flatMap((item,i)=>!level.id||item.stage===level.id?[i]:[])
    assert.equal(level.total,expected.length)
    assert.equal(level.done,expected.filter(i=>lesson.items[i].done).length)
    const seen=[]
    for(let page=0;page<results().pages;page++) {
      update('page',page)
      const rows=results().rows
      assert.ok(rows.length<=10)
      seen.push(...rows.map(e=>e.index))
    }
    assert.deepEqual(seen,expected)
  }
})

test('Búsqueda global por título sin tildes, tema y número exacto, con acotación voluntaria por nivel',()=>{
  const {filter,results,update}=courseIndex(sample(10))
  update('query','   CLAVADA defensa  ')
  assert.equal(filter.level,0)
  assert.deepEqual(results().rows.map(e=>e.index),[299])
  update('query','#0300')
  assert.deepEqual(results().rows.map(e=>e.index),[299])
  update('query','#1')
  assert.deepEqual(results().rows.map(e=>e.index),[0])
  update('query','')
  assert.equal(filter.level,1)
  update('query','calculo LECCION')
  assert.equal(results().count,150)
  update('level',5)
  assert.equal(results().count,25)
  update('query','')
  assert.equal(filter.level,5)
  assert.equal(results().count,50)
  update('unit','Finales')
  update('status','done')
  const rows=results().rows
  assert.ok(rows.length)
  assert.ok(rows.every(e=>e.item.done&&e.item.stage===5&&e.item.section==='Finales'))
  assert.equal(results().next,undefined)
  update('status','pending')
  assert.ok(results().rows.every(e=>!e.item.done&&e.item.section==='Finales'))
  update('query','sin coincidencias')
  assert.equal(results().count,0)
  update('reset')
  assert.equal(results().count,50)
  assert.equal(filter.level,1)
})

test('La recomendación respeta la repetición en curso y omite las terminadas, aunque estén al final de otra página',()=>{
  const lesson=sample(0)
  lesson.items.slice(0,42).forEach(item=>{item.done=true})
  const {results}=courseIndex(lesson)
  assert.equal(results().next.index,43)
  lesson.hints=1
  assert.equal(results().next.index,0)
  lesson.complete=true
  assert.equal(results().next.index,43)
  lesson.items.slice(0,50).forEach(item=>{item.done=true})
  assert.equal(courseIndex(lesson).results().next.index,50)
  lesson.items.forEach(item=>{item.done=true})
  assert.equal(courseIndex(lesson).results().next,undefined)
})

test('El HTML solo incluye una página y una sugerencia, y los nombres se escapan',()=>{
  const lesson=sample(299)
  lesson.items[299].title='<script>texto</script>'
  lesson.items[299].section='Aperturas"><script>'
  const ui={esc:text=>String(text).replaceAll('<','&lt;').replaceAll('"','&quot;'),icon:()=>'',select:(_,label,opts)=>opts}
  const {html,progress}=courseView(lesson,ui)
  assert.match(progress,/100 de 300 completadas/)
  assert.match(html,/data-index="299" aria-current="true"/)
  assert.equal(html.match(/data-index=/g).length,11)
  assert.equal(html.match(/aria-current=/g).length,1)
  assert.doesNotMatch(html,/<script>|data-index="0"/)
  assert.match(html,/&lt;script>/)
  assert.match(html,/41–50 de 50/)
  assert.match(html,/data-step="1" aria-disabled="true"/)
  assert.match(html,/role="status"/)
})

test('El buscador conserva el foco al escribir y Enter solo enfoca el primer resultado',()=>{
  const ui={esc:String,icon:()=>'',select:()=>''}
  const view=courseView(sample(),ui)
  const nodes=new Map()
  let focused
  const get=key=>{
    if(!nodes.has(key)) nodes.set(key,Object.assign(new EventTarget(),{
      focus(){focused=key},querySelector:get,querySelectorAll:()=>[],
      setAttribute(name,value){this[name]=value}
    }))
    return nodes.get(key)
  }
  view.mount(get('root'))
  const input=get('input')
  input.focus()
  input.value='clavada'
  input.dispatchEvent(new Event('input'))
  assert.equal(focused,'input')
  assert.equal(get('[name="course-level"]').value,'0')
  assert.match(get('.course-rows').innerHTML,/data-index="299"/)
  assert.equal(get('[role="status"]').textContent,'1 lección')
  const enter=Object.assign(new Event('keydown',{cancelable:true}),{key:'Enter'})
  input.dispatchEvent(enter)
  assert.ok(enter.defaultPrevented)
  assert.equal(focused,'[data-index]')
})
