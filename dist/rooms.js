import {tr} from './language.js'
import {publicRoom,updateRoomGame} from './room-game.js'
import {gameLibrary,localKey} from './room-storage.js'
import {roomLibrary} from './room-library.js'
import {roomSync} from './room-sync.js'
import {subscribe} from './room-events.js'
import {connectReview} from './review-sync.js'
import {activityKey,roomActivity} from './room-activity.js'
import {flagMargin,timeLeft,untilFlag} from './clock.js'

const storageKey='chess-academy.room-player.v1'
const validCode=/^[A-HJ-NP-Z2-9]{6}$/
const problem=code=>Object.assign(new Error(code),{code})
const keyPattern=/^[a-f0-9]{64}$/

// Keep the credential separate from training exports, invitation links and
// PGNs. The two loopback names are equivalent only on the same local port.
export function serverId() {
  const url=new URL(location.origin)
  if(url.hostname==='127.0.0.1') url.hostname='localhost'
  return url.origin
}
export function readSeatFile(text,server) {
  let data
  try {data=JSON.parse(text)} catch {throw problem('invalid_file')}
  if(data?.format!=='chess-academy-seat-v1' || typeof data.server!=='string' || !data.server ||
    typeof data.key!=='string' || !keyPattern.test(data.key)) throw problem('invalid_file')
  if(data.server!==server) throw problem('wrong_server')
  return data.key
}

// This identity belongs only to this browser origin. Neither the invitation
// code nor a copy of the training profile grants access to an occupied seat.
function identity() {
  const storage=globalThis.localStorage
  let value=storage.getItem(storageKey)
  if(value===null) {
    const bytes=crypto.getRandomValues(new Uint8Array(32))
    value=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
    storage.removeItem?.(activityKey)
    storage.setItem(storageKey,value)
    value=storage.getItem(storageKey)
  }
  if(!/^[a-f0-9]{64}$/.test(value)) throw problem('storage')
  return value
}
async function player(signal,read=identity) {
  try {
    const locks=globalThis.navigator?.locks
    return locks?await locks.request(storageKey,{signal},read):read()
  } catch {throw problem('storage')}
}

export async function spectatorInvitation(code,signal) {
  if(!validCode.test(code)) throw problem('invalid')
  const secret=await player(signal)
  const response=await fetch('/api/spectators/'+code,{method:'POST',signal,cache:'no-store',
    credentials:'same-origin',redirect:'error',headers:{'X-Player':secret,'Content-Type':'application/json'},
    body:'{}'})
  if(!response.ok) throw problem('spectator')
  const data=await response.json()
  if(!/^[a-f0-9]{48}$/.test(data.token)) throw problem('spectator')
  return location.origin+'/spectator#'+data.token
}

