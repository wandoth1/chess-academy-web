import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {createReviewBoard} from '../dist/review-board.js'
import {mountReview,studyArrows,studyCursor,studyLayout,studyHistory,studyMoments,studyReport,studyState} from '../dist/review-view.js'

const game={
  code:'ABC234',state:'finished',reason:'checkmate',result:'1-0',revision:8,updatedAt:123,
  color:'b',moves:['e2e4','e7e5','f1c4','b8c6','d1h5','g8f6','h5f7']
}
const icon=name=>'<svg aria-hidden="true" class="icon '+name+'"></svg>'
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const snapshot=board=>({...board.position(),color:game.color,result:game.result,flipped:false,favorites:[],shared:false})
const install=(t,key,value)=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>prior?Object.defineProperty(globalThis,key,prior):delete globalThis[key])
}

test('El tablero conserva la partida SAN y distingue la variante desde antes del mate',()=>{
  const board=createReviewBoard(game)
  const model=()=>studyState(snapshot(board))
  assert.equal(model().status,'Jaque mate.')
  assert.equal(model().anchor,'4. Dxf7#')
  const history=studyHistory(snapshot(board),0,esc)
  assert.match(history,/data-index="7" aria-label="4\. Dxf7#">Dxf7#/)
  assert.match(history,/aria-label="3… Cf6"/)
  board.change('jump',5)
  board.change('move','g7g6')
  board.change('move','h5f3')
  assert.equal(model().anchor,'3. Dh5')
  assert.match(model().line,/3… g6\s+4\. Df3/)
  assert.equal(model().status,'Juegan negras')
  assert.equal(studyHistory(snapshot(board),0,esc),history)
  assert.doesNotMatch(history,/Df3/)
  const favorite=board.change('mark','f7')
  board.change('arrow','c4f7')
  assert.equal(studyState({...snapshot(board),favorites:[favorite]}).saved,false)
  assert.equal(studyState({...snapshot(board),favorites:[board.snapshot()]}).saved,true)
})

test('Un historial largo limita los nodos y permite pasar por todas las páginas sin truncar jugadas',()=>{
  const original=Array(20000).fill('Nf3')
  const first=studyHistory({original},0,esc)
  assert.equal((first.match(/data-study="jump"/g)||[]).length,49)
  assert.match(first,/data-study="later"/)
  const end=studyHistory({original},19968,esc)
  assert.match(end,/data-study="older"/)
  assert.match(end,/data-index="20000" aria-label="10000… Cf3"/)
  assert.doesNotMatch(end,/data-study="later"/)
})

test('Las flechas y el cursor del teclado respetan orientación, aristas y extremos',()=>{
  for(const [flipped,edge,corner,next] of [[false,'a8','h1','a7'],[true,'h1','a8','h2']]) {
    assert.equal(studyCursor(edge,'ArrowLeft',flipped),edge)
    assert.equal(studyCursor(edge,'ArrowUp',flipped),edge)
    assert.equal(studyCursor(edge,'ArrowDown',flipped),next)
    assert.equal(studyCursor(next,'End',flipped,true),corner)
    assert.equal(studyCursor(next,'Home',flipped,true),edge)
    assert.equal(studyCursor(corner,'ArrowRight',flipped),corner)
    assert.equal(studyCursor(corner,'ArrowDown',flipped),corner)
    assert.equal(studyCursor(corner,'Enter',flipped),null)
    assert.match(studyArrows([edge+corner],flipped),/translate\(50 50\) rotate\(45\)/)
  }
  assert.equal(studyArrows(['a1a1','<script>','x2f2'],true),'')
  assert.match(studyArrows(['c4f7'],false),/translate\(250 450\) rotate\(-45\)/)
})

test('Los estados de conexión bloquean edición durante un envío y nunca inventan presencia en Sites',()=>{
  const state={...snapshot(createReviewBoard(game)),shared:true}
  for(const connection of ['online','linked','waiting','conflict','reset','connecting','paused','expired','unavailable','disconnected']) {
    const view=studyState({...state,connection})
    assert.equal(view.writable,['online','linked','waiting','conflict','reset'].includes(connection))
    assert.ok(view.connection)
    assert.equal(studyState({...state,connection,pending:true}).writable,false)
    if(connection==='linked') {
      assert.match(view.connection,/Sincronizado con el servidor.*no se indica si tu rival está presente.*segundos/)
      assert.match(view.badge,/Sin indicador de presencia/)
      assert.doesNotMatch(view.connection+view.badge,/Rival en línea|Ambos veis/)
    }
    if(connection==='reset')assert.match(view.connection,/reiniciado.*servidor/)
    if(connection==='conflict')assert.match(view.badge,/ha cambiado/)
    assert.equal(view.reconnect,['paused','disconnected','expired','unavailable'].includes(connection))
    assert.equal(studyState({...state,connection,pending:true}).reconnect,false)
    if(connection==='expired')assert.match(view.connection,/a solas/)
  }
  assert.equal(studyState({...state,shared:false}).writable,true)
})

test('La revisión se monta en la página, expone privilegios de compartir y escapa los consejos del motor',()=>{
  const layout=studyLayout(icon)
  assert.match(layout,/role="grid"/)
  assert.doesNotMatch(layout,/<dialog|data-square=|data-ply=|data-action=/)
  assert.match(layout,/Abrir un favorito cambia el tablero de los dos/)
  assert.doesNotMatch(layout,/Ambos veis/)
  assert.match(layout,/Hasta tres ejemplos.*Puede haber errores fuera de esta selección/)
  for(const name of ['exit','flip','share','solo','undo','reset','moments','full','analyze','reconnect','favorite','arrow','mark','clear','stop','restore','recover','dismissRecovery'])
    assert.ok(layout.includes('data-study="'+name+'"'))
  const sample=(best)=>studyMoments({moments:[{ply:6,played:'Qxf7#',best,text:'<img src=x>'}]},esc)
  assert.match(sample('Qf3'),/data-index="6"[\s\S]*4\. Dxf7#[\s\S]*Df3/)
  for(const best of ['','Qxf7#']) {
    assert.doesNotMatch(sample(best),/Para probar|<img/)
    assert.match(sample(best),/Revisar[\s\S]*&lt;img/)
  }
})

test('La interfaz inglesa conserva la notación internacional y explica conexión y privacidad',async t=>{
  const entry=new URL('../dist/review-view.js?en',import.meta.url).href
  const hook=registerHooks({resolve(specifier,ctx,next) {
    const r=next(specifier,ctx)
    return ctx.parentURL===entry&&specifier==='./language.js'?{...r,url:r.url+'?en'}:r
  }})
  t.after(()=>hook.deregister())
  install(t,'location',new URL('https://localhost/?lang=en'))
  const en=await import(entry)
  const state={...snapshot(createReviewBoard(game)),shared:true,connection:'linked'}
  const html=en.studyLayout(icon)
  assert.match(html,/Review together[\s\S]*Your opponent cannot see your Stockfish analysis/)
  assert.match(en.studyHistory(state,0,esc),/4\. Qxf7#/)
  assert.match(en.studyState(state).connection,/Synced with the server.*presence is not shown.*seconds/)
  assert.match(en.studyState(state).badge,/No presence indicator/)
  assert.match(html,/Highlights[\s\S]*Up to three examples[\s\S]*Full analysis[\s\S]*My favourites/)
  assert.doesNotMatch(html,/You both see|My favorites/)
})

test('La numeración SAN conserva los puntos suspensivos solo si la variante arranca con negras',()=>{
  const s=snapshot(createReviewBoard(game))
  assert.equal(studyState({...s,ply:0,variation:['a4','h5','a5','h4']}).line,'1. a4 h5 2. a5 h4')
  assert.equal(studyState({...s,ply:1,variation:['h5','a5','h4']}).line,'1… h5 2. a5 h4')
})

test('La lista de ejemplos distingue alternativa, mate permitido, mate omitido y mate dado',()=>{
  const moments=[
    {ply:4,played:'Qh5',best:'d3',kind:'example',text:'Jugadas de valor parecido.'},
    {ply:5,played:'Nf6',best:'g6',kind:'allowsMate',text:'Dxf7 es mate.'},
    {ply:6,played:'Qxf7#',best:'Qxf7#',kind:'mate',text:'Mate.'}
  ]
  const selection=studyMoments({moments},esc)
  assert.match(selection,/Hasta tres ejemplos[\s\S]*3\. Dh5[\s\S]*Idea alternativa/)
  assert.match(selection,/3… Cf6[\s\S]*Permite mate en una[\s\S]*Alternativa · <bdi>g6/)
  assert.match(selection,/4\. Dxf7#[\s\S]*Jaque mate/)
  const report={reviewed:19,total:20,uncertain:1,truncated:true,
    items:[...moments,{ply:1,played:'Nf6',best:'Qxf2#',kind:'missedMate',text:'<img>'}]}
  const full=studyReport({report},esc)
  assert.match(full,/19 de 20 · 1 sin valoración concluyente[\s\S]*4 ejemplos seleccionados/)
  assert.match(full,/Mate en una omitido[\s\S]*&lt;img/)
  assert.doesNotMatch(full,/<img>|ningún error/)
  const empty=studyReport({report:{reviewed:0,total:5,uncertain:5,items:[]}},esc)
  assert.match(empty,/0 de 5.*5 sin valoración concluyente/)
  assert.doesNotMatch(empty,/sin errores|ningún error/)
})

// Tiny event targets for exercising the actual mounted handlers in Node.
// Layout and SVG painting are covered in the isolated browser checks.
class Element extends EventTarget {
  children=[]
  dataset={}
  attrs={}
  classList={toggle(){},add(){},remove(){}}
  nodes=new Map()
  querySelector(key) {
    if(!this.nodes.has(key))this.nodes.set(key,new Element())
    return this.nodes.get(key)
  }
  querySelectorAll(){return []}
  closest(){return this}
  get firstElementChild(){return this.querySelector('first')}
  get lastElementChild(){return this.querySelector('last')}
  setAttribute(name,value){this.attrs[name]=value}
  getAttribute(name){return this.attrs[name]}
  append(el){this.children.push(el)}
  contains(el){return el===this||this.children.some(c=>c.contains(el))}
  focus(){document.activeElement=this}
  replaceChildren(){this.children=[]}
  setPointerCapture(){}
  hasPointerCapture(){return false}
  getBoundingClientRect(){return {width:800,height:800,left:0,top:0}}
  emit(type,target,props={}) {
    const event=Object.assign(new Event(type,{cancelable:true}),props)
    Object.defineProperty(event,'target',{value:target})
    this.dispatchEvent(event)
    return event
  }
}

test('Selección, teclado, promoción explícita y cancelación ante un cambio remoto o al desmontar',t=>{
  install(t,'document',{createElement:()=>new Element()})
  install(t,'window',new EventTarget())
  const root=new Element(),board=root.querySelector('.study-board')
  const sent=[]
  const view=mountReview(root,{icon,esc,send:(...args)=>sent.push(args)})
  const cells=board.children.flatMap(row=>row.children)
  assert.equal(cells.length,64)
  const cell=sq=>cells.find(c=>c.dataset.studySquare===sq)
  const pick=sq=>root.emit('click',cell(sq))
  const promote=()=>root.emit('click',Object.assign(new Element(),{dataset:{study:'promote',piece:'n'}}))
  const state={...snapshot(createReviewBoard(game)),fen:'7k/P7/8/8/8/8/8/7K w - - 0 1',
    last:[],history:[],ply:0,check:false,turn:'w',terminal:null,legal:['a7a8q','a7a8r','a7a8b','a7a8n'],
    shared:true,connection:'online'}
  view.render(state)
  board.emit('focusin',cell('a7'))
  pick('a7')
  assert.match(cell('a8').className,/target/)
  root.emit('keydown',cell('a7'),{key:'ArrowUp'})
  assert.equal(document.activeElement,cell('a8'))
  pick('a8')
  assert.equal(board.inert,true)
  assert.match(root.querySelector('.study-promote div').innerHTML,/Dama[\s\S]*Torre[\s\S]*Alfil[\s\S]*Caballo/)
  assert.match(root.querySelector('.study-feedback').textContent,/promoción/)
  assert.doesNotMatch(root.querySelector('.study-feedback').textContent,/Elige el destino/)
  assert.ok(root.emit('keydown',board,{key:'Escape'}).defaultPrevented)
  assert.equal(board.inert,false)
  pick('a7')
  pick('a8')
  assert.equal(board.inert,true)
  view.render({...state,fen:'Q6k/8/8/8/8/8/8/7K b - - 0 1',turn:'b',legal:['h8h7'],check:true})
  assert.equal(board.inert,false)
  promote()
  assert.deepEqual(sent,[])
  view.render(state)
  pick('a7')
  pick('a8')
  promote()
  assert.deepEqual(sent,[['move','a7a8n']])
  const pointer={pointerId:5,isPrimary:true,button:2,clientX:50,clientY:150}
  root.emit('pointerdown',cell('a7'),pointer)
  board.emit('pointermove',cell('a7'),{...pointer,clientY:50})
  board.emit('pointerup',cell('a7'),{...pointer,clientY:50})
  assert.deepEqual(sent.at(-1),['arrow','a7a8'])
  view.render({...state,pending:true})
  pick('a7')
  pick('a8')
  assert.equal(board.inert,false)
  view.destroy()
  root.emit('click',Object.assign(new Element(),{dataset:{study:'exit'}}))
  assert.equal(sent.length,2)
})

function controller(t) {
  install(t,'document',{createElement:()=>new Element()})
  install(t,'window',new EventTarget())
  const root=new Element(),sent=[],base=snapshot(createReviewBoard(game))
  const ui=mountReview(root,{icon,esc,send:(...args)=>sent.push(args)})
  const get=key=>root.querySelector(key)
  const button=study=>get('[data-study="'+study+'"]')
  const click=(study,index)=>{
    const el=button(study)
    el.dataset={study,index}
    root.emit('click',el)
  }
  t.after(ui.destroy)
  return {render:state=>ui.render({...base,...state}),button,get,click,sent}
}

test('El botón del favorito envía el diagrama mostrado y no el índice que otra pestaña pudo reutilizar',t=>{
  const {render,click,sent}=controller(t)
  const first={ply:5,line:['g7g6'],marks:['f7'],arrows:['c4f7']}
  const last={ply:1,line:['c7c5'],marks:['d4'],arrows:[]}
  render({shared:true,connection:'linked',favorites:[first,last]})
  click('load','1')
  assert.deepEqual(sent,[['load',last]])
})

test('La copia local solo se vuelve a compartir por elección explícita y con la sesión editable',t=>{
  const {render,button,get,click,sent}=controller(t)
  const recovery={ply:5,line:['g7g6'],marks:['f7'],arrows:['c4f7']}
  render({recovery,storageWarning:true})
  assert.match(get('.study-copy').textContent,/3\. Dh5 · g7–g6 · f7, c4–f7/)
  assert.match(get('.study-storage').textContent,/No se pudo guardar/)
  assert.equal(button('restore').hidden,true)
  click('restore')
  render({shared:true,connection:'expired',recovery})
  assert.equal(button('reconnect').hidden,false)
  click('restore')
  render({shared:true,connection:'reset',recovery,pending:true})
  click('recover')
  click('restore')
  click('dismissRecovery')
  assert.deepEqual(sent,[])
  render({shared:true,connection:'reset',recovery})
  assert.equal(button('restore').hidden,false)
  assert.match(get('.study-copy-hint').textContent,/sustituye el diagrama/)
  assert.deepEqual(sent,[])
  click('restore')
  render({shared:false,recovery})
  click('recover')
  click('dismissRecovery')
  render({recovery:null})
  click('recover')
  assert.equal(get('.study-copy').textContent,'')
  assert.deepEqual(sent,[['restore',recovery],['recover',recovery],['dismissRecovery',recovery]])
})

test('Otra partida activa permite estudiar juntos sin sugerencias del motor ni WebMCP',t=>{
  const {render,button,get,click,sent}=controller(t)
  const active={helpBlocked:true,helpNotice:'Partida en curso',mcp:true,analysis:'Cf3'}
  render(active)
  for(const name of ['analyze','moments','full']) {
    assert.equal(button(name).getAttribute('aria-disabled'),'true')
    click(name)
  }
  assert.equal(get('.study-analysis').textContent,active.helpNotice)
  assert.equal(get('.study-mcp').hidden,true)
  click('share')
  assert.deepEqual(sent,[['share']])
  render({helpBlocked:false,mcp:true})
  assert.equal(get('.study-mcp').hidden,false)
  assert.equal(button('full').getAttribute('aria-disabled'),'false')
})

test('Análisis completo voluntario con progreso, cancelación y acceso directo a la posición previa',t=>{
  const {render,get,click,sent}=controller(t)
  render({})
  assert.deepEqual(sent,[])
  click('full')
  render({busy:'full',progress:'4 / 7'})
  assert.equal(get('.study-busy').hidden,false)
  assert.equal(get('.study-busy progress').value,4)
  assert.equal(get('.study-busy progress').max,7)
  click('moments')
  click('full')
  click('stop')
  assert.deepEqual(sent,[['full'],['stop']])
  const report={total:7,reviewed:7,uncertain:0,items:[{ply:5,played:'Nf6',kind:'allowsMate',best:'g6',text:'Dxf7#'}]}
  render({report,moments:[{ply:4,played:'Qh5',kind:'example',best:'d3',text:'Alternativa.'}]})
  assert.equal(get('.study-busy').hidden,true)
  assert.match(get('.study-moments').innerHTML,/Permite mate en una/)
  click('moment','5')
  click('moments')
  assert.match(get('.study-moments').innerHTML,/Idea alternativa/)
  click('full')
  assert.match(get('.study-moments').innerHTML,/Permite mate en una/)
  assert.deepEqual(sent,[['full'],['stop'],['jump',5]])
})
