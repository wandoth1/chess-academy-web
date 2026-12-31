import {animateBoard,tileAt} from './visuals.js'
import {pieceArt} from './piece-art.js'
import {boardPng,download} from './download.js'
import {rivals,rivalOrder} from './sessions.js'
import {laboratory} from './lab.js'
import {enableAudio,moveSound} from './sound.js'
import {dialogPointerGuard,dragPieces} from './drag.js'
import {offlineButton} from './offline.js'
import {trainerPanel,libraryWarning} from './trainer-panel.js'
import {roomButton,roomPanel,roomBrief,roomClocks,roomControls} from './rooms-view.js'
import {mountReview} from './review-view.js'
import {courseView} from './course-view.js'
import {advancedAnalysis,advancedComparison,analysisKey,comparisonKey,lessonPractice,
  nextPuzzleText,capturedRows,puzzleSource,puzzleTask,puzzleNote,relatedStudy,reviewOutcome,seriesText,themeProgress,
  trackControl,trainingToday,workshopTitle} from './study-view.js'
import {tr,themeLabel,language} from './language.js'

// The controller owns all game state. The view handles focus, dialogs and the trainer panel.
const byId = id => document.getElementById(id)
const board = byId('board')
const modal = byId('modal')
const modes = {play:tr('Jugar','Play'), learn:tr('Aprender','Learn'), puzzles:tr('Ejercicios','Puzzles'), progress:tr('Progreso','Progress')}
const names = {P:tr('Peón','Pawn'), R:tr('Torre','Rook'), N:tr('Caballo','Knight'), B:tr('Alfil','Bishop'), Q:tr('Dama','Queen'), K:tr('Rey','King')}
let state, send, cursor='e2', lastMode, cancelDrag
let preparing=''
function enginePending(s) {
  return s.study?.busy||s.trainer.busy||s.analyzing||s.comparing||s.puzzle.assessing||s.puzzle.checking||
    s.play.reviewing||s.play.analyzing||(s.play.thinking&&s.play.level>2)
}
const icons = {
  music:'M9 17.5V6l12-3v12M9 9l12-3M9 17.5a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0ZM21 15a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0Z',
  settings:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  flat:'M4 4h16v16H4zM4 12h16M12 4v16',
  cube:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
  castle:'M3 21h18M4 21V10L2 8V3h3v3h3V3h3v5l-2 2v3h6v-3l-2-2V3h3v3h3V3h3v5l-2 2v11M10 21v-3a2 2 0 0 1 4 0v3',
  friends:'M2 20v-1a6 6 0 0 1 12 0v1M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-3a3.5 3.5 0 1 1 0 7m1 3a5 5 0 0 1 5 5v1',
  link:'M9 15l6-6m-5-2 3-3a5 5 0 0 1 7 7l-3 3m-3 3-3 3a5 5 0 1 1-7-7l3-3',
  share:'M8.5 10.5l7-4M8.5 13.5l7 4M9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM21 15v2M21 21h-2M15 21h.1M6 6h.1M18 6h.1M6 18h.1',
  copy:'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM3 15V5a2 2 0 0 1 2-2h10',
  flag:'M5 22V4c5-5 9 4 15-1v10c-6 5-10-4-15 1',
  camera:'M8 5l1-2h6l1 2h3q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  fullscreen:'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6M3 3l6 6m6 0 6-6M3 21l6-6m6 0 6 6',
  expand:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5M7 10.5h7m-3.5-3.5v7',
  shrink:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5M7 10.5h7',
  collapse:'M9 4v5H4m11-5v5h5m0 6h-5v5M4 15h5v5',
  learn:'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1ZM12 6v14',
  puzzles:'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM9 3v18m6-18v18M3 9h18M3 15h18',
  play:'M9 10a4 4 0 1 1 6 0q0 5 3 6H6q3-1 3-6ZM5 20h14M8 11h8',
  progress:'M3 20h18M5 16v-4h3v4m3 0V8h3v8m3 0V4h3v12',
  star:'M10 5q1 7 8 8-7 1-8 8-1-7-8-8 7-1 8-8ZM19 2v6m-3-3h6',
  list:'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
  flip:'M3 12h18M5 9l2-6h10l2 6zM5 15l2 6h10l2-6z',
  reset:'M3 4v5h5M3 9a9 9 0 1 1 1 9',
  undo:'M9 5 3 11l6 6M3 11h12q6 0 6 7',
  check:'m5 12 4 4L19 6',
  close:'m6 6 12 12M6 18 18 6',
  target:'M21 12a9 9 0 1 1-9-9m4 9a4 4 0 1 1-4-4m0 4 5-5V5l3-3v2h2l-3 3h-2',
  bulb:'M9 18c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4',
  skip:'M5 5v14l11-7zM19 5v14',
  new:'M12 5v14M5 12h14',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  save:'M6 3h11l4 4v14H3V3zM8 3v6h7V3M7 21v-8h10v8',
  file:'M6 3h8l5 5v13H6zM14 3v5h5m-10 5h7m-7 4h5',
  folder:'M3 6V4h6l2 3h9v3M3 6v14h16l3-9H6l-3 9',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-9-5v5l3 2',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-9-1v5m0-9v.3',
  guide:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 1 1 4.4 2.7Q12 12.5 12 14m0 3v.15',
  level:'M5 18v-3m6 3v-8m6 8V5',
  chevron:'M6 9l6 6 6-6',
}
const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num = new Intl.NumberFormat(tr('es-ES','en-GB'),{useGrouping:'always'}).format
const counted=(n,one,many)=>num(n)+' '+(n===1?one:many)
const side = color => color === 'w' ? tr('blancas','White') : tr('negras','Black')
const toMove = color => tr('Juegan '+side(color),side(color)+' to move')
const turn = color => `<span class="turn"><i class="disk ${color}"></i>${toMove(color)}</span>`
const section = (iconName, label) => `<span class="section">${icon(iconName)}${esc(label)}</span>`
const linkButton = (action, text, glyph, cls='secondary', disabled=false, describedBy='') =>
  `<button class="${cls}" data-action="${action}" ${disabled?'disabled':''}${describedBy?' aria-describedby="'+describedBy+'"':''}>${glyph?icon(glyph):''}${esc(text)}</button>`
const uiButton = (ui,text,glyph,cls='secondary') =>
  `<button class="${cls}" data-ui="${ui}" aria-haspopup="dialog">${icon(glyph)}${esc(text)}</button>`
const tool = (action,glyph,text,disabled=false) =>
  `<button class="tool" data-action="${action}" aria-label="${text}" title="${text}" ${disabled?'disabled':''}>${icon(glyph)}</button>`
const liveNotice = n => n?.text ? `<p class="notice ${n.type}${n.attempt?' lesson-feedback':''}">${icon(n.type==='success'?'check':'info')}<span>${esc(n.text)}</span></p>` : ''
const roomUI=roomControls({modal,showDialog,read:()=>state,send:(...args)=>send(...args),esc,icon})
let studyView
const select = (name,label,options) => `<label class="select"><span class="sr">${label}</span><select name="${name}" aria-label="${label}">${options}</select>${icon('chevron')}</label>`
function update(id,html) {
  const box=byId(id)
  const keys=id==='panel'?{
    '.analysis-detail:not(.comparison-detail)':analysisKey(state),
    '.comparison-detail':comparisonKey(state)
  }:{}
  const unchanged=selector=>keys[selector]===box._detailKeys?.[selector]
  if (box._rendered===html && Object.keys(keys).every(unchanged)) return
  const active = document.activeElement
  // A solved puzzle may have a comparison and a position analysis together.
  // Each disclosure keeps its own open state and keyboard focus.
  const keep=[]
  for(const selector of Object.keys(keys)) {
    if(!keys[selector]||!unchanged(selector)) continue
    const detail=box.querySelector(selector)
    if(detail) keep.push({selector,open:detail.open,focused:detail.querySelector('summary')===active})
  }
  const previous = box.contains(active) && active.closest('[data-action],[data-ui],[data-ply],[data-challenge],[data-track],select')
  const history=box.querySelector('.moves')
  const scrollTop=history?.scrollTop
  const atBottom=!history || history.scrollHeight-history.clientHeight-scrollTop<8
  box.innerHTML=html
  box._rendered=html
  box._detailKeys=keys
  for(const {selector,open,focused} of keep) {
    const replacement=box.querySelector(selector)
    if(replacement) {
      replacement.open=open
      if(focused) replacement.querySelector('summary').focus({preventScroll:true})
    }
  }
  if (previous) {
    const key = ['data-ply','data-action','data-ui','data-challenge','data-track','name'].find(attr=>previous.hasAttribute(attr))
    let target=box.querySelector(`[${key}="${CSS.escape(previous.getAttribute(key))}"]`)
    if(!target&&previous.dataset.action==='reviewGame'&&state.play.reviewing)
      target=box.querySelector('[data-action="cancel"]')
    if(!target&&previous.dataset.action==='cancel'&&state.notice?.kind==='review')
      target=box.querySelector('.review-result [data-challenge]')||box.querySelector('.review-result')
    target?.focus({preventScroll:true})
  }
  const next=box.querySelector('.moves')
  if(next) next.scrollTop=atBottom ? next.scrollHeight : scrollTop
  const current=next?.querySelector('[aria-current]')
  if(current && state.play.browsing) {
    const y=current.getBoundingClientRect().top-next.getBoundingClientRect().top
    if(y<0 || y+current.offsetHeight>next.clientHeight) next.scrollTop+=y-next.clientHeight/2
  }
}

