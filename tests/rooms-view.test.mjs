import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {roomSession} from '../dist/rooms.js'
import {normalizeCode,roomButton,roomControls,roomPanel,roomRows,roomBrief,secondPlayerURL,invitationURL} from '../dist/rooms-view.js'

const game=(values={})=>({code:'ABC234',state:'active',revision:2,moves:[],color:'w',
  reason:null,result:'*',updatedAt:123,...values})
const rooms=(current=null)=>({list:current?[current]:[],open:false,current,busy:false,error:null,offline:false,loaded:true})
const helpers={
  icon:()=>'',esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  linkButton:(a,label)=>'<button data-action="'+a+'">'+label+'</button>',liveNotice:()=>''
}
function install(t,key,value) {
  const prior=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>prior?Object.defineProperty(globalThis,key,prior):delete globalThis[key])
}

test('El enlace local cambia de origen y transmite únicamente el código en el fragmento',t=>{
  for(const [address,expected] of [
    ['http://127.0.0.1:8081/a?code=ABC234#token','http://localhost:8081/'],
    ['https://localhost:4433/rooms','https://127.0.0.1:4433/'],
    ['http://localhost:80/','http://127.0.0.1/'],
    ['http://localhost.example/',null],['https://example.org/',null],['file:///C:/test/index.html',null]
  ]) assert.equal(secondPlayerURL(address),expected)
  install(t,'location',new URL('http://127.0.0.1:8081/?secret=player'))
  const s={rooms:rooms(game({state:'waiting'})),play:{history:[]}}
  const panel=roomPanel(s,'score',null,helpers)
  assert.match(panel,/target="_blank" rel="noopener noreferrer" href="http:\/\/localhost:8081\/#join=ABC234"/)
  assert.equal(invitationURL('ABC234','https://person:demo@chess.example/app?private=1#data'),'https://chess.example/#join=ABC234')
  assert.equal(invitationURL('XX0BBB'),null)
  assert.equal(invitationURL('ABC234','file:///game'),null)
  assert.match(panel,/roomsShare[\s\S]*Compartir enlace[\s\S]*roomsCopyLink[\s\S]*roomsQR" aria-haspopup="dialog"[\s\S]*roomCopy/)
  assert.match(panel,/solo funciona en este equipo/)
  assert.match(panel,/Jugarás con blancas[\s\S]*Tu rival jugará con negras/)
  assert.doesNotMatch(panel,/secret|score|roomResign/)
  assert.match(panel,/roomCopy/)
  assert.match(panel,/roomsCancel/)
  assert.match(roomBrief(s),/ABC234/)
})

test('El enlace es la opción principal solo en espera y el código sigue disponible en la partida',t=>{
  install(t,'location',new URL('https://academy.example/?lang=en#resume-play'))
  const seat=game({state:'waiting',color:'b'})
  const state={rooms:rooms(seat),play:{history:[]}}
  const render=()=>roomPanel(state,'',null,helpers)
  const waiting=render()
  assert.match(waiting,/Jugarás con negras[\s\S]*Tu rival jugará con blancas/)
  assert.match(waiting,/value="https:\/\/academy\.example\/#join=ABC234"[\s\S]*data-action="roomsShare"/)
  assert.match(waiting,/solo con tu rival[\s\S]*Unirme/)
  assert.doesNotMatch(waiting,/lang=en|resume-play|room-guest|solo funciona en este equipo/)
  for(const phase of ['active','finished']) {
    seat.state=phase
    state.play.over=phase==='finished'
    assert.doesNotMatch(render(),/roomsShare|roomsCopyLink|roomsQR|#join=/)
    assert.match(render(),/roomCopy/)
  }
})

test('Controles de invitación, cancelación nativa, copia manual, cierre de QR y respuestas tardías',async t=>{
  const entry=new URL('../dist/rooms-view.js?invite-actions',import.meta.url).href
  const stub='data:text/javascript,'+encodeURIComponent(`
    export const calls=[],response={}
    export const inviteLink=code=>'https://chess.example/#join='+code
    export const secondPlayerURL=()=>null
    export const copyInvite=text=>{calls.push(['copy',text]);return response.copy}
    export const shareInvite=code=>{calls.push(['share',code]);return response.share}
    export const showInviteQR=code=>{calls.push(['show',code]);return response.show}
    export const closeInviteQR=()=>{calls.push(['close'])}
  `)
  const hooks=registerHooks({resolve(specifier,ctx,next) {
    if(ctx.parentURL===entry&&specifier==='./room-invite.js')return {url:stub,shortCircuit:true}
    return next(specifier,ctx)
  }})
  t.after(()=>hooks.deregister())
  t.mock.timers.enable({apis:['setTimeout']})
  const {roomControls:controls}=await import(entry)
  const {calls,response}=await import(stub)
  const seat=game({state:'waiting'}), state={rooms:rooms(seat)}
  const sent=[],feedback={},field={focus(){},select(){this.selected=true}}
  const box={isConnected:true,dataset:{code:seat.code},querySelector:s=>s==='small'?feedback:field}
  const ui=controls({...helpers,modal:{},read:()=>state,send:(...args)=>sent.push(args)})
  const click=key=>ui.click({dataset:key==='roomCopy'?{ui:key}:{action:key},closest:()=>box})
  response.share='cancelled'
  await click('roomsShare')
  assert.deepEqual(calls,[['share','ABC234']])
  assert.equal(feedback.textContent,'')
  response.share='copied'
  await click('roomsShare')
  assert.match(feedback.textContent,/Enlace copiado.*mensaje privado/)
  t.mock.timers.tick(4000)
  assert.equal(feedback.textContent,'')
  response.copy=true
  await click('roomsCopyLink')
  assert.equal(feedback.textContent,'Enlace copiado')
  assert.deepEqual(calls.at(-1),['copy','https://chess.example/#join=ABC234'])
  await click('roomCopy')
  assert.equal(feedback.textContent,'Código copiado')
  assert.deepEqual(calls.at(-1),['copy','ABC234'])
  response.copy=false
  await click('roomsCopyLink')
  assert.ok(field.selected)
  assert.match(feedback.textContent,/Copia el enlace seleccionado/)
  response.show=false
  await click('roomsQR')
  assert.match(feedback.textContent,/No se pudo mostrar el QR/)
  const {promise,resolve}=Promise.withResolvers()
  response.share=promise
  const pending=click('roomsShare')
  response.show=true
  await click('roomsQR')
  assert.deepEqual(calls.at(-1),['show','ABC234'])
  resolve('copied')
  await pending
  assert.equal(feedback.textContent,'')
  seat.state='active'
  ui.render()
  assert.deepEqual(calls.at(-1),['close'])
  const count=calls.length
  for(const key of ['roomsQR','roomsCopyLink','roomsShare'])await click(key)
  assert.equal(calls.length,count)
  assert.deepEqual(sent,[])
})

test('El listado muestra los turnos, permite cancelar únicamente la espera y escapa los códigos',()=>{
  const list=[game(),game({code:'DEF567',moves:['e2e4']}),game({code:'GHJ789',state:'waiting'}),
    game({code:'JKL234',state:'finished'}),game({code:'"><img src=X>'})]
  const html=roomRows({...rooms(),list},helpers)
  assert.match(roomButton({...rooms(),list:list.slice(0,2)},helpers.icon),/2<span class="sr"> partidas activas<\/span>/)
  assert.match(html,/ABC234.*Tu turno/)
  assert.match(html,/DEF567.*Turno del rival/)
  assert.match(html,/roomsCancel" data-code="GHJ789"/)
  assert.equal((html.match(/data-action="roomsCancel"/g)||[]).length,1)
  assert.doesNotMatch(html,/JKL234|<img/)
  assert.match(html,/&quot;>&lt;img/)
})

test('Al actualizar las partidas se conserva la entrada, la selección y el foco. Se normaliza al enviar',t=>{
  const field=Object.assign(new EventTarget(),{value:'',setCustomValidity(v){this.error=v},
    reportValidity(){this.reported=true},setSelectionRange(start){this.selectionStart=start}})
  const list={contains(){return false},setAttribute(){}}
  const error={textContent:'',scrollIntoView(){}}
  install(t,'document',{activeElement:field})
  const modal={dataset:{},querySelector:s=>({'#room-code':field,'.room-list':list,'.room-alert':error})[s],
    querySelectorAll:()=>[],close(){this.open=false}}
  const state={rooms:{...rooms(),open:true}}
  let shows=0
  const actions=[]
  const ui=roomControls({...helpers,modal,read:()=>state,send:(...args)=>actions.push(args),
    showDialog(key,title,html) {
      shows++
      assert.match(html,/name="seat" value="random" checked/)
      assert.match(html,/Crear enlace de invitación[\s\S]*Ya tengo un código/)
      assert.match(html,/Solo en este equipo/)
      modal.open=true
      modal.dataset.dialog=key
    }})
  ui.render()
  field.value=' a b- c'
  field.selectionStart=4
  field.dispatchEvent(new Event('input'))
  assert.equal(field.value,'ABC')
  assert.equal(field.selectionStart,2)
  state.rooms.list=[game({state:'waiting',code:'DEF567'})]
  ui.render()
  assert.match(list.innerHTML,/DEF567/)
  assert.equal(shows,1)
  assert.equal(field.value,'ABC')
  assert.equal(field.selectionStart,2)
  assert.equal(document.activeElement,field)
  state.rooms.error='Se ha alcanzado el límite diario de partidas nuevas.'
  ui.render()
  field.dispatchEvent(new Event('input'))
  assert.equal(error.textContent,state.rooms.error)
  state.rooms.error=null
  ui.render()
  const form={id:'room-join',elements:{namedItem:()=>field}}
  field.value='abc-123'
  ui.submit(form)
  assert.ok(field.reported)
  assert.deepEqual(actions,[])
  field.value=' ab c – 234 '
  state.rooms.busy=true
  ui.submit(form)
  assert.deepEqual(actions,[])
  state.rooms.busy=false
  ui.submit(form)
  assert.deepEqual(actions,[['roomsJoin','ABC234']])
  assert.equal(normalizeCode('Ab-C 2 3 4'),'ABC234')
  state.rooms.error='No encontramos esa partida.'
  ui.render()
  assert.equal(error.hidden,false)
  field.value='ABC235'
  field.dispatchEvent(new Event('input'))
  assert.equal(error.textContent,'')
  ui.render()
  assert.equal(error.hidden,true)
  // An answer to the submitted code can arrive after editing the field.
  ui.submit(form)
  state.rooms.error=null
  state.rooms.busy=true
  ui.render()
  field.value='ABC236'
  field.dispatchEvent(new Event('input'))
  state.rooms.busy=false
  state.rooms.error='Esa invitación ha caducado.'
  ui.render()
  assert.equal(error.textContent,'')
  state.rooms.offline=true
  state.rooms.error='Sin conexión.'
  ui.render()
  field.dispatchEvent(new Event('input'))
  assert.equal(error.textContent,'Sin conexión.')
  state.rooms.open=false
  ui.render()
  assert.equal(modal.open,false)
})

test('Última jugada con SAN, fecha, turno y avisos sin tapar resultados pendientes ni la lectura local',()=>{
  const moves=['e2e4','e7e5','g1f3','b8c6']
  const main=game({moves,updatedAt:Date.UTC(2026,1,1)})
  const pending=game({code:'GHJ789',state:'finished',result:'1-0'})
  const archive={...pending,code:'DEF567',updatedAt:555}
  const s={rooms:{...rooms(main),pending:[pending],archive:[pending,archive],skipped:2},
    play:{history:['e4','e5','Cf3','Cc6'],status:'Tu turno'}}
  const html=roomRows(s.rooms,helpers)
  assert.match(html,/2 partidas con datos ilegibles en el servidor local/)
  assert.match(html,/room-turn room-mine">Tu turno/)
  assert.match(html,/2\.\.\. Cc6[\s\S]*2026/)
  assert.match(html,/Resultados pendientes[\s\S]*roomsResume" data-code="GHJ789"/)
  assert.match(html,/Historial en este navegador[\s\S]*roomsArchive" data-code="DEF567\.555"/)
  assert.doesNotMatch(html,/roomsArchive" data-code="GHJ789/)
  assert.equal(roomBrief(s),'Tu turno · 2... Cc6')
  assert.match(roomPanel(s,'score',null,helpers),/sin abandonar[\s\S]*90 días/)
  s.play.browsing=true
  assert.equal(roomBrief(s),'Tu turno')
  const promotion=['a2a4','h7h5','a4a5','h5h4','a5a6','h4h3','a6b7','h3g2','b7a8q']
  assert.match(roomRows(rooms(game({moves:promotion})),helpers),/5\. bxa8=D/)
})

function harness(t,state) {
  const own={},join={}
  const field=new EventTarget(), lobby=new EventTarget(), list={contains:()=>false,setAttribute(){}}
  const alert={textContent:'',scrollIntoView(){}},keep={focus(){}},note={textContent:'',scrollIntoView(){}}
  const filename={},fileStatus={},file=Object.assign(new EventTarget(),{files:[],click(){this.opened=true}})
  const confirmation={hidden:true,querySelector:s=>s==='bdi'?filename:keep,scrollIntoView(){}}
  const input={value:'',focus(){},select(){}},status={}
  const form={id:'room-label',querySelector:s=>({input,b:{},'[role=alert]':status})[s]}
  const selectors={'#room-code':field,'.room-lobby':lobby,'.room-list':list,'.room-alert':alert,'.room-message':note,
    '#room-recovery':file,'.room-replace':confirmation,'.room-file-status':fileStatus,
    '#room-own':own,'#room-join button':join,
    '[data-action="roomsKeep"]':keep,'#room-label':form}
  const modal={dataset:{},open:false,close(){this.open=false},querySelector:s=>selectors[s],querySelectorAll:()=>[]}
  const sent=[],shown=[]
  install(t,'document',{activeElement:null})
  const ui=roomControls({...helpers,modal,read:()=>state,send:(...args)=>sent.push(args),
    showDialog(key,title,html){shown.push(html);modal.open=true;modal.dataset.dialog=key}})
  const click=(action,code='ABC234')=>ui.click({dataset:{action,code}})
  return {ui,click,sent,shown,modal,list,input,form,field,status,file,filename,confirmation,note,fileStatus,own,join}
}

test('Invitación propia y código pegado identifican la plaza solo desde el listado autorizado',t=>{
  const seat=game({state:'waiting',color:'b',updatedAt:Date.now()})
  const state={rooms:{...rooms(),open:true,invite:seat.code,ownInvite:seat,list:[seat],archive:[game({code:'DEF567'})]}}
  const {ui,field,sent,own,join}=harness(t,state)
  field.setCustomValidity=()=>{}
  const form={id:'room-join',elements:{namedItem:()=>field}}
  ui.render()
  assert.match(own.textContent,/invitación es tuya[\s\S]*negras[\s\S]*Caduca el/)
  assert.equal(join.textContent,'Abrir sala')
  assert.deepEqual(sent,[])
  ui.submit(form)
  assert.deepEqual(sent,[['roomsResume','ABC234']])
  state.rooms.ownInvite=null
  seat.state='active'
  field.value='abc-234'
  field.setSelectionRange=()=>{}
  field.dispatchEvent(new Event('input'))
  assert.match(own.textContent,/negras\. Turno del rival/)
  assert.equal(join.textContent,'Reanudar')
  field.value='DEF567'
  field.dispatchEvent(new Event('input'))
  assert.equal(own.textContent,'')
  assert.equal(join.textContent,'Unirme')
  state.rooms.offline=true
  field.value='ABC234'
  ui.render()
  assert.equal(own.textContent,'')
})

test('El estudio requiere partida terminada con resultado y permite volver desde el historial',t=>{
  const r=game({moves:['e2e4','e7e5']})
  const state={rooms:rooms(r),play:{history:['e4','e5'],over:false}}
  const {click,sent}=harness(t,state)
  const render=()=>roomPanel(state,'',()=>'',helpers)
  for(const [phase,result] of [['active','*'],['finished','*'],['waiting','*']]) {
    r.state=phase
    r.result=result
    state.play.over=phase==='finished'
    assert.doesNotMatch(render(),/roomsStudy|roomsTogether/)
    click('roomsStudy')
    click('roomsTogether')
  }
  r.state='finished'
  r.result='1-0'
  state.play.over=true
  assert.match(render(),/Analizar mi partida[\s\S]*Revisar juntos[\s\S]*Revancha/)
  state.rooms.archived=true
  assert.match(render(),/desde vuestro historial/)
  click('roomsTogether')
  state.rooms.offline=true
  click('roomsTogether')
  click('roomsStudy')
  assert.deepEqual(sent,[['roomsTogether'],['roomsStudy']])
})

test('Cancelar desde la sala exige confirmación vigente. Cerrar, desconectar o recibir al rival la invalida',t=>{
  const state={rooms:rooms(game({state:'waiting'}))}
  const {ui,click,sent,shown,modal}=harness(t,state)
  click('roomsCancelConfirm')
  click('roomsCancel')
  assert.match(shown[0],/El enlace y el código[\s\S]*ABC234[\s\S]*dejarán de funcionar[\s\S]*Seguir esperando/)
  assert.equal(modal.dataset.dialog,'room-cancel')
  modal.close()
  click('roomsCancelConfirm')
  click('roomsCancel')
  state.rooms.offline=true
  ui.render()
  assert.equal(modal.open,false)
  state.rooms.offline=false
  click('roomsCancel')
  state.rooms.current.state='active'
  ui.render()
  click('roomsCancelConfirm')
  assert.equal(modal.open,false)
  assert.deepEqual(sent,[])
  state.rooms.current.state='waiting'
  click('roomsCancel')
  click('roomsCancelConfirm','ABC235')
  assert.deepEqual(sent,[])
  click('roomsCancelConfirm')
  click('roomsCancelConfirm')
  assert.deepEqual(sent,[['roomsCancel','ABC234']])
})

test('Cancelar desde el listado mantiene el mismo diálogo y su borrador, sin autorizar otra revisión',t=>{
  const state={rooms:{...rooms(),open:true,list:[game({state:'waiting'})]}}
  const {ui,click,sent,shown,modal,list,field}=harness(t,state)
  ui.render()
  field.value='DEF567'
  click('roomsCancel')
  assert.match(list.innerHTML,/¿Cancelar la invitación\?[\s\S]*ABC234/)
  click('roomsKeep')
  assert.doesNotMatch(list.innerHTML,/roomsCancelConfirm/)
  click('roomsCancel')
  state.rooms.list[0].revision++
  ui.render()
  click('roomsCancelConfirm')
  assert.deepEqual(sent,[])
  click('roomsCancel')
  click('roomsCancelConfirm')
  state.rooms.list=[]
  ui.render()
  assert.deepEqual(sent,[['roomsCancel','ABC234']])
  assert.equal(field.value,'DEF567')
  assert.equal(modal.open,true)
  assert.equal(modal.dataset.dialog,'rooms')
  assert.equal(shown.length,1)
  assert.doesNotMatch(list.innerHTML,/ABC234/)
})

test('Nombres en el navegador por partida y color con caducidad, sin filtrarlos al reutilizar códigos o cambiar de identidad',t=>{
  const saved=new Map(),storageEvents=new EventTarget()
  install(t,'localStorage',{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)})
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1)})
  install(t,'addEventListener',storageEvents.addEventListener.bind(storageEvents))
  const current=game({createdAt:100})
  const state={rooms:{...rooms(),open:true,list:[current]}}
  const {ui,click,sent,list,input,form}=harness(t,state)
  ui.render()
  click('roomsName')
  input.value='<img src=x> Club'
  current.updatedAt++
  ui.render()
  ui.submit(form)
  assert.match(list.innerHTML,/&lt;img src=x> Club/)
  assert.doesNotMatch(list.innerHTML,/<img/)
  assert.equal(saved.size,1)
  assert.match(roomRows(rooms(current),helpers),/ Club/)
  for(const item of [game(),game({createdAt:101}),game({createdAt:100,color:'b'})])
    assert.doesNotMatch(roomRows(rooms(item),helpers),/ Club/)
  click('roomsName')
  input.value=''
  ui.submit(form)
  assert.equal(saved.size,0)
  click('roomsName')
  input.value='Peones'
  ui.submit(form)
  t.mock.timers.tick(89*86400000)
  assert.match(roomRows(rooms(current),helpers),/Peones/)
  t.mock.timers.tick(86400000)
  assert.doesNotMatch(roomRows(rooms(current),helpers),/Peones/)
  assert.equal(saved.size,0)
  click('roomsName')
  input.value='Reyes'
  ui.submit(form)
  assert.equal(saved.size,1)
  storageEvents.dispatchEvent(Object.assign(new Event('storage'),{key:'chess-academy.room-player.v1'}))
  assert.equal(saved.size,0)
  assert.deepEqual(sent,[])
})

test('Un enlace precarga una sola vez. Una actualización no borra lo escrito ni ocupa plaza',t=>{
  const state={rooms:{...rooms(),open:true,invite:'ABC234'}}
  const {ui,field,sent,shown,join,own}=harness(t,state)
  let focused=false
  join.focus=()=>{focused=true}
  field.focus=()=>assert.fail('El enlace no debe abrir el teclado en móvil')
  ui.render()
  assert.ok(focused)
  assert.match(own.textContent,/Al pulsar «Unirme»/)
  assert.doesNotMatch(own.textContent,/blancas|negras/)
  assert.equal(field.value,'ABC234')
  assert.ok(shown[0].indexOf('room-join')<shown[0].indexOf('room-create'))
  field.value='DEF567'
  ui.render()
  assert.equal(field.value,'DEF567')
  assert.deepEqual(sent,[])
})

const backupText=server=>JSON.stringify({format:'chess-academy-seat-v1',key:'f'.repeat(64),server})
async function until(check) {
  const deadline=Date.now()+1500
  while(!check()&&Date.now()<deadline)await new Promise(r=>setImmediate(r))
  assert.ok(check())
}
test('La copia de acceso requiere escoger el archivo y confirmar. Cancelar y cerrar invalidan el permiso',async t=>{
  install(t,'location',new URL('http://127.0.0.1:4504/'))
  const state={rooms:{...rooms(),open:true}}
  const {ui,click,sent,shown,file,confirmation,filename,note}=harness(t,state)
  ui.render()
  assert.match(shown[0],/clave privada sin cifrar[\s\S]*jugar en tu nombre/)
  click('roomsBackup')
  assert.deepEqual(sent,[['roomsBackup']])
  state.rooms.notice='Guarda la copia en privado.'
  ui.render()
  assert.equal(note.textContent,state.rooms.notice)
  const backup=new File([backupText('http://localhost:4504')],'<img src=x>.json',{type:'application/json'})
  async function choose() {
    click('roomsPickFile')
    assert.ok(file.opened)
    file.files=[backup]
    file.dispatchEvent(new Event('change'))
    assert.equal(confirmation.hidden,true)
    await until(()=>!confirmation.hidden)
    assert.equal(filename.textContent,backup.name)
    assert.equal(confirmation.hidden,false)
  }
  await choose()
  click('roomsKeepAccess')
  click('roomsRecover')
  assert.equal(confirmation.hidden,true)
  await choose()
  state.rooms.open=false
  ui.render()
  click('roomsRecover')
  assert.equal(sent.length,1)
  state.rooms.open=true
  ui.render()
  await choose()
  click('roomsRecover')
  click('roomsRecover')
  assert.deepEqual(sent,[['roomsBackup'],['roomsRecover',backup]])
})

test('La restauración rechaza archivos ajenos, inválidos o grandes antes de pedir confirmación y descarta lecturas tardías',async t=>{
  install(t,'location',new URL('https://chess.example/'))
  const state={rooms:{...rooms(),open:true}}
  const {ui,click,sent,file,confirmation,fileStatus}=harness(t,state)
  ui.render()
  const select=f=>{
    file.files=[f]
    file.dispatchEvent(new Event('change'))
    assert.ok(confirmation.hidden)
  }
  for(const payload of ['{','{}',backupText('https://chess.example:4000')]) {
    select(new File([payload],'backup.json'))
    await until(()=>/no válida|otro servidor/.test(fileStatus.textContent))
    assert.match(fileStatus.textContent,payload.length>2?/otro servidor/:/no válida/)
    assert.doesNotMatch(fileStatus.textContent,/f{64}|4000/)
    click('roomsRecover')
  }
  let reads=0
  const stale=Promise.withResolvers()
  select({name:'old.json',size:200,text(){reads++;return stale.promise}})
  await until(()=>reads===1)
  select({name:'big.json',size:1025,text(){reads++}})
  stale.resolve(backupText('https://chess.example'))
  await new Promise(r=>setImmediate(r))
  assert.equal(reads,1)
  assert.match(fileStatus.textContent,/no válida/)
  assert.ok(confirmation.hidden)
  click('roomsRecover')
  assert.deepEqual(sent,[])
})

test('Una sala remota conserva los plazos, informa de actualización manual y prioriza fallos y pausas',t=>{
  const state={rooms:{...rooms(game()),open:true,presence:true},play:{status:'Tu turno',history:[]}}
  const {ui,shown}=harness(t,state)
  document.querySelector=selector=>selector==='meta[name="chess-rooms"]'?{content:'sites'}:null
  ui.render()
  assert.match(shown[0],/24 h[\s\S]*90 días tras la última jugada/)
  assert.doesNotMatch(shown[0],/Solo en este equipo/)
  const render=()=>roomPanel(state,'',()=>'',helpers)
  assert.match(render(),/data-action="roomsRefresh">Actualizar/)
  assert.doesNotMatch(render(),/room-presence|Modo manual/)
  state.rooms.manual=true
  assert.match(render(),/Modo manual[\s\S]*respuesta de tu rival/)
  state.rooms.current.state='waiting'
  assert.match(render(),/solo con tu rival[\s\S]*Modo manual[\s\S]*se ha unido/)
  state.rooms.paused=true
  assert.match(render(),/en pausa por inactividad[\s\S]*Reintentar/)
  state.rooms.error='Espera un minuto.'
  assert.match(render(),/Espera un minuto\.[\s\S]*Reintentar/)
  assert.doesNotMatch(render(),/Modo manual|inactividad|Actualizar/)
})

test('Tablas tras una jugada completa y solo en el turno del rival. Presencia sin falsos estados de conexión',t=>{
  const r=game({moves:['e2e4'],updatedAt:Date.now()})
  const state={rooms:{...rooms(r),presence:true},play:{status:'Turno del rival',history:['e4']}}
  const {click,sent}=harness(t,state)
  const draw=()=>roomPanel(state,'score',()=>'',helpers)
  assert.match(draw(),/Rival en la sala/)
  assert.doesNotMatch(draw(),/roomsOffer/)
  click('roomsOffer')
  r.moves.push('e7e5')
  click('roomsOffer')
  assert.deepEqual(sent,[])
  r.color='b'
  state.rooms.presence=false
  assert.match(draw(),/Rival ausente[\s\S]*roomsOffer/)
  click('roomsOffer')
  r.offer='b'
  assert.match(draw(),/Has ofrecido tablas/)
  click('roomsOffer')
  click('roomsAccept')
  r.offer=undefined
  r.offerDeclined=true
  assert.match(draw(),/ha rechazado/)
  click('roomsOffer')
  assert.deepEqual(sent,[['roomsOffer']])
  r.offerDeclined=false
  r.color='w'
  r.offer='b'
  state.rooms.presence=null
  assert.match(draw(),/Si mueves, rechazas[\s\S]*roomsAccept[\s\S]*roomsDecline/)
  assert.match(roomBrief(state),/ofrece tablas/)
  assert.doesNotMatch(draw(),/Rival ausente|Rival en la sala/)
  click('roomsAccept')
  click('roomsDecline')
  state.rooms.reconnecting=true
  state.rooms.offline=true
  assert.doesNotMatch(draw(),/roomsAccept|roomsDecline|Se ha perdido/)
  state.rooms.reconnecting=false
  state.rooms.paused=true
  state.rooms.error='Conexión en pausa'
  assert.match(draw(),/Conexión en pausa/)
  assert.doesNotMatch(draw(),/por inactividad/)
  click('roomsAccept')
  assert.deepEqual(sent,[['roomsOffer'],['roomsAccept'],['roomsDecline']])
})

test('Solo quien espera puede cerrar después de siete días y la confirmación caduca con la revisión',t=>{
  const now=Date.UTC(2026,1,1)
  t.mock.timers.enable({apis:['Date'],now})
  const r=game({color:'b',updatedAt:now})
  const state={rooms:rooms(r),play:{history:[],status:'Turno del rival'}}
  const {click,sent,shown,modal,ui}=harness(t,state)
  const draw=()=>roomPanel(state,'score',null,helpers)
  t.mock.timers.tick(7*86400000-1)
  assert.doesNotMatch(draw(),/roomsArchiveIdle/)
  click('roomsArchiveIdle')
  assert.equal(shown.length,0)
  t.mock.timers.tick(1)
  r.color='w'
  click('roomsArchiveIdle')
  assert.equal(shown.length,0)
  r.color='b'
  assert.match(draw(),/roomsArchiveIdle/)
  click('roomsArchiveIdle')
  assert.match(shown[0],/ABC234[\s\S]*sin resultado[\s\S]*Nadie ganará/)
  r.revision++
  ui.render()
  assert.equal(modal.open,false)
  click('roomsArchiveIdleConfirm')
  assert.deepEqual(sent,[])
  click('roomsArchiveIdle')
  click('roomsArchiveIdleConfirm')
  click('roomsArchiveIdleConfirm')
  assert.deepEqual(sent,[['roomsArchiveIdle']])
  r.state='finished'
  r.reason='inactive'
  state.play.over=true
  assert.match(draw(),/Cerrada por inactividad[\s\S]*Sin resultado/)
  assert.doesNotMatch(draw(),/roomsAnalyze|roomsRematch|roomsArchiveIdle|roomsOffer/)
})

test('Copias locales antiguas se leen y exportan como caducadas, sin reanudar, analizar ni adjudicar',()=>{
  const r=game({updatedAt:Date.now()-91*86400000})
  const state={rooms:{...rooms(r),offline:true,archive:[r],archived:true},play:{history:[]}}
  const html=roomRows(state.rooms,helpers)
  assert.match(html,/Caducada · Sin resultado[\s\S]*roomsArchive/)
  assert.doesNotMatch(html,/roomsResume|roomsClose/)
  const panel=roomPanel(state,'score',null,helpers)
  assert.match(panel,/Partida caducada[\s\S]*Solo lectura · Sin resultado[\s\S]*PGN/)
  assert.doesNotMatch(panel,/roomsOffer|roomsAnalyze|roomsRematch|roomResign|roomsArchiveIdle/)
})

test('Revisión con motor solo al terminar con resultado y jugadas propias. Permite cancelar y abrir el reto',t=>{
  const r=game({state:'finished',reason:'resign',result:'1-0',moves:['e2e4'],color:'b'})
  const state={mode:'play',rooms:rooms(r),play:{history:['e4'],over:true},trainer:{busy:false},challenges:[{solved:false}]}
  const {click,sent}=harness(t,state)
  const draw=()=>roomPanel(state,'score',null,helpers)
  click('roomsAnalyze')
  assert.doesNotMatch(draw(),/roomsAnalyze/)
  r.moves.push('e7e5')
  assert.match(draw(),/roomsAnalyze/)
  click('roomsAnalyze')
  state.play.reviewing=true
  state.play.progress={done:1,total:2}
  click('roomsAnalyze')
  assert.match(draw(),/Revisando tu partida · 1 de 2[\s\S]*data-action="cancel"/)
  assert.doesNotMatch(draw(),/roomsAnalyze|roomsRematch/)
  assert.deepEqual(sent,[['roomsAnalyze']])
  state.play.reviewing=false
  state.play.recentChallenge=0
  state.play.coverage={done:2,total:2}
  state.rooms.archived=true
  assert.match(draw(),/data-challenge="0"[\s\S]*Practicar este reto[\s\S]*roomsAnalyze/)
  state.play.over=false
  r.state='active'
  r.result='*'
  assert.doesNotMatch(draw(),/roomsAnalyze|data-challenge/)
})

test('La revancha prepara el color opuesto y espera una invitación explícita. El archivo sigue en solo lectura',t=>{
  const state={rooms:rooms(game({state:'finished',result:'1-0'})),play:{over:true,status:'Fin',history:[]}}
  const {ui,click,sent,shown}=harness(t,state)
  const panel=()=>roomPanel(state,'score',null,helpers)
  assert.match(panel(),/roomsRematch/)
  click('roomsRematch')
  state.rooms.open=true
  ui.render()
  assert.match(shown[0],/Crea otro enlace[\s\S]*value="b" checked/)
  assert.deepEqual(sent,[['roomsOpen']])
  install(t,'FormData',class {get(){return 'b'}})
  ui.submit({id:'room-create'})
  assert.deepEqual(sent.at(-1),['roomsCreate','b'])
  state.rooms.open=false
  state.rooms.archived=true
  assert.match(panel(),/Solo lectura/)
  assert.doesNotMatch(panel(),/roomsRematch|roomResign|roomsCancel/)
})

test('Un abandono rechazado sigue visible tras refrescar aunque se borre el error de red',()=>{
  const s={rooms:rooms(game()),play:{history:['e4','e5'],status:'Tu turno'}}
  const draw=()=>roomPanel(s,'score',()=>'',helpers)
  s.rooms.resignWarning='No has abandonado. <prueba>'
  s.rooms.error='Conexión perdida.'
  assert.match(draw(),/Conexión perdida[\s\S]*room-resign-warning[\s\S]*No has abandonado\. &lt;prueba>[\s\S]*roomResign/)
  s.rooms.error=null
  assert.match(draw(),/No has abandonado/)
  assert.equal(roomBrief(s),s.rooms.resignWarning)
  s.rooms.current.state='finished'
  s.rooms.current.result='0-1'
  s.play.over=true
  assert.doesNotMatch(draw(),/No has abandonado/)
  assert.notEqual(roomBrief(s),s.rooms.resignWarning)
})

test('Abandonar exige confirmación y un cambio de posición la invalida',()=>{
  const modal={dataset:{},close(){this.open=false}}
  const state={rooms:rooms(game()),play:{resignResult:'1/2-1/2'}}
  const sent=[]
  const view=roomControls({...helpers,modal,read:()=>state,send:a=>sent.push(a),
    showDialog(key,title,html){modal.open=true;modal.dataset.dialog=key;assert.match(html,/ABC234/)
      assert.match(html,state.play.resignResult==='1/2-1/2'?/Se declararán tablas/:/Tu rival ganará/)}})
  const request=()=>view.click({dataset:{ui:'roomResign'}})
  const yes=()=>view.click({dataset:{action:'roomsResign'}})
  yes()
  request()
  assert.ok(modal.open)
  assert.deepEqual(sent,[])
  state.rooms.current.revision++
  state.play.resignResult='0-1'
  view.render()
  assert.equal(modal.open,false)
  yes()
  assert.deepEqual(sent,[])
  request()
  yes()
  yes()
  assert.deepEqual(sent,['roomsResign'])
})

test('En inglés se puede reclamar tablas, volver a la partida y reintentar tras una desconexión',async t=>{
  const entry=new URL('../dist/rooms-view.js?en',import.meta.url).href
  const hook=registerHooks({resolve(specifier,ctx,next) {
    const r=next(specifier,ctx)
    return ctx.parentURL===entry&&specifier==='./language.js'?{...r,url:r.url+'?en'}:r
  }})
  t.after(()=>hook.deregister())
  install(t,'location',new URL('https://localhost/?lang=en'))
  const {roomPanel:render,roomButton:access,roomRows:rows}=await import(entry)
  const invitation=render({rooms:rooms(game({state:'waiting'})),play:{history:[]}},'',null,helpers)
  assert.match(invitation,/You will play White[\s\S]*Your friend will play Black[\s\S]*Share link[\s\S]*Copy link[\s\S]*QR code[\s\S]*Copy code/)
  const s={rooms:rooms(game()),play:{status:'Your turn',claimable:true,history:['e4']}}
  assert.match(access(s.rooms,helpers.icon),/1<span class="sr"> active game<\/span>/)
  const draw=()=>render(s,'score',(n,label)=>label,helpers)
  assert.match(draw(),/Friendly game[\s\S]*Claim draw[\s\S]*Resign/)
  assert.match(draw(),/without resigning[\s\S]*90 days/)
  s.rooms.presence=true
  s.rooms.current.offer='b'
  assert.match(draw(),/Opponent in the room[\s\S]*Moving declines the offer[\s\S]*Accept draw[\s\S]*Decline/)
  s.rooms.current.offer=undefined
  assert.match(rows({...rooms(game({moves:['g1f3']})),skipped:1},helpers),
    /One game with unreadable data on the local server was skipped[\s\S]*1\. Nf3/)
  assert.match(rows({...rooms(game({state:'waiting'}))},{...helpers,cancelling:'ABC234'}),
    /Cancel the invitation\?[\s\S]*Keep waiting[\s\S]*Yes, cancel/)
  s.rooms.manual=true
  assert.match(draw(),/Manual mode[\s\S]*Refresh/)
  assert.doesNotMatch(draw(),/Opponent in the room/)
  s.rooms.manual=false
  s.play.browsing=true
  assert.match(draw(),/History[\s\S]*Back to the game/)
  assert.doesNotMatch(draw(),/Claim draw|Resign/)
  s.rooms.offline=true
  assert.match(draw(),/Connection lost\.[\s\S]*Retry/)
  s.rooms.archived=true
  s.play.browsing=false
  assert.match(draw(),/Expired game[\s\S]*Read only · No result/)
  assert.doesNotMatch(draw(),/Analyse game|Offer draw|Resign/)
})

// Render the actual board, game panel and toolbar through the controller.
// Only the native DOM and room transport are simulated.
class Element extends EventTarget {
  children=[]
  dataset={}
  classList={add(){},remove(){},contains(){return false},toggle(){}}
  setAttribute(name,value){this[name]=value}
  removeAttribute(name){delete this[name]}
  contains(){return false}
  querySelector(){return null}
  querySelectorAll(){return []}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  insertAdjacentHTML(){}
  focus(){}
  showModal(){this.open=true}
  close(){this.open=false}
}

test('Contra un amigo siguen el historial y el PGN. No aparecen análisis, entrenador ni deshacer hasta volver a la máquina',async t=>{
  const elements=new Map()
  function get(id) {
    if(!elements.has(id))elements.set(id,new Element())
    return elements.get(id)
  }
  const doc=Object.assign(new Element(),{body:get('body'),activeElement:null,
    createElement:()=>new Element(),getElementById:get,querySelector:s=>s==='dialog[open]'?null:get(s)})
  install(t,'document',doc)
  install(t,'location',new URL('http://127.0.0.1:8081/'))
  install(t,'window',new EventTarget())
  install(t,'matchMedia',()=>({matches:true,addEventListener(){}}))
  install(t,'cancelAnimationFrame',()=>{})
  const {render}=await import('../dist/view.js?rooms')
  const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
  const options={lessons,puzzles,initialMode:'play',render}
  const single=academy(options)
  assert.doesNotMatch(get('meta').innerHTML,/roomsOpen/)
  single.dispose()
  const match=game({moves:['e2e4','d7d5','e4d5'],color:'b'})
  const app=academy({...options,createRooms:cb=>roomSession(async path=>!path?{rooms:[match]}:match,cb)})
  t.after(()=>app.dispose())
  assert.match(get('meta').innerHTML,/Con un amigo[\s\S]*Nueva partida/)
  await app.dispatch('roomsOpen')
  assert.match(get('modal').innerHTML,/Jugar con un amigo/)
  get('modal').dispatchEvent(new Event('cancel',{cancelable:true}))
  assert.equal(get('modal').open,false)
  await app.dispatch('roomsOpen')
  await app.dispatch('roomsResume',match.code)
  assert.equal(get('modal').open,false)
  assert.match(get('meta').innerHTML,/Mis partidas[\s\S]*Contra la máquina/)
  assert.match(get('meta').innerHTML,/1<span class="sr"> partida activa<\/span>/)
  assert.match(get('panel').innerHTML,/Juegas con negras[\s\S]*ABC234[\s\S]*Material[\s\S]*exd5[\s\S]*PGN/)
  assert.doesNotMatch(get('panel').innerHTML,/analyze|reviewGame|data-ui="lab"|Stockfish/)
  assert.doesNotMatch(get('tools').innerHTML,/undo/)
  assert.ok(get('.coach').disabled)
  app.dispatch('jump',1)
  assert.match(get('panel').innerHTML,/Volver a la partida/)
  assert.doesNotMatch(get('panel').innerHTML,/roomResign/)
  await app.dispatch('roomsLeave')
  assert.ok(!get('.coach').disabled)
  assert.match(get('tools').innerHTML,/undo/)
  assert.match(get('panel').innerHTML,/analyze/)
})
