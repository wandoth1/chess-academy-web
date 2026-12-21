import {tr} from './language.js'
import {stages} from './course-levels.js'

const pageSize=10
const allLevels=tr('Todos los niveles','All levels')
const completed=(done,count)=>done+tr(' de ',' of ')+count+tr(' completadas',' complete')
const fold=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim()

// Only the open dialog owns this index. The controller's order and progress never
// change when a learner searches, switches stage or pages through the results.
export function courseIndex(lesson) {
  const levels=stages.map(stage=>({...stage,total:0,done:0}))
  const entries=lesson.items.map((item,index)=>{
    const stage=levels.find(s=>s.id===item.stage)||levels[0]
    stage.total++
    if(item.done) stage.done++
    const text=fold([item.title,item.section].join(' '))
    return {item,index,text,stage}
  })
  const all={id:0,title:allLevels,total:entries.length,done:entries.filter(e=>e.item.done).length}
  const current=entries[lesson.index]
  const start=current?.stage.id??0
  let beforeSearch=start
  const filter={level:start,unit:'',status:'',query:'',page:Math.floor(entries.filter(e=>e.stage.id===start&&e.index<lesson.index).length/pageSize)}

  function update(key,value) {
    if(key==='page') {filter.page=value;return}
    if(key==='query') {
      value=fold(value)
      // Begin across all levels, with the option to narrow the matches.
      if(value&&!filter.query) {
        beforeSearch=filter.level
        filter.level=0
      } else if(!value&&filter.query) filter.level=beforeSearch
    }
    if(key==='level') {filter.unit='';beforeSearch=value}
    if(key==='reset') Object.assign(filter,{level:start,unit:'',status:'',query:''})
    else filter[key]=value
    filter.page=0
  }
  function results() {
    const pool=filter.level?entries.filter(e=>e.stage.id===filter.level):entries
    const units=new Map()
    for(const {item} of pool) {
      if(!units.has(item.section)) units.set(item.section,{done:0,total:0})
      const unit=units.get(item.section)
      unit.total++
      if(item.done) unit.done++
    }
    if(!units.has(filter.unit)) filter.unit=''
    const terms=filter.query?filter.query.split(' '):[]
    const byNumber=/^\d+$/.test(filter.query)
    const matches=pool.filter(({item,index,text})=>
      (!filter.unit||item.section===filter.unit)&&
      (!filter.status||!!item.done===(filter.status==='done'))&&
      (byNumber?+filter.query===index+1:terms.every(term=>text.includes(term))))
    const count=matches.length
    const pages=Math.ceil(count/pageSize)
    filter.page=Math.max(0,Math.min(filter.page,pages-1))
    const offset=filter.page*pageSize
    const here=!lesson.complete&&matches.includes(current)
    const pending=matches.find(e=>!e.item.done)
    // At the end of a stage, offer a next step without closing off the
    // completed lessons. Filtered results stay strictly within their scope.
    const other=!pending&&!filter.query&&!filter.unit&&!filter.status&&
      (entries.find(e=>!e.item.done&&e.stage.id>filter.level)||entries.find(e=>!e.item.done))
    const next=here&&(!current.item.done||lesson.step||lesson.hints)?current:pending||other||undefined
    return {units,count,pages,offset,rows:matches.slice(offset,offset+pageSize),next}
  }
  return {levels:[all,...levels.filter(s=>s.total)],filter,update,results}
}