const squares=[]
const pref='chess-academy-web.view'
let use3d=false,scene=null,view='2d',requestId=0,messageTimer
let savedView='2d'
let finish='classic',quality='auto',audioOn=false
const finishes={classic:tr('Clásico','Classic'),walnut:tr('Nogal','Walnut'),alabaster:tr('Alabastro','Alabaster')}
const qualities={auto:tr('Automática','Automatic'),low:tr('Ahorro','Economy'),high:tr('Alta','High')}
const screenshotTitle=tr('Guardar imagen del tablero (PNG)','Save board image (PNG)')
const screenshotButton=`<button type="button" class="tool" data-ui="screenshot" title="${screenshotTitle}" aria-label="${screenshotTitle}">${icon('camera')}</button>`
let savingImage=false,imageTimer
function imageAvailability(){
  for(const button of document.querySelectorAll('[data-ui="screenshot"]')) button.disabled=use3d&&!scene
}
function imageFeedback(saved){
  for(const button of document.querySelectorAll('[data-ui="screenshot"]')) button.innerHTML=icon(saved?'check':'camera')
}
async function screenshot(){
  if(savingImage||(use3d&&!scene)||state.mode==='progress'||state.study) return
  savingImage=true
  try {
    const filename='chess-academy-'+view+'-'+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.png'
    const image=await boardPng(squares,use3d?scene:null)
    download(filename,image)
    byId('live').textContent=tr('Descarga de la imagen iniciada','Image download started')
    clearTimeout(imageTimer)
    imageFeedback(true)
    imageTimer=setTimeout(()=>imageFeedback(false),1400)
  } catch {
    imageFeedback(false)
    message(tr('No se pudo guardar la imagen. Vuelve a intentarlo.','Could not save the image. Please try again.'),4000)
  } finally {
    savingImage=false
  }
}
try {
  const values=JSON.parse(localStorage.getItem('chess-academy-web.settings'))
  if(values){
    if(Object.hasOwn(finishes,values.finish)) finish=values.finish
    if(Object.hasOwn(qualities,values.quality)) quality=values.quality
    audioOn=values.audio===true
  }
} catch {}
function renderToolbar(control,status) {
  const label=tr('Aspecto y sonido','Board and sound')
  const settings=`<button class="tool" data-ui="settings" title="${label}" aria-label="${label}" aria-haspopup="dialog">${icon('settings')}</button>`
  const enlarge='<button type="button" class="tool" id="expand" data-ui="expand"></button>'
  const full='<button type="button" class="window-button" id="window-button" data-ui="fullscreen"></button>'
  update('tools',status+'<div class="controls">'+viewChoice()+control+tool('flip','flip',tr('Girar tablero','Flip board'))+settings+screenshotButton+enlarge+full+'</div>')
  expand(document.body.classList.contains('expanded'))
  windowLabel()
}
function message(text,timeout=0) {
  clearTimeout(messageTimer)
  const el=byId('scene-status')
  el.hidden=!text
  el.textContent=text
  if(timeout) messageTimer=setTimeout(()=>message(''),timeout)
}
function expand(value) {
  document.body.classList.toggle('expanded',value)
  const el=byId('expand')
  if(!el) return
  el.innerHTML=icon(value?'shrink':'expand')
  el.title=value?tr('Reducir tablero','Shrink board'):tr('Ampliar tablero','Expand board')
  el.setAttribute('aria-label',el.title)
  el.setAttribute('aria-pressed',String(value))
}
// Use the document root so the promotion and confirmation dialogs stay available.
// The viewport layout also works in embedded browsers that deny fullscreen.
let screenRequest=null,windowExplained=false
const windowNotice=tr('El navegador mantiene sus barras. El tablero ocupa toda la ventana disponible.',
  'Browser controls are still visible. The board fills the available window.')
