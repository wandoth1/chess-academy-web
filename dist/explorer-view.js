import {explorerStudy,findGames,local,tabs} from './explorer-study.js'
import {masterGames} from './master-games.js'
import {searchOpenings,explorePosition} from './explorer.js'
import {endings,names,sanEs,standard} from './game.js'
import {tr,language} from './language.js'
import {tileAt} from './visuals.js'
import {pieceArt} from './piece-art.js'
import {dialogPointerGuard} from './drag.js'

const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const labels={
  openings:tr('Aperturas','Openings'),games:tr('Partidas históricas','Historic games'),guess:tr('Juega como un maestro','Play like a master'),
  close:tr('Cerrar','Close'),flip:tr('Girar tablero','Flip board'),first:tr('Volver al inicio','Back to start'),
  prev:tr('Jugada anterior','Previous move'),next:tr('Siguiente jugada','Next move'),last:tr('Ir al final','Go to end'),
  initial:tr('Posición inicial','Starting position'),library:tr('Ver catálogo','Browse collection'),
  dismiss:tr('Cerrar lista','Close list'),search:tr('Buscar','Search')
}
const paths={
  explorer:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16.7 7.3l-2.9 6.5-6.5 2.9 2.9-6.5Z',
  close:'m6 6 12 12M6 18 18 6',dismiss:'m6 6 12 12M6 18 18 6',
  flip:'M3 5h18M3 19h18M9 10l3-4 3 4m-6 4 3 4 3-4',
  first:'M6 5v14M18 5l-8 7 8 7Z',prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',last:'M18 5v14M6 5l8 7-8 7Z',
  library:'M4 4v16m5-16v16m4-16v16m3-15 4 14',search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  hint:'M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9ZM10 21h4',
  branch:'M6 4v16M6 14c0-6 12-1 12-9M3 4a3 3 0 1 0 6 0 3 3 0 1 0-6 0ZM15 4a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z'
}
const icon=id=>`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[id]}"/></svg>`
const control=(id,label=labels[id],disabled=false)=>`<button type="button" class="x-icon" data-x="${id}" aria-label="${esc(label)}" title="${esc(label)}"${disabled?' disabled':''}>${icon(id)}</button>`
const action=(id,label,style='plain',glyph='')=>`<button type="button" data-x="${id}" class="${style}">${glyph?icon(glyph):''}${esc(label)}</button>`
const players=g=>esc(g.white)+' – '+esc(g.black)
const place=g=>esc(g.event)+' · '+esc(g.year)
const step=(i,n)=>i+tr(' de ',' of ')+n
const empty=`<p class="x-empty">${tr('Sin coincidencias. Prueba con otro nombre.','No matches. Try another name.')}</p>`
const boardHelp=tr('Usa las flechas para recorrer el tablero. Intro o espacio elige pieza y destino. Re Pág y Av Pág retroceden y avanzan.',
  'Use arrow keys to navigate. Enter or Space selects the piece and destination. Page Up and Page Down go back and forward.')
const guessExplanation=tr('La partida sirve de referencia. Puede haber otras buenas jugadas.',
  'The game is a reference. Other moves may be good too.')

