import {Chess} from './vendor/chess.js'
import {tileAt,coords} from './visuals.js'
import {pieceArt} from './piece-art.js'
import {names,sanEs,endings} from './game.js'
import {tr,language} from './language.js'
import {sameFrame} from './review-board.js'

const san=move=>sanEs(move,language)
const start=tr('Inicio','Start')
const step=(ply,move)=>ply?Math.ceil(ply/2)+(ply%2?'. ':'… ')+san(move):start
const route=uci=>uci.slice(0,2)+'–'+uci.slice(2,4)+(uci[4]?'='+san(uci[4].toUpperCase()):'')
const sides={w:tr('Blancas','White'),b:tr('Negras','Black')}
const symbols={
  first:'M6 5v14M18 5l-8 7 8 7Z',prev:'M15 5l-7 7 7 7',
  next:'M9 5l7 7-7 7',last:'M18 5v14M6 5l8 7-8 7Z',
  mark:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  arrow:'M6 18 19 5m-9 0h9v9M6 20a2 2 0 1 1 0-4 2 2 0 0 1 0 4',
  favorite:'M12 3 15 9l6.6 1-4.8 4.7 1.1 6.6-5.9-3.1-5.9 3.1 1.1-6.6L2.4 10 9 9Z',
  clear:'M4 20h16M9 20l-5-5a2 2 0 0 1 0-3l9-9a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-9 9M8 8l8 8'
}
const actions={
  move:tr('Mover piezas','Move pieces'),mark:tr('Marcar casillas','Mark squares'),arrow:tr('Dibujar flechas','Draw arrows'),
  clear:tr('Borrar marcas y flechas','Clear marks and arrows'),flip:tr('Girar tablero','Flip board'),
  first:tr('Posición inicial','Starting position'),prev:tr('Jugada anterior','Previous move'),
  next:tr('Jugada siguiente','Next move'),last:tr('Posición final','Final position'),
  undo:tr('Deshacer','Undo'),reset:tr('Volver a la partida','Return to game'),
  favorite:tr('Guardar en favoritos','Save to favourites'),stop:tr('Cancelar','Cancel'),
  share:tr('Revisar juntos','Review together'),solo:tr('Seguir a solas','Continue solo'),
  reconnect:tr('Reconectar','Reconnect'),analyze:tr('Analizar posición','Analyse position'),
  moments:tr('Momentos destacados','Highlights'),full:tr('Análisis completo','Full analysis'),
  recover:tr('Abrir a solas','Open privately'),restore:tr('Compartir esta copia','Share this copy'),
  dismissRecovery:tr('Descartar copia','Discard copy'),exit:tr('Atrás','Back')
}
const modes=['move','mark','arrow']
const states={
  connecting:tr('Conectando…','Connecting…'),
  online:tr('Tu rival está en la revisión','Your opponent is in the review'),
  linked:tr('Sincronizado con el servidor. Aquí no se indica si tu rival está presente. Los cambios pueden tardar unos segundos.',
    'Synced with the server. Opponent presence is not shown. Updates can take a few seconds.'),
  reset:tr('La sesión compartida se ha reiniciado. El tablero muestra la posición del servidor.',
    'The shared session has restarted. The board shows the position held by the server.'),
  waiting:tr('Esperando a tu rival. Ya puedes explorar el tablero.','Waiting for your opponent. You can already explore the board.'),
  paused:tr('Sincronización en pausa.','Sync paused.'),
  disconnected:tr('Se ha perdido la conexión','Connection lost'),
  conflict:tr('La posición compartida ha cambiado. Comprueba el tablero antes de continuar.',
    'The shared position has changed. Check the board before continuing.'),
  expired:tr('La revisión compartida ha caducado. Puedes continuar a solas.',
    'This shared review has expired. You can continue on your own.'),
  unavailable:tr('La revisión compartida no está disponible.','Shared review unavailable.')
}

// The board belongs to the study. Only validated UCI moves are offered,
// including each promotion. The original game is never edited here.
export function studyState(s) {
  const writable=!s.shared||!s.pending&&['online','waiting','linked','conflict','reset'].includes(s.connection)
  const reconnect=s.shared&&!s.pending&&['disconnected','paused','expired','unavailable'].includes(s.connection)
  const badge=!s.shared?tr('Revisión individual','Solo review'):
    s.pending?tr('Compartida · Sincronizando…','Shared · Syncing…'):
    s.connection==='online'?tr('Compartida · Rival en línea','Shared · Opponent online'):
    s.connection==='waiting'?tr('Compartida · Esperando a tu rival','Shared · Waiting for opponent'):
    s.connection==='linked'?tr('Sincronizado con el servidor · Sin indicador de presencia','Synced with the server · No presence indicator'):
    s.connection==='expired'?tr('Revisión caducada','Review expired'):
    states[s.connection]??states.unavailable
  const status=s.terminal?endings[s.terminal]:!s.legal.length?
    tr('Fin de la variante · 24 medias jugadas','End of line · 24 plies'):
    (s.turn==='w'?tr('Juegan blancas','White to move'):tr('Juegan negras','Black to move'))+
    (s.check?tr(' · Jaque',' · Check'):'')
  return {
    writable,status,badge,reconnect,
    connection:s.shared?(s.pending?tr('Sincronizando…','Syncing…'):states[s.connection]??states.unavailable):'',
    saved:s.favorites.some(f=>sameFrame(s,f)),
    anchor:step(s.ply,s.original[s.ply-1]),
    line:s.variation.map((move,i)=>i&&(s.ply+i)%2?san(move):step(s.ply+i+1,move)).join(' ')
  }
}

