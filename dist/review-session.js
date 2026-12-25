import {createReviewBoard,sameFrame,validateFrame} from './review-board.js'
import {reviewAnalysis,reviewMoments} from './review-coach.js'
import {reviewFull} from './review-full.js'
import {reviewCopy} from './review-copy.js'
import {tr} from './language.js'
import {endings} from './game.js'

const stale=()=>Error(tr('La posición ha cambiado.','The position has changed.'))
const unavailable=()=>tr('No se pudo analizar esta posición.','Could not analyse this position.')
const writable=new Set(['waiting','online','linked','conflict','reset'])

// The only writes leaving this controller are explicit edits to a diagram.
// A finished game, a review board and private coach overlays have separate lives.
export function studySession({room,rooms,engine,changed,exit,version,helpNotice}) {
  const board=createReviewBoard(room)
  let shared=false,connection='local',pending=false,channel=null,epoch=0,disposed=false
  let flipped=room.color==='b',privateMarks=[],analysisMarks=[],analysis=null
  let task=null,error=null,moments=null,report=null,progress=''
  const emit=(content=false)=>{if(!disposed) changed(content)}
  const copy=reviewCopy(board,rooms,emit)
  function cancel() {
    task?.abort()
    task=null
    progress=''
  }
  function invalidate() {
    if(task?.kind==='analysis') cancel()
    privateMarks=[]
    analysisMarks=[]
    analysis=null
    error=null
  }
  // A separate human game started. Leave the local/shared diagram and
  // its connection intact, but discard all private assistance and reports.
  function pauseHelp() {
    cancel()
    privateMarks=[]
    analysisMarks=[]
    analysis=null
    moments=report=null
  }
  function requireHelp() {
    if(rooms.blocked?.()) {
      pauseHelp()
      throw Error(helpNotice || unavailable())
    }
  }
  function detach() {
    epoch++
    channel?.close()
    channel=null
    pending=false
  }
  function connect() {
    detach()
    shared=true
    connection='connecting'
    const ticket=epoch
    let first=true
    channel=rooms.review?.({
      onFrame(frame,meta) {
        if(disposed||ticket!==epoch) return
        const current=board.snapshot()
        const fresh=first || !!meta?.reset
        const accepted=board.apply(frame,{fresh})
        first=false
        copy.observe(accepted,meta)
        const changed=fresh || !sameFrame(current,accepted)
        if(changed) invalidate()
        emit(changed)
      },
      onStatus(status) {
        if(disposed||ticket!==epoch) return
        connection=status
        emit()
      },
      onPending(value) {
        if(disposed||ticket!==epoch) return
        pending=value
        emit()
      }
    })
    if(!channel) connection='unavailable'
    emit(true)
  }
  function state(mcp) {
    const helpBlocked=!!rooms.blocked?.()
    if(helpBlocked && (task||analysis||moments||report||privateMarks.length||analysisMarks.length)) pauseHelp()
    return {...board.position(),color:room.color,result:room.result,flipped,shared,connection,pending,
      privateMarks:privateMarks.slice(),analysisMarks:analysisMarks.slice(),analysis,error,
      progress,busy:task?.kind??null,moments,report,favorites:board.favorites(),mcp:mcp&&!helpBlocked,
      helpBlocked,helpNotice:helpBlocked?helpNotice:null,
      recovery:copy.read(shared,connection),storageWarning:copy.warning()}
  }
  function read(version) {
    requireHelp()
    const {fen,turn,history,historyKeys,marks,terminal}=board.position()
    const goal=tr('Revisar una partida terminada','Review a finished game')
    return {version,mode:'review',complete:true,canMove:false,browsing:false,goal,fen,turn,history,
      historyKeys,over:!!terminal,color:room.color,status:terminal?endings[terminal]:goal,
      marks:[...new Set([...marks,...privateMarks,...analysisMarks])]}
  }
  function mark(squares) {
    requireHelp()
    if(!Array.isArray(squares)||squares.length>8||squares.some(s=>typeof s!=='string'||!/^[a-h][1-8]$/.test(s)))
      throw Error(tr('Casilla inválida.','Invalid square.'))
    if(task?.kind==='analysis') cancel()
    privateMarks=squares.slice()
    emit(true)
  }
  async function run(kind,moves=[]) {
    if(disposed||pending||task) throw Error(tr('Análisis no disponible.','Analysis unavailable.'))
    requireHelp()
    const op=new AbortController()
    task=op
    op.kind=kind
    error=null
    emit()
    try {
      const checking=rooms.checkHelp?.()
      if(checking) await checking
      if(task!==op) throw stale()
      requireHelp()
      if(kind==='moments'||kind==='full') {
        const analyze=kind==='moments'?reviewMoments:reviewFull
        const list=await analyze(engine,board.game,op.signal,(done,total)=>{
          if(task!==op) return
          progress=done+' / '+total
          emit()
        })
        if(task!==op) throw stale()
        requireHelp()
        if(kind==='full') report=list
        else moments=list
      } else {
        const data=await reviewAnalysis(engine,board.position(),moves.slice(),op.signal)
        if(task!==op) throw stale()
        requireHelp()
        analysis=data.analysis
        analysisMarks=data.marks
        task=null
        emit(true)
        return {analysis,result:data.result,version:version()}
      }
    } catch(e) {
      if(task===op) error=unavailable()
      throw e
    } finally {
      if(task===op) {task=null;progress='';emit(kind==='analysis')}
    }
  }
  function dispatch(action,value) {
    if(disposed) return
    error=null
    try {
      switch(action) {
        case 'exit': return exit()
        case 'solo': detach();shared=false;connection='local';return emit(true)
        case 'share': if(!shared) connect();return
        case 'reconnect':
          if(shared) {
            if(!channel || connection==='unavailable') connect()
            else channel.refresh(true)
          }
          return
        case 'flip': flipped=!flipped;return emit()
        case 'favorite': board.toggleFavorite();return emit()
        case 'analyze': return run('analysis').catch(()=>{})
        case 'moments': case 'full': return run(action).catch(()=>{})
        case 'stop': cancel();return emit()
      }
      if(pending) return
      let selected
      if(['restore','recover','dismissRecovery'].includes(action)) {
        const saved=copy.read(shared,connection)
        if(!saved || !sameFrame(saved,validateFrame(value,board.game.moves.length))) throw stale()
        if(action==='dismissRecovery') {
          copy.dismiss(shared,connection)
          return emit()
        }
        if(action==='recover') {
          detach()
          shared=false
          connection='local'
          board.apply(saved,{fresh:true})
          invalidate()
          return emit(true)
        }
        if(!shared) return
        selected=saved
      }
      if(shared&&!writable.has(connection)) return
      const before=board.snapshot()
      if(action==='load') {
        selected=validateFrame(value,board.game.moves.length)
        if(!board.favorites().some(item=>sameFrame(item,selected))) {
          error=tr('Tus favoritos han cambiado. Elige de nuevo el diagrama.',
            'Your favorites have changed. Select the diagram again.')
          return emit()
        }
      }
      const next=selected ? shared?board.checked(selected):board.apply(selected,{fresh:true}) :
        shared?board.propose(action,value):board.change(action,value)
      if(sameFrame(before,next)) {
        if(action==='clear'||action==='reset'||action==='jump') {invalidate();emit(true)}
        return
      }
      if(shared) {
        // Never paint a speculative edit or replay it after a lost ACK.
        if(!channel?.send(next)) {
          error=tr('No se envió el cambio. Comprueba la conexión.','Change not sent. Check the connection.')
          emit()
        }
        return
      }
      invalidate()
      emit(true)
    } catch(e) {
      error=e.message
      emit()
    }
  }
  return {state,read,mark,dispatch,connect,pauseHelp,analyze:moves=>run('analysis',moves),
    resume(){channel?.refresh()},
    dispose(){disposed=true;copy.close();detach();cancel()}}
}