function explainWindow(){
  if(windowExplained) return
  windowExplained=true
  message(windowNotice,3200)
}
async function nativeScreen(on){
  const root=document.documentElement
  if(on){
    if(screenRequest || document.fullscreenElement) return
    if(!root?.requestFullscreen || document.fullscreenEnabled===false) return explainWindow()
    const request=screenRequest={entered:false}
    try {
      await root.requestFullscreen()
      request.entered=true
    } catch {
      if(screenRequest===request) {
        screenRequest=null
        explainWindow()
      }
      return
    }
    // A quick exit (or the end of a game) may precede the browser's reply.
    if(screenRequest) return
  } else {
    if(byId('scene-status').textContent===windowNotice) message('')
    if(!screenRequest) return
    screenRequest=null
  }
  if(document.fullscreenElement===root) {
    try {await document.exitFullscreen()} catch {}
  }
}
function screenChanged(){
  if(!screenRequest?.entered || document.fullscreenElement===document.documentElement) return
  screenRequest=null
  if(document.body.classList.contains('castle-full')) scene?.leaveFull()
  else if(document.body.classList.contains('board-full')) fullBoard(false)
}
function windowLabel(){
  const button=byId('window-button')
  if(!button)return
  const on=document.body.classList.contains('board-full')
  const label=on?tr('Salir de pantalla completa','Exit full screen'):tr('Pantalla completa','Full screen')
  button.title=label+(on?' (Esc)':'')
  button.setAttribute('aria-label',label)
  button.innerHTML=icon(on?'collapse':'fullscreen')+'<span>'+(on?tr('Salir','Exit'):label)+'</span>'
  button.disabled=!on&&use3d&&!scene
}
function fullBoard(on){
  if(on&&view==='immersive'&&scene){
    scene.enterFull()
    return
  }
  document.body.classList.toggle('board-full',on)
  nativeScreen(on)
  windowLabel()
  byId('window-button')?.focus({preventScroll:true})
}
function setLayout() {
  cancelDrag?.()
  const visible=use3d && !!scene && state.mode!=='progress'
  const finished=state.mode==='play'?state.play.over:state.mode==='learn'?state.lesson.complete:state.puzzle.complete
  if(document.body.classList.contains('board-full')&&(state.mode==='progress'||finished))fullBoard(false)
  const full=byId('window-button')
  if(full)full.disabled=use3d&&!scene&&!document.body.classList.contains('board-full')
  imageAvailability()
  if(state.mode==='progress' && document.body.classList.contains('expanded')) expand(false)
  document.body.classList.toggle('gallery-mode',use3d && !!scene)
  document.body.classList.toggle('immersive-mode',visible && view==='immersive')
  byId('gallery').hidden=!visible
  const display=visible && state.mode==='play'?{...state.board,...capturedRows(state.play)}:state.board
  for(const btn of document.querySelectorAll('[data-view]')) {
    btn.setAttribute('aria-pressed',String(btn.dataset.view===view))
  }
  document.body.dataset.finish=finish
  animateBoard(board,state.board,!visible&&state.mode!=='progress')
  scene?.update(display,visible,{finish,quality,version:state.version,fen:state.fen,
    brief:byId('arena-brief').textContent,finished})
}
function releaseScene() {
  scene?.dispose(true)
  scene=null
  const canvas=byId('scene')
  const next=canvas.cloneNode(false)
  next.className=''
  next.removeAttribute('style')
  canvas.replaceWith(next)
}
function failure(error) {
  console.warn(tr('Tablero 3D','3D board'),error)
  const lost=!!scene
  releaseScene()
  if(!lost && view==='3d'){
    savedView='2d'
    try {localStorage.removeItem(pref)} catch {}
  }
  use3d=false
  view='2d'
  setLayout()
  message(lost?tr('Se ha interrumpido la vista 3D. Puedes seguir jugando en 2D o volver a activar el 3D.','The 3D view was interrupted. You can keep playing in 2D or switch back to 3D.'):tr('No se pudo iniciar el modo 3D. Puedes seguir en 2D o probar en un navegador con WebGL 2.','Could not start 3D. Keep playing in 2D or try a browser with WebGL 2.'),7500)
}
async function chooseView(next) {
  const id=++requestId
  if(document.body.classList.contains('board-full'))fullBoard(false)
  if(next!==view && scene && (view==='immersive'||next==='immersive'))releaseScene()
  view=next
  use3d=next!=='2d'
  // Keep the last classic view on reload so the castle stays opt-in.
  if(next!=='immersive'){
    savedView=next
    try {localStorage.setItem(pref,next)} catch {}
  }
  message('')
  setLayout()
  if(!use3d || scene) return
  message(tr('Preparando el tablero 3D…','Preparing the 3D board…'))
  try {
    const {createScene}=await (next==='immersive'?import('./immersive.js'):import('./board3d.js'))
    if(id!==requestId) return
    scene=createScene({canvas:byId('scene'),tilt:byId('tilt'),reset:byId('reset-camera'),inspect:byId('inspect'),
      quality,names,nativeScreen,screenshotButton,pick:sq=>{cursor=sq;send('square',sq)},
      drop:move=>{cursor=move.to;send('drag',move)},failure})
    setLayout()
    // A new game can start before the lazy-loaded castle is ready.
    if(next==='immersive'&&document.body.classList.contains('board-full')){
      document.body.classList.remove('board-full')
      windowLabel()
      scene.enterFull()
    }
    message('')
  } catch(error) {
    if(id===requestId) failure(error)
  }
}
function viewChoice() {
  const classic=tr('2D clásico','Classic 2D')
  const castle=tr('3D inmersivo','Immersive 3D')
  return `<div class="switch-view" role="group" aria-label="${tr('Vista del tablero','Board view')}">
    <button data-view="2d" aria-label="${classic}" title="${classic}">${icon('flat')}2D</button>
    <button data-view="3d" aria-label="3D" title="${tr('3D · Arrastra una pieza para moverla o el fondo para girar','3D · Drag a piece to move it or the background to rotate')}">${icon('cube')}3D</button>
    <button data-view="immersive" aria-label="${castle}" title="${castle} · ${tr('Castillo medieval con cámara libre','Medieval castle with a free camera')}">${icon('castle')}<span>${castle}</span></button>
  </div>`
}
function buildBoard() {
  for (let r=0;r<8;r++) {
    const row=document.createElement('div')
    row.setAttribute('role','row')
    for(let f=0;f<8;f++) {
      const cell=document.createElement('button')
      cell.setAttribute('role','gridcell')
      row.append(cell)
      squares.push(cell)
    }
    board.append(row)
  }
  board.addEventListener('keydown', e=>{
    const delta={ArrowDown:8,ArrowUp:-8,ArrowRight:1,ArrowLeft:-1}[e.key]
    const i=squares.indexOf(e.target)
    if(!delta || i===-1) return
    e.preventDefault()
    if((delta===1&&i%8===7)||(delta===-1&&i%8===0)) return
    const next=squares[i+delta]
    if(next) {
      cursor=next.dataset.square
      e.target.tabIndex=-1
      next.tabIndex=0
      next.focus()
    }
  })
}
function pieceLabel(piece) {
  if(!piece) return tr('vacía','empty')
  const [color,type]=piece
  if(language==='en') return side(color)+' '+names[type].toLowerCase()
  return names[type]+' '+(color==='w'?'blanc':'negr')+('QR'.includes(type)?'a':'o')
}
function renderBoard(b) {
  const focused=board.contains(document.activeElement)
  squares.forEach((cell,i)=>{
    const {file,rank,sq}=tileAt(i,b.flipped)
    const piece=b.pieces[sq]
    const color=(i+Math.floor(i/8))%2?'dark':'light'
    const target=b.targets.includes(sq)
    const mark=b.marks.includes(sq)
    const selected=b.selected===sq
    const attempted=b.attempt?.to===sq
    const last=b.last.includes(sq)
    const check=b.check===sq
    const tags=[target&&tr('destino legal','legal destination'),mark&&tr('resaltada','highlighted'),last&&tr('última jugada','last move'),check&&tr('jaque','check'),attempted&&tr('último intento','last attempt')]
    const pieceName=pieceLabel(piece)
    const redraw=cell.dataset.square!==sq || cell._piece!==piece
    cell.dataset.square=sq
    cell.tabIndex=cursor===sq?0:-1
    cell.setAttribute('aria-selected', String(selected))
    cell.setAttribute('aria-label',[sq,pieceName,...tags].filter(Boolean).join(', '))
    cell.className=['sq',color,!b.locked&&piece?.[0]===b.turn&&'movable',last&&'last',mark&&'mark',selected&&'selected',check&&'check',target&&(piece?'capture':'target')].filter(Boolean).join(' ')
    if(attempted) cell.classList.add(b.attempt.legal?'retry':'illegal')
    if(redraw) {
      cell.innerHTML=(piece?`<img draggable="false" alt="" src="${pieceArt[piece]}">`:'')+
        (i%8===0?`<span aria-hidden="true" class="rank">${rank}</span>`:'')+
        (i>=56?`<span aria-hidden="true" class="file">${file}</span>`:'')
      cell._piece=piece
    }
  })
  board.classList.toggle('locked',b.locked)
  if(focused) squares.find(x=>x.tabIndex===0)?.focus({preventScroll:true})
}
const image='<img class="landscape" src="./landscape.svg" alt="" width="500" height="194">'
function promptBox(prompt,complete,heading) {
  return `<div class="prompt${complete?' solved':''}">
    <div>${icon(complete?'check':'target')}${esc(heading)}</div><p>${esc(prompt)}</p>
  </div>`
}
function hints(t) {
  return t.hint?`<p class="hint">${icon('bulb')}<span>${esc(t.hint)}</span></p>`:''
}
function hintButton(t,note) {
  const label=t.hints>=3?tr('Pistas agotadas','No hints left'):t.hints?tr('Otra pista','Another hint'):tr('Pedir pista','Get a hint')
  return linkButton('hint',label,'bulb','primary',t.hints>=3,note?'puzzle-note':'')
}
function renderLesson(s) {
  const l=s.lesson, item=l.items[l.index]
  const last=l.index===l.items.length-1
  const stage=l.stage??item.stage
  const category=(stage?tr('Nivel ','Level ')+stage+' · ':'')+item.section
  update('meta',section('learn',tr('Lección ','Lesson ')+(l.index+1)+tr(' de ',' of ')+l.items.length)+uiButton('library',tr('Temario','Lessons'),'list','plain'))
  if(s.trainer.open) return
  const heading=l.complete?tr('Lección completada','Lesson complete'):tr('Tu objetivo','Your goal')+
    (l.total>1?tr(' · Paso ',' · Step ')+(l.step+1)+tr(' de ',' of ')+l.total:'')
  const next=last?uiButton('library',tr('Ver temario','Browse lessons'),'list','primary'):linkButton('nextLesson',tr('Siguiente lección','Next lesson'),null,'primary')
  const actions=l.complete?next+linkButton('retry',tr('Repetir','Repeat'),'reset'):
    hintButton(l)+(last?uiButton('library',tr('Temario','Lessons'),'list'):linkButton('nextLesson',tr('Saltar','Skip'),'skip'))
  update('panel',`${image}<div class="content">
    <div class="category"><span>${esc(category)}</span>${uiButton('plan',tr('Sesión de hoy','Today’s session'),'clock','plan-link')}</div>
    <h1>${esc(item.title)}</h1>
    ${s.notice?.attempt?liveNotice(s.notice):''}
    ${!l.complete?`<p class="description">${esc(item.description)}</p>`:''}
    ${promptBox(l.complete?l.summary:l.prompt,l.complete,heading)}
    ${l.complete?'':hints(l)}
    ${s.notice?.attempt?'':liveNotice(s.notice)}
    ${lessonPractice(l,{icon,esc})}
    <div class="actions">${actions}</div>
    ${!l.complete && l.index===0 && !s.stats.lessons && s.stats.saved && !s.stats.blocked ?
      `<small class="welcome-note">${tr('Gratis · Sin cuenta · Progreso en este navegador','Free · No account · Progress saved in this browser')}</small>`:''}
    ${l.complete?studyControls(s):''}
    <div class="study-actions">${explorerButton(s,s.analyzing)}</div>
    ${libraryWarning(s,{esc,linkButton})}
  </div>`)
}
const explorerButton=(s,disabled)=>linkButton('explore',tr('Aperturas y maestros','Openings and masters'),'learn','inline',!!disabled||!!s.roomHelpBlocked)
function studyControls(s) {
  const busy=s.analyzing||s.comparing
  const extra=s.mode==='learn'&&!busy?uiButton('workshop',workshopTitle,'target','inline'):''
  if(s.terminal) return extra
  const controls=busy?linkButton('cancel',tr('Cancelar el análisis','Cancel analysis'),'close','inline'):
    linkButton('analyze',tr('Analizar posición','Analyse position'),'search','inline')+uiButton('lab',tr('Probar variante','Try a variation'),'star','inline')
  return '<div class="study-actions">'+controls+extra+'</div>'+
    (busy?'<p class="hint">'+(preparing||tr('Calculando con Stockfish…','Calculating with Stockfish…'))+'</p>':'')+
    positionAnalysis(s)
}
function renderPuzzle(s) {
  const p=s.puzzle
  const options=[...new Set(['Todos',...p.themes])].map(t=>`<option value="${esc(t)}" ${p.filter===t?'selected':''}>${esc(t==='Todos'?tr('Todos los temas','All themes'):themeLabel(t))}</option>`).join('')
  update('meta',p.series?section('puzzles',tr('Práctica guiada','Guided practice'))+uiButton('library',tr('Temario','Lessons'),'list','plain'):
    section('puzzles',tr('Táctica','Tactics'))+select('theme',tr('Tema de los ejercicios','Puzzle theme'),options))
  if(s.trainer.open) return
  const next=p.personal?uiButton('challenges',tr('Mis retos','My challenges'),'target','primary'):linkButton('nextPuzzle',nextPuzzleText(p),null,'primary')
  if(p.unverified) {
    update('panel',`<div class="content puzzle">
      <div class="category">${tr('Mis retos','My challenges')}</div><h1>${tr('Posición guardada','Saved position')}</h1>
      <p class="description">${p.checking?preparing||tr('Comprobando la posición con Stockfish…','Checking the position with Stockfish…'):tr('Sin recomendación verificada.','No verified recommendation.')}</p>
      ${liveNotice(s.notice)}<div class="actions">${next}
      ${p.checking?'':linkButton('retry',tr('Reintentar','Try again'),'reset')}</div>
      ${s.doingPlan?uiButton('plan',tr('Sesión de hoy','Today’s session'),'clock','inline'):''}</div>`)
    return
  }
  const note=puzzleNote(p,s.doingPlan)
  const actions=p.assessing?linkButton('cancel',tr('Cancelar revisión','Cancel review'),'close'):p.complete?next+linkButton('retry',tr('Repetir','Repeat'),'reset'):
    hintButton(p,note)+(p.personal?linkButton('nextPuzzle',tr('Salir','Exit'),'close','skip'):linkButton('nextPuzzle',tr('Saltar','Skip'),'skip'))
  const review=p.due?linkButton('review',tr('Repasar ahora','Review now')+' ('+p.due+')','clock','inline'):''
  const levels=[['auto',tr('Mi nivel','My level')],['700',tr('Iniciación','Beginner')],['1200',tr('Intermedio','Intermediate')],['1750',tr('Avanzado','Advanced')]]
  const band=select('band',tr('Dificultad de los ejercicios','Puzzle difficulty'),levels.map(([value,label])=>
    '<option value="'+value+'" '+(p.band===value?'selected':'')+'>'+label+'</option>').join(''))
  const caption=p.personal||p.series?'':p.review?tr('Repaso','Review'):p.free?tr('Práctica libre','Free practice'):tr('Ejercicio ','Puzzle ')+num(p.number)
  const {title,goal}=puzzleTask(p)
  const heading=p.complete?(p.assisted?tr('Resuelto con ayuda','Solved with help'):tr('Ejercicio resuelto','Puzzle solved')):tr('Tu objetivo','Your goal')
  const source=puzzleSource(p,{esc,num})
  update('panel',`<div class="content puzzle">
    ${p.series?`<div class="category">${esc(seriesText(p))}</div>`:
      p.personal?`<div class="category">${tr('De tu partida','From your game')}${uiButton('challenges',tr('Mis retos','My challenges'),'target','inline')}</div>`:
      `<div class="puzzle-options">${trackControl(p)}${band}</div>`}
    <h1>${esc(title)}</h1>
    <p class="description">${[caption,source].filter(Boolean).join(' · ')}</p>
    ${promptBox(p.complete?goal:toMove(s.board.turn)+'. '+goal,p.complete,heading)}
    ${p.assessing?'<p class="hint"><i class="spinner"></i>'+(preparing||tr('Comprobando tu alternativa con Stockfish…','Checking your alternative with Stockfish…'))+'</p>':''}
    ${p.complete?'':hints(p)}
    ${liveNotice(s.notice)}
    ${note?`<p id="puzzle-note" class="puzzle-note${p.rated?' rated':''}">${icon(p.rated?'level':'info')}<span>${esc(note)}</span></p>`:''}
    <div class="actions">${actions}</div>
    ${p.reconstruction?uiButton('replay',tr('Reconstruir la jugada','Replay the move'),'reset','inline'):''}
    ${p.complete&&p.alternative&&!s.analyzing&&!s.comparing?linkButton('compare',tr('Comparar jugadas','Compare moves'),'search','inline'):''}
    ${p.complete&&p.comparison?'<p class="analysis">'+esc(p.comparison)+'</p>'+advancedComparison(p,{icon,esc}):''}
    ${p.complete?studyControls(s):''}
    ${s.doingPlan?uiButton('plan',tr('Sesión de hoy','Today’s session'),'clock','inline'):''}
    ${review}
    ${!p.personal&&s.challenges.length?uiButton('challenges',tr('Mis retos','My challenges')+' ('+s.challenges.length+')','target','inline'):''}
  </div>`)
}
function materialRow({taken,balance}) {
  const icons=color=>taken[color].map(type=>{
    const piece=type.toUpperCase()
    return '<img src="'+pieceArt[(color==='w'?'b':'w')+piece]+'" alt="'+names[piece]+'">'
  }).join('')
  const lead=balance===0?tr('Igualado','Even'):(balance>0?tr('Blancas','White'):tr('Negras','Black'))+' +'+Math.abs(balance)
  const label=tr('Balance aproximado de material. Peón 1, caballo y alfil 3, torre 5 y dama 9',
    'Approximate material balance. Pawn 1, knight and bishop 3, rook 5 and queen 9')
  return `<div class="material" title="${label}">
    <span aria-label="${tr('Capturas de las blancas','Pieces taken by White')}">${icons('w')}</span><b>Material · ${lead}</b>
    <span aria-label="${tr('Capturas de las negras','Pieces taken by Black')}">${icons('b')}</span></div>`
}
function positionAnalysis(s) {
  return s.analysis?'<p class="analysis">'+esc(s.analysis)+'</p>'+advancedAnalysis(s,{esc,icon}):''
}
function renderGame(s) {
  const p=s.play, human=s.rooms?.current
  const first=s.rooms?roomButton(s.rooms,icon):section('play',tr('Partida','Game'))
  const second=human?linkButton('roomsLeave',tr('Contra la máquina','Play computer'),'play','plain',s.rooms.busy):
    uiButton('game',tr('Nueva partida','New game'),'new','plain')
  const clocks=human?roomClocks(s.rooms):''
  update('meta',first+second+clocks)
  update('clock-float',clocks)
  if(s.trainer.open&&!human) return
  const rows=[]
  const jump=(n,label,disabled=false)=>`<button data-ply="${n}" ${n===p.ply?'aria-current="step"':''}
    ${disabled||p.thinking||p.reviewing||p.analyzing||human&&s.rooms.busy?'disabled':''}>${esc(label)}</button>`
  for(let i=0;i<p.history.length;i+=2) {
    rows.push(`<div><span>${i/2+1}.</span>${jump(i+1,p.history[i])}${p.history[i+1]?jump(i+2,p.history[i+1]):''}</div>`)
  }
  const list=rows.length?rows.join(''):'<p class="empty">'+tr('Las jugadas aparecerán aquí.','Moves will appear here.')+'</p>'
  const score=`${p.history.length?materialRow(p.material):''}
    <div class="score">
      <div class="legend"><span>#</span><span>${tr('Blancas','White')}</span><span>${tr('Negras','Black')}</span></div>
      <div class="moves" tabindex="0" role="region" aria-label="${tr('Jugadas en notación española','Moves in algebraic notation')}">${list}</div>
    </div>
    ${p.history.length?`<div class="timeline" role="group" aria-label="${tr('Recorrer la partida','Browse game moves')}">
      ${jump(0,tr('Inicio','Start'),!p.ply)}${jump(p.ply-1,tr('Anterior','Previous'),!p.ply)}${jump(p.ply+1,tr('Siguiente','Next'),!p.browsing)}
      ${jump(p.history.length,tr('Final','End'),!p.browsing)}</div>`:''}`
  if(human) return update('panel',roomPanel(s,score,jump,{icon,esc,linkButton,liveNotice,preparing}))
  const busy=p.analyzing||p.reviewing
  const review=reviewOutcome(s,{esc,icon})
  const priority=review?.practice?'secondary':'primary'
  const action=p.browsing?jump(p.history.length,tr('Volver a la partida','Back to the game')):p.failed?linkButton('resume',tr('Reintentar','Try again'),'reset','primary'):busy?linkButton('cancel',tr('Cancelar','Cancel'),'close','secondary'):
    p.over?uiButton('game',tr('Jugar de nuevo','Play again'),'new',priority):linkButton('analyze',tr('Analizar','Analyse'),'search',priority,p.thinking)
  const disabled=p.thinking||p.failed||busy||p.browsing
  const done=p.progress?' · '+p.progress.done+tr(' de ',' of ')+p.progress.total:''
  const rival=rivals[p.level-1],level=rivalOrder.indexOf(p.level)+1
  const status=preparing&&enginePending(s)?preparing:
    p.reviewing?tr('Revisando tu partida','Reviewing your game')+done:p.analyzing?tr('Analizando…','Analysing…'):p.status
  update('panel',`<div class="content game">
    <div class="category">${tr('Juegas con ','You play ')}${side(p.color)}<span class="level">${icon('level')}${tr('Nivel','Level')} ${level}</span></div>
    <h1>${p.browsing?tr('Historial','History'):p.over?tr('Fin de la partida','Game over'):level<=3?tr('Contra ','Against ')+rival:rival}</h1>
    <p class="description">${p.thinking||busy?'<i class="spinner"></i>':''}${esc(status)}</p>
    ${review?.html||''}
    ${score}
    ${positionAnalysis(s)}
    ${review&&s.notice?.kind==='review'?'':liveNotice(s.notice)}
    ${p.claimable&&!p.browsing?linkButton('claim',tr('Reclamar tablas','Claim draw'),'check','inline'):''}
    ${busy||p.thinking?'':relatedStudy(s,{esc,icon})}
    <div class="actions">${action}${linkButton('pgn','PGN','file','secondary',!p.history.length)}</div>
    <div class="study-actions">
      ${explorerButton(s,busy||p.thinking)}
      ${!p.over&&!disabled?uiButton('lab',tr('Probar variante','Try a variation'),'star','inline'):''}
      ${p.history.length>(p.color==='b'?1:0)&&!busy?linkButton('reviewGame',tr('Revisar partida','Review game'),'search','inline',disabled):''}
      ${s.challenges.length?uiButton('challenges',tr('Mis retos (','My challenges (')+s.challenges.length+')','target','inline'):''}
    </div>
    ${libraryWarning(s,{esc,linkButton})}
    ${p.helped?'<small>'+tr('Partida con ayuda','Assisted game')+'</small>':''}
    ${s.doingPlan?uiButton('plan',tr('Sesión de hoy','Today’s session'),'clock','inline'):''}
  </div>`)
}
const tourLabel=tr('Visita guiada','Guided tour')
const tourReplay=()=>`<button type="button" class="inline" data-tour-replay aria-haspopup="dialog">${icon('learn')}${tourLabel}</button>
  <small data-tour-message role="status" hidden></small>`
