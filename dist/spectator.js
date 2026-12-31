import {Chess} from './vendor/chess.js'
import {pieceArt} from './piece-art.js'
import {tr,language} from './language.js'
import {spectatorDelay} from './spectator-poll.js'
import {spectatorFragment} from './spectator-link.js'
import {flagMargin,formatClock,lowTime,timeLeft,untilFlag,validSnapshot} from './clock.js'

document.documentElement.lang=language
const homeLink=document.querySelector('header a')
if(new URL(location.href).searchParams.has('lang')) {
  const home=new URL('./',location.href)
  home.searchParams.set('lang',language)
  homeLink.href=home.href
}
const byId=id=>document.getElementById(id)
byId('label').textContent=tr('Espectador','Spectator')
byId('title').textContent=tr('Observa la partida','Watch the game')
byId('back').textContent=tr('Anterior','Previous')
byId('clocks').setAttribute('aria-label',tr('Relojes','Clocks'))
for(const side of 'wb') byId('clocks').querySelector('[data-side="'+side+'"] span').textContent=
  side==='w'?tr('Blancas','White'):tr('Negras','Black')
byId('next').textContent=tr('Siguiente','Next')
byId('live').textContent=tr('En directo','Live')
byId('resume').textContent=tr('Reanudar observación','Resume watching')
byId('help').textContent=tr('La posición se actualiza mientras la pestaña está visible. Se pausa tras 30 minutos sin interacción.',
  'The position updates while this tab is visible. It pauses after 30 minutes without interaction.')