function layout() {
  return `<header class="x-head">
    <h2 id="x-name">${icon('explorer')}${tr('Explorar','Explore')}</h2>
    <div role="tablist" aria-label="${tr('Contenido','Content')}">${tabs.map(id=>`<button type="button" role="tab" id="x-${id}" aria-controls="x-work" data-x-tab="${id}">${labels[id]}</button>`).join('')}</div>
    ${control('close')}
  </header>
  <div id="x-work" role="tabpanel">
    <div class="x-stage">
      <div class="x-tools"><span class="turn" role="status"></span>${action('initial',labels.initial,'x-link')}
        ${action('picker',tr('Biblioteca','Library'),'x-link','library')}${control('flip')}</div>
      <div class="x-frame">
        <div class="x-board" role="grid" aria-label="${tr('Tablero del explorador','Explorer board')}" aria-describedby="x-help"></div>
        <div class="x-promote" hidden role="group" aria-labelledby="x-promote-title"></div>
      </div>
      <p class="sr" id="x-help">${boardHelp}</p><p class="sr" id="x-readout" role="status" aria-atomic="true"></p>
      <div class="x-travel" role="group" aria-label="${tr('Navegación','Navigation')}"></div>
    </div>
    <div class="x-side">
      <div class="x-search"><label>${icon('search')}<input type="search" autocomplete="off" maxlength="96" aria-controls="x-content"></label>
        <span></span></div>
      <div id="x-content"></div>
    </div>
  </div>`
}
export function explorerList(tab,text='') {
  const opening=tab==='openings',guess=tab==='guess'
  const found=opening?searchOpenings(text,100):findGames(masterGames,text,guess)
  const title=opening?labels.openings:tr('Biblioteca de partidas','Game library')
  return `<div class="x-results"><h3>${title}</h3>
    <small role="status">${tr('Resultados','Results')+' · '+found.length}</small>
    ${found.map(g=>opening?
      `<button type="button" data-x-line="${esc(g.id)}"><span class="x-eco">${esc(g.eco)}</span>${esc(g.name)}</button>`:
      `<button type="button" data-x-game="${esc(g.id)}"><span>${players(g)}<small>${place(g)}</small></span></button>`
    ).join('')||empty}</div>`
}
function score(s) {
  if(s.frames.length===1)return ''
  return `<div class="x-score" role="group" aria-label="${tr('Jugadas','Moves')}">${s.frames.map((f,i)=>{
    const label=i===0||f.color==='w'||i===1?f.label:f.san
    return `<button type="button" data-x-ply="${i}" aria-label="${esc(f.label)}"${i===s.index?' aria-current="true"':''}>${esc(label)}</button>`
  }).join(' ')}</div>`
}
function gamesAt(games) {
  const linked=games.map(({gameId,ply})=>{
    const game=masterGames.find(g=>g.id===gameId)
    if(!game)return ''
    return `<button type="button" data-x-game="${esc(game.id)}" data-x-at="${ply}">
      <span>${players(game)}<small>${place(game)}</small></span></button>`
  }).join('')
  if(!linked)return ''
  return `<details class="x-results x-linked"><summary>${tr('Partidas en esta posición','Games in this position')} · ${games.length}</summary>${linked}</details>`
}
function openingPanel(s,data,options) {
  const start=s.info.fen===standard
  const heading=data.name||(start?labels.initial:tr('Posición libre','Free exploration'))
  const extra=[]
  if(data.lessonId&&options.onLesson) extra.push(action('lesson',tr('Ver lección','Open lesson')))
  if(data.puzzleId&&options.onPuzzle) extra.push(action('puzzle',tr('Practicar','Practise')))
  if(s.back) extra.push(action('back',tr('Volver a la partida','Back to game')))
  const count=data.total
  const sample=count===1?tr('1 partida con continuación','1 game with a continuation'):
    count+tr(' partidas con continuación',' games with a continuation')
  const rows=s.terminal?'':data.moves.map(m=>{
    const legal=s.legal.find(v=>v.lan===m.uci)
    if(!legal)return ''
    const parts=[m.white,m.draws,m.black]
    const results=m.count?parts.map((n,i)=>`<i style="flex:${Number(n)}" class="x-c${i}"></i>`).join(''):''
    return `<button type="button" data-x-uci="${esc(m.uci)}" class="x-cont">
      <b>${esc(sanEs(legal.san))}</b>
      <span>${esc(m.name||tr('Continuación','Continuation'))}
        ${results?`<span class="x-bar" aria-hidden="true">${results}</span>`:''}</span>
      <span class="x-count">${m.count?`<b>${m.count}</b><small>${parts.join(' / ')}</small>`:
        `<small>${tr('Sin muestra','No sample')}</small>`}</span>
    </button>`
  }).join('')
  return `<div class="x-opening">
    <h3>${data.eco?`<span class="x-eco">${esc(data.eco)}</span> `:''}${esc(heading)}</h3>
    <p>${esc(data.plan||(s.terminal?endings[s.terminal]:
      tr('Mueve una pieza o busca una apertura para recorrer sus jugadas.','Move a piece or search for an opening to play through its moves.')))}</p>
    ${score(s)}${extra.length?'<div class="x-actions">'+extra.join('')+'</div>':''}
    ${gamesAt(data.games)}
    ${rows?`<div class="x-sample">
      <h4>${tr('Continuaciones','Continuations')}</h4>
      <small>${tr('Biblioteca local','Local collection')} · ${sample}. ${tr('La frecuencia no mide la calidad.','Frequency does not measure quality.')}</small>
      ${count?`<small class="x-legend">${tr('Victorias blancas / Tablas / Victorias negras','White wins / Draws / Black wins')}</small>`:''}
      </div>${rows}`:s.terminal?'':`<p class="x-empty">${tr('No hay continuaciones en el catálogo para esta posición. Puedes seguir moviendo en el tablero.',
       'The collection has no continuations from this position. You can keep playing on the board.')}</p>`}
  </div>`
}
function gamePanel(s) {
  const g=s.game
  let source=''
  try {
    const url=new URL(g.source)
    if(url.protocol==='https:'&&!url.username&&!url.password)
      source=`<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${tr('Fuente de la partida','Game source')}</a>`
  } catch {}
  return `<div class="x-game">
    <small>${place(g)} · ${esc(g.result)}</small>
    <h3>${players(g)}</h3>
    <h4>${esc(local(g.title))}</h4>
    ${local(g.intro)===local(g.title)?'':`<p>${esc(local(g.intro))}</p>`}
    <div class="x-actions">${g.moments.length?action('guess',tr('Adivinar jugadas','Guess the moves'),'primary'):''}${action('branch',tr('Probar variante','Try a variation'),'plain','branch')}</div>
    ${score(s)}
    ${source}
  </div>`
}
function guessPanel(s) {
  const g=s.game,task=s.task
  const more=s.moment+1<g.moments.length
  const played=s.answer&&s.frame.label
  const player=(s.answer?s.frame.color:s.board.turn())==='w'?g.white:g.black
  const hint=s.hints?tr('Ver origen','Show origin'):tr('Pedir pista','Get a hint')
  return `<div class="x-guess">
    <small>${place(g)}</small><h3>${players(g)}</h3>
    ${s.answer?`<div class="x-task">
      <b>${s.answer==='matched'?tr('¡Coincide con la partida!','You matched the game!'):tr('Jugada de la partida','Game move')}</b>
      <h4>${esc(played)} · ${esc(player)}</h4><p>${esc(local(task.note))}</p>
    </div>
    <div class="x-actions">${more?action('advance',tr('Siguiente momento','Next moment'),'primary'):action('another',tr('Otra partida','Another game'),'primary')}
      ${action('watch',tr('Ver partida','View game'))}${action('again',tr('Repetir','Retry'))}</div>`:
    `<div class="x-task">
       <b>${tr('Juega como ','Play as ')}${esc(player)}</b>
       <p>${esc(local(task.question))}</p>
     </div>
     <div class="x-feedback">${s.attempt?`<p>${esc(s.attempt)}${tr(' es legal. En la partida se jugó otra cosa. Puedes volver a intentarlo.',
       ' is legal. The game went a different way. You can try again.')}</p>`:''}${s.hint?`<p>${esc(s.hint)}</p>`:''}</div>
     <div class="x-actions">${s.hints<2?action('hint',hint,'primary','hint'):''}${action('solve',tr('Ver jugada','Show move'))}</div>`}
    <small class="x-advice">${guessExplanation}</small>
  </div>`
}