function renderStats(s) {
  const x=s.stats, sum=x.themes.reduce((a,t)=>a+t.total,0)
  const metrics=[
    [tr('Lecciones','Lessons'),x.lessons,tr('de ','of ')+s.lesson.items.length],
    [tr('Ejercicios','Puzzles'),x.solved,tr('de ','of ')+num(sum)],
    [tr('A la primera','First try'),x.correct,tr('de ','of ')+counted(x.attempts,tr('intento registrado','recorded attempt'),tr('intentos registrados','recorded attempts'))],
    [tr('Partidas','Games'),x.played,counted(x.wins,tr('victoria','win'),tr('victorias','wins'))],
  ]
  update('progress',`${trainingToday(s,{icon,esc,linkButton,uiButton})}
    ${liveNotice(s.notice)}
    <div class="metrics">${metrics.map(([label,count,sub])=>`<div><span>${label}</span><strong>${num(count)}</strong><small>${sub}</small></div>`).join('')}</div>
    <section class="study-collection">
      <h2>${tr('Biblioteca de ajedrez','Chess library')}</h2>
      <button class="inline" data-explore="openings"${s.roomHelpBlocked?' disabled':''}>${icon('search')}${tr('Aperturas','Openings')}</button>
      <button class="inline" data-explore="games"${s.roomHelpBlocked?' disabled':''}>${icon('learn')}${tr('Partidas históricas','Historic games')}</button>
      <button class="inline" data-explore="guess"${s.roomHelpBlocked?' disabled':''}>${icon('target')}${tr('Juega como un maestro','Play like a master')}</button>
      ${libraryWarning(s,{esc,linkButton})}
    </section>
    <div class="overview">
      <section class="block">
        ${themeProgress(x.themes,{esc,num})}
      </section>
      <div>
        <section class="block">
          <h2>${tr('Mis retos','My challenges')}</h2>
          <p>${s.challenges.length?num(s.challenges.filter(c=>c.review).length)+tr(' para repasar de ',' due for review out of ')+counted(s.challenges.length,tr('reto guardado','saved challenge'),tr('retos guardados','saved challenges'))+'.':tr('Al revisar tus partidas podrás entrenar con tus propias posiciones.','Review your games to practise positions you played.')}</p>
          ${uiButton('challenges',tr('Ver mis retos','View my challenges'),'target','inline')}
        </section>
        <section class="block">
          <h2>${tr('Nivel de entrenamiento','Training rating')}</h2><strong>${num(x.rating)}${tr(' puntos',' points')}</strong>
          <p>${tr('Solo puntúa el primer intento de un ejercicio nuevo en Evaluar, con Todos los temas y Mi nivel. Una pista o un error claro pueden restar puntos. Si el motor no puede decidir, tu nivel se mantiene.',
            'Only your first attempt at a new puzzle in Assess mode with All themes and My level counts. A hint or a clear mistake can cost points. If the engine is unsure, your rating stays the same.')}</p>
          <div class="topic"><span>${tr('Ejercicios evaluados','Rated puzzles')}</span><span></span><b>${num(x.rated)}</b></div>
          <div class="topic"><span>${tr('Resueltos tras probar','Solved after retrying')}</span><span></span><b>${num(x.retried)}</b></div>
          <div class="topic"><span>${tr('Intentos con pista inicial','Attempts starting with a hint')}</span><span></span><b>${num(x.hints)}</b></div>
          ${x.prior?'<small>'+tr('En el historial hay ','Your history includes ')+counted(x.prior,tr('acierto anterior','earlier success'),tr('aciertos anteriores','earlier successes'))+tr(' sin clasificar.',' without a classification.')+'</small>':''}
          <p>${tr('Los repasos ajustan tu calendario sin cambiar tu nivel. Vuelven a los 10 minutos si necesitas ayuda o reintentas. Al acertar a la primera, pasan a 1, 3 y 7 días.',
            'Reviews update your schedule without changing your rating. They return after 10 minutes if you need help or retry. First-try success spaces them out to 1, 3 and 7 days.')}</p>
          ${x.helpedWins?'<small>'+counted(x.helpedWins,tr('victoria','win'),tr('victorias','wins'))+tr(' con ayuda o jugadas deshechas.',' with help or takebacks.')+'</small>':''}
        </section>
        <section class="block">
          <h2>${tr('Datos de estudio','Study data')}</h2>
          <p>${x.saved?tr('El progreso se guarda en este navegador. Exporta una copia para conservarlo al cambiar de dispositivo.','Your progress is saved in this browser. Export a copy to take it with you to another device.'):tr('El guardado local está desactivado o ha fallado. Exporta una copia antes de cerrar esta página.','Local saving is disabled or has failed. Export a copy before closing this page.')}</p>
          <div class="backup">${linkButton('export',tr('Exportar','Export'),'save')}${linkButton('import',tr('Restaurar','Restore'),'folder','secondary',x.restoring||x.conflict) + (x.original?linkButton('original',tr('Descargar original','Download original'),'file'):'' )}</div>
          <small>${tr('La copia incluye el progreso, los retos, tus preferencias y la última partida.','Your backup includes your progress, challenges, preferences and last game.')}</small>
          <div class="offline"><button class="inline" data-ui="offline">${icon('save')}${tr('Preparar sin conexión','Prepare for offline use')}</button>
          <small role="status" id="offline-state"></small></div>
          ${tourReplay()}
          <a class="credits" href="./credits.html?lang=${tr('es','en')}" target="_blank" rel="noopener">${tr('Créditos y licencias','Credits and licences')}</a>
        </section>
      </div>
    </div>`)
  offlineButton(false)
}
let resetDialogPress
function showDialog(kind,title,html,tools='') {
  resetDialogPress?.()
  modal.dataset.dialog=kind
  modal.innerHTML=`<div class="dialog-head"><h2 id="modal-heading">${esc(title)}</h2>${tools}<button class="tool" aria-label="${tr('Cerrar','Close')}" data-ui="close">${icon('close')}</button></div>${html}`
  if(!modal.open) modal.showModal()
  modal.scrollTop=0
}
function library() {
  const menu=courseView(state.lesson,{esc,icon,select})
  const tools=`<small>${menu.progress}</small>${uiButton('workshop',workshopTitle,'target','plain')}`
  showDialog('library',tr('Temario','Lessons'),menu.html,tools)
  menu.mount(modal.querySelector('.course-browser'))
}
async function workshop() {
  showDialog('workshop',workshopTitle,`<div id="workshop"><p role="status">${tr('Preparando el taller…','Preparing the workshop…')}</p></div>`)
  modal.querySelector('[data-ui="close"]')?.focus({preventScroll:true})
  const root=byId('workshop')
  // The dialog can be closed and reopened while its optional module loads.
  const current=()=>modal.open&&modal.dataset.dialog==='workshop'&&byId('workshop')===root
  try {
    const {mountWorkshop}=await import('./workshop.js')
    if(!current()) return
    root.replaceChildren()
    await mountWorkshop(root)
  } catch {
    if(!current()) return
    root.innerHTML=`<p role="alert">${tr('No se pudo abrir el taller.','Could not open the workshop.')}</p>
      <button class="secondary" data-ui="workshop">${tr('Reintentar','Try again')}</button>`
  }
}
function game() {
  if(state.rooms?.current) return
  const p=state.play
  const choices=['w','b'].map(c=>`<label class="choice"><input type="radio" name="color" value="${c}" ${p.color===c?'checked':''}>
    <span><i class="disk ${c}"></i>${c==='w'?tr('Blancas','White'):tr('Negras','Black')}</span></label>`)
  const options=rivalOrder.map((id,i)=>`<option value="${id}" ${id===p.level?'selected':''}>${i+1} · ${esc(rivals[id-1])}</option>`)
  showDialog('game',tr('Nueva partida','New game'),`${state.rooms?roomButton(state.rooms,icon):''}<form id="new-game">
    <fieldset><legend>${tr('Juega con','Play as')}</legend><div class="colors">${choices.join('')}</div></fieldset>
    <label for="level">${tr('Elige rival','Choose an opponent')}</label>
    ${select('level',tr('Dificultad','Difficulty'),options.join('')).replace('<select ','<select id="level" ')}
    <small>${tr('Los dos primeros rivales juegan sin Stockfish. El tercero combina al Aficionado con Stockfish. Desde el nivel 4 juega Stockfish.',
      'The first two opponents play without Stockfish. Level 3 mixes the Amateur with Stockfish. From level 4 onwards you play against Stockfish.')}</small>
    ${!p.over&&p.history.length?'<p>'+tr('La partida actual se cerrará al empezar la nueva.','Starting a new game will end the current one.')+'</p>':''}
    <label class="game-screen"><input type="checkbox" name="fullscreen"> ${tr('Jugar en pantalla completa','Play in full screen')}</label>
    <button class="primary" type="submit">${tr('Empezar partida','Start game')}</button></form>`)
}
function promote() {
  const choices=['Q','R','B','N'].map(p=>`<button data-promote="${p.toLowerCase()}"><img src="${pieceArt[state.board.turn+p]}" alt="">${names[p]}</button>`)
  showDialog('promote',tr('Elige la promoción','Choose a promotion'),`<div class="promotions">${choices.join('')}</div>`)
}
const musicTitle=tr('Música y ambiente','Music and ambience')
const musicButton=where=>`<button type="button" class="music-open music-${where}" data-ui="music" aria-haspopup="dialog"
  title="${musicTitle}" aria-label="${musicTitle}">${icon('music')}${where==='settings'?tr('Música','Music'):''}</button>`