byId('link-label').textContent=tr('Enlace de espectador','Spectator link')
byId('open-link').textContent=tr('Ver partida','Watch game')
byId('link-help').textContent=tr('Pega el enlace de espectador que te han compartido.','Paste the spectator link someone shared with you.')
document.title=tr('Chess Academy · Espectador','Chess Academy · Spectator')
byId('board').setAttribute('aria-label',tr('Tablero de ajedrez','Chessboard'))
document.querySelector('nav').setAttribute('aria-label',tr('Recorrer jugadas','Browse moves'))
byId('status').textContent=tr('Conectando…','Connecting…')
let token=null,room=null,ply=0,following=true,timer,request,disposed=false,lastActivity=Date.now()
let generation=0,unchanged=0,failures=0,nextAllowed=0
let clock=null,ticker=null,flagPolls=0,flagRevision=-1
const pieceNames=tr({p:'peón',n:'caballo',b:'alfil',r:'torre',q:'dama',k:'rey'},
  {p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'})

function paintClocks() {
  const box=byId('clocks')
  box.hidden=!clock
  byId('clock-note').hidden=!clock
  if(!clock) return
  const now=performance.now()
  for(const side of 'wb') {
    const item=box.querySelector('[data-side="'+side+'"]'),left=timeLeft(clock,side,now)
    const turn=room.state==='active' && (room.moves.length%2?'b':'w')===side
    item.querySelector('b').textContent=formatClock(left)
    item.querySelector('small').textContent=turn?tr('Su turno','To move'):''
    item.classList.toggle('turn',turn)
    item.classList.toggle('low',left<=lowTime(clock.control))
  }
  const note=room.state!=='active'?clock.control:
    room.moves.length<2?tr('El reloj aún no corre. Cada primera jugada tiene 5 minutos.','The clock is not running yet. Each first move has 5 minutes.'):
    tr('Los relojes se corrigen cada 10 segundos.','Clocks are corrected every 10 seconds.')
  if(byId('clock-note').textContent!==note) byId('clock-note').textContent=note
}
function clearClock() {
  clock=null
  clearInterval(ticker)
  ticker=null
  byId('clocks').hidden=true
  byId('clock-note').hidden=true
}
function keepClock(next) {
  if(next.clock===undefined) return clearClock()
  if(!validSnapshot(next.clock)) throw Error('invalid')
  clock={...next.clock,at:performance.now()}
  const running=!!clock.running && clock.wait!==null
  if(running && !ticker) ticker=setInterval(paintClocks,100)
  else if(!running) {clearInterval(ticker);ticker=null}
}
function render() {
  if(!room)return
  const game=new Chess()
  for(const uci of room.moves.slice(0,ply)) game.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
  const board=byId('board')
  board.hidden=false
  document.querySelector('nav').hidden=false
  board.replaceChildren()
  for(let rank=8;rank>=1;rank--) for(let file=0;file<8;file++) {
    const square=String.fromCharCode(97+file)+rank
    const piece=game.get(square)
    const cell=document.createElement('div')
    cell.className='square'+((file+rank)%2===1?' dark':'')
    cell.setAttribute('role','img')
    const side=piece && (piece.color==='w'?tr(['q','r'].includes(piece.type)?'blanca':'blanco','white'):
      tr(['q','r'].includes(piece.type)?'negra':'negro','black'))
    cell.setAttribute('aria-label',square+(piece?' · '+pieceNames[piece.type]+' '+side:''))
    if(piece) {
      const image=document.createElement('img')
      image.src=pieceArt[piece.color+piece.type.toUpperCase()]
      image.alt=''
      cell.append(image)
    }
    if(file===0 || rank===1) {
      const coordinate=document.createElement('small')
      coordinate.textContent=(file===0?rank:'')+(rank===1?String.fromCharCode(97+file):'')
      coordinate.setAttribute('aria-hidden','true')
      cell.append(coordinate)
    }
    board.append(cell)
  }
  byId('move').textContent=ply+' / '+room.moves.length
  byId('back').disabled=ply===0
  byId('next').disabled=ply===room.moves.length
  byId('live').disabled=following
}

async function update() {
  if(disposed||document.hidden||request||!token)return
  if(Date.now()-lastActivity>=30*60*1000) {
    byId('status').textContent=tr('Observación pausada por inactividad.','Watching paused due to inactivity.')
    byId('resume').hidden=false
    return
  }
  if(Date.now()<nextAllowed) {
    clearTimeout(timer)
    timer=setTimeout(update,nextAllowed-Date.now())
    return
  }
  byId('resume').hidden=true
  const controller=request=new AbortController(),started=generation
  const timeout=setTimeout(()=>controller.abort(),8000)
  let delay=15000
  try {
    const response=await fetch('/api/spectators',{headers:{'X-Spectator':token},
      signal:controller.signal,credentials:'same-origin',cache:'no-store',redirect:'error'})
    if(started!==generation)return
    if(response.status===403||response.status===404) {
      disposed=true
      byId('status').textContent=tr('Este enlace ya no está disponible.','This link is no longer available.')
      return
    }
    if(response.status===429) {
      const problem=await response.json().catch(()=>null)
      if(started!==generation)return
      if(problem?.error==='spectator_quota') {
        disposed=true
        byId('status').textContent=tr('Se alcanzó el límite diario de observación. Vuelve mañana.',
          'The daily spectator limit has been reached. Please return tomorrow.')
        return
      }
      delay=60000+Math.floor(Math.random()*5000)
      nextAllowed=Date.now()+delay
      byId('status').textContent=tr('Demasiadas consultas. Esperando antes de reintentar.','Too many requests. Waiting before retrying.')
      return
    }
    if(!response.ok)throw Error(String(response.status))
    const next=await response.json()
    if(started!==generation)return
    if(!Array.isArray(next.moves)||next.moves.length>10000||!Number.isSafeInteger(next.revision))throw Error('invalid')
    if(room && next.createdAt!==room.createdAt)throw Error('expired')
    if(room && next.revision<room.revision)throw Error('stale')
    const changed=!room || next.revision!==room.revision || next.state!==room.state || room.provisional===true
    unchanged=changed?0:unchanged+1
    failures=0
    if(changed) {
      room=next
      if(following)ply=room.moves.length
      else ply=Math.min(ply,room.moves.length)
      render()
    }
    // The clock changes even when the position does not.
    keepClock(next)
    paintClocks()
    delay=spectatorDelay(unchanged,!!clock && (room.state==='active' || next.provisional===true))
    // Look once more as soon as the running flag should have fallen.
    const left=room.state==='active' && clock?untilFlag(clock,performance.now()):null
    if(next.revision!==flagRevision) {flagRevision=next.revision;flagPolls=0}
    if(left!==null && left+flagMargin+200<delay && flagPolls<3) {
      flagPolls++
      delay=Math.max(1500,left+flagMargin+200)
    }
    nextAllowed=Date.now()+delay
    byId('status').textContent=room.state==='finished'?tr('Partida terminada','Game over')+' · '+room.result+
      (room.reason==='timeout'?' · '+tr('por tiempo','on time'):''):
      room.state==='waiting'?tr('Esperando al rival','Waiting for the opponent'):tr('Partida en directo','Live game')
    if(room.state==='finished' && !next.provisional)disposed=true
  } catch(error) {
    if(started!==generation)return
    if(!document.hidden) {
      failures++
      delay=Math.min(120000,15000*2**Math.min(failures,3))+Math.floor(Math.random()*3000)
      nextAllowed=Date.now()+delay
      byId('status').textContent=tr('No se pudo actualizar. Reintentando…','Could not update. Retrying…')
    }
  } finally {
    clearTimeout(timeout)
    if(started===generation) {
      request=null
      if(!disposed&&!document.hidden)timer=setTimeout(update,Math.max(0,nextAllowed-Date.now()))
    }
  }
}
byId('back').onclick=()=>{if(ply>0){following=false;ply--;render()}}
byId('next').onclick=()=>{if(room&&ply<room.moves.length){ply++;following=ply===room.moves.length;render()}}
byId('live').onclick=()=>{if(room){following=true;ply=room.moves.length;render()}}
byId('resume').onclick=()=>{lastActivity=Date.now();update()}
for(const name of ['pointerdown','keydown'])document.addEventListener(name,()=>{lastActivity=Date.now()})
function openLink(fragment,restore=false) {
  const match=fragment.match(/^#([a-f0-9]{48})$/)
  if(!match && (!restore || fragment)) {
    try {sessionStorage.removeItem('chess-academy.spectator')} catch {}
  }
  let saved=match?.[1]
  if(!saved && restore && !fragment)try {saved=sessionStorage.getItem('chess-academy.spectator')} catch {}
  generation++
  clearTimeout(timer)
  request?.abort()
  request=null
  room=null
  clearClock()
  flagRevision=-1
  ply=0
  following=true
  byId('move').textContent=''
  byId('back').disabled=true
  byId('next').disabled=true
  byId('live').disabled=true
  byId('resume').hidden=true
  byId('board').hidden=true
  document.querySelector('nav').hidden=true
  disposed=false
  failures=unchanged=nextAllowed=0
  lastActivity=Date.now()
  token=/^[a-f0-9]{48}$/.test(saved??'')?saved:null
  if(fragment)history.replaceState(null,'',location.pathname+location.search)
  if(token) {
    try {sessionStorage.setItem('chess-academy.spectator',token)} catch {}
    byId('board').replaceChildren()
    byId('status').textContent=tr('Conectando…','Connecting…')
    update()
  } else {
    byId('board').replaceChildren()
    byId('status').textContent=fragment?tr('El enlace de espectador no es válido.','The spectator link is invalid.'):
      tr('Pega un enlace para ver una partida.','Paste a link to watch a game.')
  }
}
window.addEventListener('hashchange',()=>openLink(location.hash))
byId('open-spectator').addEventListener('submit',event=>{
  event.preventDefault()
  const field=byId('spectator-link')
  const fragment=spectatorFragment(field.value,location.origin)
  if(!fragment) {
    byId('status').textContent=tr('Comprueba el enlace de espectador.','Check the spectator link.')
    field.focus()
    return
  }
  field.value=''
  openLink(fragment)
})
document.addEventListener('visibilitychange',()=>{
  clearTimeout(timer)
  if(document.hidden)request?.abort()
  else update()
})
window.addEventListener('pagehide',event=>{clearTimeout(timer);request?.abort();if(!event.persisted)disposed=true})
window.addEventListener('pageshow',event=>{if(event.persisted)update()})
openLink(location.hash,true)