export function studyCursor(sq,key,flipped,ctrl=false) {
  const [x,y]=coords(sq,flipped)
  const target={ArrowLeft:[x-1,y],ArrowRight:[x+1,y],ArrowUp:[x,y-1],ArrowDown:[x,y+1],
    Home:[0,ctrl?0:y],End:[7,ctrl?7:y]}[key]
  if(!target)return null
  return target.some(v=>v<0||v>7)?sq:tileAt(target[1]*8+target[0],flipped).sq
}

// The ink shares the exact viewBox of the squares. Use a single shape
// instead of marker IDs, which can resolve to a different SVG on the page.
export function studyArrows(arrows,flipped) {
  return arrows.map(path=>{
    if(!/^[a-h][1-8][a-h][1-8]$/.test(path))return ''
    const [x,y]=coords(path.slice(0,2),flipped),[u,v]=coords(path.slice(2),flipped)
    const length=Math.hypot(u-x,v-y)*100
    if(!length)return ''
    const angle=Math.atan2(v-y,u-x)*180/Math.PI
    return `<path transform="translate(${x*100+50} ${y*100+50}) rotate(${angle})" d="M12 -8H${length-43}V-22L${length-7} 0 ${length-43} 22V8H12A8 8 0 0 1 12 -8Z"/>`
  }).join('')
}