let musicPlayer
async function music() {
  if(!musicPlayer) {
    showDialog('music',musicTitle,`<p role="status">${tr('Preparando los ambientes…','Preparing soundscapes…')}</p>`)
    try {
      const {musicController}=await import('./music.js')
      if(!modal.open||modal.dataset.dialog!=='music') return
      musicPlayer??=musicController({modal,showDialog,effects:()=>audioOn})
    } catch {
      if(modal.open&&modal.dataset.dialog==='music')
        showDialog('music',musicTitle,`<p role="alert">${tr('No se pudo cargar la música. Vuelve a intentarlo más tarde.',
          'Music could not load. Please try again later.')}</p>`)
      return
    }
  }
  musicPlayer.open()
  modal.querySelector('[data-ui="close"]')?.focus({preventScroll:true})
}
function settings() {
  const materials=Object.entries(finishes).map(([v,label])=>
    `<button class="finish" data-finish="${v}" aria-pressed="${v===finish}"><i></i>${label}</button>`).join('')
  const levels=Object.entries(qualities).map(([v,label])=>
    `<option value="${v}" ${quality===v?'selected':''}>${label}</option>`).join('')
  showDialog('settings',tr('Aspecto y sonido','Board and sound'),`<div class="explain">
    ${view==='immersive'?`<p>${tr('El castillo tiene su propio acabado. La calidad automática prioriza el ahorro de memoria.','The castle has its own finish. Automatic quality prioritises low memory use.')}</p>`:
      `<div class="finishes" role="group" aria-label="${tr('Acabado del tablero','Board finish')}">${materials}</div>`}
    <div class="preference"><b>${tr('Calidad 3D','3D quality')}</b>${select('quality',tr('Calidad 3D','3D quality'),levels)}</div>
    <small>${tr('El modo Ahorro reduce el detalle gráfico para equipos modestos.','Economy mode reduces graphical detail on less powerful devices.')}</small>
    <div class="music-preference"><label class="preference"><b>${tr('Sonido de las jugadas','Move sounds')}</b><input type="checkbox" name="sound" ${audioOn?'checked':''}></label>${musicButton('settings')}</div>
    <p>${view==='immersive'?tr('En Libre, camina con WASD, sube con E y baja con Q. Arrastra el fondo para mirar y la pieza para moverla. La rueda gira una pieza en la mano. Pulsa R para ver todo y H para ocultar o recuperar los controles.',
      'In Free, walk with WASD, rise with E and descend with Q. Drag the background to look around or a piece to move it. Scroll to turn a held piece. Press R for an overview and H to toggle the controls.'):
      tr('Arrastra una pieza o pulsa primero la pieza y luego su destino. En 3D, mientras la sujetas, gírala con la rueda del ratón o deslizando otro dedo. Arrastra desde una casilla vacía para girar el tablero. Si una pieza tapa una casilla, sube la inclinación.',
      'Drag a piece or tap it and then its destination. In 3D, hold a piece and turn it with the mouse wheel or by sliding a second finger. Drag from an empty square to rotate the board. Increase the tilt if a piece hides a square.')}</p>
    <small>${tr('Las animaciones respetan la opción de reducir movimiento de tu dispositivo.','Animations follow your device’s reduced motion setting.')}</small>
    ${tourReplay()}
    <button class="primary" data-ui="close">${tr('Listo','Done')}</button></div>`)
}
function applySettings() {
  try{localStorage.setItem('chess-academy-web.settings',JSON.stringify({finish,quality,audio:audioOn}))}catch{}
  setLayout()
}
function challenges() {
  const cards=state.challenges.map((c,i)=>`<button data-challenge="${i}"><span class="index">${c.review?icon('clock'):c.solved?icon('check'):i+1}</span>
    <span>${tr('Jugada','Move')} ${Math.ceil(c.ply/2)} · ${side(c.color)} · ${esc(c.played)}
    <small>${c.unconfirmed?tr('Volver a comprobar con el motor','Check again with the engine'):c.review?tr('Repasar ahora','Review now'):c.solved?tr('Resuelto · Práctica libre','Solved · Free practice'):tr('Encuentra otra continuación','Find another continuation')}</small></span></button>`)
  showDialog('challenges',tr('Mis retos','My challenges'),`<div class="explain">
    <p>${cards.length?tr('Estas posiciones proceden de tus partidas. No cambian tu nivel.','These positions come from your games. They do not affect your rating.'):tr('Juega una partida y pulsa Revisar partida. Si el motor encuentra una mejora clara, podrás practicarla aquí.','Play a game and select Review game. If the engine finds a clear improvement you can practise it here.')}</p>
    <div class="lessons">${cards.join('')}</div>
    <small>${tr('Se conservan hasta 30 retos en este navegador. El análisis es una estimación del motor.','This browser stores up to 30 challenges. The analysis is an engine estimate.')}</small></div>`)
}
function lab() {
  showDialog('lab',tr('Probar variante','Try a variation'),'<div id="lab" data-free-line></div>')
  laboratory(byId('lab'),state,{evaluate:line=>{modal.close();send('line',line)}})
}
function replay() {
  const saved=state.puzzle.reconstruction
  if(!saved) return
  showDialog('lab',tr('¿Qué pasó en la partida?','What happened in the game?'),'<div id="lab"></div>')
  laboratory(byId('lab'),state,{replay:saved})
}
function plan() {
  const actions=state.plan.map((task,i)=>{
    const detail=task.done?tr('Completado','Completed'):task.type==='lesson'?state.lesson.items[task.index].title:
      task.type==='tactics'&&state.stats.due?tr('Primero, tus repasos','Reviews first'):task.detail||tr('Jugada de tu partida','Move from your game')
    return `<button data-task="${task.type}" ${task.done?'disabled':''}>
      <span class="index">${task.done?icon('check'):task.type==='personal'?icon('target'):i+1}</span><span>${esc(task.title)}<small>${esc(detail)}</small></span></button>`
  })
  showDialog('plan',tr('Sesión de hoy','Today’s session'),`<p>${state.plan.every(t=>t.done)?tr('¡Sesión completada! Mañana tendrás un nuevo plan.','Session complete! A new plan will be ready tomorrow.'):
    tr('Unos diez minutos de práctica. Puedes elegir por dónde empezar.','Around ten minutes of practice. Start wherever you like.')}</p><div class="lessons daily">${actions.join('')}</div>`)
}
export function preferences() {
  return {finish,quality,audio:audioOn,view:savedView}
}
export function applyPreferences(values) {
  finish=values.finish
  quality=values.quality
  audioOn=values.audio
  applySettings()
  chooseView(values.view)
}
function coach() {
  if(state.mode==='play'&&state.rooms?.current) return
  if(state.mode==='progress') return plan()
  send(state.trainer.open?'trainerClose':'trainerOpen')
}
function trainerFocus(s,previous,inside) {
  const panel=byId('panel'), control=document.querySelector('.coach')
  const human=s.mode==='play'&&!!s.rooms?.current
  const progress=s.mode==='progress', open=!human&&s.trainer.open
  control.disabled=human
  control.setAttribute('aria-controls',progress?'modal':'panel')
  if(progress) {
    control.removeAttribute('aria-expanded')
    control.setAttribute('aria-haspopup','dialog')
    control.title=tr('Sesión de hoy','Today’s session')
  } else {
    control.setAttribute('aria-expanded',String(open))
    control.removeAttribute('aria-haspopup')
    if(human) control.title=tr('El entrenador no está disponible en las partidas con amigos.','The coach is unavailable when playing a friend.')
    else control.removeAttribute('title')
  }
  panel.setAttribute('aria-label',open?tr('Entrenador','Coach'):tr('Actividad','Activity'))
  const close=panel.querySelector('[data-action="trainerClose"]')
  if(open&&!previous?.trainer.open) {
    panel.scrollTop=0
    close?.focus({preventScroll:true})
    if(matchMedia('(max-width: 880px)').matches) panel.scrollIntoView({block:'nearest'})
  } else if(!open&&previous?.trainer.open&&previous.mode===s.mode) {
    control.focus({preventScroll:true})
  } else if(open&&inside&&document.activeElement===document.body) {
    ;(byId('trainer-report')||close)?.focus({preventScroll:true})
  }
}
function closeDialog() {
  const promotion=modal.dataset.dialog==='promote'
  const rooms=modal.dataset.dialog==='rooms'
  modal.close()
  if(promotion) send('promote',null)
  if(rooms) send('roomsClose')
}
export function revealActivity() {
  window.scrollTo({top:0,behavior:'instant'})
  if(state.mode==='progress'||modal.open) return
  byId('main').focus({preventScroll:true})
  if(matchMedia('(max-width:880px)').matches) {
    // On stacked layouts the action row can start below the board and viewport.
    const panel=byId('panel')
    const reveal={block:'nearest',inline:'nearest',behavior:'instant'}
    panel.querySelector('.actions')?.scrollIntoView(reveal)
    if(state.mode==='learn') {
      // Prioritise the whole position on short phones and the start of the
      // instructions when a landscape layout scrolls in the side panel.
      panel.scrollTop=0
      byId('stage').scrollIntoView(reveal)
    }
  }
}
function initialize() {
  document.addEventListener('stockfish-preparing',event=>{
    preparing=event.detail?tr('Preparando Stockfish (~7 MB en el primer uso)…','Preparing Stockfish (~7 MB on first use)…'):''
    // Only refresh an active request. A cancelled search can finish loading
    // after the learner has already moved to another activity.
    if(state&&enginePending(state)) render(state,send)
  })
  byId('nav').innerHTML=Object.entries(modes).map(([key,title])=>`<button data-mode="${key}">${icon(key)}${title}</button>`).join('')
  document.querySelector('.coach').insertAdjacentHTML('afterbegin',icon('star'))
  document.querySelector('.mast-actions')?.insertAdjacentHTML('afterbegin',musicButton('mast'))
  byId('work').insertAdjacentHTML('beforeend',musicButton('screen'))
  const tourButton=document.querySelector('.mast-tour')
  const tourMessage=document.querySelector('.mast-actions [data-tour-message]')
  // An older cached page may still have the header from before the shortcut.
  if(tourButton) {
    tourButton.setAttribute('aria-label',tourLabel)
    tourButton.title=tourLabel
    tourButton.innerHTML=`${icon('guide')}<span>${tourLabel}</span><span class="short-label">${tr('Visita','Tour')}</span>`
    tourButton.hidden=false
  }
  buildBoard()
  cancelDrag=dragPieces(board,{read:()=>({version:state.version,board:state.board,gallery:use3d}),send:(a,v)=>send(a,v)})
  byId('reset-camera').innerHTML=icon('reset')
  const unlock=()=>{if(audioOn&&!byId('tour')?.open) enableAudio()}
  document.addEventListener('pointerdown',unlock)
  document.addEventListener('keydown',unlock)
  document.addEventListener('fullscreenchange',screenChanged)
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
    if(state.study) return send('study',{action:'exit'})
    if(document.body.classList.contains('board-full'))fullBoard(false)
    else if(document.body.classList.contains('expanded')) expand(false)
    else if(state.trainer.open) send('trainerClose')
  })
  board.addEventListener('focusin',e=>scene?.focus(e.target.dataset.square))
  board.addEventListener('focusout',()=>scene?.focus(null))
  try {if(localStorage.getItem(pref)==='3d') queueMicrotask(()=>chooseView('3d'))} catch {}
  modal.addEventListener('cancel',e=>{ e.preventDefault(); closeDialog() })
  resetDialogPress=dialogPointerGuard(modal,closeDialog)
  document.addEventListener('click',e=>{
    if(e.target.closest?.('#explorer')?.id==='explorer') return
    if(state.study && byId('game-study').contains(e.target)) return
    if(tourMessage) tourMessage.hidden=true
    if(byId('tour')?.contains(e.target)||byId('tour')?.open) return
    if(e.target.matches?.('input.room-copy-link'))return e.target.select()
    const button=e.target.closest('button')
    if(!button || button.disabled) return
    const data=button.dataset
    if(modal.open&&modal.dataset.dialog==='workshop'&&!['close','workshop'].includes(data.ui)) return
    if(data.action?.startsWith('rooms')||data.ui?.startsWith('room')) return roomUI.click(button)
    if(data.explore) return send('explore',data.explore)
    if(data.relatedLesson||data.relatedPuzzle) {
      send(data.relatedLesson?'relatedLesson':'relatedPuzzle',data.relatedLesson||data.relatedPuzzle)
      return revealActivity()
    }
    if(data.finish) {
      finish=data.finish
      modal.querySelectorAll('[data-finish]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.finish===finish)))
      applySettings()
    } else if(data.ply!==undefined) {
      send('jump',Number(data.ply))
    } else if(data.task) {
      modal.close()
      send('daily',data.task)
      if(data.task==='turns' && state.play.over) game()
      revealActivity()
    } else if(data.challenge!==undefined) {
      if(modal.open) modal.close()
      send('challenge',Number(data.challenge))
      revealActivity()
    } else if(data.track) {
      send('track',data.track)
    } else if(data.view) {
      chooseView(data.view)
    } else if(data.mode) {
      const fromProgress=state.mode==='progress'
      const go=()=>{
        send('mode',data.mode)
        if(fromProgress) revealActivity()
        else window.scrollTo({top:0,behavior:'instant'})
      }
      if(state.mode==='play'&&data.mode!=='play') roomUI.guardLeave(go)
      else go()
    } else if(data.square){
      if(state.board.locked) return
      cursor=data.square
      send('square',cursor)
    } else if(data.ui) {
      ({library,workshop,coach,game,settings,music,lab,replay,plan,challenges,screenshot,offline:()=>offlineButton(true),
        expand:()=>expand(!document.body.classList.contains('expanded')),
        fullscreen:()=>fullBoard(!document.body.classList.contains('board-full')),close:closeDialog})[data.ui]()
    } else if(data.index!==undefined) {
      modal.close()
      const index=Number(data.index)
      // Reopening the lesson in progress must preserve the exact board and hints.
      if(index===state.lesson.index&&!state.lesson.complete) {
        if(state.mode!=='learn'||state.trainer.open) send('mode','learn')
      } else send('lesson',index)
      revealActivity()
    } else if(data.promote) {
      modal.close()
      send('promote',data.promote)
    } else if(data.action) {
      if(data.action==='import') return byId('import').click()
      if(modal.open) modal.close()
      const series=data.action==='nextPuzzle'&&state.puzzle.series
      send(data.action)
      if(series||['reviewDue','continueStudy','practiceLesson'].includes(data.action)) revealActivity()
    }
  })
  document.addEventListener('change',e=>{
    if(byId('tour')?.contains(e.target)||byId('tour')?.open) return
    if(modal.open&&modal.dataset.dialog==='workshop') return
    if(e.target.name==='quality'){quality=e.target.value;applySettings()}
    if(e.target.name==='sound'){
      audioOn=e.target.checked
      if(audioOn){enableAudio();moveSound(false,false)}
      applySettings()
    }
    if(e.target.name==='band') send('band',e.target.value)
    if(e.target.name==='theme') send('theme',e.target.value)
    if(e.target.id==='import') {
      const file=e.target.files[0]
      e.target.value=''
      if(file) send('import',file)
    }
  })
  modal.addEventListener('submit',e=>{
    e.preventDefault()
    if(modal.dataset.dialog==='rooms') return roomUI.submit(e.target)
    if(e.target.id!=='new-game') return
    const form=new FormData(e.target)
    modal.close()
    send('newGame',{color:form.get('color'),level:Number(form.get('level'))})
    if(form.has('fullscreen') && state.mode==='play') fullBoard(true)
  })
}
export function render(s,dispatch) {
  // Only the game screen writes the floating clocks. Clear them elsewhere.
  if(s.mode!=='play') update('clock-float','')
  if(audioOn && !s.play.browsing && state?.board.positionId===s.board.positionId && s.board.ply>state.board.ply){
    moveSound(Object.keys(s.board.pieces).length<Object.keys(state.board.pieces).length,s.board.check)
  }
  const previous=state, inside=byId('panel').contains(document.activeElement)
  // Capture this before replacing the waiting panel and closing its QR dialog.
  const joinedFromInvite=s.mode==='play'&&s.rooms?.current?.state==='active'&&!s.rooms.open&&
    previous?.rooms?.current?.state==='waiting'&&previous.rooms.current.code===s.rooms.current.code&&
    document.activeElement?.closest?.('#room-qr,.room-waiting .room-share,.room-waiting .room-guest')
  state=s
  send=dispatch
  if(s.roomHelpBlocked!==previous?.roomHelpBlocked && modal.open &&
    modal.dataset.dialog==='lab' && modal.querySelector('[data-free-line]')) modal.close()
  const alert=byId('storage-alert')
  alert.hidden=s.stats.saved&&!s.stats.original
  alert.textContent=s.stats.conflict?tr('Guardado en pausa por cambios en otra pestaña. Exporta una copia en Progreso.','Saving paused because another tab made changes. Export a copy in Progress.'):
    s.stats.blocked?tr('El perfil necesita recuperación. Abre Progreso para descargar el original o restaurar una copia.','Your profile needs recovery. Open Progress to download the original or restore a copy.'):
    !s.stats.saved?tr('Sin guardado local. Exporta una copia en Progreso antes de cerrar.','Local saving is unavailable. Export a copy in Progress before closing.'):
    s.stats.original?tr('Perfil recuperado. Conservas una copia anterior en Progreso.','Profile recovered. An earlier copy is available in Progress.'):''
  if(s.stats.original&&s.stats.saved&&s.mode!=='progress') alert.hidden=true
  if(!squares.length) initialize()
  const studyRoot=byId('game-study')
  if(!!s.study!==!!previous?.study) {
    studyRoot.hidden=!s.study
    document.querySelector('.coach').hidden=!!s.study
    document.querySelector('.mast-tour').hidden=!!s.study
    document.body.classList.toggle('studying',!!s.study)
    if(s.study) {
      if(modal.open) modal.close()
      if(document.body.classList.contains('board-full')) fullBoard(false)
      if(document.body.classList.contains('expanded')) expand(false)
      cancelDrag?.()
      requestId++
      if(scene) releaseScene()
      document.body.classList.remove('gallery-mode','immersive-mode')
      byId('work').hidden=true
      studyView=mountReview(studyRoot,{send:(action,value)=>send('study',{action,value}),icon,esc})
    } else {
      studyView?.destroy()
      studyView=null
      lastMode=null
      if(use3d && s.mode!=='progress') chooseView(view)
    }
  }
  if(s.study) {
    studyView.render(preparing&&s.study.busy?{...s.study,preparing}:s.study)
    if(!previous?.study) {
      studyRoot.focus({preventScroll:true})
      window.scrollTo(0,0)
      if(matchMedia('(orientation:landscape) and (max-height:34rem)').matches)
        studyRoot.scrollIntoView({block:'start'})
    }
    return
  }
  if(previous?.mode==='progress' && s.mode!=='progress' && use3d && !scene) chooseView(view)
  if(lastMode!==s.mode) {
    if(modal.open) modal.close()
    for(const button of byId('nav').children) {
      if(button.dataset.mode===s.mode) button.setAttribute('aria-current','page')
      else button.removeAttribute('aria-current')
    }
    byId('work').hidden=s.mode==='progress'
    byId('progress').hidden=s.mode!=='progress'
    document.body.dataset.mode=s.mode
    lastMode=s.mode
  }
  if(s.mode==='progress') renderStats(s)
  else {
    const play=s.mode==='play'
    const human=play&&s.rooms?.current
    const over=play?s.play.over:s.mode==='learn'?s.lesson.complete:s.puzzle.complete
    const status=human?.state==='waiting'?section('clock',tr('En espera','Waiting')):s.play.browsing?section('clock',tr('Historial','History')):over?section('check',play?tr('Partida terminada','Game over'):tr('Completado','Completed')):turn(s.board.turn)
    const control=human?'':play?tool('undo','undo',tr('Deshacer jugada','Undo move'),s.play.browsing||over||s.play.history.length<=(s.play.color==='b'?1:0)):tool('retry','reset',tr('Reiniciar posición','Reset position'))
    renderToolbar(control,status)
    renderBoard(s.board)
    ;({learn:renderLesson,puzzles:renderPuzzle,play:renderGame})[s.mode](s)
    if(s.mode==='learn'&&s.lesson.index!==previous?.lesson?.index) byId('panel').scrollTop=0
    if(s.trainer.open&&!human) update('panel',trainerPanel(s,{icon,esc,uiButton,linkButton,preparing}))
    const activity=play?s.play.status:s.mode==='learn'
      ?(over?s.lesson.summary:s.lesson.hint||s.lesson.prompt)
      :over?s.puzzle.explanation:s.puzzle.hint||puzzleTask(s.puzzle).title
    const working=s.trainer.busy?tr('Comprobando la posición…','Checking the position…'):s.play.reviewing?tr('Revisando tu partida…','Reviewing your game…'):s.puzzle.assessing?tr('Comprobando tu alternativa…','Checking your alternative…'):s.puzzle.checking?tr('Comprobando la posición…','Checking the position…'):
      s.analyzing||s.comparing?tr('Calculando con Stockfish…','Calculating with Stockfish…'):''
    const brief=byId('arena-brief')
    brief.className=s.notice?.attempt?'lesson-feedback '+s.notice.type:''
    brief.textContent=preparing&&enginePending(s)?preparing:human?roomBrief(s):s.notice?.reminder?s.notice.text+' '+s.notice.reminder:
      s.notice?.text || working || s.trainer.report?.text || s.analysis || activity
    if(s.board.promotion&&(!modal.open||modal.dataset.dialog!=='promote')) promote()
    else if(!s.board.promotion&&modal.open&&modal.dataset.dialog==='promote') modal.close()
  }
  if(s.rooms||previous?.rooms) roomUI.render()
  if(joinedFromInvite&&document.activeElement===document.body) byId('main').focus({preventScroll:true})
  setLayout()
  trainerFocus(s,previous,inside)
  if(previous?.study && s.mode==='play') document.querySelector('[data-action="roomsStudy"]')?.focus()
  // The dialog opener can be replaced when a room is entered or the active
  // count changes. Never steal focus during a background refresh.
  if(previous?.rooms?.open&&!s.rooms?.open&&s.mode==='play'&&!modal.open) {
    const entered=s.rooms?.current&&previous.rooms.current?.code!==s.rooms.current.code
    const waiting=entered&&s.rooms.current.state==='waiting'
    if(waiting) {
      const panel=byId('panel')
      panel.scrollTop=0
      panel.querySelector('[data-action="roomsShare"],[data-ui="roomCopy"]')?.focus({preventScroll:true})
      panel.querySelector('.room-share')?.scrollIntoView({block:'nearest',behavior:'instant'})
    } else if(entered||document.activeElement===document.body) {
      const target=entered?byId('main'):byId('meta').querySelector('[data-action="roomsOpen"]')
      target?.focus({preventScroll:true})
    }
  }
  if(previous?.play.reviewing&&s.mode==='play'&&s.notice?.kind==='review'&&!modal.open&&
     (inside||document.activeElement===document.body)) {
    byId('panel').querySelector('.review-result')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  const msg=s.mode==='progress'?s.notice?.text||tr('Mi progreso','My progress'):byId('arena-brief').textContent
  if(byId('live').textContent!==msg) byId('live').textContent=msg
}