export function courseView(lesson,{esc,icon,select}) {
  const {levels,filter,update,results}=courseIndex(lesson)
  const [all]=levels
  const ratingNote=tr('El Elo es orientativo. Elige cualquier nivel.','Elo is a guide. Choose any level.')
  const title=stage=>stage.id?stage.title+' · '+stage.range+' Elo':allLevels
  const stageButtons=levels.map(stage=>{
    const {id,done,total}=stage
    return `<button type="button" data-level-id="${id}" aria-pressed="${filter.level===id}">
      <span>${esc(stage.title)}${id?'<small>'+esc(stage.range)+' Elo</small>':''}</span>
      <span class="course-fraction" aria-hidden="true">${done} / ${total}</span>
      <span class="sr">${completed(done,total)}</span>
      <progress aria-hidden="true" max="${total}" value="${done}"></progress>
    </button>`
  }).join('')
  const stageOptions=levels.map(s=>`<option value="${s.id}" ${s.id===filter.level?'selected':''}>${esc(title(s))} · ${s.done}/${s.total}</option>`).join('')
  const topics=tr('Por tema','All topics')
  const selected=()=>{
    const stage=levels.find(s=>s.id===filter.level)
    const range=stage.id?stage.range+' Elo · ':''
    return `<span>${esc(stage.title)}<small>${esc(range)}${stage.done} / ${stage.total}</small></span>${icon('chevron')}`
  }
  const unitOptions=units=>'<option value="">'+topics+'</option>'+[...units].map(([name,u])=>
    `<option value="${esc(name)}">${esc(name)} · ${u.done}/${u.total}</option>`).join('')
  const statusOptions=`<option value="">${tr('Todas','Any status')}</option>
    <option value="pending">${tr('Pendientes','To do')}</option><option value="done">${tr('Completadas','Completed')}</option>`
  const search=tr('Buscar por título, tema o número','Search by title, topic or number')
  const hint=tr('La búsqueda abarca todos los niveles. Puedes elegir uno para acotarla.',
    'Search covers every level. Choose a level to narrow the results.')
  function suggestion({next}) {
    if(!next||filter.query||filter.unit||filter.status) return ''
    const resume=next.index===lesson.index&&(lesson.step||lesson.hints)
    const step=lesson.total>1?tr(' · Paso ',' · Step ')+(lesson.step+1)+tr(' de ',' of ')+lesson.total:''
    const elsewhere=filter.level&&filter.level!==next.stage.id
    const label=resume?tr('Reanudar','Resume')+step:elsewhere?tr('Seguir en el nivel ','Continue at level ')+next.stage.id:
      tr('Lección recomendada','Recommended lesson')
    return `<button type="button" data-index="${next.index}">
      ${icon(resume?'learn':'target')}<span><small>${label}</small>${next.index+1}. ${esc(next.item.title)}</span>
      <strong>${resume?tr('Continuar','Continue'):tr('Empezar','Start')}</strong>
    </button>`
  }
  function rows(result) {
    if(!result.count) return `<div class="course-empty">
      <p>${tr('No hay lecciones con estos filtros.','No lessons match these filters.')}</p>
      <button type="button" class="secondary" data-course-reset>${tr('Quitar filtros','Clear filters')}</button>
    </div>`
    return result.rows.map(({item,index,stage})=>{
      const current=index===lesson.index
      const topic=filter.level?item.section:tr('Nivel ','Level ')+stage.id+' · '+item.section
      return `<button type="button" data-index="${index}"${current?' aria-current="true"':''}>
        <span class="course-number">${index+1}</span><span>${esc(item.title)}<small>${esc(topic)}</small></span>
        ${current?'<span class="course-current">'+tr('Actual','Current')+'</span>':''}
        ${item.done?'<span class="course-check">'+icon('check')+'<span class="sr">'+tr('Completada','Completed')+'</span></span>':''}
      </button>`
    }).join('')
  }
  function countText({count,offset,rows}) {
    if(!count) return tr('Sin resultados','No results')
    if(count===1) return tr('1 lección','1 lesson')
    return (offset+1)+'–'+(offset+rows.length)+tr(' de ',' of ')+count
  }
  const first=results()
  const html=`<div class="course-browser">
    <div class="course-levels">
      <div class="course-rail" role="group" aria-label="${tr('Nivel','Level')}">${stageButtons}</div>
      <div class="course-picker">
        ${select('course-level',tr('Nivel','Level'),stageOptions)}
        <div class="course-selected" aria-hidden="true">${selected()}</div>
      </div>
      <small>${ratingNote}</small>
    </div>
    <div class="course-page">
      <div class="course-next">${suggestion(first)}</div>
      <div class="course-filters">
        <label class="course-search">${icon('search')}<span class="sr">${search}</span>
          <input type="search" autocomplete="off" maxlength="128" placeholder="${tr('Título, tema o número','Title, topic or number')}" aria-describedby="course-hint">
          <span class="sr" id="course-hint">${hint}</span>
        </label>
        ${select('unit',tr('Tema','Topic'),unitOptions(first.units))}
        ${select('course-status',tr('Estado de la lección','Lesson status'),statusOptions)}
      </div>
      <div class="course-pager">
        <span role="status" aria-atomic="true">${countText(first)}</span>
        <button type="button" data-step="-1" aria-disabled="${!filter.page}">${tr('Anterior','Previous')}</button>
        <button type="button" data-step="1" aria-disabled="${filter.page+1>=first.pages}">${tr('Siguiente','Next')}</button>
      </div>
      <div class="course-rows" role="group" aria-label="${tr('Lecciones','Lessons')}">${rows(first)}</div>
    </div>
  </div>`

  function mount(root) {
    if(!root) return
    const find=selector=>root.querySelector(selector)
    const list=find('.course-rows')
    const input=find('input')
    const level=find('[name="course-level"]')
    const unit=find('[name="unit"]')
    const status=find('[name="course-status"]')
    function refresh(key,value) {
      const was=filter.level
      update(key,value)
      const result=results()
      if(was!==filter.level) {
        for(const button of root.querySelectorAll('[data-level-id]'))
          button.setAttribute('aria-pressed',String(+button.dataset.levelId===filter.level))
        level.value=String(filter.level)
        find('.course-selected').innerHTML=selected()
        unit.innerHTML=unitOptions(result.units)
      }
      unit.value=filter.unit
      status.value=filter.status
      find('.course-next').innerHTML=suggestion(result)
      find('[role="status"]').textContent=countText(result)
      find('[data-step="-1"]').setAttribute('aria-disabled',String(!filter.page))
      find('[data-step="1"]').setAttribute('aria-disabled',String(filter.page+1>=result.pages))
      list.innerHTML=rows(result)
      list.scrollTop=0
    }
    input.addEventListener('input',()=>refresh('query',input.value))
    input.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.isComposing) return
      // Move focus into the matches. The same keypress must not activate one.
      e.preventDefault()
      list.querySelector('[data-index]')?.focus()
    })
    level.addEventListener('change',()=>refresh('level',+level.value))
    status.addEventListener('change',()=>refresh('status',status.value))
    unit.addEventListener('change',()=>refresh('unit',unit.value))
    root.addEventListener('click',e=>{
      const b=e.target.closest('button')
      if(!b||b.getAttribute('aria-disabled')==='true') return
      if(b.hasAttribute('data-level-id')) refresh('level',+b.dataset.levelId)
      else if(b.hasAttribute('data-step')) refresh('page',filter.page+ +b.dataset.step)
      else if(b.hasAttribute('data-course-reset')) {input.value='';refresh('reset');input.focus()}
    })
  }
  const progress=`<span class="course-total">${completed(all.done,all.total)}</span><span class="course-tally" aria-hidden="true">${all.done} / ${all.total}</span>`
  return {html,mount,progress}
}