export function browserSession(changed,{invite,download,beforeReload}={}) {
  // A tab owns exactly one seat identity. Clearing storage or changing it in
  // a second tab must never redirect an old result to a new player's library.
  let pinned=null,revoked=false
  function valid() {
    if(revoked) return false
    try {if(!pinned || localStorage.getItem(storageKey)===pinned) return true} catch {}
    revoked=true
    pinned=null
    session.revoke()
    return false
  }
  const seat=signal=>player(signal,()=>{
    if(!valid()) throw problem('storage')
    return pinned??=identity()
  })
  const api=(path,body,signal)=>browserRooms(path,body,signal,seat)
  const key='chess-academy.last-room.v1'
  const bookmark={
    read() {
      try {return pinned && valid()?sessionStorage.getItem(key):null} catch {return null}
    },
    write(code) {
      try {if(code) sessionStorage.setItem(key,code);else sessionStorage.removeItem(key)} catch {}
    }
  }
  async function transfer(file,signal) {
    if(file===undefined) {
      const secret=await seat(signal)
      if(signal.aborted || !valid()) return
      download('chess-academy-private.json',JSON.stringify({
        format:'chess-academy-seat-v1',server:serverId(),key:secret
      }),'application/json')
      return
    }
    if(!file || !Number.isSafeInteger(file.size) || file.size>1024) throw problem('invalid_file')
    let restored
    try {restored=readSeatFile(await file.text(),serverId())}
    catch {throw problem('invalid_file')}
    // Let pending study saves complete before the confirmed identity switch.
    const saved=await beforeReload?.()
    if(signal.aborted || !valid()) return
    // The lobby is already a modal, so the app's decision dialog cannot
    // open here. A blocked or dismissed browser prompt must keep the seat.
    if(saved===false && !globalThis.confirm?.(tr(
      'No se pudo guardar tu progreso. Si continúas, se perderán los cambios sin guardar. Cancela para exportarlos desde Progreso. ¿Quieres recargar y sustituir tu acceso?',
      'Your progress could not be saved. Continuing will discard unsaved changes. Cancel to export them from Progress. Reload and replace your access?'))) return
    await player(signal,()=>{
      if(signal.aborted || !valid()) throw problem('changed')
      localStorage.setItem(storageKey,restored)
      if(localStorage.getItem(storageKey)!==restored) throw problem('storage')
      bookmark.write(null)
      try {
        localStorage.removeItem(activityKey)
        localStorage.removeItem('chess-academy.room-names.v2')
        sessionStorage.removeItem('chess-academy.room-names.v1')
      } catch {}
      revoked=true
      session.dispose()
      location.reload()
    })
  }
  let storage
  try {if(typeof localStorage.removeItem==='function') storage=localStorage} catch {}
  const activity=roomActivity({storage,hasSeat(){
    try {return keyPattern.test(storage?.getItem(storageKey)) && valid()} catch {return false}
  }})
  const session=roomSession(api,changed,{player:seat,subscribe,valid,bookmark,transfer,invite,activity,library:gameLibrary(seat,valid)})
  // Separate recovery copies by seat without exposing the access key
  // to the study board, invitations, training exports or WebMCP.
  session.reviewValid=valid
  session.reviewOwner=async()=>{
    const secret=await seat()
    if(!valid()) throw problem('changed')
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('chess-academy/review/'+secret))
    if(!valid()) throw problem('changed')
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
  }
  const check=e=>{
    if(e.key===storageKey || e.key===null) valid()
    if(e.key===activityKey && !revoked) changed(true)
  }
  globalThis.addEventListener?.('storage',check)
  if(globalThis.document?.hidden) session.suspend()
  session.dispose=()=>{
    globalThis.removeEventListener?.('storage',check)
    session.detach()
  }
  // Loading the academy or playing against the engine costs zero room calls.
  try {
    const saved=localStorage.getItem(storageKey)
    if(saved && /^[a-f0-9]{64}$/.test(saved)) {
      pinned=saved
      void session.prime()
    }
  } catch {}
  return session
}
export async function browserRooms(path,body,signal,seat=player) {
  const headers={'X-Player':await seat(signal),'X-Chess-Clock':'1'}
  const options={signal,headers,cache:'no-store',mode:'same-origin',redirect:'error',credentials:'same-origin'}
  if(body!==undefined) {
    headers['Content-Type']='application/json'
    options.method='POST'
    options.body=JSON.stringify(body)
  }
  for(let i=0;;i++) {
    const response=await fetch('/api/rooms'+path,options)
    // The hosting platform may return HTML rather than the API's JSON.
    // Only an explicit pre-commit busy error is safe to retry.
    const data=await response.json().catch(()=>null)
    const after=Number(response.headers?.get?.('Retry-After'))
    const refused=code=>Object.assign(problem(code),after>0?{retryAfter:Math.min(60,after)}:{})
    if(response.status===429) throw refused(['quota','create_limit'].includes(data?.error)?data.error:'rate_limit')
    if(response.status===503 && data?.error!=='busy')
      throw refused(data?.error==='quota'?'quota':'unavailable')
    if(!data) throw problem('response')
    if(response.ok) return data
    if(response.status!==503 || data.error!=='busy' || i>=2) throw problem(data.error)
    await new Promise(resolve=>setTimeout(resolve,80*(i+1)+Math.random()*110))
    signal?.throwIfAborted()
    if(await seat(signal)!==headers['X-Player']) throw problem('changed')
  }
}

