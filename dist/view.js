import {animateBoard,tileAt} from './visuals.js'
import {pieceArt} from './piece-art.js'
import {rivals,rivalOrder} from './sessions.js'
import {laboratory} from './lab.js'
import {enableAudio,moveSound} from './sound.js'
import {dragPieces} from './drag.js'
import {offlineButton} from './offline.js'
import {trainerPanel} from './trainer-panel.js'
import {advancedAnalysis,advancedComparison,analysisKey,comparisonKey,puzzleSource,puzzleTask,puzzleNote,reviewOutcome,themeProgress,trackControl,trainingToday} from './study-view.js'
import {tr,themeLabel,language} from './language.js'

// The controller owns all game state. The view handles focus, dialogs and the trainer panel.
const byId = id => document.getElementById(id)
const board = byId('board')
const modal = byId('modal')
const modes = {learn:'Aprender', puzzles:'Ejercicios', play:'Jugar', progress:'Progreso'}
const names = {P:'Peón', R:'Torre', N:'Caballo', B:'Alfil', Q:'Dama', K:'Rey'}
let state, send, cursor='e2', lastMode, cancelDrag
const icons = {
  settings:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  flat:'M4 4h16v16H4zM4 12h16M12 4v16',
  cube:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
  camera:'M8 5l1-2h6l1 2h3q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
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
const liveNotice = n => n?.text ? `<p class="notice ${n.type}">${icon(n.type==='success'?'check':'info')}<span>${esc(n.text)}</span></p>` : ''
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
let use3d=false,scene=null,loading=false,messageTimer
let finish='classic',quality='auto',audioOn=false
const finishes={classic:'Clásico',walnut:'Nogal',alabaster:'Alabastro'}
const qualities={auto:'Automática',low:'Ahorro',high:'Alta'}
try {
  const values=JSON.parse(localStorage.getItem('chess-academy-web.settings'))
  if(values){
    if(Object.hasOwn(finishes,values.finish)) finish=values.finish
    if(Object.hasOwn(qualities,values.quality)) quality=values.quality
    audioOn=values.audio===true
  }
} catch {}
function renderToolbar(control,status) {
  const settings='<button class="tool" data-ui="settings" title="Aspecto y sonido" aria-label="Aspecto y sonido" aria-haspopup="dialog">'+icon('settings')+'</button>'
  const enlarge='<button type="button" class="tool" id="expand" data-ui="expand"></button>'
  update('tools',status+'<div class="controls">'+viewChoice()+control+tool('flip','flip','Girar tablero')+settings+enlarge+'</div>')
  expand(document.body.classList.contains('expanded'))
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
  el.innerHTML=icon(value?'collapse':'expand')
  el.title=value?'Reducir tablero':'Ampliar tablero'
  el.setAttribute('aria-label',el.title)
  el.setAttribute('aria-pressed',String(value))
}
function setLayout() {
  cancelDrag?.()
  const visible=use3d && !!scene && state.mode!=='progress'
  if(state.mode==='progress' && document.body.classList.contains('expanded')) expand(false)
  document.body.classList.toggle('gallery-mode',use3d && !!scene)
  byId('gallery').hidden=!visible
  for(const btn of document.querySelectorAll('[data-view]')) {
    btn.setAttribute('aria-pressed',String(btn.dataset.view===(use3d?'3d':'2d')))
  }
  document.body.dataset.finish=finish
  animateBoard(board,state.board,!visible&&state.mode!=='progress')
  scene?.update(state.board,visible,{finish,quality})
}
function failure(error) {
  console.warn('Tablero 3D',error)
  const lost=!!scene
  scene?.dispose()
  scene=null
  const canvas=byId('scene')
  canvas.replaceWith(canvas.cloneNode(false))
  use3d=false
  if(!lost) try {localStorage.removeItem(pref)} catch {}
  setLayout()
  message(lost?'Se ha interrumpido la vista 3D. Puedes seguir jugando en 2D o volver a activar el 3D.':'No se pudo iniciar el modo 3D. Puedes seguir en 2D o probar en un navegador con WebGL 2.',7500)
}
async function chooseView(next) {
  use3d=next==='3d'
  try {localStorage.setItem(pref,next)} catch {}
  message('')
  setLayout()
  if(!use3d || scene) return
  message('Preparando el tablero 3D…')
  if(loading) return
  loading=true
  try {
    const {createScene}=await import('./board3d.js')
    if(!use3d) return
    scene=createScene({canvas:byId('scene'),tilt:byId('tilt'),reset:byId('reset-camera'),inspect:byId('inspect'),
      pick:sq=>{cursor=sq;send('square',sq)},failure})
    setLayout()
    message('')
  } catch(error) {
    if(use3d) failure(error)
  } finally {loading=false}
}
function viewChoice() {
  return `<div class="switch-view" role="group" aria-label="Vista del tablero">
    <button data-view="2d" aria-label="2D clásico" title="2D clásico">${icon('flat')}2D</button>
    <button data-view="3d" aria-label="3D" title="3D · Arrastra para girar la cámara">${icon('cube')}3D</button>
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
function renderBoard(b) {
  const focused=board.contains(document.activeElement)
  squares.forEach((cell,i)=>{
    const {file,rank,sq}=tileAt(i,b.flipped)
    const piece=b.pieces[sq]
    const color=(i+Math.floor(i/8))%2?'dark':'light'
    const target=b.targets.includes(sq)
    const mark=b.marks.includes(sq)
    const selected=b.selected===sq
    const last=b.last.includes(sq)
    const check=b.check===sq
    const tags=[target&&'destino legal',mark&&'resaltada',last&&'última jugada',check&&'jaque']
    const pieceName=piece?names[piece[1]]+' '+(piece[0]==='w'?'blanc':'negr')+('QR'.includes(piece[1])?'a':'o'):'vacía'
    const redraw=cell.dataset.square!==sq || cell._piece!==piece
    cell.dataset.square=sq
    cell.tabIndex=cursor===sq?0:-1
    cell.setAttribute('aria-selected', String(selected))
    cell.setAttribute('aria-label',[sq,pieceName,...tags].filter(Boolean).join(', '))
    cell.className=['sq',color,!b.locked&&piece?.[0]===b.turn&&'movable',last&&'last',mark&&'mark',selected&&'selected',check&&'check',target&&(piece?'capture':'target')].filter(Boolean).join(' ')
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
  update('meta',section('learn',`Lección ${l.index+1} de ${l.items.length}`)+uiButton('library','Temario','list','plain'))
  if(s.trainer.open) return
  const heading=l.complete?'Lección completada':l.total>1?`Tu objetivo · Paso ${l.step+1} de ${l.total}`:'Tu objetivo'
  const next=last?uiButton('library','Ver temario','list','primary'):linkButton('nextLesson','Siguiente lección',null,'primary')
  const actions=l.complete?next+linkButton('retry','Repetir','reset'):
    hintButton(l)+(last?uiButton('library','Temario','list'):linkButton('nextLesson','Saltar','skip'))
  update('panel',`${image}<div class="content">
    <div class="category">${esc(item.section)}${uiButton('plan','Sesión de hoy','clock','plan-link')}</div>
    <h1>${esc(item.title)}</h1>
    ${!l.complete?`<p class="description">${esc(item.description)}</p>`:''}
    ${promptBox(l.complete?l.summary:l.prompt,l.complete,heading)}
    ${l.complete?'':hints(l)}
    ${liveNotice(s.notice)}
    <div class="actions">${actions}</div>
    ${l.complete?studyControls(s):''}
  </div>`)
}
function studyControls(s) {
  if(s.terminal) return ''
  const busy=s.analyzing||s.comparing
  return '<div class="study-actions">'+(busy?linkButton('cancel','Cancelar el análisis','close','inline'):
    linkButton('analyze','Analizar posición','search','inline')+uiButton('lab','Probar variante','star','inline'))+'</div>'+
    (busy?'<p class="hint">Calculando con Stockfish…</p>':'')+
    positionAnalysis(s)
}
function renderPuzzle(s) {
  const p=s.puzzle
  const options=[...new Set(['Todos',...p.themes])].map(t=>`<option value="${esc(t)}" ${p.filter===t?'selected':''}>${esc(t==='Todos'?tr('Todos los temas','All themes'):themeLabel(t))}</option>`).join('')
  update('meta',section('puzzles',tr('Táctica','Tactics'))+select('theme',tr('Tema de los ejercicios','Puzzle theme'),options))
  if(s.trainer.open) return
  const next=p.personal?uiButton('challenges',tr('Mis retos','My challenges'),'target','primary'):linkButton('nextPuzzle',tr('Siguiente ejercicio','Next puzzle'),null,'primary')
  if(p.unverified) {
    update('panel',`<div class="content puzzle">
      <div class="category">${tr('Mis retos','My challenges')}</div><h1>${tr('Posición guardada','Saved position')}</h1>
      <p class="description">${p.checking?tr('Comprobando la posición con Stockfish…','Checking the position with Stockfish…'):tr('Sin recomendación verificada.','No verified recommendation.')}</p>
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
  const caption=p.personal?'':p.review?tr('Repaso','Review'):p.free?tr('Práctica libre','Free practice'):tr('Ejercicio ','Puzzle ')+num(p.number)
  const {title,goal}=puzzleTask(p)
  const heading=p.complete?(p.assisted?tr('Resuelto con ayuda','Solved with help'):tr('Ejercicio resuelto','Puzzle solved')):tr('Tu objetivo','Your goal')
  const source=puzzleSource(p,{esc,num})
  update('panel',`<div class="content puzzle">
    ${p.personal?`<div class="category">${tr('De tu partida','From your game')}${uiButton('challenges',tr('Mis retos','My challenges'),'target','inline')}</div>`:
      `<div class="puzzle-options">${trackControl(p)}${band}</div>`}
    <h1>${esc(title)}</h1>
    <p class="description">${[caption,source].filter(Boolean).join(' · ')}</p>
    ${promptBox(p.complete?goal:toMove(s.board.turn)+'. '+goal,p.complete,heading)}
    ${p.assessing?'<p class="hint"><i class="spinner"></i>'+tr('Comprobando tu alternativa con Stockfish…','Checking your alternative with Stockfish…')+'</p>':''}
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
  const lead=balance===0?'Igualado':(balance>0?'Blancas':'Negras')+' +'+Math.abs(balance)
  return '<div class="material" title="Balance aproximado de material. Peón 1, caballo y alfil 3, torre 5 y dama 9">'+
    '<span aria-label="Capturas de las blancas">'+icons('w')+'</span><b>Material · '+lead+'</b>'+
    '<span aria-label="Capturas de las negras">'+icons('b')+'</span></div>'
}
function positionAnalysis(s) {
  return s.analysis?'<p class="analysis">'+esc(s.analysis)+'</p>'+advancedAnalysis(s,{esc,icon}):''
}
function renderGame(s) {
  const p=s.play
  update('meta',section('play','Partida')+uiButton('game','Nueva partida','new','plain'))
  if(s.trainer.open) return
  const rows=[]
  const jump=(n,label,disabled=false)=>`<button data-ply="${n}" ${n===p.ply?'aria-current="step"':''}
    ${disabled||p.thinking||p.reviewing||p.analyzing?'disabled':''}>${esc(label)}</button>`
  for(let i=0;i<p.history.length;i+=2) {
    rows.push(`<div><span>${i/2+1}.</span>${jump(i+1,p.history[i])}${p.history[i+1]?jump(i+2,p.history[i+1]):''}</div>`)
  }
  const list=rows.length?rows.join(''):'<p class="empty">Las jugadas aparecerán aquí.</p>'
  const busy=p.analyzing||p.reviewing
  const review=reviewOutcome(s,{esc,icon})
  const priority=review?.practice?'secondary':'primary'
  const action=p.browsing?jump(p.history.length,'Volver a la partida'):p.failed?linkButton('resume','Reintentar','reset','primary'):busy?linkButton('cancel','Cancelar','close','secondary'):
    p.over?uiButton('game','Jugar de nuevo','new',priority):linkButton('analyze','Analizar','search',priority,p.thinking)
  const disabled=p.thinking||p.failed||busy||p.browsing
  const done=p.progress?' · '+p.progress.done+' de '+p.progress.total:''
  const rival=rivals[p.level-1],level=rivalOrder.indexOf(p.level)+1
  update('panel',`<div class="content game">
    <div class="category">${tr('Juegas con ','You play ')}${side(p.color)}<span class="level">${icon('level')}${tr('Nivel','Level')} ${level}</span></div>
    <h1>${p.browsing?tr('Historial','History'):p.over?tr('Fin de la partida','Game over'):level<=3?tr('Contra ','Against ')+rival:rival}</h1>
    <p class="description">${p.thinking||busy?'<i class="spinner"></i>':''}${esc(p.reviewing?'Revisando tu partida'+done:p.analyzing?'Analizando…':p.status)}</p>
    ${review?.html||''}
    ${p.history.length?materialRow(p.material):''}
    <div class="score">
      <div class="legend"><span>#</span><span>Blancas</span><span>Negras</span></div>
      <div class="moves" tabindex="0" role="region" aria-label="Jugadas en notación española">${list}</div>
    </div>
    ${p.history.length?`<div class="timeline" role="group" aria-label="Recorrer la partida">
      ${jump(0,'Inicio',!p.ply)}${jump(p.ply-1,'Anterior',!p.ply)}${jump(p.ply+1,'Siguiente',!p.browsing)}
      ${jump(p.history.length,'Final',!p.browsing)}</div>`:''}
    ${positionAnalysis(s)}
    ${review&&s.notice?.kind==='review'?'':liveNotice(s.notice)}
    ${p.claimable&&!p.browsing?linkButton('claim','Reclamar tablas','check','inline'):''}
    <div class="actions">${action}${linkButton('pgn','PGN','file','secondary',!p.history.length)}</div>
    <div class="study-actions">
      ${!p.over&&!disabled?uiButton('lab','Probar variante','star','inline'):''}
      ${p.history.length>(p.color==='b'?1:0)&&!busy?linkButton('reviewGame','Revisar partida','search','inline',disabled):''}
      ${s.challenges.length?uiButton('challenges','Mis retos ('+s.challenges.length+')','target','inline'):''}
    </div>
    ${p.helped?'<small>Partida con ayuda</small>':''}
    ${s.doingPlan?uiButton('plan','Sesión de hoy','clock','inline'):''}
  </div>`)
}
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
          <h2>Datos de estudio</h2>
          <p>${x.saved?'El progreso se guarda en este navegador. Exporta una copia para conservarlo al cambiar de dispositivo.':'El guardado local está desactivado o ha fallado. Exporta una copia antes de cerrar esta página.'}</p>
          <div class="backup">${linkButton('export','Exportar','save')}${linkButton('import','Restaurar','folder','secondary',x.restoring||x.conflict) + (x.original?linkButton('original','Descargar original','file'):'' )}</div>
          <small>La copia incluye el progreso, los retos, tus preferencias y la última partida.</small>
          <div class="offline"><button class="inline" data-ui="offline">${icon('save')}Preparar sin conexión</button>
          <small role="status" id="offline-state"></small></div>
          <a class="credits" href="./credits.html" target="_blank" rel="noopener">Créditos y licencias</a>
        </section>
      </div>
    </div>`)
  offlineButton(false)
}
function showDialog(kind,title,html) {
  modal.dataset.dialog=kind
  modal.innerHTML=`<div class="dialog-head"><h2 id="modal-heading">${title}</h2><button class="tool" aria-label="Cerrar" data-ui="close">${icon('close')}</button></div>${html}`
  if(!modal.open) modal.showModal()
  modal.scrollTop=0
}
function library() {
  const l=state.lesson
  const items=l.items.map((item,i)=>`<button data-index="${i}" ${l.index===i?'aria-current="true"':''}>
    <span class="index">${item.done?icon('check')+'<span class="sr">Completada</span>':i+1}</span>
    <span>${esc(item.title)}<small>${esc(item.section)} · ${esc(item.level)}</small></span></button>`)
  showDialog('library','Temario',`<div class="lessons">${items.join('')}</div>`)
  modal.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
}
function game() {
  const p=state.play
  const choices=['w','b'].map(c=>`<label class="choice"><input type="radio" name="color" value="${c}" ${p.color===c?'checked':''}>
    <span><i class="disk ${c}"></i>${c==='w'?'Blancas':'Negras'}</span></label>`)
  const options=rivalOrder.map((id,i)=>`<option value="${id}" ${id===p.level?'selected':''}>${i+1} · ${esc(rivals[id-1])}</option>`)
  showDialog('game',tr('Nueva partida','New game'),`<form id="new-game">
    <fieldset><legend>${tr('Juega con','Play as')}</legend><div class="colors">${choices.join('')}</div></fieldset>
    <label for="level">${tr('Elige rival','Choose an opponent')}</label>
    ${select('level',tr('Dificultad','Difficulty'),options.join('')).replace('<select ','<select id="level" ')}
    <small>${tr('Los tres primeros rivales son de iniciación. Desde el nivel 4 juegas con Stockfish.',
      'The first three opponents are for beginners. From level 4 onwards you play against Stockfish.')}</small>
    ${!p.over&&p.history.length?'<p>'+tr('La partida actual se cerrará al empezar la nueva.','Starting a new game will end the current one.')+'</p>':''}
    <button class="primary" type="submit">${tr('Empezar partida','Start game')}</button></form>`)
}
function promote() {
  const choices=['Q','R','B','N'].map(p=>`<button data-promote="${p.toLowerCase()}"><img src="${pieceArt[state.board.turn+p]}" alt="">${names[p]}</button>`)
  showDialog('promote','Elige la promoción',`<div class="promotions">${choices.join('')}</div>`)
}
function settings() {
  const materials=Object.entries(finishes).map(([v,label])=>
    `<button class="finish" data-finish="${v}" aria-pressed="${v===finish}"><i></i>${label}</button>`).join('')
  const levels=Object.entries(qualities).map(([v,label])=>
    `<option value="${v}" ${quality===v?'selected':''}>${label}</option>`).join('')
  showDialog('settings','Aspecto y sonido',`<div class="explain">
    <div class="finishes" role="group" aria-label="Acabado del tablero">${materials}</div>
    <div class="preference"><b>Calidad 3D</b>${select('quality','Calidad 3D',levels)}</div>
    <small>El modo Ahorro reduce el detalle gráfico para equipos modestos.</small>
    <label class="preference"><b>Sonido de las jugadas</b><input type="checkbox" name="sound" ${audioOn?'checked':''}></label>
    <p>Pulsa la pieza y su destino. En 2D también puedes arrastrarla. En 3D, arrastra para girar la cámara. Si una pieza tapa una casilla, sube la inclinación.</p>
    <small>Las animaciones respetan la opción de reducir movimiento de tu dispositivo.</small>
    <button class="primary" data-ui="close">Listo</button></div>`)
}
function applySettings() {
  try{localStorage.setItem('chess-academy-web.settings',JSON.stringify({finish,quality,audio:audioOn}))}catch{}
  setLayout()
}
function challenges() {
  const cards=state.challenges.map((c,i)=>`<button data-challenge="${i}"><span class="index">${c.review?icon('clock'):c.solved?icon('check'):i+1}</span>
    <span>Jugada ${Math.ceil(c.ply/2)} · ${side(c.color)} · ${esc(c.played)}
    <small>${c.unconfirmed?'Volver a comprobar con el motor':c.review?'Repasar ahora':c.solved?'Resuelto · Práctica libre':'Encuentra otra continuación'}</small></span></button>`)
  showDialog('challenges','Mis retos',`<div class="explain">
    <p>${cards.length?'Estas posiciones proceden de tus partidas. No cambian tu nivel.':'Juega una partida y pulsa Revisar partida. Si el motor encuentra una mejora clara, podrás practicarla aquí.'}</p>
    <div class="lessons">${cards.join('')}</div>
    <small>Se conservan hasta 30 retos en este navegador. El análisis es una estimación del motor.</small></div>`)
}
function lab() {
  showDialog('lab','Probar variante','<div id="lab"></div>')
  laboratory(byId('lab'),state,{evaluate:line=>{modal.close();send('line',line)}})
}
function replay() {
  const saved=state.puzzle.reconstruction
  if(!saved) return
  showDialog('lab','¿Qué pasó en la partida?','<div id="lab"></div>')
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
  return {finish,quality,audio:audioOn,view:use3d?'3d':'2d'}
}
export function applyPreferences(values) {
  finish=values.finish
  quality=values.quality
  audioOn=values.audio
  applySettings()
  chooseView(values.view)
}
function coach() {
  if(state.mode==='progress') return plan()
  send(state.trainer.open?'trainerClose':'trainerOpen')
}
function trainerFocus(s,previous,inside) {
  const panel=byId('panel'), control=document.querySelector('.coach')
  const progress=s.mode==='progress', open=s.trainer.open
  control.setAttribute('aria-controls',progress?'modal':'panel')
  if(progress) {
    control.removeAttribute('aria-expanded')
    control.setAttribute('aria-haspopup','dialog')
    control.title='Sesión de hoy'
  } else {
    control.setAttribute('aria-expanded',String(open))
    control.removeAttribute('aria-haspopup')
    control.removeAttribute('title')
  }
  panel.setAttribute('aria-label',open?'Entrenador':'Actividad')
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
  modal.close()
  if(promotion) send('promote',null)
}
function revealActivity() {
  window.scrollTo({top:0,behavior:'instant'})
  if(state.mode==='progress'||modal.open) return
  byId('main').focus({preventScroll:true})
  if(matchMedia('(max-width:880px)').matches) {
    // On stacked layouts the action row can start below the board and viewport.
    byId('panel').querySelector('.actions')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
  }
}
function initialize() {
  byId('nav').innerHTML=Object.entries(modes).map(([key,title])=>`<button data-mode="${key}">${icon(key)}${title}</button>`).join('')
  document.querySelector('.coach').insertAdjacentHTML('afterbegin',icon('star'))
  buildBoard()
  cancelDrag=dragPieces(board,{read:()=>({version:state.version,board:state.board,gallery:use3d}),send:(a,v)=>send(a,v)})
  byId('reset-camera').innerHTML=icon('camera')
  const unlock=()=>{if(audioOn) enableAudio()}
  document.addEventListener('pointerdown',unlock)
  document.addEventListener('keydown',unlock)
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
    if(document.body.classList.contains('expanded')) expand(false)
    else if(state.trainer.open) send('trainerClose')
  })
  board.addEventListener('focusin',e=>scene?.focus(e.target.dataset.square))
  board.addEventListener('focusout',()=>scene?.focus(null))
  try {if(localStorage.getItem(pref)==='3d') queueMicrotask(()=>chooseView('3d'))} catch {}
  modal.addEventListener('cancel',e=>{ e.preventDefault(); closeDialog() })
  modal.addEventListener('click',e=>{
    if(e.target!==modal) return
    const box=modal.getBoundingClientRect()
    if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom) closeDialog()
  })
  document.addEventListener('click',e=>{
    const button=e.target.closest('button')
    if(!button || button.disabled) return
    const data=button.dataset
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
      send('mode',data.mode)
      if(fromProgress) revealActivity()
      else window.scrollTo({top:0,behavior:'instant'})
    } else if(data.square){
      if(state.board.locked) return
      cursor=data.square
      send('square',cursor)
    } else if(data.ui) {
      ({library,coach,game,settings,lab,replay,plan,challenges,offline:()=>offlineButton(true),expand:()=>expand(!document.body.classList.contains('expanded')),close:closeDialog})[data.ui]()
    } else if(data.index!==undefined) {
      modal.close()
      send('lesson',Number(data.index))
    } else if(data.promote) {
      modal.close()
      send('promote',data.promote)
    } else if(data.action) {
      if(data.action==='import') return byId('import').click()
      if(modal.open) modal.close()
      send(data.action)
      if(data.action==='reviewDue'||data.action==='continueStudy') revealActivity()
    }
  })
  document.addEventListener('change',e=>{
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
    if(e.target.id!=='new-game') return
    const form=new FormData(e.target)
    modal.close()
    send('newGame',{color:form.get('color'),level:Number(form.get('level'))})
  })
}
export function render(s,dispatch) {
  if(audioOn && !s.play.browsing && state?.board.positionId===s.board.positionId && s.board.ply>state.board.ply){
    moveSound(Object.keys(s.board.pieces).length<Object.keys(state.board.pieces).length,s.board.check)
  }
  const previous=state, inside=byId('panel').contains(document.activeElement)
  state=s
  send=dispatch
  const alert=byId('storage-alert')
  alert.hidden=s.stats.saved&&!s.stats.original
  alert.textContent=s.stats.conflict?'Guardado en pausa por cambios en otra pestaña. Exporta una copia en Progreso.':
    s.stats.blocked?'El perfil necesita recuperación. Abre Progreso para descargar el original o restaurar una copia.':
    !s.stats.saved?'Sin guardado local. Exporta una copia en Progreso antes de cerrar.':
    s.stats.original?'Perfil recuperado. Conservas una copia anterior en Progreso.':''
  if(s.stats.original&&s.stats.saved&&s.mode!=='progress') alert.hidden=true
  if(!squares.length) initialize()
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
    const over=play?s.play.over:s.mode==='learn'?s.lesson.complete:s.puzzle.complete
    const status=s.play.browsing?section('clock','Historial'):over?section('check',play?'Partida terminada':'Completado'):turn(s.board.turn)
    const control=play?tool('undo','undo','Deshacer jugada',s.play.browsing||over||s.play.history.length<=(s.play.color==='b'?1:0)):tool('retry','reset','Reiniciar posición')
    renderToolbar(control,status)
    renderBoard(s.board)
    ;({learn:renderLesson,puzzles:renderPuzzle,play:renderGame})[s.mode](s)
    if(s.trainer.open) update('panel',trainerPanel(s,{icon,esc,uiButton,linkButton}))
    const activity=play?s.play.status:s.mode==='learn'
      ?(over?s.lesson.summary:s.lesson.hint||s.lesson.prompt)
      :over?s.puzzle.explanation:s.puzzle.hint||puzzleTask(s.puzzle).title
    const working=s.trainer.busy?'Comprobando la posición…':s.play.reviewing?'Revisando tu partida…':s.puzzle.assessing?'Comprobando tu alternativa…':s.puzzle.checking?'Comprobando la posición…':
      s.analyzing||s.comparing?'Calculando con Stockfish…':''
    byId('arena-brief').textContent=s.notice?.text || working || s.trainer.report?.text || s.analysis || activity
    if(s.board.promotion&&(!modal.open||modal.dataset.dialog!=='promote')) promote()
    else if(!s.board.promotion&&modal.open&&modal.dataset.dialog==='promote') modal.close()
  }
  setLayout()
  trainerFocus(s,previous,inside)
  if(previous?.play.reviewing&&s.mode==='play'&&s.notice?.kind==='review'&&!modal.open&&
     (inside||document.activeElement===document.body)) {
    byId('panel').querySelector('.review-result')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  const msg=s.mode==='progress'?s.notice?.text||'Mi progreso':byId('arena-brief').textContent
  if(byId('live').textContent!==msg) byId('live').textContent=msg
}
