import {tr} from './language.js'
import {localKey,sameRoom} from './room-storage.js'
import {Chess} from './vendor/chess.js'
import {sanEs} from './game.js'
import {reviewOutcome} from './study-view.js'
import {inviteLink as invitationURL,secondPlayerURL,shareInvite,copyInvite,showInviteQR,closeInviteQR} from './room-invite.js'
import {spectatorInvitation} from './rooms.js'
import {formatClock,increment,initialTime,lowTime,timeControls,timeLeft,openingLeft} from './clock.js'

export {invitationURL,secondPlayerURL}

const withFriend=tr('Con un amigo','With a friend')
const openTitle=tr('Jugar con un amigo','Play with a friend')
const activeTitle=tr('Mis partidas','My games')
const retry=tr('Reintentar','Retry')
const copy=tr('Copiar código','Copy code')
const cancel=tr('Cancelar espera','Cancel invitation')
const keep=tr('Seguir esperando','Keep waiting')
const cancelTitle=tr('¿Cancelar la invitación?','Cancel the invitation?')
const rematch=tr('Revancha','Rematch')
const joinTitle=tr('Unirme','Join game')
const inviteTitle=tr('Enlace de invitación','Invitation link')
const shareTitle=tr('Compartir enlace','Share link')
const qrTitle=tr('Código QR','QR code')
const nameTitle=tr('Nombre de la partida','Game name')
const resign=tr('Abandonar','Resign')
const copyLink=tr('Copiar enlace','Copy link')
const day=86400000
const expired=r=>r.state==='active'&&Date.now()>=r.updatedAt+90*day
const isInactive=r=>r.state==='finished'&&r.reason==='inactive'
const closed=tr('Cerrada por inactividad','Closed due to inactivity')
const expiredCopy=tr('Caducada · Sin resultado','Expired · No result')
const readOnly=tr('Copia local · Solo lectura','Local copy · Read only')
const refresh=tr('Actualizar','Refresh')
const roomMode=()=>globalThis.document?.querySelector?.('meta[name="chess-rooms"]')?.content
function localOnly() {
  const host=globalThis.location?.hostname
  return roomMode()!=='sites'&&(!host||['127.0.0.1','localhost','[::1]'].includes(host))
}
function roomPolicy() {
  const where=localOnly()?tr('Solo en este equipo. ','On this computer only. '):''
  return where+tr('Tu plaza se guarda en este navegador. Una invitación sin aceptar caduca a las 24 h y una partida a los 90 días tras la última jugada.',
    'This browser keeps your seat. An unused invitation expires after 24 hours. A game expires 90 days after the last move.')
}
function inviteHint(color) {
  const opponent=color==='w'?tr('Tu rival jugará con negras.','Your friend will play Black.'):
    tr('Tu rival jugará con blancas.','Your friend will play White.')
  return opponent+' '+(localOnly()?tr('El enlace solo funciona en este equipo. Tu rival debe abrirlo y pulsar «Unirme».',
    'This link only works on this computer. Your friend must open it and select “Join game”.'):
    tr('Comparte el enlace solo con tu rival y pídele que pulse «Unirme».',
    'Share this link only with them and ask them to select “Join game”.'))
}
const player=color=>color==='w'?tr('Blancas','White'):tr('Negras','Black')
const disk=color=>`<i aria-hidden="true" class="disk ${color==='w'?'w':'b'}"></i>`
const colorLabel=room=>disk(room.color)+player(room.color)
const validCode=code=>/^[A-HJ-NP-Z2-9]{6}$/.test(code)
export function normalizeCode(text) {
  return String(text??'').replace(/[\s\u2010-\u2015-]/g,'').replace(/[a-z]/g,c=>c.toUpperCase())
}

function available(rooms) {
  // Only presume expiry from a local snapshot. A fresh server listing
  // takes precedence over a laptop clock that might be ahead.
  return rooms.list.filter(r=>r.state==='waiting'||r.state==='active'&&
    !((!rooms.loaded||rooms.offline)&&expired(r)&&rooms.archive?.some(a=>localKey(a)===localKey(r))))
}
const myTurn=room=>room.state==='active'&&(room.moves.length%2===0?'w':'b')===room.color
function turnLabel(room) {
  if(room.state==='waiting') return tr('En espera','Waiting')
  return myTurn(room)?tr('Tu turno','Your turn'):tr('Turno del rival','Their turn')
}
const errorText=rooms=>rooms.paused?rooms.error||tr('Sincronización en pausa por inactividad.','Sync paused due to inactivity.'):
  rooms.reconnecting?'':rooms.error||(rooms.offline?tr('Se ha perdido la conexión.','Connection lost.'):'')
const disabled=rooms=>rooms.busy||rooms.offline||rooms.paused||rooms.archived||rooms.reconnecting
const saveWarning=tr('No se pudo guardar una copia en este navegador. Descarga el PGN para conservarla.','Could not save a copy in this browser. Download the PGN to keep it.')

// Invitation codes are reused. An old game without its creation time must
// never inherit a personal label from a different game or seat.
const nameStore='chess-academy.room-names.v2'
const labelKey=r=>r&&validCode(r.code)&&['w','b'].includes(r.color)&&Number.isSafeInteger(r.createdAt)&&r.createdAt>0
  ?r.code+'.'+r.color+'.'+r.createdAt:null
const cleanLabel=text=>typeof text==='string'?text.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,30):''
function storeNames(data) {
  if(Object.keys(data).length)localStorage.setItem(nameStore,JSON.stringify(data))
  else localStorage.removeItem(nameStore)
}
function labels() {
  const data={}
  try {
    const stored=JSON.parse(localStorage.getItem(nameStore))
    if(!stored||typeof stored!=='object'||Array.isArray(stored))return data
    const now=Date.now()
    for(const [key,item] of Object.entries(stored)) {
      if(!/^[A-HJ-NP-Z2-9]{6}\.[wb]\.\d{1,15}$/.test(key)||!Number.isSafeInteger(item?.until)||
         item.until<=now||item.until>now+90*day)continue
      const name=cleanLabel(item.name)
      if(name)data[key]={name,until:item.until}
    }
    if(Object.keys(data).length!==Object.keys(stored).length)storeNames(data)
  } catch {}
  return data
}
function saveLabel(key,name) {
  try {
    const data=labels()
    if(name)data[key]={name,until:Date.now()+90*day}
    else delete data[key]
    storeNames(data)
    return true
  } catch {return false}
}