function message(code) {
  switch(code) {
    case 'corrupt': return tr('No se puede leer esta copia. Prueba a reanudar la partida.','Could not read this copy. Try resuming the game.')
    case 'storage': return tr('Permite guardar datos en este navegador para conservar tu plaza.','Allow browser storage to keep your seat.')
    case 'changed': return tr('La identidad del jugador ha cambiado. Recarga la página para volver a entrar.','The player identity changed. Reload the page to rejoin.')
    case 'invalid': return tr('Comprueba el código de seis caracteres.','Check the six-character code.')
    case 'invalid_file': return tr('Elige el archivo privado de partidas de este servidor.','Choose the private games file for this server.')
    case 'expired': return tr('La partida ha caducado. Las copias guardadas siguen en el historial.','This game expired. Saved copies are still in your history.')
    case 'uncertain': return tr('Falta confirmar la jugada. Estamos recuperando el tablero.','Move not confirmed. Restoring the board.')
    case 'socket': return tr('Sincronización en pausa. Pulsa Reintentar para volver a conectar.','Sync paused. Select Retry to reconnect.')
    case 'finished': return tr('Esta partida ya terminó.','This game has ended.')
    case 'cancelled': return tr('La invitación se ha cancelado.','This invitation has been cancelled.')
    case 'not_found': return tr('No encontramos esa partida. Comprueba el código o pide un nuevo enlace si ya caducó.',
      'Game not found. Check the code or ask for a new link if this one expired.')
    case 'clock': return tr('Esta partida usa reloj. Recarga la página para unirte.','This game uses a clock. Reload the page to join.')
    case 'full': return tr('La partida ya tiene dos jugadores.','This game already has two players.')
    case 'corrupt_room': return tr('Esta partida está dañada. Puedes abrir las demás.','This game is damaged. You can open the others.')
    case 'room_limit': return tr('Límite alcanzado. Cancela una invitación, termina una partida o abre tus resultados pendientes para guardarlos.',
      'Limit reached. Cancel an invitation, finish a game or open your pending results to save them.')
    case 'busy': return tr('El servidor está ocupado. Espera un momento y vuelve a intentarlo.','The server is busy. Please try again shortly.')
    case 'unavailable': case 'server': return tr('El servidor no está disponible. Vuelve a intentarlo más tarde.','The server is unavailable. Try again later.')
    case 'quota': return tr('Se ha alcanzado el límite diario de partidas nuevas. Puedes continuar las tuyas o crear otra a partir de las 00:00 UTC.',
      'The daily limit for new games has been reached. You can continue your games or create another after 00:00 UTC.')
    case 'create_limit': return tr('Has alcanzado el límite de invitaciones de hoy para tu jugador o tu red. Puedes unirte con un código, continuar tus partidas o crear otra a partir de las 00:00 UTC.',
      'Your player or network has reached today’s invitation limit. You can join by code, continue playing or create another game after 00:00 UTC.')
    case 'resign_stale': return tr('La partida ha cambiado y sigue en curso. Si quieres abandonarla, vuelve a pulsar «Abandonar».',
      'The game changed and is still in progress. To resign, select “Resign” again.')
    case 'resign_pending': return tr('No hemos podido confirmar el abandono. Comprueba el resultado antes de salir.',
      'Your resignation could not be confirmed. Check the result before leaving.')
    case 'forbidden': return tr('Abre la partida en el navegador donde te uniste.','Open the game in the browser you joined with.')
    case 'state': return tr('Esa acción ya no está disponible.','That action is no longer available.')
    case 'stale': case 'turn': return tr('La partida ha cambiado. Actualizando el tablero…','The game has changed. Updating the board…')
    case 'illegal': return tr('Esa jugada no es legal.','That move is illegal.')
    case 'rate_limit': return tr('Demasiados intentos. Espera un minuto.','Too many attempts. Wait a minute.')
    default: return tr('Sin conexión con la partida. Intentaremos reconectar.','Connection lost. Trying to reconnect.')
  }
}

const live=room=>room && (room.state==='waiting'||room.state==='active')

function listing(data) {
  if(!Array.isArray(data.rooms)) throw problem('response')
  const rooms=data.rooms.map(publicRoom)
  const results=(data.pending??[]).map(publicRoom)
  if(rooms.some(r=>!live(r)||!validCode.test(r.code)) ||
     results.some(r=>r.state!=='finished'||!validCode.test(r.code))) throw problem('response')
  return {rooms,results}
}