function travelBar(s) {
  const guess=s.info.tab==='guess'
  const i=guess?s.moment:s.index,n=guess?s.game.moments.length-1:s.frames.length-1
  const label=guess?tr('Momento ','Moment ')+step(i+1,n+1):s.frame.label
  return `${guess?'':control('first',labels.first,!i)}
    ${control('prev',guess?tr('Momento anterior','Previous moment'):labels.prev,!i)}
    <b role="status">${esc(label)}${guess||!n?'':`<small>${i} / ${n}</small>`}</b>
    ${control('next',guess?tr('Siguiente momento','Next moment'):labels.next,i===n)}
    ${guess?'':control('last',labels.last,i===n)}`
}
function squareLabel(p) {
  if(!p) return tr('vacía','empty')
  return language==='en'?(p.color==='w'?'White ':'Black ')+names[p.type]:
    names[p.type]+' '+(p.color==='w'?'blanc':'negr')+('qr'.includes(p.type)?'a':'o')
}
export function explorerContent(s,data,options={}) {
  return s.info.tab==='openings'?openingPanel(s,data,options):
    s.info.tab==='games'?gamePanel(s):guessPanel(s)
}
export function openExplorer(options={}) {
  const study=explorerStudy(masterGames,options)
  const dialog=document.createElement('dialog')
  dialog.id='explorer'
  dialog.setAttribute('aria-labelledby','x-name')
  dialog.innerHTML=layout()
  const get=selector=>dialog.querySelector(selector)
  const panel=get('#x-content'),search=get('.x-search input')
  const board=get('.x-board'),choice=get('.x-promote'),work=get('#x-work')
  const squares=[]
  for(let i=0;i<8;i++) {
    const row=document.createElement('div')
    row.setAttribute('role','row')
    board.append(row)
    for(let j=0;j<8;j++) {
      const cell=document.createElement('button')
      cell.type='button'
      cell.setAttribute('role','gridcell')
      row.append(cell)
      squares.push(cell)
    }
  }
  let state,data,flipped=false,selected='',cursor='e2',listing=false,closed=false
  let drag,ignore,promoting=false
  function stopDrag() {
    if(!drag) return
    const {id,cell,img,over}=drag
    drag=null
    cell.classList.remove('drag-origin')
    over?.classList.remove('drag-over')
    img?.remove()
    if(board.hasPointerCapture(id)) board.releasePointerCapture(id)
  }
  function close(then) {
    if(closed)return
    closed=true
    stopDrag()
    if(dialog.open) dialog.close()
    dialog.remove()
    options.onClose?.()
    then?.()
  }
  const editing=()=>state.info.guessing||state.info.tab==='openings'
  function paint() {
    const s=state,b=s.board,turn=b.turn()
    const targets=selected?s.legal.filter(m=>m.from===selected):[]
    const last=s.frame.uci||''
    const check=b.inCheck()
    const focus=board.contains(document.activeElement)
    let target
    squares.forEach((cell,i)=>{
      const {file,rank,sq}=tileAt(i,flipped)
      const p=b.get(sq),active=sq===selected
      const dest=targets.find(m=>m.to===sq)
      const checked=check&&p?.type==='k'&&p.color===turn
      const moved=sq===last.slice(0,2)||sq===last.slice(2,4)
      cell.dataset.xCell=sq
      cell.tabIndex=sq===cursor?0:-1
      if(sq===cursor)target=cell
      cell.setAttribute('aria-label',sq+', '+squareLabel(p)+(checked?tr(', jaque',', check'):'')+
        (dest?tr(', destino legal',', legal destination'):'')+(sq===s.mark?tr(', pista',', hint'):''))
      cell.setAttribute('aria-selected',String(active))
      cell.className='sq '+((i+Math.floor(i/8))%2?'dark':'light')+
        (active?' selected':'')+(moved?' last':'')+(checked?' check':'')+
        (sq===s.mark?' mark':'')+(dest?(dest.captured?' capture':' target'):'')+
        (editing()&&p?.color===turn&&!s.terminal?' x-grab':'')
      const html=(p?`<img draggable="false" alt="" src="${pieceArt[p.color+p.type.toUpperCase()]}">`:'')+
        (i%8===0?`<span class="rank">${rank}</span>`:'')+(i>=56?`<span class="file">${file}</span>`:'')
      if(cell._image!==html) {cell._image=html;cell.innerHTML=html}
    })
    if(focus) target.focus({preventScroll:true})
    board.setAttribute('aria-readonly',String(!editing()||!!s.terminal))
    const finished=s.game&&s.index===s.frames.length-1
    const status=s.terminal?endings[s.terminal]:finished?tr('Fin de la partida','Game over')+' · '+s.game.result:
      (turn==='w'?tr('Juegan blancas','White to move'):tr('Juegan negras','Black to move'))+
      (check?tr(' · Jaque',' · Check'):'')
    get('.x-tools .turn').innerHTML=`<i class="disk ${turn}"></i>${esc(status)}`
  }
  function showContent() {
    work.classList.toggle('x-browsing',listing)
    const label=listing?labels.dismiss:state.info.tab==='openings'?tr('Catálogo','Catalogue'):tr('Biblioteca','Library')
    const short=listing?tr('Cerrar','Close'):tr('Lista','List')
    get('.x-search > span').innerHTML=`<button type="button" class="x-icon" data-x="${listing?'dismiss':'library'}"
      aria-controls="x-content" aria-expanded="${listing}" title="${label}">
      ${icon(listing?'dismiss':'library')}<span>${label}</span><span class="x-short">${short}</span></button>`
    panel.innerHTML=listing?explorerList(state.info.tab,search.value):explorerContent(state,data,options)
    panel.scrollTop=0
    const current=panel.querySelector('[aria-current]')
    if(current) {
      const group=current.parentNode
      group.scrollTop=current.getBoundingClientRect().top-group.getBoundingClientRect().top-group.clientHeight/2
    }
  }
  function browse(open) {
    listing=open
    if(!open)search.value=''
    showContent()
    if(search.offsetWidth) {
      search.focus({preventScroll:true})
      search.scrollIntoView({block:'nearest'})
    } else get('[data-x="picker"]').focus()
  }
  function cancelChoice() {
    if(!promoting)return
    promoting=false
    choice.hidden=true
    choice.replaceChildren()
    board.removeAttribute('inert')
    get('.x-board [tabindex="0"]').focus({preventScroll:true})
  }
  function render({orient=false,follow=false,focus}={}) {
    stopDrag()
    cancelChoice()
    const active=document.activeElement
    const button=dialog.contains(active)?active.dataset.x:null
    state=study.read()
    const {info}=state
    const opening=info.tab==='openings'
    if(orient) flipped=info.guessing&&state.board.turn()==='b'
    selected=''
    listing=false
    search.value=''
    search.placeholder=opening?tr('Apertura o código ECO','Opening or ECO code'):
      tr('Jugador, año o torneo','Player, year or event')
    search.setAttribute('aria-label',labels.search+' · '+search.placeholder)
    for(const t of dialog.querySelectorAll('[data-x-tab]')) {
      const chosen=t.dataset.xTab===info.tab
      t.setAttribute('aria-selected',String(chosen))
      t.tabIndex=chosen?0:-1
      if(chosen)work.setAttribute('aria-labelledby',t.id)
    }
    const reset=get('[data-x="initial"]')
    reset.hidden=!opening||info.startFen===standard
    data=opening?explorePosition(info.fen):null
    get('.x-travel').innerHTML=travelBar(state)
    showContent()
    paint()
    if(focus) get(focus)?.focus({preventScroll:true})
    else if(!dialog.contains(active)&&button) {
      const next=get(`[data-x="${button}"]:enabled`)||get('[role="tab"][aria-selected="true"]')
      next?.focus({preventScroll:true})
    }
    if(follow)work.scrollTop=0
    const message=get('.x-feedback')?.textContent.trim()||get('.x-task')?.textContent.trim()
    get('#x-readout').textContent=message||state.frame.label
    if(!follow) {
      const feedback=state.answer?get('.x-task'):get('.x-feedback:not(:empty)')
      const focused=document.activeElement
      if(feedback) {
        feedback.scrollIntoView({block:'nearest'})
        if(work.scrollTop>0)get('.x-frame').scrollIntoView({block:'nearest'})
      }
      else if(panel.contains(focused))focused.scrollIntoView({block:'nearest'})
    }
    options.onPosition?.({...info,moves:info.moves.slice()})
  }
  function travel(index) {
    study.travel(index)
    render({orient:state.info.tab==='guess'})
  }
  function play(uci) {
    if(!study.move(uci))return
    cursor=uci.slice(2,4)
    render()
  }
  function attempt(from,to) {
    const legal=state.legal.filter(m=>m.from===from&&m.to===to)
    if(legal.length===1)return play(legal[0].lan)
    if(legal.length) {
      promoting=true
      board.setAttribute('inert','')
      choice.innerHTML=`<h3 id="x-promote-title">${tr('Elige la promoción','Choose a promotion')}</h3>
        <div>${['q','r','b','n'].map(type=>`<button type="button" aria-label="${esc(names[type])}" data-x-uci="${from+to+type}"><img alt="" src="${pieceArt[state.board.turn()+type.toUpperCase()]}"></button>`).join('')}</div>
        ${action('cancel',tr('Cancelar','Cancel'))}`
      choice.hidden=false
      choice.querySelector('button').focus()
      return
    }
    selected=from!==to&&state.board.get(to)?.color===state.board.turn()?to:''
    paint()
  }
  function square(sq) {
    if(!editing()||state.terminal)return
    cursor=sq
    if(selected)return attempt(selected,sq)
    if(state.board.get(sq)?.color===state.board.turn())selected=sq
    paint()
  }
  function tab(name) {
    study.change(name)
    render({orient:true,follow:true,focus:'#x-'+name})
  }
  function click(button) {
    const d=button.dataset,s=state
    if(promoting&&d.x!=='cancel'&&!d.xUci&&d.x!=='close') cancelChoice()
    if(d.xCell)return square(d.xCell)
    if(d.xTab)return tab(d.xTab)
    if(d.xUci)return play(d.xUci)
    if(d.xLine) {
      const line=searchOpenings(search.value,100).find(o=>o.id===d.xLine)
      if(!line)return
      study.pickOpening(line.moves)
      return render({orient:true,follow:true,focus:'.x-board [tabindex="0"]'})
    }
    if(d.xGame) {
      if(s.info.tab==='guess')study.selectGuess(d.xGame)
      else study.selectGame(d.xGame,Number(d.xAt||0))
      return render({orient:true,follow:true,focus:'.x-board [tabindex="0"]'})
    }
    if(d.xPly!==undefined) {
      study.travel(+d.xPly)
      return render({focus:'.x-score [aria-current]'})
    }
    const pos=s.info.tab==='guess'?s.moment:s.index
    switch(d.x) {
      case 'close':return close()
      case 'picker':return browse(true)
      case 'library':return browse(true)
      case 'dismiss':return browse(false)
      case 'cancel':return cancelChoice()
      case 'flip':flipped=!flipped;stopDrag();paint();return
      case 'prev':return travel(pos-1)
      case 'next':return travel(pos+1)
      case 'first':return travel(0)
      case 'last':return travel(s.frames.length-1)
      case 'initial':study.pickOpening([]);break
      case 'hint':study.hint();return render()
      case 'solve':study.solve();return render({focus:'.x-actions button'})
      case 'advance':
      case 'again':
        study.travel(d.x==='advance'?pos+1:pos)
        return render({orient:true,follow:true,focus:'.x-board [tabindex="0"]'})
      case 'another':study.nextGame();break
      case 'branch':study.branch();return render({follow:true,focus:'.x-board [tabindex="0"]'})
      case 'back':study.selectGame(s.back.id,s.back.ply);break
      case 'watch':study.selectGame(s.game.id,s.index);break
      case 'guess':return tab('guess')
      case 'lesson':return close(()=>options.onLesson?.(data.lessonId))
      case 'puzzle':return close(()=>options.onPuzzle?.(data.puzzleId))
      default:return
    }
    render({orient:true,follow:true})
  }

  // Board pointers stay in the top-layer dialog, including the drag sprite.
  board.addEventListener('pointerdown',e=>{
    ignore=null
    if(!e.isPrimary||e.button!==0||drag||promoting)return
    const cell=e.target.closest('.x-grab')
    if(cell)drag={cell,id:e.pointerId,x:e.clientX,y:e.clientY}
  })
  const hit=e=>{
    const cell=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-x-cell]')
    return cell&&board.contains(cell)?cell:null
  }
  board.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return
    if(!drag.img) {
      if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return
      const img=drag.cell.querySelector('img')
      if(!img)return stopDrag()
      board.setPointerCapture(e.pointerId)
      drag.img=img.cloneNode()
      drag.img.className='drag-piece'
      drag.img.style.width=drag.cell.getBoundingClientRect().width+'px'
      dialog.append(drag.img)
      drag.cell.classList.add('drag-origin')
    }
    drag.img.style.transform=`translate3d(${e.clientX}px,${e.clientY}px,0) translate(-50%,-50%)`
    const over=hit(e)
    if(drag.over!==over) {
      drag.over?.classList.remove('drag-over')
      drag.over=over
      over?.classList.add('drag-over')
    }
  })
  dialog.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return
    const {img,cell}=drag
    stopDrag()
    if(!img)return
    ignore=e.pointerId
    const to=hit(e)
    if(to)attempt(cell.dataset.xCell,to.dataset.xCell)
  })
  board.addEventListener('pointercancel',stopDrag)
  board.addEventListener('lostpointercapture',e=>{if(e.target===board)stopDrag()})
  dialogPointerGuard(dialog,()=>close())
  dialog.addEventListener('click',e=>{
    e.stopPropagation()
    if(board.contains(e.target)&&ignore!=null&&e.detail) {ignore=null;return}
    const button=e.target.closest('button')
    if(button&&!button.disabled)click(button)
  })
  search.addEventListener('input',()=>{
    listing=!!search.value.trim()||state.info.tab==='guess'
    showContent()
  })
  dialog.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||e.metaKey)return
    const k=e.key
    if(k==='Escape'&&(promoting||selected||listing||drag)) {
      e.preventDefault()
      if(promoting)return cancelChoice()
      if(listing)return browse(false)
      stopDrag()
      selected=''
      return paint()
    }
    if(e.target===search) {
      if(k==='Enter'||k==='ArrowDown') {
        e.preventDefault()
        if(!listing)browse(true)
        panel.querySelector('button')?.focus()
      }
      return
    }
    if(e.target.dataset.xTab) {
      const i=tabs.indexOf(e.target.dataset.xTab)
      const next={ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[k]
      if(next!==undefined){e.preventDefault();tab(tabs[next]);return}
    }
    if(board.contains(e.target)) {
      const i=squares.indexOf(e.target)
      const dx=i%8
      const destination={ArrowLeft:i-(dx>0?1:0),ArrowRight:i+(dx<7?1:0),ArrowUp:i-8,ArrowDown:i+8,
        Home:e.ctrlKey?0:i-dx,End:e.ctrlKey?63:i+7-dx}[k]
      if(destination!==undefined) {
        e.preventDefault()
        const cell=squares[destination]
        if(cell) {
          e.target.tabIndex=-1
          cell.tabIndex=0
          cursor=cell.dataset.xCell
          cell.focus()
        }
        return
      }
    }
    if(!promoting&&!listing&&(k==='PageUp'||k==='PageDown')) {
      e.preventDefault()
      get(k==='PageUp'?'[data-x="prev"]':'[data-x="next"]').click()
    }
  })
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()})
  dialog.addEventListener('close',()=>close())
  document.body.append(dialog)
  try {
    dialog.showModal()
    render({orient:true})
    get('[role="tab"][aria-selected="true"]').focus({preventScroll:true})
  } catch(e) {dialog.remove();throw e}
  return {close:()=>close()}
}