const numbered=(ply,san)=>Math.ceil(ply/2)+(ply%2?'. ':'... ')+san
const notation=new WeakMap()
function lastMove(moves,budget) {
  const ply=moves.length, last=moves.at(-1)
  if(!ply||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(last))return ''
  const cached=notation.get(moves)
  if(cached?.ply===ply&&cached.last===last)return cached.result
  // Bound initial work in a large lobby. Long games still have an exact
  // origin, destination and promotion even when we skip the SAN replay.
  const local=san=>sanEs(san,tr('es','en'))
  if(ply<=budget.left) {
    budget.left-=ply
    try {
      const b=new Chess()
      let move
      for(const uci of moves)move=b.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
      const result=numbered(ply,local(move.san))
      notation.set(moves,{ply,last,result})
      return result
    } catch { /* An unreadable history must not block other rows. */ }
  }
  const promotion=last[4]?'='+local(last[4].toUpperCase()):''
  return numbered(ply,last.slice(0,2)+'–'+last.slice(2,4)+promotion)
}
let dates
function stamp(ms) {
  if(!Number.isFinite(new Date(ms).getTime()))return ''
  dates??=new Intl.DateTimeFormat(tr('es-ES','en-GB'),{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
  return dates.format(ms)
}

// Only the authoritative list may identify an invitation as our own.
// Old games in this browser may have the same code as a new invitation.
function mySeat(rooms,code) {
  if(!rooms?.loaded||rooms.offline||!validCode(code))return
  if(rooms.ownInvite?.code===code)return rooms.ownInvite
  return rooms.list.find(r=>r.code===code)??rooms.pending?.find(r=>r.code===code)
}

function updateJoin(modal,rooms) {
  const note=modal.querySelector('#room-own')
  if(!note)return
  const code=modal.querySelector('#room-code').value
  const format=modal.querySelector('#room-format')
  if(format)format.hidden=validCode(code)
  const room=mySeat(rooms,code)
  let message='',action=joinTitle
  if(room) {
    const side=room.color==='w'?tr('blancas','White'):tr('negras','Black')
    if(room.state==='waiting') {
      action=tr('Abrir sala','Open room')
      message=tr('Esta invitación es tuya. Jugarás con '+side+'. Abre la sala para compartir el enlace con tu rival.',
        'This is your invitation. You will play '+side+'. Open the room to share the link with your friend.')
      const expiry=stamp(room.updatedAt+day)
      if(expiry)message+=tr(' Caduca el ',' Expires on ')+expiry+'.'
    } else if(room.state==='active') {
      action=tr('Reanudar','Resume')
      message=tr('Ya tienes plaza en esta partida. Juegas con '+side+'. ','You already have a seat in this game. You play '+side+'. ')+turnLabel(room)+'.'
    } else if(room.state==='finished') {
      action=tr('Ver partida','View game')
      message=tr('Esta partida ya terminó. Jugaste con '+side+'.','This game has ended. You played '+side+'.')
    }
  } else if(validCode(code)&&rooms.invite===code&&!rooms.offline&&!rooms.error&&rooms.loaded&&!rooms.busy) {
    message=tr('Al pulsar «Unirme» ocuparás la plaza si sigue libre.',
      'Select “Join game” to take the seat if it is still available.')
  }
  if(note.textContent!==message)note.textContent=message
  const button=modal.querySelector('#room-join button')
  if(button.textContent!==action)button.textContent=action
}

export function roomButton(rooms,icon) {
  const count=available(rooms).length
  return `<button type="button" class="plain room-access" data-action="roomsOpen" aria-haspopup="dialog" ${rooms.busy&&!rooms.open?'disabled':''}>
    ${icon('friends')}${rooms.current?activeTitle:withFriend}${count?`<span class="room-count">${count}<span class="sr"> ${count===1?tr('partida activa','active game'):tr('partidas activas','active games')}</span></span>`:''}
  </button>`
}

function accessBackup(icon) {
  return `<details class="room-access-file">
    <summary>${tr('Guardar o recuperar mi acceso','Back up or restore access')}</summary>
    <p>${tr('El archivo contiene tu clave privada sin cifrar. Quien lo tenga podrá jugar en tu nombre. Guárdalo en privado.',
      'The file contains your unencrypted private key. Anyone with it can play as you. Keep it private.')}</p>
    <div class="room-files">
      <button type="button" class="secondary" data-action="roomsBackup">${icon('save')}${tr('Descargar copia','Download backup')}</button>
      <button type="button" class="secondary" data-action="roomsPickFile">${icon('folder')}${tr('Recuperar','Restore')}</button>
      <input id="room-recovery" type="file" accept=".json,application/json" hidden>
    </div>
    <p class="room-file-status" role="status" aria-atomic="true"></p>
    <div class="room-confirm room-replace" hidden>
      <strong>${tr('¿Sustituir tu identidad actual?','Replace your current identity?')}</strong>
      <p><bdi></bdi></p>
      <p>${tr('La página se recargará y usarás la identidad del archivo. Para conservar el acceso a tus partidas actuales, descarga antes tu copia. Exporta el progreso que tengas sin guardar.',
        'The page will reload with the identity in this file. Download a backup first to keep access to your current games. Export any unsaved study progress.')}</p>
      <div>
        <button type="button" class="secondary" data-action="roomsKeepAccess">${tr('Cancelar','Cancel')}</button>
        <button type="button" class="primary" data-action="roomsRecover">${tr('Sustituir identidad','Replace identity')}</button>
      </div>
    </div>
  </details>`
}

const paceText=control=>tr(
  initialTime(control)/60000+' min por jugador, +'+increment(control)/1000+' s por jugada',
  initialTime(control)/60000+' min per player, +'+increment(control)/1000+' s per move')
function timeChoice(selected) {
  if(roomMode()==='edge') return ''
  const option=(value,label,hint)=>`<label class="choice"><input type="radio" name="clock" value="${value}" ${value===selected?'checked':''}
    ${hint?`aria-label="${label} · ${hint}"`:''}><span>${label}</span></label>`
  return `<fieldset class="room-time" aria-describedby="room-time-help"><legend>${tr('Reloj','Clock')}</legend>
    <div class="room-times">${option('',tr('Sin reloj','No clock'))}${timeControls.map(c=>option(c,c,paceText(c))).join('')}</div>
    <small id="room-time-help">${tr('Minutos por jugador + segundos añadidos tras cada jugada. La primera jugada de cada uno no gasta tiempo, pero tiene 5 minutos.',
      'Minutes per player + seconds added after each move. Each side’s first move uses no time, but must be made within 5 minutes.')}</small>
  </fieldset>`
}

// Both clocks, the opponent's first. Times are painted separately so that the
// countdown never rebuilds the surrounding controls.
export function roomClocks(rooms) {
  const room=rooms?.current
  if(!room?.clock || rooms.open || !rooms.clock) return ''
  const own=room.color,other=own==='w'?'b':'w'
  const turn=room.state==='active'?(room.moves.length%2?'b':'w'):null
  const box=side=>`<div class="room-clock${turn===side?' room-clock-turn':''}" data-clock="${side}" ${turn===side?'aria-current="true"':''}>
    <span class="room-clock-name">${disk(side)}<span>${side===own?tr('Tú','You'):tr('Rival','Opponent')}<span class="sr"> · ${player(side)}</span></span></span>
    <b role="timer" aria-live="off"></b>
    <small>${turn!==side?'':side===own?tr('Tu turno','Your turn'):tr('Su turno','To move')}</small></div>`
  return `<div class="room-clocks" role="group" aria-label="${tr('Relojes','Clocks')} · ${room.clock.control}">
    ${box(other)}${box(own)}
    <p class="room-clock-note" data-clock-note></p>
  </div>`
}
function clockNote(rooms,now) {
  const room=rooms.current,clock=rooms.clock
  if(room.state==='waiting') return paceText(clock.control)+'. '+tr('El reloj aún no corre. Cada primera jugada tendrá 5 minutos.',
    'The clock is not running yet. Each first move will have 5 minutes.')
  if(room.state!=='active' || rooms.archived) return clock.control
  if(rooms.reconnecting) return tr('Reconectando… Los relojes se cuentan en el servidor.',
    'Reconnecting… The server keeps the clocks.')
  if(rooms.offline||rooms.paused||rooms.manual) return tr('Sin sincronizar: pulsa Actualizar. Los relojes se cuentan en el servidor.',
    'Not synced: press Refresh. The server keeps the clocks.')
  if(room.moves.length<2) {
    if(clock.opening===undefined) return ''
    const left=formatClock(openingLeft(clock,now)),mine=(room.moves.length?'b':'w')===room.color
    return mine?tr('Tienes '+left+' para tu primera jugada. Si no llega, la partida se cierra sin resultado.',
        'You have '+left+' for your first move. Otherwise the game closes with no result.'):
      tr('Tu rival tiene '+left+' para su primera jugada. Si no llega, la partida se cierra sin resultado.',
        'Your opponent has '+left+' for the first move. Otherwise the game closes with no result.')
  }
  if(room.moves.length===2 && clock.wait-(now-clock.at)>0) return tr('El reloj de las blancas arranca al recibir la respuesta o, como máximo, en un minuto.',
    'White’s clock starts when the reply arrives, or within a minute.')
  return ''
}
const warned=new Set()
export function paintClocks(rooms,root=globalThis.document,now=performance.now()) {
  const clock=rooms?.clock
  if(!clock || !rooms.current || !root?.querySelectorAll) return
  let urgent=false
  for(const box of root.querySelectorAll('.room-clock')) {
    const side=box.dataset.clock,left=timeLeft(clock,side,now),field=box.querySelector('b')
    const text=formatClock(left)
    if(field.textContent!==text) field.textContent=text
    const low=rooms.current.state!=='waiting' && left<=lowTime(clock.control)
    box.classList.toggle('room-clock-low',low)
    box.classList.toggle('room-clock-running',clock.running===side && clock.wait!==null)
    if(side===rooms.current.color && low && clock.running===side && left>0) urgent=left
  }
  const note=clockNote(rooms,now)
  for(const field of root.querySelectorAll('[data-clock-note]')) if(field.textContent!==note) field.textContent=note
  // One spoken warning per game at the low threshold and one at ten seconds.
  const level=urgent===false?'':clock.key+(urgent<=10000?'.10':'.low')
  const alert=root.querySelector?.('#clock-alert')
  if(alert && level && !warned.has(level)) {
    if(warned.size>32) warned.clear()
    warned.add(level)
    if(urgent<=10000) warned.add(clock.key+'.low')
    alert.textContent=tr('Poco tiempo: te quedan '+Math.ceil(urgent/1000)+' segundos.','Low time: '+Math.ceil(urgent/1000)+' seconds left.')
  } else if(alert && !level && alert.textContent) alert.textContent=''
}

function lobby(icon,opposite,invited,pace='') {
  const colors=['w','b','random'].map(c=>
    `<label class="choice"><input type="radio" name="seat" value="${c}" ${c===(opposite||'random')?'checked':''}>
      <span>${c==='random'?'<i class="disk room-random" aria-hidden="true"></i>'+tr('Azar','Random'):disk(c)+player(c)}</span></label>`)
  const create=`<form id="room-create">
      ${opposite?`<p class="room-rematch">${tr('Hemos invertido los colores. Crea otro enlace y compártelo con tu rival.','Colours swapped. Create a new link and share it with your opponent.')}</p>`:''}
      <fieldset><legend>${tr('Elige tu color','Choose your colour')}</legend>
        <div class="colors">${colors.join('')}</div>
      </fieldset>
      ${timeChoice(pace)}
      <button class="primary" type="submit">${icon('link')}${tr('Crear enlace de invitación','Create invitation link')}</button>
    </form>`
  const join=`<form id="room-join" novalidate>
      <label for="room-code">${invited?tr('Código de invitación','Invitation code'):tr('Ya tengo un código','I have a code')}</label>
      <div class="room-input">
        <input id="room-code" name="code" type="text" required autocapitalize="characters" autocomplete="off" spellcheck="false"
          enterkeyhint="go" dir="ltr" placeholder="ABC234" aria-describedby="room-format room-own">
        <button class="${invited?'primary':'secondary'}" type="submit" aria-describedby="room-own">${joinTitle}</button>
      </div>
      <small id="room-format">${tr('Seis letras o números, sin I, O, 0 ni 1.','Six letters or digits, excluding I, O, 0 and 1.')}</small>
      <p role="status" id="room-own" aria-atomic="true"></p>
    </form>`
  return `<div class="room-lobby">
    <div class="room-forms">
      ${invited?join+`<details class="room-create-more"><summary>${tr('Crear otra invitación','Create a new invitation')}</summary>${create}</details>`:create+join}
    </div>
    <div class="room-policy"><p>${roomPolicy()}</p>
      ${accessBackup(icon)}
    </div>
    <section class="room-saved" aria-labelledby="room-saved-title">
      <div class="room-list-heading"><h3 id="room-saved-title">${tr('Partidas activas','Active games')}</h3>
        <button type="button" data-action="roomsRefresh">${icon('reset')}${refresh}</button>
      </div>
      <p class="room-alert" role="status" hidden></p>
      <p class="room-message" role="status" hidden></p>
      <form id="room-label" hidden>
        <label for="room-alias">${nameTitle} · <b dir="ltr"></b></label>
        <input id="room-alias" type="text" maxlength="30" autocomplete="off" dir="auto" aria-describedby="room-label-help">
        <small id="room-label-help">${tr('Solo en este navegador durante 90 días. Déjalo vacío para borrarlo.','Saved in this browser for 90 days. Leave it empty to remove it.')}</small>
        <small role="alert" hidden>${tr('No se pudo guardar el nombre en este navegador.','Could not save this name in this browser.')}</small>
        <div><button type="button" class="secondary" data-action="roomsNameClose">${tr('Cancelar','Cancel')}</button>
        <button type="submit" class="primary">${tr('Guardar','Save')}</button></div>
      </form>
      <div class="room-list"></div>
    </section>
  </div>`
}

function confirmation(code,inline) {
  return `<div class="room-confirm" role="group" aria-label="${cancelTitle}">
    ${inline?`<strong>${cancelTitle}</strong>`:''}
    <p>${tr('El enlace y el código','The link and code')} <b dir="ltr">${code}</b> ${tr('dejarán de funcionar.','will stop working.')}</p>
    <div><button type="button" class="secondary" ${inline?'data-action="roomsKeep"':'data-ui="close" autofocus'}>${keep}</button>
    <button type="button" class="primary" data-action="roomsCancelConfirm" data-code="${code}">${tr('Sí, cancelar','Yes, cancel')}</button></div>
  </div>`
}

export function roomRows(rooms,{esc,icon,cancelling}) {
  const matches=available(rooms)
  const names=labels(), budget={left:240}
  const alias=room=>names[labelKey(room)]?.name||''
  function identity(room,editable) {
    const code=esc(room.code), text=esc(alias(room))
    const tag=text?`<bdi>${text}</bdi>`:''
    if(!editable||!labelKey(room))return `<b dir="ltr">${code}</b>${tag}`
    const title=nameTitle+' · '+code
    return `<b dir="ltr">${code}</b><button type="button" class="room-rename" data-action="roomsName" data-code="${code}" title="${title}" aria-label="${title}${text?' · '+text:''}">${tag}
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l5-1L21 7a2.8 2.8 0 0 0-4-4L5 15z"/></svg></button>`
  }
  const empty=rooms.loaded?`<p>${rooms.skipped?tr('No hay partidas activas disponibles.','No active games are available.'):
    tr('Aún no tienes partidas activas.','You have no active games yet.')}</p>`:
    errorText(rooms)?'':`<p>${tr('Buscando tus partidas…','Looking for your games…')}</p>`
  const active=matches.map(room=>{
    const code=esc(room.code)
    const here=!rooms.archived && rooms.current?.code===room.code && rooms.current?.createdAt===room.createdAt
    const action=here?tr('Volver','Return'):tr('Reanudar','Resume')
    const turn=`<span class="room-turn${myTurn(room)?' room-mine':''}">${turnLabel(room)}</span>`
    const move=lastMove(room.moves,budget)
    if(room.code===cancelling&&room.state==='waiting')return confirmation(code,true)
    return `<div class="room-row">
      <div class="room-row-info">${identity(room,true)}${turn}<span>${colorLabel(room)}</span></div>
      <div class="room-row-actions">
        <button type="button" class="plain" data-action="${here?'roomsClose':'roomsResume'}" data-code="${code}" aria-label="${action} ${code}">${action}</button>
        ${room.state==='waiting'?`<button type="button" data-action="roomsCancel" data-code="${code}" class="tool room-cancel" title="${cancel}" aria-label="${cancel} · ${code}">${icon('close')}</button>`:''}
      </div>
      <small class="room-activity">${move?`<span><span class="sr">${tr('Última jugada','Last move')} </span>${esc(move)}</span>`:''}
        <span>${room.state==='waiting'?tr('Caduca el ','Expires ')+esc(stamp(room.updatedAt+day)):
          `<span class="sr">${tr('Última actividad','Last activity')} </span>${esc(stamp(room.updatedAt))}`}</span></small>
    </div>`
  }).join('')
  const pending=rooms.pending??[]
  const saved=(rooms.archive??[]).filter(r=>r.state==='finished' ?
    !pending.some(p=>localKey(p)===localKey(r))||rooms.offline :
    r.state==='active' && (rooms.offline || rooms.loaded && !matches.some(a=>sameRoom(a,r)) &&
      !pending.some(p=>sameRoom(p,r))))
  function section(title,list,local) {
    if(!list.length) return ''
    const action=local?'roomsArchive':'roomsResume'
    return `<h3 class="room-heading">${title}</h3>`+list.map(room=>{
      const code=esc(room.code)
      const label=local?tr('Revisar','Review'):isInactive(room)?tr('Ver partida','View game'):tr('Ver resultado','See result')
      const result=isInactive(room)?closed:room.state==='finished'?room.result:expired(room)?expiredCopy:tr('Última posición guardada','Last saved position')
      const date=stamp(room.updatedAt)
      return `<div class="room-row">
        <div class="room-row-info">${identity(room,false)}<span>${colorLabel(room)}</span><small>${esc(date)} · ${esc(result)}</small></div>
        <button type="button" class="plain" data-action="${action}" data-code="${local?esc(localKey(room)):code}" aria-label="${label} ${code}">${label}</button>
      </div>`
    }).join('')
  }
  const where=localOnly()?tr('en el servidor local','on the local server'):tr('en el servidor','on the server')
  const skipped=rooms.skipped>0?`<p class="room-skipped" role="status">${rooms.skipped===1
    ?tr('Se ha omitido una partida con datos ilegibles '+where+'.','One game with unreadable data '+where+' was skipped.')
    :tr('Se han omitido '+esc(rooms.skipped)+' partidas con datos ilegibles '+where+'.',esc(rooms.skipped)+' games with unreadable data '+where+' were skipped.')}</p>`:''
  return skipped+(active||empty)+section(tr('Resultados pendientes','Pending results'),pending,false)+
    section(tr('Historial en este navegador','History in this browser'),saved,true)+
    (rooms.storageError?`<p>${saveWarning}</p>`:'')
}

export function roomBrief(s) {
  const {rooms,play}=s
  const room=rooms.current
  if(play.reviewing)return reviewing(play)
  if(rooms.archived) return expired(room)?expiredCopy+' · '+readOnly:readOnly
  const warning=rooms.resignWarning||rooms.moveWarning
  if(room.state==='active'&&!play.over&&warning)return warning
  if(rooms.paused&&!rooms.error)return tr('Pausa por inactividad. Pulsa «Reintentar» en el panel para continuar.','Paused due to inactivity. Select “Retry” in the panel to resume.')
  if(errorText(rooms)) return errorText(rooms)
  if(s.notice?.text) return s.notice.text
  if(play.browsing) return play.status
  if((rooms.busy||rooms.reconnecting)&&!play.over) return tr('Sincronizando la partida…','Syncing game…')
  const manual=rooms.manual&&!play.over?tr(' · Pulsa «Actualizar» en el panel',' · Select “Refresh” in the panel'):''
  if(room.state==='waiting') return tr('Esperando a tu rival · Código ','Waiting for your opponent · Code ')+room.code+manual
  if(myTurn(room)&&room.offer&&room.offer!==room.color)return tr('Tu rival ofrece tablas.','Your opponent offers a draw.')+' '+play.status
  if(room.state==='active'&&play.history?.length)return play.status+' · '+numbered(play.history.length,play.history.at(-1))+manual
  return play.status+manual
}

function canRematch({rooms,play}) {
  return rooms?.current?.state==='finished'&&!isInactive(rooms.current)&&play.over&&!play.browsing&&!play.reviewing&&!disabled(rooms)
}

function canStudy({rooms,play}) {
  const r=rooms.current
  return r?.state==='finished'&&!isInactive(r)&&['1-0','0-1','1/2-1/2'].includes(r.result)&&
    play.over&&!play.browsing&&!play.reviewing&&!rooms.busy&&!rooms.open
}
function canReview(s) {
  const r=s.rooms.current
  return canStudy(s)&&r.moves.length>(r.color==='b'?1:0)
}
function reviewing(play) {
  const p=play.progress
  return tr('Revisando tu partida','Reviewing your game')+(p?' · '+p.done+tr(' de ',' of ')+p.total:'…')
}
const live=({rooms,play})=>rooms.current?.state==='active'&&!rooms.open&&!disabled(rooms)&&!play.over&&!play.browsing
const canOffer=r=>!myTurn(r)&&r.moves.length>=2&&!r.offer&&!r.offerDeclined
const canAnswer=r=>myTurn(r)&&r.offer===(r.color==='w'?'b':'w')
const idle=r=>!myTurn(r)&&Date.now()>=r.updatedAt+7*day
const archiveIdle=tr('Cerrar por inactividad','Close due to inactivity')

function drawOptions(s,linkButton) {
  if(!live(s))return ''
  const r=s.rooms.current
  if(canAnswer(r))return `<div class="room-draw">
    <p role="status">${tr('Tu rival ofrece tablas. Si mueves, rechazas la oferta.','Your opponent offers a draw. Moving declines the offer.')}</p>
    <div>${linkButton('roomsAccept',tr('Aceptar tablas','Accept draw'),'check','primary')}
      ${linkButton('roomsDecline',tr('Rechazar','Decline'),'close','secondary')}</div>
  </div>`
  if(r.offer===r.color)return `<p class="room-offer" role="status">${tr('Has ofrecido tablas.','You offered a draw.')}</p>`
  if(!myTurn(r)&&r.offerDeclined)return `<p class="room-offer" role="status">${tr('Tu rival ha rechazado las tablas.','Your opponent declined the draw.')}</p>`
  return ''
}

function presence(rooms) {
  if(roomMode()==='sites'||rooms.manual||rooms.offline||rooms.paused||rooms.reconnecting||typeof rooms.presence!=='boolean')return ''
  return `<small role="status" class="room-presence${rooms.presence?' room-online':''}">${rooms.presence?
    tr('Rival en la sala','Opponent in the room'):tr('Rival ausente','Opponent away')}</small>`
}

export const atStake=room=>room.moves?.length>=2 || room.moves?.length===1 && room.color==='w'

function returnNote(room) {
  const waiting=room.state==='waiting'
  const until=stamp(room.updatedAt+(waiting?1:90)*day)
  if(!waiting && room.clock && room.moves.length<2) return tr('El reloj aún no corre. Si falta una primera jugada a los 5 minutos, la partida se cierra sin resultado.',
    'The clock is not running yet. If a first move is missing after 5 minutes, the game closes with no result.')
  if(!waiting && room.clock) return tr('El reloj sigue corriendo aunque salgas. Si se te agota el tiempo, pierdes, salvo que tu rival no pueda dar mate.',
    'The clock keeps running if you leave. If your time runs out you lose, unless your opponent cannot checkmate.')
  const message=waiting?
    tr('La invitación caduca el '+until+' (24 h). Puedes volver desde «Mis partidas».',
      'This invitation expires on '+until+' (24 hours). Return via “My games”.'):
    tr('Puedes salir sin abandonar con «Contra la máquina». Si nadie mueve, la sala caduca el '+until+' (90 días).',
      'Choose “Play computer” to leave without resigning. If nobody moves, this game expires on '+until+' (90 days).')
  const limit=!waiting&&!myTurn(room)&&!idle(room)?
    tr(' Tras 7 días de espera puedes cerrar sin resultado.',' After waiting 7 days, you can close without a result.'):''
  return message+limit
}

function shareTools(room,{esc,icon}) {
  const waiting=room.state==='waiting'
  const code=esc(room.code)
  const link=waiting&&invitationURL(room.code)
  const feedback='<small role="status" aria-atomic="true"></small>'
  return `<div class="room-share" data-code="${code}">
    ${link?`<div class="room-invite-link">
        <label class="room-url">${icon('link')}<input type="text" class="room-copy-link" readonly dir="ltr"
          aria-label="${inviteTitle}" value="${esc(link)}" spellcheck="false" autocomplete="off"></label>
        <div class="room-invite-actions">
          <button type="button" class="primary" data-action="roomsShare">${icon('share')}${shareTitle}</button>
          <button type="button" class="secondary" data-action="roomsCopyLink">${icon('copy')}${copyLink}</button>
          <button type="button" class="secondary" data-action="roomsQR" aria-haspopup="dialog">${icon('qr')}${qrTitle}</button>
        </div>
      </div>${feedback}`:''}
    <div class="room-share-line">
      <span class="room-token" dir="ltr">${code}</span>
      <button type="button" data-ui="roomCopy" aria-label="${copy} · ${code}" title="${copy}">${icon('copy')}${waiting?copy:''}</button>
    </div>
    ${link?'':feedback}
  </div>`
}

export function roomPanel(s,score,jump,{icon,esc,linkButton,liveNotice,preparing}) {
  const {play,rooms}=s
  const room=rooms.current, code=esc(room.code)
  const waiting=room.state==='waiting'
  const invite=waiting&&invitationURL(room.code)
  const seat=waiting?(room.color==='w'?tr('Jugarás con blancas','You will play White'):tr('Jugarás con negras','You will play Black')):
    room.state==='finished'?(room.color==='w'?tr('Jugaste con blancas','You played White'):tr('Jugaste con negras','You played Black')):
    room.color==='w'?tr('Juegas con blancas','You play White'):tr('Juegas con negras','You play Black')
  const guest=invite&&secondPlayerURL()
  const active=room.state==='active'&&!play.over&&!rooms.archived
  const warning=active?rooms.resignWarning:''
  // Said next to the turn, where a phone shows it without scrolling.
  const lost=active?rooms.moveWarning:''
  const stale=rooms.archived&&expired(room)
  const fault=errorText(rooms)
  const sync=(waiting||active)&&!play.browsing&&!fault&&(roomMode()==='sites'||rooms.manual)
  const manual=waiting?tr('Modo manual. Actualiza para comprobar si tu rival se ha unido.','Manual mode. Refresh to see if your opponent has joined.'):
    tr('Modo manual. Actualiza para ver la respuesta de tu rival.','Manual mode. Refresh to see your opponent’s response.')
  const heading=play.browsing?tr('Historial','History'):waiting?tr('Invita a un amigo','Invite a friend'):
    stale?tr('Partida caducada','Expired game'):isInactive(room)?closed:
    play.over?tr('Fin de la partida','Game over'):tr('Partida amistosa','Friendly game')
  const share=shareTools(room,{esc,icon})
  const claim=play.claimable&&active&&!play.browsing?linkButton('claim',tr('Reclamar tablas','Claim draw'),'check','inline',disabled(rooms)):''
  const current=play.browsing?jump(play.history.length,tr('Volver a la partida','Back to the game')):''
  const pgn=!waiting&&(play.history.length||play.over||stale)?linkButton('pgn','PGN','file','plain'):''
  const review=canReview(s)?reviewOutcome(s,{esc,icon}):null
  const study=canStudy(s)?`<div class="room-study">
    ${linkButton('roomsStudy',rooms.helpBlocked?tr('Ver partida','View game'):tr('Analizar mi partida','Analyse my game'),'search','primary')}
    ${linkButton('roomsTogether',tr('Revisar juntos','Review together'),'friends','secondary',rooms.offline)}
    <small>${rooms.archived?
      tr('Para revisar juntos, ambos debéis abrir la partida desde vuestro historial mientras siga disponible en el servidor.',
        'To review together, both players must open the game from their history while it is available on the server.'):
      tr('Tu rival puede elegir «Revisar juntos» desde el resultado o su historial.',
        'Your opponent can select “Review together” from the result or their history.')}</small></div>`:''
  const analysis=canReview(s)&&!rooms.helpBlocked?linkButton('roomsAnalyze',tr('Buscar retos con Stockfish','Find challenges with Stockfish'),'target','inline'):''
  const offer=live(s)&&canOffer(room)?linkButton('roomsOffer',tr('Ofrecer tablas','Offer draw'),'','plain'):''
  const inactivity=live(s)&&idle(room)?`<button type="button" class="inline room-close-idle" data-action="roomsArchiveIdle" aria-haspopup="dialog">${icon('clock')}${archiveIdle}</button>`:''
  const status=stale||isInactive(room)?tr('Sin resultado','No result'):play.status
  const description=rooms.archived?readOnly+(status&&(play.over||stale)?' · '+status:''):status
  const controls=waiting?
    `<button type="button" class="inline" data-action="roomsCancel" aria-haspopup="dialog" data-code="${code}" ${disabled(rooms)?'disabled':''}>${icon('close')}${cancel}</button>`:
    play.reviewing?linkButton('cancel',tr('Cancelar revisión','Cancel review'),'close','secondary'):
    canRematch(s)?`<button type="button" class="secondary" data-action="roomsRematch" aria-haspopup="dialog">${icon('reset')}${rematch}</button>`:
    active&&!play.browsing?`<button type="button" class="inline room-resign" data-ui="roomResign" aria-haspopup="dialog" ${disabled(rooms)?'disabled':''}>${icon('flag')}${resign}</button>`:''
  return `<div class="content game room-game${waiting?' room-waiting':''}">
    <div class="category"><span class="room-seat">${disk(room.color)}${seat}</span>${waiting?
      `<span class="room-wait">${icon('clock')}${tr('En espera','Waiting')}</span>`:share}</div>
    <h1>${heading}</h1>
    ${waiting?`<p class="description">${inviteHint(room.color)}</p>
      ${share}${guest?`<a class="room-guest" target="_blank" rel="noopener noreferrer" href="${esc(invite)}">${tr('Abrir para el segundo jugador','Open for the second player')}</a>`:''}`:
      `<div class="room-status"><p class="description${lost?' room-alert':''}"${lost?' role="alert"':''}>${rooms.busy||play.reviewing||rooms.reconnecting?'<i class="spinner"></i>':''}${esc(play.reviewing?preparing||reviewing(play):lost||description)}</p>${active&&!play.browsing?presence(rooms):''}</div>`}
    ${sync?`<div class="room-sync">${rooms.manual?`<small role="status">${manual}</small>`:''}${linkButton('roomsRefresh',refresh,'reset','plain',rooms.busy||rooms.reconnecting&&!room.clock)}</div>`:''}
    ${active&&roomMode()==='sites'?`<div class="room-spectators"><button class="secondary" type="button" data-action="roomsSpectators">${tr('Invitar espectadores','Invite spectators')}</button><p role="status"></p><input hidden readonly aria-label="${tr('Enlace para espectadores','Spectator link')}"><small>${tr('Cualquier persona con el enlace puede ver la partida hasta que caduque. Cada jugador puede crear hasta 16 enlaces; después se retiran los más antiguos.','Anyone with the link can watch until the game expires. Each player can create up to 16 links; older links are then removed.')}</small></div>`:''}
    ${rooms.storageError&&!rooms.archived?`<div class="room-error"><span>${saveWarning}</span>${play.over&&!fault?linkButton('roomsRefresh',retry,'reset','inline',rooms.busy):''}</div>`:''}
    ${fault?`<div class="room-error"><span role="status">${esc(fault)}</span>${linkButton('roomsRefresh',retry,'reset','inline',rooms.busy)}</div>`:''}
    ${review?.html||''}
    ${s.notice?.text!==fault&&s.notice?.text!==warning&&!(review&&s.notice?.kind==='review')?liveNotice(s.notice):''}
    ${study}
    ${study&&rooms.helpBlocked?`<p class="room-return" role="status">${esc(rooms.helpNotice)}</p>`:''}
    ${drawOptions(s,linkButton)}
    ${waiting?'':score}
    ${claim}
    ${warning?`<p class="room-resign-warning" role="status">${icon('flag')}<span>${esc(warning)}</span></p>`:''}
    ${controls||current||pgn||analysis?`<div class="actions room-actions">${analysis}${offer}${controls}${current}${pgn}</div>`:''}
    ${inactivity}
    ${waiting||active?`<small class="room-return">${esc(returnNote(room))}</small>`:''}
  </div>`
}

// Move the caret with the normalized prefix so a paste or an edit in the
// middle of a code does not unexpectedly move it to the last character.
function editCode(input) {
  input.setCustomValidity('')
  const value=normalizeCode(input.value)
  if(value===input.value) return
  const caret=normalizeCode(input.value.slice(0,input.selectionStart)).length
  input.value=value
  input.setSelectionRange(caret,caret)
}

async function sendInvitation(button,room,action) {
  const box=button.closest('.room-share')
  if(!box?.isConnected||box.dataset.code!==room.code)return
  const field=box.querySelector('.room-copy-link')
  const link=action!=='roomCopy'
  const value=link?invitationURL(room.code):room.code
  if(!value||link&&!field)return
  // Keep the original user activation for navigator.share/clipboard. Ignore
  // late completion if a second action or a room update replaced this one.
  const latest=Symbol()
  box._request=latest
  const feedback=box.querySelector('small')
  clearTimeout(box._copied)
  feedback.textContent=''
  let result='manual'
  try {
    if(action==='roomsQR') {
      if(await showInviteQR(room.code))return
    } else if(action==='roomsShare') result=await shareInvite(room.code)
    else if(await copyInvite(value))result='copied'
  } catch { /* Leave a selectable fallback if a browser API is unavailable. */ }
  if(!box.isConnected||box._request!==latest||result==='cancelled')return
  if(result==='shared')return
  if(result==='copied') {
    feedback.textContent=action==='roomsShare'?
      tr('Enlace copiado. Pégalo en un mensaje privado.','Link copied. Paste it into a private message.'):
      link?tr('Enlace copiado','Link copied'):tr('Código copiado','Code copied')
    box._copied=setTimeout(()=>{feedback.textContent=''},3500)
    return
  }
  if(link) {
    field.value=value
    field.focus()
    field.select()
    feedback.textContent=action==='roomsQR'?
      tr('No se pudo mostrar el QR. Copia el enlace seleccionado.','Could not display the QR code. Copy the selected link.'):
      tr('Copia el enlace seleccionado.','Copy the selected link.')
  } else {
    window.getSelection()?.selectAllChildren(box.querySelector('.room-token'))
    feedback.textContent=tr('Copia los seis caracteres.','Copy the six characters.')
  }
}

// Keep the two forms mounted while the list changes. Refresh only the rows
// and retain keyboard focus on the same game, never just the same row number.
function refreshLobby(modal,rooms,helpers) {
  const list=modal.querySelector('.room-list')
  if(!list) return
  const html=roomRows(rooms,helpers)
  if(list._rows!==html) {
    const active=list.contains(document.activeElement)?document.activeElement.dataset:null
    const top=modal.scrollTop
    list.innerHTML=html
    list._rows=html
    if(active) {
      const replacement=[...list.querySelectorAll('button')].find(btn=>
        btn.dataset.action===active.action&&btn.dataset.code===active.code)
      ;(replacement||modal.querySelector('[data-action="roomsRefresh"]')).focus({preventScroll:true})
      modal.scrollTop=top
    }
  }
  const alert=modal.querySelector('.room-alert')
  const error=helpers.hideError&&!rooms.offline&&!rooms.paused?'':errorText(rooms)
  if(alert.textContent!==error) {
    alert.hidden=!error
    alert.textContent=error
    if(error) alert.scrollIntoView({block:'nearest'})
  }
  const note=modal.querySelector('.room-message')
  const message=rooms.notice||''
  if(note&&note.textContent!==message) {
    note.textContent=message
    note.hidden=!message
    if(message)note.scrollIntoView({block:'nearest'})
  }
  for(const btn of modal.querySelectorAll('.room-lobby button')) {
    const action=btn.dataset.action
    const local=action==='roomsKeep'||action==='roomsName'||action==='roomsNameClose'||btn.form?.id==='room-label'
    const recovery=['roomsBackup','roomsPickFile','roomsKeepAccess','roomsRecover'].includes(action)
    const blocked=!local&&action!=='roomsClose'&&(rooms.busy||rooms.offline&&!recovery&&!['roomsRefresh','roomsArchive'].includes(action))
    btn.setAttribute('aria-disabled',String(blocked))
  }
  list.setAttribute('aria-busy',String(rooms.busy))
}

export function roomControls({modal,showDialog,read,send,esc,icon}) {
  let resignation=null, cancellation=null, opposite=null, edited=null, dismissed='', submitted=''
  let idleRequest=null, invite=null, recovery=null, inspection=0, qrRoom=null
  let spectator=null,pace='',ticker=null
  function animate() {
    const {rooms}=read()
    paintClocks(rooms)
    const running=!rooms?.open && (!!rooms?.clock?.running && rooms.clock.wait!==null ||
      rooms?.clock?.opening!==undefined && rooms.current?.state==='active' && !rooms.archived)
    if(running && !ticker) {
      ticker=setInterval(()=>paintClocks(read().rooms),100)
      ticker.unref?.()
    } else if(!running && ticker) {
      clearInterval(ticker)
      ticker=null
    }
  }
  function renderSpectator(rooms) {
    if(spectator && (rooms?.current?.code!==spectator.code ||
       rooms.current.createdAt!==spectator.createdAt || rooms.current.state!=='active')) spectator=null
    const box=globalThis.document?.querySelector?.('.room-spectators')
    if(!box||!spectator)return
    const field=box.querySelector('input'),note=box.querySelector('p'),button=box.querySelector('button')
    button.disabled=!!spectator.pending
    if(spectator.pending)note.textContent=tr('Creando enlace…','Creating link…')
    else if(spectator.url) {
      field.value=spectator.url
      field.hidden=false
      note.textContent=spectator.copied?tr('Enlace copiado. Compártelo con quien quieras que observe.',
        'Link copied. Share it with your spectators.'):tr('Copia el enlace para compartirlo.','Copy the link to share it.')
    } else if(spectator.error)note.textContent=tr('No se pudo crear el enlace. Inténtalo de nuevo.','Could not create the link. Try again.')
  }
  const lobbyOpen=()=>modal.open&&modal.dataset.dialog==='rooms'
  function showRecovery(file) {
    const confirm=modal.querySelector('.room-replace')
    if(!lobbyOpen()||!confirm)return
    recovery=file||null
    confirm.hidden=!recovery
    confirm.querySelector('bdi').textContent=file?.name||''
    if(file) {
      confirm.querySelector('[data-action="roomsKeepAccess"]').focus()
      confirm.scrollIntoView({block:'nearest'})
    }
  }
  function clearRecovery(focus=false) {
    inspection++
    showRecovery(null)
    const note=modal.querySelector('.room-file-status')
    if(note)note.textContent=''
    const input=modal.querySelector('#room-recovery')
    if(input)input.value=''
    if(focus)modal.querySelector('[data-action="roomsPickFile"]')?.focus()
  }
  async function checkRecovery(input) {
    const id=++inspection, file=input.files?.[0]
    const note=modal.querySelector('.room-file-status')
    if(!note||!lobbyOpen())return
    showRecovery(null)
    note.textContent=''
    if(!file)return
    // Reads can finish after a different selection, a collapsed section or a
    // closed dialog. Only the exact selection that passed may be confirmed.
    const current=()=>inspection===id&&lobbyOpen()&&read().rooms?.open&&
      modal.querySelector('#room-recovery')===input&&input.files?.[0]===file
    const invalid=tr('Copia de acceso no válida. Elige el archivo JSON privado que descargaste desde aquí.',
      'Invalid access backup. Choose the private JSON file you downloaded here.')
    let error=invalid
    if(Number.isSafeInteger(file.size)&&file.size>0&&file.size<=1024) {
      note.textContent=tr('Comprobando archivo…','Checking file…')
      try {
        const {serverId,readSeatFile}=await import('./rooms.js')
        if(!current())return
        readSeatFile(await file.text(),serverId())
        error=''
      } catch(e) {
        if(e?.code==='wrong_server')error=tr('Esta copia pertenece a otro servidor. Elige la que descargaste en este sitio.',
          'This backup belongs to a different server. Choose the one you downloaded from this site.')
        else if(e?.code!=='invalid_file')error=tr('No se pudo leer la copia de acceso. Vuelve a elegir el archivo.',
          'Could not read the access backup. Choose the file again.')
      }
    }
    if(!current())return
    note.textContent=error
    if(error) {
      input.value=''
      note.scrollIntoView?.({block:'nearest'})
    } else showRecovery(file)
  }
  function askIdle(s) {
    const room=s.rooms.current
    if(!live(s)||!idle(room)||modal.open)return
    idleRequest={code:room.code,createdAt:room.createdAt,revision:room.revision,updatedAt:room.updatedAt}
    showDialog('room-archive-idle',archiveIdle,`<p>${tr('Llevas al menos 7 días esperando a tu rival en','You have waited at least 7 days for your opponent in')}
      <b dir="ltr">${esc(room.code)}</b>. ${tr('La partida se cerrará sin resultado. Nadie ganará ni podrá continuarla.',
      'The game will close without a result. Neither side wins and the game cannot be resumed.')}</p>
      <div class="actions">
        <button type="button" class="secondary" data-ui="close" autofocus>${keep}</button>
        <button type="button" class="primary" data-action="roomsArchiveIdleConfirm">${tr('Cerrar sin resultado','Close without a result')}</button>
      </div>`)
  }
  function confirmableIdle(s) {
    return idleRequest&&s.rooms&&modal.open&&modal.dataset.dialog==='room-archive-idle'&&live(s)&&idle(s.rooms.current)&&
      Object.entries(idleRequest).every(([key,value])=>s.rooms.current[key]===value)
  }
  function rowFocus(action,code) {
    const target=modal.querySelector(`[data-action="${action}"][data-code="${code}"]`)
    ;(target||modal.querySelector('[data-action="roomsRefresh"]'))?.focus()
  }
  function waiting(rooms,code) {
    const room=rooms?.open?rooms.list.find(r=>r.code===code):rooms?.current
    return room?.code===code&&room.state==='waiting'?room:null
  }
  function canCancel(rooms) {
    if(!rooms||!cancellation||!modal.open||rooms.busy||rooms.offline)return false
    if(cancellation.inline) {
      if(!lobbyOpen()||!rooms.open)return false
    } else if(modal.dataset.dialog!=='room-cancel'||rooms.open||disabled(rooms))return false
    const room=waiting(rooms,cancellation.code)
    return room&&room.revision===cancellation.revision&&room.updatedAt===cancellation.updatedAt&&room.createdAt===cancellation.createdAt
  }
  function askCancel(rooms,code) {
    if(!validCode(code)||rooms.offline||rooms.busy)return
    const room=waiting(rooms,code)
    if(!room||(!rooms.open&&disabled(rooms)))return
    cancellation={code,revision:room.revision,updatedAt:room.updatedAt,createdAt:room.createdAt,inline:rooms.open}
    if(rooms.open) {
      render()
      modal.querySelector('[data-action="roomsKeep"]')?.focus()
    } else showDialog('room-cancel',cancelTitle,confirmation(esc(code),false))
  }
  function dismissCancel() {
    const code=cancellation?.code
    cancellation=null
    render()
    if(code&&lobbyOpen())rowFocus('roomsCancel',code)
  }
  function editLabel(rooms,code) {
    if(!validCode(code)||!lobbyOpen()||!rooms.open)return
    const room=available(rooms).find(r=>r.code===code)
    const key=labelKey(room)
    if(!key)return
    edited={code,key}
    const form=modal.querySelector('#room-label')
    form.querySelector('b').textContent=code
    form.querySelector('[role=alert]').hidden=true
    const input=form.querySelector('input')
    input.value=labels()[key]?.name||''
    form.hidden=false
    input.focus()
    input.select()
  }
  function endEdit(focus=true) {
    if(!edited)return
    const {code}=edited
    edited=null
    const form=modal.querySelector('#room-label')
    if(form)form.hidden=true
    if(focus) {
      render()
      rowFocus('roomsName',code)
    }
  }
  function canEdit(rooms) {
    return rooms?.open&&lobbyOpen()&&edited&&available(rooms).some(r=>labelKey(r)===edited.key)
  }
  globalThis.addEventListener?.('storage',e=>{
    if(e.key===nameStore) {
      if(lobbyOpen())render()
      return
    }
    if(e.key!==null&&e.key!=='chess-academy.room-player.v1')return
    try {localStorage.removeItem(nameStore)} catch {}
    endEdit(false)
    if(lobbyOpen())clearRecovery()
  })
  function render() {
    const {rooms}=read()
    renderSpectator(rooms)
    animate()
    if(qrRoom&&(rooms?.open||rooms?.current?.state!=='waiting'||rooms.current.code!==qrRoom.code||
       rooms.current.createdAt!==qrRoom.createdAt)) {
      closeInviteQR()
      qrRoom=null
    }
    if(idleRequest&&!confirmableIdle(read())) {
      idleRequest=null
      if(modal.open&&modal.dataset.dialog==='room-archive-idle')modal.close()
    }
    if(modal.open&&modal.dataset.dialog==='room-resign'&&!canResign(rooms)) modal.close()
    // The game ended under the question: show the result instead.
    if(modal.open&&modal.dataset.dialog==='room-leave'&&!clocked(rooms)) modal.close()
    if(cancellation&&!canCancel(rooms)) {
      cancellation=null
      if(modal.open&&modal.dataset.dialog==='room-cancel')modal.close()
    }
    if(edited&&!canEdit(rooms))endEdit(false)
    if(!rooms?.open) {
      inspection++
      invite=recovery=null
      if(lobbyOpen())modal.close()
      return
    }
    if(!lobbyOpen()) {
      dismissed=submitted=''
      inspection++
      invite=recovery=null
      const invited=validCode(rooms.invite)&&!opposite
      showDialog('rooms',invited?tr('Invitación a partida','Game invitation'):opposite?rematch:openTitle,lobby(icon,opposite,invited,pace))
      opposite=null
      pace=''
      const file=modal.querySelector('#room-recovery')
      file?.addEventListener('change',()=>checkRecovery(file))
      const backup=modal.querySelector('.room-access-file')
      backup?.addEventListener('toggle',()=>{
        if(!backup.open&&lobbyOpen()&&modal.contains(backup))clearRecovery()
      })
      const code=modal.querySelector('#room-code')
      code?.addEventListener('input',e=>{
        if(e.isComposing)return
        editCode(code)
        const now=read().rooms
        updateJoin(modal,now)
        if(submitted&&now?.error&&!now.offline&&!now.paused) {
          dismissed=now.error
          const alert=modal.querySelector('.room-alert')
          alert.textContent=''
          alert.hidden=true
        }
      })
      modal.querySelector('.room-lobby')?.addEventListener('keydown',e=>{
        if(e.key!=='Escape'||e.isComposing||e.defaultPrevented)return
        if(e.target.closest('.room-replace')){e.preventDefault();clearRecovery(true)}
        else if(e.target.closest('.room-confirm')){e.preventDefault();dismissCancel()}
        else if(e.target.closest('#room-label')){e.preventDefault();endEdit()}
      })
    }
    if(rooms.invite!==invite) {
      invite=rooms.invite
      const field=modal.querySelector('#room-code')
      if(validCode(invite)&&field) {
        field.value=invite
        field.setCustomValidity?.('')
        // Focus the explicit confirmation, not the pre-filled field. Opening
        // an invitation on a phone should not cover it with the keyboard.
        modal.querySelector('#room-join button')?.focus?.({preventScroll:true})
      }
    }
    if(rooms.error!==dismissed)dismissed=''
    updateJoin(modal,rooms)
    const hideError=dismissed||submitted&&submitted!==modal.querySelector('#room-code')?.value
    refreshLobby(modal,rooms,{esc,icon,cancelling:cancellation?.code,hideError})
  }
  function canResign(rooms) {
    const room=rooms?.current
    return room?.state==='active'&&resignation?.code===room.code&&
      resignation.revision===room.revision&&!disabled(rooms)
  }
  function confirm(rooms) {
    const room=rooms?.current
    if(room?.state!=='active'||disabled(rooms)) return
    resignation={code:room.code,revision:room.revision}
    const warning=read().play.resignResult==='1/2-1/2'
      ?tr('Tu rival no puede dar mate. Se declararán tablas en la partida ','Your opponent cannot checkmate. A draw will be recorded for game ')
      :tr('Tu rival ganará la partida ','Your opponent will win game ')
    showDialog('room-resign',tr('¿Abandonar la partida?','Resign this game?'),
      `<p>${warning}<b>${esc(room.code)}</b>.
        ${room.clock?tr('Con reloj, salir no detiene tu tiempo.','With a clock, leaving does not stop your time.'):
          tr('Si piensas volver, elige «Contra la máquina» para salir sin abandonar.',
          'To leave without resigning, choose “Play computer” instead.')}</p>
        <div class="actions">
          <button type="button" class="secondary" data-ui="close" autofocus>${tr('Cancelar','Cancel')}</button>
          <button type="button" class="primary" data-action="roomsResign">${resign}</button>
        </div>`)
  }
  // Leaving asks first only when time can be lost: a running clock, or White
  // waiting for the reply that starts it.
  const clocked=rooms=>!!rooms?.current?.clock && rooms.current.state==='active' &&
    atStake(rooms.current) && !rooms.archived && !rooms.open
  let leaving=null
  function guardLeave(go) {
    if(!clocked(read().rooms)) return go()
    leaving=go
    const running=read().rooms.current.moves.length>=2
    showDialog('room-leave',running?tr('¿Salir con el reloj en marcha?','Leave with a clock running?'):
        tr('¿Salir de la partida?','Leave the game?'),
      `<p>${running?tr('El tiempo cuenta aunque salgas y puedes perder la partida. Volverás desde «Mis partidas».',
        'Time counts while you are away and you can lose the game. Return via “My games”.'):
        tr('Tu reloj arrancará poco después de que respondan las negras, estés o no. Volverás desde «Mis partidas».',
          'Your clock starts shortly after Black replies, whether or not you are here. Return via “My games”.')}</p>
      <div class="actions">
        <button type="button" class="secondary" data-ui="close" autofocus>${tr('Seguir jugando','Keep playing')}</button>
        <button type="button" class="primary" data-action="roomsLeaveConfirm">${tr('Salir','Leave')}</button>
      </div>`)
  }
  function click(button) {
    const s=read(), {rooms}=s
    const {ui,action,code}=button.dataset
    if(!rooms||button.getAttribute?.('aria-disabled')==='true') return
    if(action==='roomsSpectators') {
      if(rooms.current?.state!=='active'||rooms.open||rooms.offline)return
      const box=button.closest('.room-spectators'),room=rooms.current
      if(!box||button.disabled)return
      if(!spectator || spectator.code!==room.code || spectator.createdAt!==room.createdAt)
        spectator={code:room.code,createdAt:room.createdAt}
      const current=spectator
      current.pending=true
      current.error=false
      renderSpectator(rooms)
      return Promise.resolve(current.url||spectatorInvitation(room.code)).then(async url=>{
        if(spectator!==current)return
        current.url=url
        try {
          await navigator.clipboard.writeText(url)
          current.copied=true
        } catch {current.copied=false}
      }).catch(()=>{
        current.error=true
      }).finally(()=>{
        if(spectator!==current)return
        current.pending=false
        renderSpectator(read().rooms)
        if(current.url&&!current.copied) {
          const field=globalThis.document?.querySelector?.('.room-spectators input')
          field?.focus()
          field?.select()
        }
      })
    }
    if(ui==='roomCopy'&&rooms.current)return sendInvitation(button,rooms.current,ui)
    if(['roomsShare','roomsCopyLink','roomsQR'].includes(action)) {
      if(rooms.current?.state!=='waiting'||rooms.open||rooms.archived)return
      if(action==='roomsQR')qrRoom=rooms.current
      return sendInvitation(button,rooms.current,action)
    }
    if(ui==='roomResign') return confirm(rooms)
    if(action==='roomsKeep')return dismissCancel()
    if(action==='roomsName')return editLabel(rooms,code)
    if(action==='roomsNameClose')return endEdit()
    if(action==='roomsRematch'&&canRematch(read())&&!rooms.open) {
      opposite=rooms.current.color==='w'?'b':'w'
      pace=rooms.current.clock?.control??''
      return send('roomsOpen')
    }
    if(action==='roomsOpen') {
      if(modal.open) modal.close()
      return send(action)
    }
    if(action==='roomsClose') return send(action)
    if(rooms.busy) return
    if(action==='roomsStudy'||action==='roomsTogether') {
      if(!canStudy(s)||action==='roomsTogether'&&rooms.offline)return
      return send(action)
    }
    if(action==='roomsAnalyze')return canReview(s)&&!rooms.helpBlocked?send(action):undefined
    if(action==='roomsArchiveIdle')return askIdle(s)
    if(action==='roomsArchiveIdleConfirm') {
      if(!confirmableIdle(s))return
      idleRequest=null
      modal.close()
      return send('roomsArchiveIdle')
    }
    if(['roomsOffer','roomsAccept','roomsDecline'].includes(action)) {
      if(!live(s)||modal.open)return
      if(action==='roomsOffer'?canOffer(rooms.current):canAnswer(rooms.current))return send(action)
      return
    }
    if(action==='roomsCancel')return askCancel(rooms,code)
    dismissed=submitted=''
    if(rooms.open&&lobbyOpen()) {
      if(action==='roomsBackup')return send(action)
      if(action==='roomsPickFile') {
        clearRecovery()
        return modal.querySelector('#room-recovery').click()
      }
      if(action==='roomsKeepAccess')return clearRecovery(true)
      if(action==='roomsRecover'&&recovery) {
        const file=recovery
        if(file!==modal.querySelector('#room-recovery')?.files?.[0]||modal.querySelector('.room-replace')?.hidden)return
        clearRecovery(true)
        return send(action,file)
      }
    }
    if(action==='roomsCancelConfirm') {
      if(code!==cancellation?.code||!canCancel(rooms))return
      if(!cancellation.inline)modal.close()
      cancellation=null
      return send('roomsCancel',code)
    }
    if(action==='roomsResign') {
      if(!modal.open||modal.dataset.dialog!=='room-resign'||!canResign(rooms)) return
      modal.close()
      resignation=null
      return send(action)
    }
    if(action==='roomsLeave') return guardLeave(()=>send('roomsLeave'))
    if(action==='roomsLeaveConfirm') {
      const go=leaving
      leaving=null
      modal.close()
      return go?.()
    }
    if(action==='roomsLeave'||action==='roomsRefresh') return send(action)
    if(action==='roomsArchive') return send(action,code)
    if(action==='roomsResume'&&validCode(code)&&!rooms.offline)return send(action,code)
  }
  function submit(form) {
    const {rooms}=read()
    if(form.id==='room-label') {
      if(!canEdit(rooms))return
      if(saveLabel(edited.key,cleanLabel(form.querySelector('input').value)))endEdit()
      else form.querySelector('[role=alert]').hidden=false
      return
    }
    if(!rooms?.open||rooms.busy||rooms.offline) return
    if(form.id==='room-create') {
      dismissed=submitted=''
      const color=new FormData(form).get('seat'),clock=form.querySelector?.('input[name="clock"]:checked')?.value
      return send('roomsCreate',timeControls.includes(clock)?{color,clock}:color)
    }
    if(form.id!=='room-join') return
    const field=form.elements.namedItem('code')
    editCode(field)
    if(!validCode(field.value)) {
      field.setCustomValidity(tr('Usa seis letras o números. Los códigos no incluyen I, O, 0 ni 1.',
        'Use six letters or digits. Codes never include I, O, 0 or 1.'))
      field.reportValidity()
      return
    }
    dismissed=''
    submitted=field.value
    send(mySeat(rooms,field.value)?'roomsResume':'roomsJoin',field.value)
  }
  return {render,click,submit,guardLeave}
}