export function studyLayout(icon) {
  const art=name=>symbols[name]?`<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="${symbols[name]}"/></svg>`:icon(name)
  const button=(name,glyph=name,cls='study-icon')=>`<button type="button" class="${cls}" data-study="${name}" title="${actions[name]}"
    aria-label="${actions[name]}">${glyph?art(glyph):''}${cls==='study-icon'?'':actions[name]}</button>`
  return `<div class="study-layout">
    <div class="study-left">
      <div class="study-bar">
        ${button('exit','close','study-back')}
        <div class="study-tools" role="group" aria-label="${tr('Herramientas de tablero','Board tools')}">
          ${button('move','play')}${button('mark')}${button('arrow')}${button('clear')}${button('flip')}
        </div>
      </div>
      <div class="study-badge"><span role="status"></span></div>
      <div class="study-canvas">
        <div class="study-board" role="grid" aria-label="${tr('Tablero del estudio','Review board')}" aria-describedby="study-instructions"></div>
        <svg class="study-ink" viewBox="0 0 800 800" aria-hidden="true"><g></g><g class="study-preview"></g></svg>
        <section class="study-promote" hidden aria-labelledby="study-choice">
          <h2 id="study-choice">${tr('Elige la promoción','Choose a promotion')}</h2>
          <div></div><button type="button" data-study="dismiss">${actions.stop}</button>
        </section>
      </div>
      <p class="sr" id="study-instructions">${tr(
        'Usa las flechas para recorrer el tablero. Pulsa Intro o espacio para seleccionar una pieza y su destino. Con Av Pág y Re Pág recorres la partida original.',
        'Move around with the arrow keys. Press Enter or Space to select a piece and its destination. Page Up and Page Down step through the original game.')}</p>
      <div class="study-line" hidden><p><strong>${tr('Variante','Variation')}</strong> <bdi dir="ltr"></bdi></p>
        <div>${button('undo','undo','secondary')}${button('reset','reset','secondary')}</div>
      </div>
      <div class="study-travel" role="group" aria-label="${tr('Recorrer la partida original','Browse original game')}">
        ${button('first')}${button('prev')}<div class="study-ply" aria-live="polite"></div>${button('next')}${button('last')}
      </div>
      <div class="study-feedback" role="status" aria-atomic="true"></div>
      <p class="study-key" hidden></p>
    </div>
    <div class="study-notes">
      <header class="study-heading">
        <div class="study-title"><p class="study-result"></p><h1 tabindex="-1"></h1></div>
        ${button('share','friends','secondary')}${button('solo','play','secondary')}
      </header>
      <div class="study-network" hidden>
        <div><p role="status"></p>${button('reconnect','reset','secondary')}</div>
        <small>${tr('Para ver las mismas jugadas y dibujos, los dos debéis abrir «Revisar juntos». Abrir un favorito cambia el tablero de los dos. El diagrama compartido es temporal.',
          'Both players must open “Review together” to see the same moves and drawings. Opening a favourite changes the board for both players. The shared diagram is temporary.')}</small>
      </div>
      <p class="study-alert" role="alert"></p>
      <p class="study-storage" role="status"></p>
      <section class="study-recovery" hidden aria-labelledby="study-recovery-title">
        <h2 id="study-recovery-title">${tr('Copia local de la revisión compartida','Local copy of the shared review')}</h2>
        <p class="study-copy" dir="ltr"></p>
        <small class="study-copy-hint"></small>
        <div>${button('recover','','secondary')}${button('restore','friends','secondary')}
          ${button('dismissRecovery','','study-text')}</div>
      </section>
      <section class="study-original" aria-labelledby="study-original-title">
        <div><h2 id="study-original-title">${tr('Partida original','Original game')}</h2>${button('favorite')}</div>
        <div class="study-history" role="group" aria-labelledby="study-original-title"></div>
      </section>
      <section class="study-engine" aria-label="Stockfish">
        ${button('analyze','search','primary')}
        <p class="study-analysis" role="status"></p>
        <div class="study-query">
          <div>${button('moments','target','secondary')}
            <small id="study-examples">${tr('Hasta tres ejemplos. Puede haber errores fuera de esta selección.',
              'Up to three examples. Other mistakes may not be shown.')}</small></div>
          <div>${button('full','list','secondary')}
            <small id="study-all">${tr('Revisa las jugadas de ambos bandos. Puede tardar varios minutos.',
              'Reviews moves by both sides. May take several minutes.')}</small></div>
        </div>
        <div class="study-busy" hidden><div><p role="status"></p>
          <progress aria-label="${tr('Progreso del análisis','Analysis progress')}"></progress></div>
          ${button('stop','close','secondary')}</div>
        <div class="sr study-announcement" role="status"></div>
        <div class="study-moments"></div>
      </section>
      <details class="study-saved">
        <summary>${art('favorite')}${tr('Mis favoritos','My favourites')} <span></span></summary>
        <small>${tr('La estrella guarda esta posición, su variante y tus dibujos en este navegador. Vuelve a pulsarla para quitarla.',
          'The star saves this position, its line and your drawings in this browser. Press it again to remove it.')}</small>
        <div></div>
      </details>
      <details class="study-help">
        <summary>${icon('guide')}${tr('Cómo usar el estudio','Using the study')}</summary>
        <p>${tr('Elige una jugada para ver la posición que dejó. Después mueve una pieza para probar una variante. El resultado original se mantiene.',
          'Choose a move to see the position after it. Then move a piece to try a variation. The original result stays unchanged.')}</p>
        <p>${tr('Usa el círculo para señalar una casilla o la flecha para unir dos. También puedes pulsar o arrastrar con el botón derecho. Repite el gesto para borrar.',
          'Use the circle to mark a square or the arrow to connect two squares. You can also right-click or drag with the right mouse button. Repeat to erase.')}</p>
        <p>${tr('Las flechas del teclado recorren el tablero. Intro selecciona una casilla. Re Pág y Av Pág recorren la partida. Esc cancela la selección.',
          'Arrow keys move around the board. Enter selects a square. Page Up and Page Down step through the game. Escape clears a selection.')}</p>
        <p class="study-mcp" hidden>${tr('WebMCP disponible. Con esta página abierta en ChatGPT, pídele que te explique la posición o que señale una idea. Las marcas de ChatGPT son privadas.',
          'WebMCP available. With this page open in ChatGPT, ask it to explain the position or highlight an idea. ChatGPT marks are private.')}</p>
      </details>
      <small class="study-privacy">${tr('Tu rival no ve tus análisis de Stockfish, tu lista de favoritos ni las marcas de ChatGPT.',
        'Your opponent cannot see your Stockfish analysis, favourites list or ChatGPT marks.')}</small>
    </div>
  </div>`
}

// Render a bounded page for old games. Paging is local to the reader until
// they pick a move. First/last remain available at every position.
const pageSize=48
export function studyHistory(s,page,esc) {
  const jump=(n,label)=>`<button type="button" data-study="jump" data-index="${n}" aria-label="${esc(step(n,s.original[n-1]))}">${esc(label)}</button>`
  let html=page?`<button type="button" data-study="older">${tr('Anteriores','Earlier')}</button>`:jump(0,start)
  for(let i=page;i<Math.min(s.original.length,page+pageSize);i+=2) {
    html+=`<span><small>${1+i/2}.</small>${jump(i+1,san(s.original[i]))}${s.original[i+1]?jump(i+2,san(s.original[i+1])):''}</span>`
  }
  if(page+pageSize<s.original.length)html+=`<button type="button" data-study="later">${tr('Siguientes','Later')}</button>`
  return html
}