// Exactly one HTTP operation and one optional subscription own the current
// screen. A socket notification can beat the response to our own POST.
export function roomSession(request,changed,{player,subscribe,library,bookmark,now,valid=()=>true,transfer,invite,
  activity=roomActivity()}={}) {
  const state={open:false,list:[],current:null,busy:false,offline:false,error:null,loaded:false,
    paused:false,pending:[],archive:[],archived:false,storageError:false,skipped:0,
    presence:null,invite:null,notice:null,reconnecting:false,manual:false,resignWarning:null,moveWarning:null,clock:null,
    get ownInvite(){return ownSeat(state.invite)}}
  // Only an authenticated listing identifies this browser as a participant.
  // A local history entry alone can refer to an expired or reused code.
  function ownSeat(code) {
    if(!state.open || !code || !state.loaded || state.offline || state.busy) return null
    return state.list.find(room=>room.code===code)??state.pending.find(room=>room.code===code)??null
  }
  let board=null,pending,queued,deferred,failures=0,suspended=false,pauseReason,reviewing
  let limitCode,notBefore=0,unsent
  let checking
  const copies=roomLibrary({library,state,request,valid,redraw:()=>changed(true)})
  const tick=now??(()=>performance.now())
  // Ask the server once when a running clock reaches zero, then back off.
  const flagRetries=[0,1500,4000,10000]
  let flagTimer,flagKey,flagTries=0
  let limitTimer,channelTimer,limitTries=0
  function keepClock(room) {
    if(!room.clock) return state.clock=null
    const at=tick(),key=room.code+'.'+room.createdAt,old=state.clock
    const next={...room.clock,at,key,revision:room.revision}
    // A delayed answer for the same position must not give time back.
    if(old?.key===key && old.revision===room.revision && old.running && old.wait!==null &&
       timeLeft(old,old.running,at)<timeLeft(next,old.running,at)) return
    state.clock=next
  }
  // A refusal must not leave a running clock waiting for a button press.
  // Returns how long until the next unattended attempt, or zero if none.
  function probeChannel(delay=3000) {
    clearTimeout(channelTimer)
    if(limitCode!=='rate_limit' || !subscribe || !state.current?.clock || !state.paused || pauseReason!=='limit') return
    channelTimer=setTimeout(()=>{
      if(!state.paused || pauseReason!=='limit') return
      if(!suspended && !pending && observing()) {sync.retry();sync.follow()}
      probeChannel(30000)
    },delay)
    channelTimer.unref?.()
  }
  function retryLater(code,after) {
    clearTimeout(limitTimer)
    limitCode=code
    notBefore=after?tick()+after*1000:0
    // Only a game with a clock, or a seat being reopened, is retried.
    const restoring=()=>!!state.resume && !state.current && state.open
    const stuck=()=>!!state.current?.clock && live(state.current) && !state.open && !state.archived &&
      state.paused && pauseReason==='limit'
    if(!restoring() && !stuck()) return 0
    // Ten minutes of failures outlast the thinking time of any game.
    const wait=after?after*1000:limitTries>=120?30000:
      code==='quota'?10000:Math.min(5000,code==='rate_limit'?5000:2000*2**limitTries)
    limitTimer=setTimeout(function again() {
      if(!restoring() && !stuck()) return
      // A hidden tab waits its turn without spending requests.
      if(suspended || pending) return void (limitTimer=setTimeout(again,2000))
      // Only unattended attempts count, never the player's own presses.
      limitTries++
      if(restoring()) void send('select','/'+state.resume)
      else void action('roomsRefresh')
    },wait)
    limitTimer.unref?.()
    // The HTTP retry deadline does not apply to a separate live channel.
    // Probe it sparingly; a verified snapshot can reconcile the position.
    probeChannel()
    return wait
  }
  function watchFlag() {
    clearTimeout(flagTimer)
    const clock=state.clock
    if(!clock || state.current?.state!=='active' || state.archived) return
    const left=untilFlag(clock,tick())
    if(left===null) return
    const key=clock.key+'.'+clock.revision
    if(key!==flagKey) {flagKey=key;flagTries=0}
    if(flagTries>=flagRetries.length) return
    flagTimer=setTimeout(()=>{
      // A hidden or busy tab does not use up an attempt.
      if(pending) return void (flagTimer=setTimeout(watchFlag,1000))
      // A refusal for too many requests is not retried here either.
      if(!observing() || state.paused && pauseReason==='limit') return
      flagTries++
      void Promise.resolve(refresh(true)).then(watchFlag)
    },left+flagMargin+100+flagRetries[flagTries])
    flagTimer.unref?.()
  }
  function checkHelp() {
    if(checking) return checking.promise
    if(!activity.needsCheck() || !valid()) return
    const ticket=checking={controller:new AbortController()}
    const before=activity.cursor()
    const timeout=setTimeout(()=>ticket.controller.abort(),8000)
    ticket.promise=(async()=>{
      try {
        const data=await request('',undefined,ticket.controller.signal)
        if(checking!==ticket || !valid()) return
        const {rooms,results}=listing(data)
        activity.listed(rooms,results,before)
      } catch {
        // Retain every known active seat offline. A mere invitation must
        // not lock the academy when its owner cannot contact the server.
        activity.checked()
      } finally {
        clearTimeout(timeout)
        if(checking===ticket) {
          checking=null
          if(activity.blocked()) changed(true)
        }
      }
    })()
    return ticket.promise
  }
  const observing=()=>!suspended && !state.open && !state.archived && live(state.current)
  const sync=roomSync({subscribe,player,now:tick,receive,current:()=>observing()?state.current:null,
    onWaiting:()=>{
      if(observing() && (!state.reconnecting || !state.offline)) {
        state.reconnecting=state.offline=true
        changed()
      }
    },
    poll:()=>{
      if(state.paused && pauseReason==='limit') return
      if(observing() && !pending) return refresh(true)
    },
    onPresence:value=>{
      if(state.presence===value) return
      state.presence=value
      if(observing()) changed(true)
    },
    pause:reason=>{
      pauseReason=reason
      state.manual=reason==='manual'
      state.paused=!state.manual
      state.reconnecting=false
      // In manual mode use revision-checked HTTP actions, except after an
      // uncertain write. A fresh snapshot must settle that action first.
      if(state.manual && !failures) state.offline=false
      if(reason==='socket') state.error=message('socket')
      changed()
    }})
  function stop() {
    pending?.abort()
    pending=queued=deferred=null
    state.busy=false
  }
  function closeReview() {
    const channel=reviewing
    reviewing=null
    channel?.close()
  }
  function review(options) {
    const room=state.current
    const eligible=()=>!state.open && room?.state==='finished' && state.current===room &&
      room.result!=='*' && board?.room===room && board.over && board.result===room.result && valid()
    if(suspended || state.busy || !eligible()) return null
    closeReview()
    // The server still verifies the exact game and seat on every opening,
    // including when the student is viewing an old local copy.
    reviewing=connectReview({...options,room,player,valid:eligible})
    return reviewing
  }
  function detach() {
    clearTimeout(limitTimer)
    clearTimeout(channelTimer)
    checking?.controller.abort()
    checking=null
    activity.detached()
    closeReview()
    stop()
    sync.stop()
    copies.detach()
    clearTimeout(flagTimer)
    board=null
    failures=0
    Object.assign(state,{open:false,current:null,offline:false,error:null,paused:false,archived:false,
      presence:null,invite:null,notice:null,reconnecting:false,manual:false,resignWarning:null,moveWarning:null,clock:null,resume:null})
    unsent=null
  }
  function revoke() {
    const showing=!!state.current || state.open
    bookmark?.write(null)
    detach()
    Object.assign(state,{open:showing,offline:true,list:[],pending:[],archive:[],skipped:0,
      storageError:false,loaded:false,error:message('changed')})
    changed(!showing)
  }
  function accept(input,select) {
    if(!validCode.test(input?.code)) throw problem('response')
    let room
    if(select || input.code===state.current?.code) {
      const next=updateRoomGame(state.archived?null:board,input)
      if(next.room.revision!==input.revision) return false
      // Still the same number of moves: the move that failed is not there.
      if(unsent && next.room.code===unsent.code) {
        state.moveWarning=next.room.moves.length===unsent.plies && next.room.state==='active'?
          tr('Tu jugada no se registró. Vuelve a mover.','Your move was not registered. Move again.'):null
        if(!state.moveWarning) unsent=null
      }
      keepClock(publicRoom(input))
      if(next===board && !select) {watchFlag();return false}
      board=next
      room=state.current=next.room
      if(select || room.state!=='active') state.resignWarning=null
      if(select && unsent && room.code!==unsent.code) {unsent=null;state.moveWarning=null}
      if(!live(room)) state.manual=false
      if(select || !live(room)) bookmark?.write(live(room)?room.code:null)
      state.archived=state.paused=false
      if(select) {state.open=false;state.invite=null}
      if(room.state==='cancelled') {
        board=state.current=null
        state.open=true
      }
      // Armed only once the room on screen is the one just received.
      watchFlag()
    } else {
      if(input.state!=='cancelled') throw problem('response')
      room=publicRoom(input)
    }
    state.list=state.list.filter(r=>r.code!==room.code)
    if(live(room)) state.list.unshift(room)
    activity.observe(room)
    void copies.save(room)
    return true
  }
  function receive(room) {
    if(!valid() || !observing() || room.code!==state.current.code || room.revision<state.current.revision) return
    if(pending) {
      if(!queued || room.revision>queued.revision) queued=room
      return
    }
    const redraw=accept(room,false) || state.offline || state.error
    // A fresh authenticated channel snapshot confirms the current position.
    // It does not retry the refused HTTP request or replay an uncertain move.
    if(state.paused && pauseReason==='limit') {
      state.paused=false
      clearTimeout(limitTimer)
      clearTimeout(channelTimer)
    }
    state.error=null
    state.reconnecting=state.offline=false
    failures=0
    sync.follow()
    if(redraw) changed()
  }
  async function send(kind,path,body,quiet=false) {
    if(!valid()) {
      state.offline=true
      state.error=message('changed')
      return changed()
    }
    stop()
    state.paused=false
    const moving=kind==='change' && path.endsWith('/move')
    const plies=moving?state.current.moves.length:0
    if(moving) {unsent=null;state.moveWarning=null}
    const ticket=pending=new AbortController()
    const timeout=setTimeout(()=>ticket.abort(),8000)
    if(!quiet) {
      state.busy=true
      state.error=null
      changed()
    }
    const resign=kind==='change' && path.endsWith('/resign')
    if(kind==='select' && path.endsWith('/join')) activity.uncertain()
    const before=activity.cursor()
    let redraw=!quiet,soon=false
    try {
      // Only dispatch over HTTP if the channel did not take ownership.
      // A lost frame after commit is reconciled from a fresh snapshot.
      const sent=kind==='change'?sync.send?.(path.split('/')[2],body,ticket.signal):null
      const data=await (sent??request(path,body,ticket.signal))
      if(ticket!==pending || !valid()) return
      if(kind==='list') {
        const {rooms,results}=listing(data)
        activity.listed(rooms,results,before)
        state.list=rooms
        state.pending=results
        state.skipped=Number.isSafeInteger(data.skipped) && data.skipped>0?data.skipped:0
        state.loaded=true
        redraw=true
      } else {
        if(kind!=='select' && path.split('/')[1]!==data.code) throw problem('response')
        if(resign && data.state!=='finished') throw problem('uncertain')
        redraw=accept(data,kind==='select') || redraw
        if(kind==='change') state.resignWarning=null
      }
      redraw ||= !!(state.offline || failures || state.error)
      state.error=null
      state.reconnecting=state.offline=false
      failures=0
      limitTries=0
      if(kind==='select') state.resume=null
    } catch(error) {
      if(ticket!==pending) return
      const code=error?.code
      // The live channel still delivers, so a failed extra read blocks nothing.
      if(kind==='poll' && state.current?.clock && sync.live() &&
         !['not_found','forbidden','expired','corrupt_room','changed','storage'].includes(code)) return
      const restoring=kind==='select' && !!state.resume && path==='/'+state.resume
      if(['not_found','forbidden','expired','finished','cancelled'].includes(code))
        activity.removed(path.split('/')[1],before)
      // The daily cap applies to creating invitations only. Existing seats
      // and the join flow remain available without a refresh.
      const dailyCap=(code==='quota' || code==='create_limit') && kind==='select' && path===''
      // A stale resignation must not disappear on the GET or a queued
      // socket update. Only another explicit action or the result clears it.
      if(resign) state.resignWarning=message(code==='stale'?'resign_stale':'resign_pending')
      // Only a later reading can tell whether the move got through.
      if(moving && code!=='illegal') unsent={code:path.split('/')[1],plies}
      const limited=!dailyCap && ['rate_limit','quota','busy','unavailable','server'].includes(code)
      const offline=!dailyCap && !['invalid','full','state','turn','stale','illegal','not_found','forbidden','room_limit','corrupt_room','finished','cancelled','expired'].includes(code)
      // Over a failed channel, only reading tells whether an action arrived.
      soon=['stale','turn','state'].includes(code) && !quiet ||
        kind==='change' && offline && !limited && !!state.current?.clock
      if(offline) {
        failures++
        if(limited || kind!=='poll') sync.suspend()
      }
      if(limited) {
        state.paused=true
        pauseReason='limit'
        state.reconnecting=false
        queued=null
      }
      // A saved seat is forgotten only when the server says it is gone.
      if(restoring && !offline) {
        bookmark?.write(null)
        state.resume=null
      }
      const wait=limited || restoring && offline?retryLater(code,error.retryAfter):0
      const prior=state.current??state.list.find(r=>r.code===path.split('/')[1])
      const expired=code==='not_found' && prior && Date.now()-prior.updatedAt>=(prior.state==='waiting'?1:90)*86400000
      const text=code==='rate_limit' && wait && wait<60000?
        tr('Demasiados intentos. Reintentamos en '+Math.ceil(wait/1000)+' s.',
          'Too many attempts. Retrying in '+Math.ceil(wait/1000)+' s.'):message(expired?'expired':code)
      redraw ||= state.error!==text || state.offline!==offline
      state.error=text
      state.offline=offline
      if(!state.open && ['not_found','forbidden','corrupt_room','expired'].includes(code)) {
        bookmark?.write(null)
        board=state.current=null
        state.open=true
        state.loaded=false
        state.list=[]
      }
    } finally {
      clearTimeout(timeout)
      if(ticket===pending) {
        pending=null
        state.busy=false
        const update=queued
        queued=null
        // A reconnected socket can confirm an unchanged board while an
        // earlier background GET is failing. Never mask a rejected action.
        if(update && observing() && update.code===state.current.code &&
          (update.revision>state.current.revision || kind==='poll' && state.offline &&
            update.revision===state.current.revision)) {
          try {
            accept(update,false)
            state.error=null
            state.reconnecting=state.offline=false
            failures=0
            redraw=true
            soon=false
          } catch {soon=true}
        }
        if(redraw) changed()
        if(soon && !suspended && (observing() || state.open && kind==='cancel')) void refresh(true)
        else if(!suspended && !state.paused) sync.follow(failures)
      }
    }
  }
  function refresh(quiet=false) {
    if(state.busy) return
    if(state.open) return send('list','',undefined,quiet)
    if(observing()) return send('poll','/'+state.current.code,undefined,quiet)
  }
  function suspend(offline=false) {
    // A disconnected network can still reach loopback. Only a hidden page
    // stays suspended after a successful HTTP response from the server.
    if(!offline) suspended=true
    reviewing?.suspend()
    sync.suspend()
    if(offline && (state.open || live(state.current) && !state.archived)) {
      state.reconnecting=false
      state.offline=true
      changed()
    }
  }
  function reconnect(playing=false,reason) {
    const wasSuspended=suspended
    const resume=suspended||state.paused||state.offline
    if(reason==='focus' && !suspended && !state.paused && !state.offline) {
      // The rival may have joined while this tab sat waiting.
      if(observing() && state.current.clock && state.current.state==='waiting' && !pending) return refresh(true)
      return
    }
    suspended=false
    if(wasSuspended && state.paused && pauseReason==='limit') probeChannel(0)
    watchFlag()
    // Returning may retry at once, unless the server named a time.
    if(limitCode!=='quota' && tick()>=notBefore) {
      if(state.resume && !state.current && state.open && !state.busy) return send('select','/'+state.resume)
      if(observing() && state.current.clock && state.paused && pauseReason==='limit') return action('roomsRefresh')
    }
    // Returning to a game with a clock is reason enough to sync again.
    if(observing() && state.current.clock && pauseReason!=='limit' && (state.manual||state.paused)) {
      sync.stop()
      state.manual=state.paused=false
      state.offline=true
    }
    // Neither tab focus nor a BFCache restore is permission to retry a
    // quota refusal or to restart five minutes of unattended reads.
    if(state.manual || state.paused && pauseReason!=='socket') return
    if(state.paused) {
      sync.stop()
      state.paused=false
    }
    if(deferred) {
      return send('select','/'+deferred)
    }
    if(state.busy) return
    if(playing && !state.open && !state.current) return restore()
    if(observing() && subscribe) {
      if(!resume) return
      state.offline=true
      // With a clock running, do not wait out the retry delay.
      if(state.current.clock) sync.retry()
      sync.follow()
      return
    }
    if(!pending && (resume || !subscribe)) return refresh(true)
  }
  function restore() {
    if(invite && validCode.test(invite)) {
      state.invite=invite
      invite=null
      if(suspended) {
        state.open=true
        changed()
        return true
      }
      return action('roomsOpen')
    }
    if(!bookmark || state.current || state.open || state.busy) return
    const code=bookmark.read()
    if(!validCode.test(code)) return
    // GET only. A stale bookmark can never claim or create a seat. Keep the
    // training board locked and its engine idle while the reply is pending.
    state.open=true
    state.resume=code
    if(suspended) {
      // The hidden tab must already count as a human game. Starting the
      // solo engine here could change a saved match before the tab is shown.
      deferred=code
      state.busy=true
      changed()
      return true
    }
    return send('select','/'+code)
  }
  async function transferFile(file) {
    if(!state.open || !transfer || !valid()) return
    stop()
    const ticket=pending=new AbortController()
    Object.assign(state,{busy:true,error:null,notice:null})
    changed()
    try {
      await transfer(file,ticket.signal)
      if(ticket===pending && !file)
        state.notice=tr('Guarda el archivo privado en un lugar seguro.','Keep the private file somewhere safe.')
    } catch(error) {
      if(ticket===pending) state.error=message(error?.code==='invalid_file'?'invalid_file':'storage')
    } finally {
      if(ticket===pending) {
        pending=null
        state.busy=false
        changed()
      }
    }
  }
  function action(name,value) {
    if(name==='roomsRefresh' && state.paused && pauseReason==='limit' && tick()<notBefore) return
    if(state.resume && !state.current) {
      if(name==='roomsRefresh') return state.busy?undefined:send('select','/'+state.resume)
      // Reopening the same lobby must not cancel recovery of a saved seat.
      if(name==='roomsOpen') return
      // Anything else means the player chose to do something different.
      state.resume=null
    }
    if(name==='roomsLeave') {
      bookmark?.write(null)
      detach()
      return changed()
    }
    if(name==='roomsClose') {
      if(!state.open) return
      if(!state.current) {activity.detached();bookmark?.write?.(null)}
      stop()
      state.open=false
      state.invite=null
      state.notice=null
      state.error=null
      if(observing()) return refresh()
      state.offline=false
      return changed()
    }
    if(state.busy) return
    state.notice=null
    if(name==='roomsBackup') return transferFile()
    if(name==='roomsRecover' && value) return transferFile(value)
    if(name==='roomsOpen') {
      closeReview()
      state.manual=false
      state.reconnecting=false
      state.open=true
      state.paused=false
      sync.stop()
      void copies.load()
      return refresh()
    }
    if(name==='roomsRefresh') {
      if(state.manual && state.current?.clock) {
        sync.stop()
        state.manual=false
      }
      if(state.paused && !state.manual) sync.stop()
      state.paused=false
      if(!state.open && state.storageError && state.current?.state==='finished' && !state.archived)
        return copies.save(state.current)
      return refresh()
    }
    if(name==='roomsArchive' && state.open && valid()) {
      const room=state.archive.find(r=>localKey(r)===value)
      if(!room || !['active','finished'].includes(room.state)) return
      try {
        board=updateRoomGame(null,room)
        bookmark?.write(null)
        Object.assign(state,{open:false,current:board.room,archived:true,error:null,offline:false,paused:false,resignWarning:null})
        // A saved copy never counts down.
        state.clock=board.room.clock?{...board.room.clock,running:null,wait:null,at:0,key:localKey(room)}:null
      } catch {state.error=message('corrupt')}
      return changed()
    }
    if(name==='roomsCancel') {
      const room=state.open?state.list.find(r=>r.code===value):state.current
      if(room?.state==='waiting' && room.code===value)
        return send('cancel','/'+room.code+'/cancel',{revision:room.revision})
      return
    }
    if(state.open) {
      if(name==='roomsCreate') return send('select','',typeof value==='string'?{color:value}:value)
      if(name!=='roomsJoin' && name!=='roomsResume') return
      const code=String(value).replace(/[ -]/g,'').toUpperCase()
      if(!validCode.test(code)) {
        state.error=message('invalid')
        return changed()
      }
      return name==='roomsJoin' && !ownSeat(code)?send('select','/'+code+'/join',{}):send('select','/'+code)
    }
    const room=state.current
    if(room?.state!=='active' || state.offline || state.archived || state.paused || suspended) return
    const {revision,code}=room
    if(name==='roomsResign') return send('change','/'+code+'/resign',{revision})
    const turn=board.b.turn()===board.color
    if(!turn && name==='roomsOffer' && room.moves.length>=2 && !room.offer && !room.offerDeclined)
      return send('change','/'+code+'/offer',{revision})
    if(!turn && name==='roomsArchiveIdle' && Date.now()-room.updatedAt>=7*86400000)
      return send('change','/'+code+'/archive',{revision})
    if(turn && room.offer && room.offer!==room.color && (name==='roomsAccept'||name==='roomsDecline'))
      return send('change','/'+code+(name==='roomsAccept'?'/accept':'/decline'),{revision})
    if(board.b.turn()!==board.color) return
    if(name==='move') return send('change','/'+code+'/move',{revision,uci:value})
    if(name==='claim' && board.claimable) return send('change','/'+code+'/claim',{revision})
  }
  async function prime() {
    await copies.load()
    if(!valid()) return
    const before=activity.blocked()
    activity.legacy(state.archive)
    if(before!==activity.blocked()) changed(true)
  }
  return {state,action,detach,dispose:detach,revoke,refresh,reconnect,suspend,restore,review,
    blocked:activity.blocked,checkHelp,
    forget:()=>bookmark?.write(null),get board(){return board},prime}
}