const findings={
  allowsMate:tr('Permite mate en una','Allows mate in one'),
  missedMate:tr('Mate en una omitido','Missed mate in one'),
  mate:tr('Jaque mate','Checkmate'),
  mistake:tr('Stockfish encuentra una mejora','Stockfish found an improvement')
}
function examples(list,esc) {
  if(!list.length)return ''
  return `<small>${tr('Elige una jugada para ver la posición anterior.',
    'Pick a move to see the position before it.')}</small>`+list.map(m=>{
    const alternative=m.best&&m.best!==m.played&&m.kind!=='mate'
    const kind=Object.hasOwn(findings,m.kind)?m.kind:'example'
    const label=findings[kind]||(alternative?tr('Idea alternativa','Alternative idea'):tr('Revisar','Review'))
    const idea=alternative?`<bdi>${esc(san(m.best))}</bdi>`:''
    return `<button type="button" class="study-example ${kind}" data-study="moment" data-index="${esc(m.ply)}">
      <strong dir="ltr">${esc(step(m.ply+1,m.played))}</strong>
      <span>${label}${idea&&kind==='example'?' · '+idea:''}</span>
      <small>${esc(m.text)}</small>
      ${idea&&kind!=='example'?`<span class="study-idea">${tr('Alternativa','Alternative')} · ${idea}</span>`:''}</button>`
  }).join('')
}
export function studyMoments(s,esc) {
  if(!s.moments)return ''
  const note=s.moments.length?
    tr('Hasta tres ejemplos elegidos por mates, promociones, capturas y jaques. Puede haber otros errores.',
      'Up to three examples selected for mates, promotions, captures and checks. Other mistakes may not be shown.'):
    tr('La revisión no destacó ningún momento.','The review did not identify a highlight.')
  return `<h2>${actions.moments}</h2><p>${note}</p>`+examples(s.moments,esc)
}

export function studyReport(s,esc) {
  if(!s.report)return ''
  const {reviewed,total,uncertain,items,truncated}=s.report
  const coverage=tr('Decisiones valoradas · '+reviewed+' de '+total,'Decisions evaluated · '+reviewed+' of '+total)
  const unclear=uncertain?tr(' · '+uncertain+' sin valoración concluyente',' · '+uncertain+' inconclusive'):''
  const limit=tr('La búsqueda breve de Stockfish puede pasar por alto otros errores.',
    'A short Stockfish search may miss other mistakes.')
  const note=truncated?tr('Se muestran '+items.length+' ejemplos seleccionados. ','Showing '+items.length+' selected examples. '):
    items.length?'':tr('No se seleccionaron ejemplos. ','No examples were selected. ')
  return `<h2>${actions.full}</h2><p class="study-coverage">${esc(coverage+unclear)}</p>
    <p>${esc(note+limit)}</p>${examples(items,esc)}`
}

function frameLabel(f,original) {
  const anchor=step(f.ply,original[f.ply-1])
  const line=f.line.length?' · '+f.line.map(route).join(' '):''
  return [anchor+line,[...f.marks,...f.arrows.map(route)].join(', ')]
}

export function mountReview(root,{send,icon,esc}) {
  root.innerHTML=studyLayout(icon)
  const get=selector=>root.querySelector(selector)
  const part=name=>get('.study-'+name)
  const btn=name=>get('[data-study="'+name+'"]')
  const board=part('board'),ink=part('ink'),history=part('history')
  const promotion=part('promote'),notes=part('notes')
  const life=new AbortController()
  const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal:life.signal})
  const reconnect=btn('reconnect')
  // Keep one live control and move it next to the board on stacked layouts.
  const small=window.matchMedia?.('(max-width:52rem)')
  const wide=window.matchMedia?.('(min-width:32rem) and (max-height:34rem) and (orientation:landscape)')
  function placeControls() {
    const parent=small?.matches&&!wide.matches?part('badge'):get('.study-network>div')
    const focused=document.activeElement
    const line=part('line')
    if(reconnect.parentNode!==parent)parent.append(reconnect)
    if(wide.matches&&line.parentNode!==notes)part('network').after(line)
    else if(!wide.matches&&line.parentNode===notes)part('travel').before(line)
    if(focused===reconnect||line.contains(focused))focused.focus({preventScroll:true})
  }
  if(small&&wide) {
    placeControls()
    listen(small,'change',placeControls)
    listen(wide,'change',placeControls)
  }
  btn('moments').setAttribute('aria-describedby','study-examples')
  btn('full').setAttribute('aria-describedby','study-all')
  const cells=[]
  for(let row=0;row<8;row++) {
    const group=document.createElement('div')
    group.setAttribute('role','row')
    for(let i=0;i<8;i++) {
      const cell=document.createElement('button')
      cell.type='button'
      cell.setAttribute('role','gridcell')
      group.append(cell)
      cells.push(cell)
    }
    board.append(group)
  }
  let s,model,position,selected,focus,choices,drag,ignoreClick=false,tool='move',page=0
  let pieces=[],historySource,previousPly,fen,requested='full'
  function cellOf(sq) {
    const [x,y]=coords(sq,s.flipped)
    return cells[y*8+x]
  }
  function focusOn(sq,move=false) {
    if(focus)cellOf(focus).tabIndex=-1
    focus=sq
    const cell=cellOf(sq)
    cell.tabIndex=0
    if(move)cell.focus({preventScroll:true})
  }
  function text(el,value) {
    if(el.textContent!==value)el.textContent=value
  }
  function feedback(message='') {
    const note=choices?tr('Elige una pieza para la promoción.','Choose a promotion piece.'):
      tool==='arrow'?(selected?
      tr('Flecha desde '+selected+'. Elige el destino.','Arrow from '+selected+'. Choose the destination.'):
      tr('Elige dos casillas para dibujar una flecha.','Choose two squares to draw an arrow.')):
      tool==='mark'?tr('Pulsa una casilla para marcarla o desmarcarla.','Select a square to mark or unmark it.'):
      selected?tr('Pieza en '+selected+'. Elige el destino.','Piece on '+selected+'. Choose the destination.'):
      s.terminal?tr('Retrocede para probar otra jugada.','Step back to try another move.'):
      !s.line.length?tr('Mueve una pieza para probar una variante.','Move a piece to try a variation.'):''
    text(part('feedback'),message||(model.writable?note:''))
  }
  function draw() {
    const targets=selected&&tool==='move'?s.legal.filter(m=>m.startsWith(selected)).map(m=>m.slice(2,4)):[]
    const focused=board.contains(document.activeElement)
    const markLabels=[]
    board.dataset.tool=tool
    for(const [i,cell] of cells.entries()) {
      const {pos,sq,file,rank}=tileAt(i,s.flipped)
      const p=pieces[pos],pic=p?p.color+p.type.toUpperCase():null
      const checked=s.check&&p?.type==='k'&&p.color===s.turn
      const target=targets.includes(sq),chosen=sq===selected
      const last=s.last.includes(sq)
      const mark=s.marks.includes(sq),analysis=s.analysisMarks?.includes(sq),privateMark=s.privateMarks?.includes(sq)
      const name=p?tr(names[p.type]+(p.color==='w'?' de blancas':' de negras'),sides[p.color]+' '+names[p.type]):tr('vacía','empty')
      const tags=[sq,name,checked&&tr('jaque','check'),last&&tr('última jugada','last move'),
        target&&tr('destino','target'),mark&&tr('marcada','marked'),analysis&&'Stockfish',privateMark&&'ChatGPT']
      for(const path of s.arrows)if(path.startsWith(sq))tags.push(tr('flecha a ','arrow to ')+path.slice(2))
      cell.className=['sq',(i+Math.floor(i/8))%2?'dark':'light',chosen&&'selected',checked&&'check',last&&'last',
        target&&(p?'capture':'target'),mark&&'study-ring',analysis&&'study-engine-mark',privateMark&&'study-private',
        model.writable&&s.legal.some(m=>m.startsWith(sq))&&'study-movable'].filter(Boolean).join(' ')
      if(cell.dataset.studySquare!==sq||cell._pic!==pic) {
        cell.dataset.studySquare=sq
        cell.innerHTML=(pic?`<img draggable="false" alt="" src="${pieceArt[pic]}">`:'')+
          (i%8===0?`<span aria-hidden="true" class="rank">${rank}</span>`:'')+
          (i>=56?`<span aria-hidden="true" class="file">${file}</span>`:'')
        cell._pic=pic
      }
      cell.tabIndex=sq===focus?0:-1
      cell.setAttribute('aria-label',tags.filter(Boolean).join(', '))
      cell.setAttribute('aria-selected',String(chosen))
    }
    if(focused)focusOn(focus,true)
    ink.firstElementChild.innerHTML=studyArrows(s.arrows,s.flipped)
    for(const [source,marks] of [['Stockfish',s.analysisMarks],['ChatGPT',s.privateMarks]]) {
      if(marks?.length)markLabels.push(source+' · '+marks.join(', '))
    }
    part('key').hidden=!markLabels.length
    text(part('key'),markLabels.join('   /   '))
    for(const mode of modes)btn(mode).setAttribute('aria-pressed',String(mode===tool))
    feedback()
  }
  function disable(el,value) {
    // Keep focus while an in-flight shared change disables navigation.
    el.setAttribute('aria-disabled',String(Boolean(value)))
  }
  function renderHistory() {
    const priorButton=history.contains(document.activeElement)
    const changed=s.ply!==previousPly
    const source=studyHistory(s,page,esc)
    if(source!==historySource) {
      history.innerHTML=historySource=source
      history.scrollTop=0
    }
    const jumps=[...history.querySelectorAll('[data-study="jump"]')]
    const active=jumps.find(el=>Number(el.dataset.index)===s.ply)
    for(const el of jumps) {
      el.tabIndex=el===(active??jumps[0])?0:-1
      if(el===active)el.setAttribute('aria-current','step')
      else el.removeAttribute('aria-current')
      disable(el,!model.writable)
    }
    const current=active||jumps[0]
    if(priorButton&&(changed||!history.contains(document.activeElement)))current?.focus({preventScroll:true})
    if(active&&changed) {
      const y=active.offsetTop
      if(y<history.scrollTop||y+active.offsetHeight>history.scrollTop+history.clientHeight)
        history.scrollTop=Math.max(0,y-(history.clientHeight-active.offsetHeight)/2)
    }
  }
  function replace(el,html) {
    if(el._source===html)return
    const previous=el.contains(document.activeElement)?document.activeElement.dataset.index:null
    el.innerHTML=el._source=html
    if(previous!=null)(el.querySelector('[data-index="'+previous+'"]')||btn('favorite')).focus({preventScroll:true})
  }
  function privateCopy() {
    text(part('storage'),s.storageWarning?tr(
      'No se pudo guardar la copia en este navegador. Podrías perderla al cerrar esta página.',
      'This browser could not save the copy. It may be lost when you close this page.'):'')
    part('recovery').hidden=!s.recovery
    const publish=s.shared&&model.writable&&!!s.recovery
    btn('restore').hidden=!publish
    for(const action of ['recover','dismissRecovery'])disable(btn(action),s.pending||!s.recovery)
    if(!s.recovery) {
      text(part('copy'),'')
      return
    }
    text(part('copy'),frameLabel(s.recovery,s.original).filter(Boolean).join(' · '))
    text(part('copy-hint'),publish?
      tr('Abrir a solas te saca de la revisión conjunta. Compartir la copia sustituye el diagrama de los dos.',
        'Opening privately leaves the shared review. Sharing this copy replaces the diagram for both players.'):
      tr('Puedes recuperar esta copia solo en este navegador durante un máximo de siete días. Abrirla no cambia el tablero compartido.',
        'You can recover the copy in this browser for up to seven days. Opening it leaves the shared board unchanged.'))
  }
  function showAnalysis() {
    part('busy').hidden=!s.busy
    const name=s.busy==='full'?actions.full:s.busy==='moments'?actions.moments:tr('Analizando…','Analysing…')
    text(get('.study-busy p'),s.busy?s.preparing||name+(s.progress?' · '+s.progress:''):'')
    const progress=get('.study-busy progress'),count=/^(\d+)\s*\/\s*(\d+)$/.exec(s.progress)
    progress.setAttribute('aria-label',s.preparing||name)
    if(count&&Number(count[2])>0) {
      progress.max=Number(count[2])
      progress.value=Number(count[1])
    } else progress.removeAttribute?.('value')
    disable(btn('analyze'),s.helpBlocked||s.busy||s.terminal||s.pending)
    const visible=s.helpBlocked?null:s.report&&(requested==='full'||!s.moments)?'full':s.moments?'moments':null
    for(const action of ['moments','full']) {
      disable(btn(action),s.helpBlocked||s.busy||!s.original.length||s.pending)
      btn(action).setAttribute('aria-pressed',String(visible===action))
    }
    text(part('analysis'),s.helpBlocked?s.helpNotice:s.analysis||'')
    text(part('announcement'),!s.busy&&visible?actions[visible]+tr(' · Disponible',' · Ready'):'')
    replace(part('moments'),s.helpBlocked?'':visible==='full'?studyReport(s,esc):studyMoments(s,esc))
    for(const el of notes.querySelectorAll('[data-study="moment"]')) {
      if(Number(el.dataset.index)===s.ply&&!s.line.length)el.setAttribute('aria-current','step')
      else el.removeAttribute('aria-current')
      disable(el,!model.writable)
    }
  }
  function side() {
    text(get('h1'),s.shared?tr('Revisión conjunta','Shared review'):tr('Estudio de partida','Game study'))
    text(part('result'),tr('Jugaste con ','You played ')+(language==='es'?sides[s.color].toLowerCase():sides[s.color])+' · '+s.result)
    text(get('.study-badge span'),model.badge)
    part('badge').classList.toggle('shared',s.shared&&model.writable)
    btn('share').hidden=s.shared
    btn('solo').hidden=!s.shared
    part('network').hidden=!s.shared
    text(get('.study-network p'),model.connection)
    reconnect.hidden=!model.reconnect
    text(part('alert'),s.error||'')
    privateCopy()
    renderHistory()
    const saved=btn('favorite')
    saved.title=model.saved?tr('Quitar de favoritos','Remove from favourites'):actions.favorite
    saved.setAttribute('aria-label',saved.title)
    saved.setAttribute('aria-pressed',String(model.saved))
    disable(saved,s.pending)
    text(get('.study-saved summary span'),s.favorites.length+' / 8')
    replace(get('.study-saved div'),s.favorites.map((f,i)=>{
      const [label,ink]=frameLabel(f,s.original)
      return `<button type="button" data-study="load" data-index="${i}" aria-pressed="${sameFrame(f,s)}">
        <bdi dir="ltr">${esc(label)}</bdi>${ink?`<small>${esc(ink)}</small>`:''}</button>`
    }).join(''))
    part('mcp').hidden=s.helpBlocked||!s.mcp
    for(const el of notes.querySelectorAll('[data-study="load"]'))disable(el,!model.writable)
    showAnalysis()
  }
  function render(next) {
    if(life.signal.aborted)return
    const priorJob=s?.busy
    s=next
    model=studyState(s)
    const key=[s.fen,s.ply,...s.line,s.flipped,s.shared,model.writable].join('/')
    const restore=promotion.contains(document.activeElement)
    const active=document.activeElement
    const lineButton=part('line').contains(active)
    if(position!==key) {
      clearDrag()
      selected=choices=null
      promotion.hidden=true
      board.inert=false
      if(fen!==s.fen) {
        pieces=new Chess(s.fen).board().flat()
        fen=s.fen
      }
      position=key
    }
    if(!focus)focus=s.last.at(-1)||(s.flipped?'e7':'e2')
    const visiblePly=s.ply+s.line.length
    const current=step(visiblePly,s.history[visiblePly-1])
    const label=part('ply')
    if(!label.firstChild)label.innerHTML='<bdi dir="ltr"></bdi><small class="study-short" aria-hidden="true"></small><small class="study-status"></small>'
    text(label.firstElementChild,current)
    text(label.lastElementChild,model.status)
    const brief=s.terminal?s.terminal==='checkmate'?model.status:tr('Tablas','Draw'):
      !s.legal.length?tr('Fin de variante','End of line'):sides[s.turn]+(s.check?tr(' · Jaque',' · Check'):'')
    text(part('short'),brief)
    part('line').hidden=!s.line.length
    const line=get('.study-line p')
    if(line.lastElementChild.textContent!==model.line) {
      text(line.lastElementChild,model.line)
      line.scrollTop=line.scrollHeight
    }
    if(s.ply!==previousPly)page=Math.max(0,Math.floor((s.ply-1)/pageSize)*pageSize)
    for(const action of ['first','prev','next','last',...modes,'clear','reset','undo']) {
      const boundary=['first','prev'].includes(action)?s.ply===0:['last','next'].includes(action)?s.ply===s.original.length:
        action==='clear'?!s.marks.length&&!s.arrows.length&&!s.privateMarks?.length&&!s.analysisMarks?.length:false
      disable(btn(action),boundary||!model.writable)
    }
    draw()
    side()
    previousPly=s.ply
    if(restore&&promotion.hidden||lineButton&&!s.line.length||active===reconnect&&reconnect.hidden||
      !s.recovery&&part('recovery').contains(active))focusOn(focus,true)
    else if(active===btn('share')&&s.shared)btn('solo').focus({preventScroll:true})
    else if(active===btn('solo')&&!s.shared)btn('share').focus({preventScroll:true})
    else if(active===btn('stop')&&!s.busy&&priorJob)btn(priorJob==='analysis'?'analyze':priorJob).focus({preventScroll:true})
  }
  function cancel() {
    clearDrag()
    choices=selected=null
    promotion.hidden=true
    board.inert=false
    tool='move'
    draw()
  }
  function change(action,value) {
    if(!model.writable)return
    clearDrag()
    selected=null
    if(choices)cancel()
    if(action==='jump'||action==='move'||action==='load'||action==='reset')tool='move'
    send(action,value)
  }
  function move(from,to) {
    const legal=s.legal.filter(m=>m.slice(0,4)===from+to)
    if(legal.length===1)return change('move',legal[0])
    if(!legal.length) {
      selected=from
      draw()
      return feedback(tr('Elige un destino legal para la pieza de ','Choose a legal destination for the piece on ')+from+'.')
    }
    choices=legal
    const buttons=get('.study-promote div')
    buttons.innerHTML=['q','r','b','n'].filter(p=>choices.includes(from+to+p)).map(p=>
      `<button type="button" data-study="promote" data-piece="${p}"><img alt="" src="${pieceArt[s.turn+p.toUpperCase()]}">
        <span>${names[p][0].toUpperCase()+names[p].slice(1)}</span></button>`).join('')
    board.inert=true
    promotion.hidden=false
    feedback()
    buttons.firstElementChild.focus({preventScroll:true})
  }
  function pick(sq) {
    if(!model.writable||choices)return
    if(tool==='mark')return change('mark',sq)
    if(selected===sq)selected=null
    else if(tool==='arrow') {
      if(selected)return change('arrow',selected+sq)
      selected=sq
    } else if(s.legal.some(m=>m.startsWith(sq)))selected=sq
    else if(selected)return move(selected,sq)
    else if(s.legal.length)return feedback(tr('Elige una pieza que pueda moverse.','Choose a piece that can move.'))
    draw()
  }
  function navigate(action) {
    const ply={first:0,last:s.original.length,prev:s.ply-1,next:s.ply+1}[action]
    if(ply!==undefined&&ply>=0&&ply<=s.original.length)change('jump',ply)
  }
  listen(root,'click',e=>{
    const button=e.target.closest('button')
    if(!button||!s)return
    e.stopPropagation()
    if((e.detail&&ignoreClick)||button.getAttribute('aria-disabled')==='true')return
    const {study:action,studySquare:sq,index,piece}=button.dataset
    if(sq) {focusOn(sq);return pick(sq)}
    if(action==='dismiss'){cancel();return focusOn(focus,true)}
    if(action==='promote') {
      const choice=choices?.find(m=>m[4]===piece)
      if(choice) {
        change('move',choice)
        focusOn(focus,true)
      }
      return
    }
    if(choices)cancel()
    if(modes.includes(action)) {
      selected=null
      tool=tool===action?'move':action
      return draw()
    }
    if(['older','later'].includes(action)) {
      page+=action==='later'?pageSize:-pageSize
      return renderHistory()
    }
    if(['jump','moment','load'].includes(action)) {
      // Another tab can prepend or remove a favorite between render and click.
      // Explicitly choose the diagram printed on the button, never a live index.
      if(action==='load') change('load',s.favorites[Number(index)])
      else change('jump',Number(index))
      // Reveal the board for a deliberate local choice on small screens.
      // An incoming edit must never pull a reader out of the notes.
      if(e.detail && board.getBoundingClientRect().top<0) board.scrollIntoView?.({block:'center'})
      return
    }
    if(['undo','reset','clear'].includes(action))return change(action)
    if(['recover','restore','dismissRecovery'].includes(action)) {
      if(!s.recovery||s.pending||action==='restore'&&(!s.shared||!model.writable))return
      return send(action,s.recovery)
    }
    if(action==='moments'||action==='full') {
      if(s.busy||s.pending||!s.original.length)return
      requested=action
      if(action==='moments'?s.moments:s.report)return showAnalysis()
      return send(action)
    }
    if(action==='reconnect'&&!model.reconnect)return
    if(['flip','favorite','share','solo','reconnect','analyze','stop','exit'].includes(action))return send(action)
    navigate(action)
  })
  listen(board,'focusin',e=>{if(e.target.dataset.studySquare)focusOn(e.target.dataset.studySquare)})
  listen(root,'keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.altKey||!s)return
    if(e.key==='Escape'&&(selected||drag||choices||tool!=='move')) {
      e.preventDefault()
      cancel()
      return focusOn(focus,true)
    }
    if(choices)return
    if(e.key==='PageUp'||e.key==='PageDown') {
      e.preventDefault()
      return navigate(e.key==='PageUp'?'prev':'next')
    }
    const key=e.key
    if(history.contains(e.target)&&key.startsWith('Arrow')) {
      const list=[...history.querySelectorAll('button')]
      const target=list[list.indexOf(e.target)+(['ArrowLeft','ArrowUp'].includes(key)?-1:1)]
      e.preventDefault()
      return target?.focus()
    }
    if(!board.contains(e.target))return
    const next=studyCursor(focus,key,s.flipped,e.ctrlKey)
    if(next) {
      e.preventDefault()
      focusOn(next,true)
    }
  })
  function clearDrag() {
    if(!drag)return
    const {cell,id,ghost,over}=drag
    drag=null
    ghost?.remove()
    over?.classList.remove('drag-over')
    cell.classList.remove('drag-origin')
    ink.lastElementChild.replaceChildren()
    if(cell.hasPointerCapture(id))cell.releasePointerCapture(id)
  }
  function under(x,y) {
    const r=board.getBoundingClientRect()
    const file=Math.floor(8*(x-r.left)/r.width),rank=Math.floor(8*(y-r.top)/r.height)
    return file>=0&&file<8&&rank>=0&&rank<8?cells[file+8*rank]:null
  }
  listen(root,'pointerdown',e=>{
    ignoreClick=false
    if(!s||!e.isPrimary||drag||choices||!model.writable||![0,2].includes(e.button))return
    const cell=e.target.closest('[data-study-square]')
    if(!cell)return
    const from=cell.dataset.studySquare,right=e.button===2
    const arrow=right||tool==='arrow'
    if(!arrow&&(tool!=='move'||!s.legal.some(m=>m.startsWith(from))))return
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,cell,from,arrow,right}
    cell.setPointerCapture(e.pointerId)
  })
  listen(board,'contextmenu',e=>e.preventDefault())
  listen(board,'pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return
    if(!drag.started&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return
    drag.started=true
    if(!drag.arrow) {
      if(!drag.ghost) {
        const ghost=drag.ghost=drag.cell.querySelector('img').cloneNode()
        ghost.className='drag-piece'
        ghost.style.width=drag.cell.getBoundingClientRect().width+'px'
        document.body.append(ghost)
        drag.cell.classList.add('drag-origin')
      }
      drag.ghost.style.transform=`translate3d(${e.clientX}px,${e.clientY}px,0) translate(-50%,-50%)`
    }
    const over=under(e.clientX,e.clientY)
    if(over!==drag.over) {
      drag.over?.classList.remove('drag-over')
      drag.over=over
      over?.classList.add('drag-over')
      if(drag.arrow)ink.lastElementChild.innerHTML=over?studyArrows([drag.from+over.dataset.studySquare],s.flipped):''
    }
  })
  listen(board,'pointerup',e=>{
    if(!drag||e.pointerId!==drag.id)return
    const {from,started,arrow,right}=drag
    clearDrag()
    if(!started&&!right)return
    ignoreClick=true
    const to=under(e.clientX,e.clientY)?.dataset.studySquare
    if(!to)return
    if(arrow)return from===to?change('mark',from):change('arrow',from+to)
    if(from!==to) {
      focusOn(to,true)
      move(from,to)
    }
  })
  listen(board,'pointercancel',clearDrag)
  listen(board,'lostpointercapture',clearDrag)
  listen(window,'blur',clearDrag)
  function destroy() {
    life.abort()
    clearDrag()
    root.replaceChildren()
  }
  return {render,destroy}
}
