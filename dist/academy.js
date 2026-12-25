import {fresh,decode,summary,pending,record,schedule,syncClock,eligible,clockAdjusted,clockCaptured} from './profile.js'
import {createBoard,boardView,move,lookup,adjudicate,undo,standard,names,sanEs,traceLine,automaticEnd,endings} from './game.js'
import {newMatch,snapshot,addChallenges,checkChallenge,bridgeReply} from './sessions.js'
import {beginnerMove} from './beginner.js'
import {reviewGame,verifyChallenge,explainMove,compareMoves,assessMove} from './coach.js'
import {guidedQuestion,teachingNote,threatAfter,wrongAttempt,illegalDestination,lessonRetry} from './tutor.js'
import {tr,themeLabel} from './language.js'
import {practiceFor} from './practice.js'
import {today,dailyPlan,startingPool,previousPosition,material,evaluation,transferPuzzle} from './training.js'
import {Chess} from './vendor/chess.js'
import {lastMoveReview,attackedPieces} from './move-review.js'
import {finishReview} from './finish-review.js'
import {studySession} from './review-session.js'
import {analysisLayers} from './analysis-layers.js'
import {rememberStudy,nextLesson,todayTraining,firstReview,continuation,isReview,bookmarks} from './study-session.js'

export function watchVisibility(app,page) {
  page.addEventListener('visibilitychange',()=>{
    if(page.hidden) app.suspend()
    else {app.reconnect();app.show()}
  })
}

export function academy({puzzles,lessons,profile=fresh(),store,engine,render,io,initialNotice=null,
  recovery,blocked=false,initialMode,createRooms}) {
  const themes = ['Todos',...new Set(puzzles.map(p=>p.theme))]
  const challengeNotes=new WeakMap()
  const unconfirmed=new WeakSet()
  const plan=()=>dailyPlan(profile,lessons,new Date(),unconfirmed)
  const challengeTitles=new WeakMap()
  function challengeTitle(c) {
    if(!challengeTitles.has(c)) challengeTitles.set(c,sanEs(lookup(new Chess(c.fen),c.played).san))
    return challengeTitles.get(c)
  }
  const id = Math.random().toString(36).slice(2)
  let mode='learn',revision=0,notice=initialNotice,job=null,available=false
  let saved=!!store&&!blocked,conflict=false,restoring=false,queue=Promise.resolve()
  let filter='Todos',band='auto',count=0,lesson,puzzle,recent=[]
  let play=newMatch(profile.match??{color:'w',level:1}),preview=null
  let doingPlan=false,machine=null,study=null
  let explorer=null,library=null,loadingLibrary=null,disposed=false
  function explorerData() {
    if(!loadingLibrary) loadingLibrary=import('./explorer.js').then(data=>{
      data.indexTraining(lessons,puzzles)
      return library=data
    })
    return loadingLibrary
  }
  function relatedStudy() {
    if(mode!=='play'||study||inRoom()||helpBlocked()||(!play.over&&!play.coverage)||!play.moves.length) return null
    if(!library && !loadingLibrary && io?.loadExplorer) {
      explorerData().then(()=>{if(!disposed && mode==='play') show()}).catch(()=>{})
    }
    return library?.recommendTraining(play,preview,profile.records)??null
  }
  const rooms=createRooms?.(roomChanged)
  const inRoom=()=>!!machine || !!rooms?.state.open
  const helpBlocked=()=>!!rooms?.blocked?.()
  const roomHelpNotice=tr(
    'Tienes una partida con un amigo en curso. El Explorador, la evaluación de variantes y la ayuda externa están en pausa. En Mis partidas puedes actualizar la lista, terminar la partida o abandonarla.',
    'You have a game with a friend in progress. The explorer, line evaluation and external assistance are paused. Open My games to refresh the list, finish the game or resign.')
  const studyHelpNotice=tr(
    'Hay otra partida con un amigo en curso. Puedes mover piezas y compartir el tablero. El motor y la ayuda externa volverán cuando terminen tus partidas con amigos.',
    'Another game with a friend is in progress. You can move pieces and share the board. Engine analysis and external assistance will return when all games with friends end.')
  let locked=helpBlocked()
  const freeLines=new WeakSet()
  function updateHelp() {
    const next=helpBlocked()
    if(next===locked) return false
    locked=next
    revision++
    if(locked) {
      if(job?.external) stop()
      study?.pauseHelp()
      for(const s of [play,machine,lesson,puzzle]) {
        if(freeLines.delete(s)) s.analysis=s.analysisDetail=null
      }
      const current=explorer
      explorer=null
      current?.dialog?.close()
    }
    return true
  }
  function guardedCalculation(action) {
    if(helpBlocked()) return show()
    const waiting=rooms?.checkHelp?.()
    if(!waiting) return action()
    const before=version()
    return waiting.then(()=>{
      if(!disposed && !helpBlocked() && before===version()) return action()
    })
  }
  const roomTurn=()=>!machine || (rooms.state.current?.state==='active' && !rooms.state.busy &&
    !rooms.state.offline && !rooms.state.archived && !rooms.state.paused)
  function closeStudy() {
    if(!study) return
    study.dispose()
    study=null
    revision++
  }
  function leaveRoom() {
    closeStudy()
    rooms?.detach()
    if(machine) leaveBoard()
  }
  function roomChanged(countOnly) {
    if(disposed) return
    updateHelp()
    if(study && (rooms.board!==play || rooms.state.open || rooms.state.current!==play.room)) closeStudy()
    if(countOnly) return show()
    const next=rooms.board
    if(next && next!==play) {
      if(!machine || next.positionId!==play.positionId) {
        enter('play')
        machine??=play
        doingPlan=false
      }
      play=next
      notice=null
    } else if(!next && machine) leaveBoard()
    revision++
    resumeActivity()
  }
  function leaveBoard() {
    if(job?.kind==='review') stop()
    notice=null
    preview=null
    play=machine
    machine=null
  }
  const version=()=>id+'-'+revision
  const active=()=>mode==='puzzles'?puzzle:mode==='play'?(preview??play):lesson
  const needsCheck=()=>mode==='puzzles' && puzzle.card && !challengeNotes.has(puzzle.card)
  const scored=()=>!!puzzle.assessment && !puzzle.assisted && !puzzle.free && !puzzle.complete &&
    !profile.exploring.includes(puzzle.item.id) && !profile.records[puzzle.item.id]
  const canMove=()=>!restoring && !preview && job?.kind!=='assess' && !needsCheck() && mode!=='progress' && !active().promotion && (mode==='play'
    ? !rooms?.state.open && roomTurn() && !play.over && play.b.turn()===play.color : !active().complete)
  const info=(text,type='info')=>notice={text,type}
  function data(now=Date.now()) {
    const stats=summary(profile,puzzles,now)
    if(!restoring && clockAdjusted(profile)) save()
    return stats
  }
  const cardDue=c=>!!c.due && c.due<=Date.now()
  let trainerOpen=false,report
  const endingsByGame=new WeakMap()
  function visibleReport() {
    if(!trainerOpen || mode!=='play') return null
    // An explicit WebMCP selection supersedes even the automatic end-of-game marks.
    if(report!==undefined || preview || !play.over) return report??null
    if(!endingsByGame.has(play)) {
      endingsByGame.set(play,finishReview({mode,fen:play.b.fen(),color:play.color,over:true,
        status:play.status,moves:play.moves,frames:play.frames,historyKeys:play.keys}))
    }
    return endingsByGame.get(play)
  }
  function trainerState(terminal) {
    const s=active(),match=mode==='play'
    const ready=!inRoom() && !job && !restoring && !s.promotion && !needsCheck()
    const turn=match && !preview && !play.failed && !play.over && play.b.turn()===play.color
    const inspect=match && ready && (!!preview || turn)
    return {
      open:trainerOpen,busy:job?.kind==='explain',
      canInspect:inspect,canExplain:inspect && !!s.moves.length,
      canAnalyze:ready && !terminal && (match?turn:mode!=='progress' && !!s.complete),
      canReview:ready && match && !preview && (play.over||turn) && play.moves.length>(play.color==='w'?0:1),
      report:visibleReport()
    }
  }
  function toggleTrainer(open) {
    if(inRoom()||mode==='progress'||active().promotion) return
    if(!open && job?.kind==='explain') stop()
    trainerOpen=open
    report=undefined
    revision++
    show()
  }
  function inspectPosition(action) {
    const panel=trainerState(false)
    if(!panel.open || !(action==='explainLast'?panel.canExplain:panel.canInspect)) return
    const s=active()
    return run('explain',async(signal,current)=>{
      if(!play.over && !play.helped) {
        const approved=await io?.confirm?.(tr('¿Usar la ayuda del entrenador? La partida quedará registrada como asistida.','Use the coach? This game will be recorded as assisted.'))
        current()
        if(approved!==true) return
      }
      const result=action==='explainLast'?await lastMoveReview(engine,s,signal):attackedPieces(s.b,play.color)
      current()
      report=result
      if(!play.over && !play.helped) {play.helped=true;saveMatch()}
      revision++
    }).catch(()=>{})
  }
  async function explore(tab='openings') {
    if(!io?.loadExplorer||explorer||study||inRoom()||job||restoring||active().promotion||
        mode==='puzzles'||!['openings','games','guess'].includes(tab)) return
    if(helpBlocked()) return show()
    const token=explorer={position:null}
    const assisting=mode==='play'&&!play.over&&!!play.moves.length&&!play.helped
    const close=()=>{
      if(explorer!==token) return
      explorer=null
      revision++
      if(!disposed) show()
    }
    revision++
    try {
      const checking=rooms?.checkHelp?.()
      if(checking) await checking
      if(explorer!==token || helpBlocked()) return close()
      if(assisting && !await io.confirm(tr(
        '¿Consultar la biblioteca? Esta partida quedará registrada como asistida.',
        'Open the library? This game will be recorded as assisted.'))) return close()
      if(explorer!==token || helpBlocked()) return close()
      const [open]=await Promise.all([io.loadExplorer(),explorerData()])
      if(explorer!==token||inRoom()||study||helpBlocked()) return close()
      token.dialog=open({
        tab,fen:mode==='play'&&(preview||!play.over)?active().b.fen():undefined,
        onPosition(state){if(explorer===token){token.position=state;revision++}},
        onClose:close,
        onLesson(id){if(!disposed){dispatch('relatedLesson',id);io.revealActivity?.()}},
        onPuzzle(id){if(!disposed){dispatch('relatedPuzzle',id);io.revealActivity?.()}}
      })
      if(assisting && explorer===token) {play.helped=true;saveMatch()}
    } catch {
      if(explorer!==token) return
      info(tr('La biblioteca no está disponible. Prueba a recargar la página.',
        'The library is unavailable. Try reloading the page.'),'error')
      close()
    }
  }
  function show() {
    const now=Date.now(), stats=data(now)
    const terminal=active().over || !!(active().complete && automaticEnd(active().b,active().keys))
    const trainer=trainerState(terminal)
    const board=boardView(active(),!canMove())
    const completed=new Set(profile.lessons)
    if(mode==='learn') {
      board.learning=true
      board.attempt=notice?.attempt
      if(board.attempt?.marks) board.marks=board.attempt.marks
    }
    if(trainer.report) board.marks=trainer.report.squares
    const blockedHelp=helpBlocked(),roomHelpBlocked=!inRoom() && blockedHelp
    render({
      mode,notice,trainer,mcp:available&&!inRoom()&&!roomHelpBlocked,version:version(),fen:active().b.fen(),
      roomHelpBlocked,roomHelpNotice:roomHelpBlocked?roomHelpNotice:null,
      study:study?.state(available)??null,
      rooms:rooms?{...rooms.state,helpBlocked:blockedHelp,helpNotice:blockedHelp?studyHelpNotice:null}:null,
      plan:plan(),doingPlan,training:mode==='progress'?todayTraining(profile,stats,lessons,puzzles,now,unconfirmed):null,
      stats:{...stats,saved,conflict,restoring,blocked,
        original:recovery!==undefined || store?.recovery!==undefined},
      challenges:profile.challenges.map(c=>({ply:c.ply,played:challengeTitle(c),
        solved:c.solved,review:cardDue(c)&&!unconfirmed.has(c),unconfirmed:unconfirmed.has(c),color:c.fen.split(' ')[1]})),
      historyKeys:active().keys.slice(),terminal,
      analysis:trainer.report?null:active().analysis, analyzing:job?.kind==='analysis',comparing:job?.kind==='compare',
      analysisDetail:!trainer.report&&active().analysis?active().analysisDetail:null,
      board,
      lesson:{index:lesson.index,stage:lesson.item.stage,practiceCount:lesson.practice?.items.length??0,practiceLabel:lesson.practice?.label,
        items:lessons.map(({id,title,section,level,description,stage})=>
        ({id,title,section,level,description,stage,done:completed.has(id)})),
        step:lesson.step,total:lesson.item.steps.length,prompt:lesson.item.steps[lesson.step].prompt,
        hint:lesson.hint,hints:lesson.hints,complete:lesson.complete,summary:lesson.item.summary},
      puzzle:{id:puzzle.item.id,theme:puzzle.item.theme,rating:puzzle.item.rating,themes,filter,band,step:puzzle.step,
        track:profile.track,assessment:puzzle.assessment,rated:scored(),
        series:puzzle.series?{index:puzzle.series.index+1,total:puzzle.series.items.length,label:puzzle.series.label}:null,
        hint:puzzle.hint,hints:puzzle.hints,complete:puzzle.complete,due:stats.due,review:puzzle.review,number:count,
        free:puzzle.free,personal:!!puzzle.card,unverified:!!needsCheck(),checking:job?.kind==='verify',
        played:puzzle.card?challengeTitle(puzzle.card):null,assisted:puzzle.assisted,
        mateGoal:puzzle.card?.kind==='mateInOne',assessing:job?.kind==='assess',
        reconstruction:puzzle.complete&&puzzle.card?puzzle.reconstruction:null,
        explanation:puzzle.explanation,comparison:puzzle.comparison,comparisonDetail:puzzle.comparisonDetail,
        alternative:!!puzzle.alternative},
      play:{related:relatedStudy(),level:play.level,color:play.color,thinking:job?.kind==='reply',history:play.frames.slice(1).map(f=>f.es),
        browsing:!!preview,ply:(preview??play).moves.length,material:mode==='play'?material(preview??play):null,
        evaluation:preview?null:play.evaluation,status:(preview??play).status,over:play.over,analysis:preview?null:play.analysis,analyzing:job?.kind==='analysis',
        reviewing:job?.kind==='review',progress:job?.progress,helped:play.helped,
        coverage:preview?null:play.coverage??null,
        recentChallenge:!preview&&play.recentCard&&!play.recentCard.solved&&profile.challenges.includes(play.recentCard)
          ?profile.challenges.indexOf(play.recentCard):null,
        claimable:play.claimable,failed:play.failed,resignResult:play.resignResult}
    },dispatch)
  }

  // Serialise snapshots, including restores. A late write must never replace a newer profile.
  function write(next) {
    syncClock(next)
    next.savedAt=Date.now()
    const value=structuredClone(next)
    clockCaptured(next)
    const result=queue.then(async()=>{
      if(conflict) throw Error('conflict')
      await store.write(value,recovery)
      recovery=undefined
      saved=true
    })
    queue=result.catch(error=>{
      saved=false
      conflict=error?.message==='conflict'
      info(conflict?tr('Otra pestaña ha guardado cambios. Exporta esta sesión antes de recargar.','Another tab saved changes. Export this session before reloading.'):
        tr('No se pudo guardar. Exporta una copia desde Progreso.','Could not save your data. Export a backup from Progress.'),'error')
      show()
    })
    return result
  }
  function save() {
    if(store && !blocked && !conflict) write(profile)
  }
  function checkpoint(changed=false) {
    // Keep the solved board on screen, but resume on the next practice board
    // if the student changes language or closes the page before pressing Next.
    const series=mode==='puzzles' && puzzle.complete && puzzle.series
    const item=series && series.items[series.index+1]
    if(item) {
      const next={item,series,step:0,hints:0,flipped:item.fen.split(' ')[1]==='w',
        free:!eligible(profile.records[item.id])}
      if(rememberStudy(profile,mode,next,{filter,band,count:count+1}) || changed) save()
      return
    }
    if(rememberStudy(profile,mode,active(),{filter,band,count}) || changed) save()
  }
  function saveMatch() {
    if(machine) return
    profile.match=snapshot(play)
    save()
  }
  function loadLesson(i) {
    const item=lessons[i]
    lesson={...createBoard(item.fen),item,index:i,color:item.fen.split(' ')[1],practice:practiceFor(item.id,puzzles)}
    if(item.id==='primera-jugada') lesson.marks=['e2','e4']
  }
  function loadPuzzle(item,review=false,retry=false,card=null) {
    syncClock(profile)
    const repeat=retry && puzzle?.item===item
    const free=repeat ? puzzle.free || puzzle.complete : card ? !!(card.solved||card.due) && !cardDue(card) :
      !eligible(profile.records[item.id])
    puzzle={...createBoard(item.fen),item,review,free,card,
      series:repeat?puzzle.series:null,
      assessment:repeat?puzzle.assessment:!card&&!review&&!doingPlan&&profile.track==='assess'&&
        filter==='Todos'&&band==='auto'&&!profile.records[item.id],
      assisted:!!(repeat && !puzzle.complete && puzzle.assisted),
      alternative:repeat&&!puzzle.complete?puzzle.alternative:null}
    if(!card) move(puzzle,item.moves[0])
    puzzle.color=puzzle.b.turn()
    puzzle.flipped=puzzle.color==='b'
    if(!retry && !card) {
      count++
      recent.push(item.id)
      if(recent.length>24) recent.shift()
    }
  }
  function seriesPuzzle(series,index) {
    doingPlan=false
    if(index>=series.items.length) {
      // Skipping the last board also ends the series. Retire only that
      // bookmark, without marking the skipped position solved.
      if(!puzzle.complete && rememberStudy(profile,'puzzles',{...puzzle,complete:true})) save()
      enter('learn')
      if(lesson.item.id!==series.id||!lesson.complete) {
        loadLesson(lessons.findIndex(l=>l.id===series.id))
        // On reload reconstruct a finished lesson without granting credit again.
        for(const step of lesson.item.steps) {
          move(lesson,step.answer)
          if(step.reply) move(lesson,step.reply)
        }
        lesson.complete=true
        lesson.step=lesson.item.steps.length-1
      }
      puzzle.series=null
      return
    }
    enter('puzzles')
    filter='Todos';band='auto'
    loadPuzzle(series.items[index])
    puzzle.assessment=false
    puzzle.series={...series,index}
  }
  function loadChallenge(card) {
    loadPuzzle({fen:card.fen,theme:'Tu jugada',moves:[null,card.answer]},false,false,card)
  }
  function openChallenge(i) {
    const card=profile.challenges[i]
    if(!card) throw Error()
    enter('puzzles')
    loadChallenge(card)
  }
  function verifyCard() {
    const card=puzzle.card
    return run('verify',async(signal,check)=>{
      const current=await verifyChallenge(engine,card,{gameId:puzzle.positionId,signal})
      check()
      if(!current) {
        unconfirmed.add(card)
        puzzle.failed=true
        info(tr('El motor no confirma una mejora clara en esta posición. Elige otro reto.','The engine could not confirm a clear improvement here. Choose another challenge.'))
        return
      }
      const confirmed=checkChallenge(current)
      if(card.answer!==confirmed.answer || card.kind!==confirmed.kind) {
        Object.assign(card,confirmed)
        puzzle.item.moves[1]=confirmed.answer
        save()
      }
      unconfirmed.delete(card)
      challengeNotes.set(card,current)
      if(puzzle.hints) paintHint(puzzle,false,puzzle.hints)
      revision++
    })
  }
  function choose(review=false,skipId=null) {
    const due=pending(profile)
    const next=due.length?due[(due.indexOf(skipId)+1)%due.length]:null
    if(review && next && next!==skipId) {
      filter='Todos';band='auto'
      loadPuzzle(puzzles.find(p=>p.id===next),true)
      return
    }
    const intro=(profile.track==='learn'||doingPlan)&&filter==='Todos'&&band==='auto'?startingPool(profile,puzzles,skipId):[]
    const group=intro.length?intro:puzzles.filter(p=>filter==='Todos'||p.theme===filter)
    const candidates=group.filter(p=>p.id!==skipId)
    const pool=candidates.length?candidates:group
    const unseen=pool.filter(p=>!recent.includes(p.id))
    const preferred=unseen.length?unseen:pool
    const mixed=profile.track==='assess' && !doingPlan && filter==='Todos' && band==='auto'
    const fresh=(mixed?pool:preferred).filter(p=>!profile.records[p.id]&&!profile.exploring.includes(p.id))
    const unseenFresh=fresh.filter(p=>!recent.includes(p.id))
    const target=band==='auto'?profile.rating:Number(band)
    const sorted=(unseenFresh.length?unseenFresh:fresh.length?fresh:preferred).sort((a,b)=>Math.abs(a.rating-target)-Math.abs(b.rating-target))
    loadPuzzle(sorted[Math.floor(Math.random()*Math.min(12,sorted.length))])
    if(review) {
      const current=scored()?tr(' Este ejercicio es de evaluación.',' This is a rated puzzle.'):
        tr(' Sigue con un ejercicio de práctica.',' Try a practice puzzle.')
      if(due.length) info(tr('El repaso sigue pendiente.','That review is still due.')+current)
      else info(tr('Has terminado los repasos pendientes.','You have finished your reviews.')+current,'success')
    }
  }

  function stop() {
    job?.controller.abort()
    job=null
  }
  function finishGame(claim=false) {
    play.coverage=play.recentCard=play.findings=null
    const result=adjudicate(play,claim)
    if(result) {
      play.claimed=claim
      profile.played++
      if(result===(play.color==='w'?'1-0':'0-1')) {
        profile.wins++
        if(play.helped) profile.helpedWins++
      }
    }
    saveMatch()
  }
  async function run(kind,task,external=false) {
    if(job || restoring) throw Error(tr('Espera a que termine el cálculo.','Wait for the calculation to finish.'))
    const token=job={kind,external,controller:new AbortController()}
    const state=active()
    const assertCurrent=()=>{
      if(job!==token || active()!==state || token.controller.signal.aborted) throw Error(tr('La posición ha cambiado.','The position has changed.'))
    }
    show()
    try {
      return await task(token.controller.signal,assertCurrent)
    } catch (error) {
      if(job===token) {
        if(kind==='reply') play.failed=true
        if(kind==='verify') {
          puzzle.failed=true
          unconfirmed.add(puzzle.card)
        }
        info(tr('No se pudo completar el cálculo. Vuelve a intentarlo.','Could not finish the calculation. Please try again.'),'error')
      }
      throw error
    } finally {
      if(job===token) { job=null;show() }
    }
  }
  function reply() {
    play.failed=false
    return run('reply',async(signal,check)=>{
      const result=play.level<=2?await beginnerMove(play.b,play.level,{signal}):
        play.level===8||play.level===9?await bridgeReply(engine,play,signal):
        await engine.search(standard,{level:[0,4,9,15,20][play.level-3],ms:[120,240,350,500,700][play.level-3],
          signal,gameId:play.positionId,moves:play.moves.slice()})
      check()
      move(play,result.bestmove)
      finishGame()
      revision++
    })
  }
  function analysis(moves=[],external=false) {
    const s=active()
    if(mode==='progress' || preview || job || restoring || s.promotion || (mode==='play'
      ? !s.over && s.color!==s.b.turn() : !s.complete)) throw Error(tr('Análisis no disponible hasta terminar la actividad.','Finish this activity before using analysis.'))
    if(!Array.isArray(moves)||moves.length>12) throw Error(tr('Variante inválida','Invalid line'))
    const root=mode==='play'?standard:s.item.fen
    const {b,san,end,keys}=traceLine({fen:s.b.fen(),historyKeys:s.keys,over:s.over},moves)
    report=undefined
    s.analysis=null
    s.analysisDetail=null
    s.evaluation=null
    s.marks=[]
    const marksAtStart=s.marks
    return run('analysis',async(signal,check)=>{
      const terminal=!moves.length && s.over
      const result=terminal||end?null:await engine.search(root,{
        level:20,ms:900,signal,gameId:s.positionId,moves:s.moves.concat(moves)})
      check()
      if(external && helpBlocked()) throw Error(roomHelpNotice)
      const {simple,detail,score}=terminal||end?{simple:terminal?s.status:endings[end],detail:''}:
        analysisLayers(b.fen(),result,{historyKeys:keys})
      if(moves.length) freeLines.add(s)
      else freeLines.delete(s)
      s.analysis=(moves.length?tr('Tu variante termina con ','Your line ends with ')+sanEs(san.at(-1))+'. ':'')+simple
      s.analysisDetail=[moves.length?tr('Has probado ','You tried ')+san.map(sanEs).join(' ')+'.':'',detail].filter(Boolean).join(' ')||null
      if(!moves.length) s.evaluation=evaluation(b.turn(),score)
      // An explicit choice of squares made during the search takes precedence.
      const legal=typeof result?.bestmove==='string' && lookup(b,result.bestmove)
      if(!moves.length && legal && s.marks===marksAtStart)
        s.marks=[result.bestmove.slice(0,2),result.bestmove.slice(2,4)]
      if(mode==='play'&&!s.over) {s.helped=true;saveMatch()}
      revision++
      // WebMCP may only relay the evidence accepted for this position and history.
      const verified=legal?{bestmove:legal.lan,depth:result.depth,score,pv:score?result.pv.slice():[legal.lan]}:null
      return {version:version(),analysis:[s.analysis,s.analysisDetail].filter(Boolean).join(' '),result:verified}
    },external)
  }
  function compare() {
    if(mode!=='puzzles'||!puzzle.complete||!puzzle.alternative) return
    return run('compare',async(signal,check)=>{
      const result=await compareMoves(engine,{...puzzle.alternative,gameId:puzzle.positionId,signal})
      check()
      puzzle.comparison=result.simple||result.explanation
      puzzle.comparisonDetail=result.detail
    })
  }
  function review() {
    if(mode!=='play'||preview||!play.moves.length || (!play.over && !canMove())) return
    const human=!!machine
    return run('review',async(signal,check)=>{
      const items=await reviewGame(engine,{moves:play.moves.slice(),color:play.color,gameId:play.positionId,signal,
        onProgress(done,total,unclear=0){if(!signal.aborted){job.progress={done,total,unclear};show()}}})
      check()
      if(human && helpBlocked()) throw Error(studyHelpNotice)
      const previous=puzzle.card && {played:puzzle.card.played,answer:puzzle.card.answer,kind:puzzle.card.kind}
      const total=addChallenges(profile,items)
      play.coverage=job.progress
      play.findings=items
      play.recentCard=items.map(note=>profile.challenges.find(c=>c.fen===note.fen)).find(c=>c&&!c.solved)
      for(const c of profile.challenges) {
        const note=items.find(v=>v.fen===c.fen)
        if(note) {unconfirmed.delete(c);challengeTitles.delete(c);challengeNotes.set(c,note)}
      }
      if(previous) {
        const card=puzzle.card
        if(!profile.challenges.includes(card)) choose()
        else if(previous.played!==card.played||previous.answer!==card.answer||previous.kind!==card.kind||puzzle.failed)
          loadPuzzle({fen:card.fen,theme:'Tu jugada',moves:[null,card.answer]},false,false,card)
      }
      if(total) {
        save()
        info(total===1?tr('Hay un reto de esta partida en Mis retos.','A position from this game is ready in My challenges.'):tr('Hay ','You have ')+total+tr(' retos de esta partida en Mis retos.',' positions from this game in My challenges.'),'success')
      } else if(play.coverage?.unclear) info(tr('No se pudo confirmar un reto. Algunas jugadas quedaron sin valoración.','No challenge was confirmed. Some moves could not be evaluated.'))
      else info(tr('En las jugadas revisadas el motor no encontró una mejora clara para practicar.','The engine found no clear improvement to practise in the moves it reviewed.'))
      notice.kind='review'
    },human)
  }
  function refresh() {
    revision++
    checkpoint()
    return resumeActivity()
  }
  function resumeActivity() {
    if(needsCheck() && !job && !puzzle.failed) {
      return verifyCard().catch(()=>{})
    } else if(mode==='play'&&!inRoom()&&!preview&&!job&&!play.over&&!play.failed&&play.color!==play.b.turn()) {
      reply().catch(()=>{})
    } else show()
  }
  function enter(next) {
    if(!['learn','puzzles','play','progress'].includes(next)) throw Error()
    stop()
    trainerOpen=false
    report=undefined
    active().promotion=active().selected=null
    if(preview) play.flipped=preview.flipped
    preview=null
    if(next!=='play' && inRoom()) leaveRoom()
    mode=next
  }
  function feedback(state,uci,fallback,type='error') {
    const refutation=wrongAttempt(state.b.fen(),uci,{historyKeys:state.keys})
    if(refutation) {
      state.marks=refutation.marks
      info(refutation.text,'error')
    } else info(fallback,type)
  }
  function retryLesson(from,to,legal,why,promotion) {
    const choice=promotion?' ('+names[promotion]+')':''
    const label=from+' → '+to+choice+(legal?tr(' es legal. ',' is legal. '):tr(' no es legal. ',' is not legal. '))
    info(label+(why||tr('La lección sigue otra variante.','This lesson follows a different line.')),legal?'info':'error')
    if(!why) notice.reminder=lesson.item.steps[lesson.step].prompt
    notice.attempt={from,to,legal}
    lesson.selected=null
  }
  function solveLesson(uci,m) {
    const step=lesson.item.steps[lesson.step]
    if (uci!==step.answer && !step.alternatives?.includes(uci)) {
      const answer=lookup(lesson.b,step.answer)
      const refutation=answer.san.endsWith('#') || threatAfter(lesson.b.fen(),uci,{historyKeys:lesson.keys})
        ?wrongAttempt(lesson.b.fen(),uci,{historyKeys:lesson.keys}):null
      retryLesson(m.from,m.to,true,refutation?.text??lessonRetry(lesson.item.id,m,answer),m.promotion)
      if(refutation) notice.attempt.marks=refutation.marks
      return
    }
    move(lesson,uci)
    if(step.reply) move(lesson,step.reply)
    info(step.explanation,'success')
    if(lesson.step+1===lesson.item.steps.length) {
      lesson.complete=true
      if(!profile.lessons.includes(lesson.item.id)) profile.lessons.push(lesson.item.id)
      today(profile).lesson=true
      checkpoint(true)
    } else lesson.step++
  }
  function assist(reason) {
    if(puzzle.assisted) return
    puzzle.assisted=true
    if(puzzle.free) return
    if(puzzle.card) schedule(puzzle.card,false)
    else record(profile,puzzle.item,false,false,Date.now(),reason,puzzle.assessment)
    if(reason!=='hint') checkpoint(true)
  }
  function solvePuzzle(uci,m) {
    const {item,step,card,free}=puzzle
    const expected=item.moves[step*2+1]
    if(uci===expected || m.san.endsWith('#')) return finishPuzzleMove(uci,m)
    const fen=puzzle.b.fen()
    const threat=threatAfter(fen,uci)
    if(card?.kind==='mateInOne' || item.theme.startsWith('Mate en ')) {
      assist('miss')
      feedback(puzzle,uci,threat || (card || step*2+2===item.moves.length?
        tr('No es mate en este turno. Prueba otra jugada.','This is not mate in one. Try another move.'):
        tr('Esta jugada no fuerza el mate en dos. Prueba otra.','This move does not force mate in two. Try another move.')))
      return
    }
    const candidate={fen,played:uci,answer:expected}
    puzzle.alternative??=candidate
    if(threat || (card && uci===card.played)) {
      assist('miss')
      feedback(puzzle,uci,threat || tr('Esa fue la jugada de la partida. Busca otra continuación.','That was your move in the game. Try a different continuation.'))
      return
    }
    // A cancelled or failed evaluation is never scored as a clean first try.
    const first=!card && !free && !puzzle.assisted && !profile.exploring.includes(item.id)
    if(first) {profile.exploring.push(item.id);checkpoint(true)}
    const uncertain=tr('No puedo confirmar si esta jugada es igual de buena. No te resta puntos. Prueba otra continuación.','I cannot verify that this move is just as good. You lose no points. Try another continuation.')
    if(!engine?.search) {info(uncertain);return}
    return run('assess',async(signal,check)=>{
      const result=await assessMove(engine,{...candidate,original:card?.played,signal,gameId:puzzle.positionId})
      check()
      revision++
      if(result.verdict==='equivalent') {
        if(first) profile.exploring=profile.exploring.filter(id=>id!==item.id)
        finishPuzzleMove(uci,m,result)
      } else if(result.verdict==='worse') {
        // Only this first confirmed answer can affect the rating. A previous
        // unverified attempt keeps the position neutral through hints/retries.
        if(first) profile.exploring=profile.exploring.filter(id=>id!==item.id)
        assist('miss')
        feedback(puzzle,uci,result.explanation||tr('El motor encontró una continuación más fuerte. Inténtalo otra vez.','The engine found a stronger line. Try again.'))
      } else info(uncertain)
    }).catch(()=>{})
  }
  function finishPuzzleMove(uci,m,assessment=null) {
    const {item,step,card,free}=puzzle
    const fen=puzzle.b.fen()
    const expected=item.moves[step*2+1]
    const mate=m.san.endsWith('#')
    const note=teachingNote(fen,uci,{historyKeys:puzzle.keys})
    const explanation=[explainMove(fen,uci),note,assessment?.explanation].filter(Boolean).join(' ')
    move(puzzle,uci)
    const reply=item.moves[step*2+2]
    // Never replay the opponent's recorded reply after a different move.
    if(!mate && !assessment && reply) {
      move(puzzle,reply)
      puzzle.step++
      info(explanation+tr(' Continúa tras la respuesta del rival.',' Continue after your opponent’s reply.'),'success')
      return
    }
    puzzle.complete=true
    puzzle.explanation=explanation+(assessment&&reply?tr(' La respuesta prevista era para otra jugada. Aquí termina esta variante.',' The recorded reply was for a different move. This line ends here.'):'')
    let result=mate?tr('¡Jaque mate!','Checkmate!'):assessment?tr('El motor acepta tu alternativa.','The engine accepts your alternative.'):tr('Variante completada.','Line completed.')
    const d=today(profile)
    if(card) {
      d.personal=true
      card.solved=true
      const checked=challengeNotes.get(card)
      if(uci===expected && checked?.explanation) puzzle.explanation=[checked.explanation,note].filter(Boolean).join(' ')
      if(!free&&!puzzle.assisted) schedule(card,true)
      // Comparison and reconstruction always start with the actual game,
      // never the student's first failed retry or an imported free-form note.
      puzzle.alternative={fen:card.fen,played:card.played,answer:uci,personal:true}
      puzzle.reconstruction={fen:card.fen,played:card.played,answer:uci,
        line:checked?.punishment?.[0]===card.played?checked.punishment:[card.played]}
      result+=tr(' Compara la jugada de la partida con tu solución.',' Compare your move in the game with your solution.')
    } else {
      if(d.tactics.length<2&&!d.tactics.includes(item.id)) d.tactics.push(item.id)
      if(free) {
        if(profile.records[item.id]) profile.records[item.id].solved=true
        result+=tr(' Práctica libre, sin cambios de nivel ni de repaso.',' Free practice. Your rating and review schedule stay the same.')
      } else if(puzzle.assisted) {
        profile.records[item.id].solved=true
        result+=tr(' Repaso programado.',' Review scheduled.')
      } else {
        const retried=profile.exploring.includes(item.id)
        record(profile,item,true,true,Date.now(),'solved',puzzle.assessment)
        result+=retried?tr(' Tu nivel se mantiene tras el intento sin evaluar.',' Your rating stays the same after an unverified attempt.'):tr(' Acertaste a la primera.',' You got it on your first try.')
      }
    }
    checkpoint(true)
    info(result,'success')
  }
  function attempt(uci) {
    if(!canMove()) throw Error(tr('Ahora no puedes mover.','You cannot move right now.'))
    const state=active()
    const m=lookup(state.b,uci)
    if(!m) throw Error(tr('Jugada ilegal.','Illegal move.'))
    if(job?.kind==='explain') stop()
    report=undefined
    state.selected=null
    state.marks=[]
    if(mode==='learn') solveLesson(uci,m)
    else if(mode==='puzzles') solvePuzzle(uci,m)
    else if(machine) void rooms.action('move',uci)
    else {
      stop()
      move(play,uci)
      const d=today(profile)
      d.turns=Math.min(3,d.turns+1)
      finishGame()
    }
  }
  function click(square) {
    if(!canMove()) return
    const state=active()
    const b=state.b
    if(b.get(square)?.color===b.turn()) {
      state.selected=state.selected===square?null:square
      return
    }
    if(!state.selected) return
    const candidates=b.moves({square:state.selected,verbose:true}).filter(m=>m.to===square)
    if(!candidates.length) {
      if(mode==='learn') return retryLesson(state.selected,square,false,illegalDestination(b,state.selected,square))
      state.selected=null
      info(tr('No puedes mover esa pieza a esa casilla.','That piece cannot move to this square.'),'error')
    } else if(candidates[0].promotion) {
      stop()
      state.promotion=state.selected+square
    } else attempt(candidates[0].lan)
  }
  function giveHint() {
    if(!['learn','puzzles'].includes(mode)||!canMove()||active().hints===3)
      throw Error(tr('No hay otra pista disponible en esta posición.','There are no more hints for this position.'))
    const state=active()
    if(mode==='puzzles') assist('hint')
    paintHint(state,mode==='learn',state.hints+1)
  }
  // Recreate a previously earned hint without counting a second attempt.
  function paintHint(state,learning,level) {
    const step=learning?state.item.steps[state.step]:null
    const uci=step?.answer || state.item.moves[state.step*2+1]
    const m=lookup(state.b,uci)
    const guide=step?null:guidedQuestion(state.b.fen(),uci)
    const hints=[
      step?.hint || guide?.text || tr('¿Qué puede hacer '+('qr'.includes(m.piece)?'la ':'el ')+names[m.piece]+'?','What can the '+names[m.piece]+' do?'),
      tr('Fíjate en la pieza de ','Look at the piece on ')+m.from+'.',
      tr('Prueba ','Try ')+sanEs(m.san)+' ('+m.from+tr(' a ',' to ')+m.to+').'
    ]
    state.hints=level
    state.hint=hints[level-1]
    state.marks=state.hints===1?(guide?.squares??[]):state.hints===2?[m.from]:[m.from,m.to]
  }
  // Replay only catalogue moves. Calling solveLesson/solvePuzzle here would
  // grant credit twice and schedule a new review on every page load.
  function resumeLesson(mark) {
    const index=mark?lessons.findIndex(l=>l.id===mark.id):-1
    loadLesson(index<0?Math.max(0,nextLesson(profile,lessons)):index)
    if(index<0) return
    for(const step of lesson.item.steps.slice(0,mark.step)) {
      move(lesson,step.answer)
      if(step.reply) move(lesson,step.reply)
      lesson.step++
    }
    lesson.flipped=mark.flipped
    if(mark.hints) paintHint(lesson,true,mark.hints)
  }
  function resumeExercise(mark) {
    if(!mark) {choose();return}
    const item=mark.personal?profile.challenges.find(c=>c.fen===mark.id):puzzles.find(p=>p.id===mark.id)
    if(!item) {choose();return}
    filter=mark.filter
    band=mark.band
    if(mark.personal) loadChallenge(item)
    else {
      loadPuzzle(item,mark.review)
      for(const uci of item.moves.slice(1,1+2*mark.step)) move(puzzle,uci)
      puzzle.step=mark.step
    }
    count=mark.count
    puzzle.flipped=mark.flipped
    puzzle.assisted=mark.assisted
    // A practice board never becomes a graded question just because it was reloaded.
    puzzle.assessment=!!mark.assessment && profile.track==='assess' && !mark.review &&
      !mark.personal && mark.filter==='Todos' && mark.band==='auto'
    if(mark.series && !mark.personal && profile.lessons.includes(mark.series)) {
      const series=practiceFor(mark.series,puzzles)
      const index=series?.items.indexOf(item)
      if(index>=0) {
        puzzle.series={...series,index}
        puzzle.assessment=false
      }
    }
    // A scheduled date after using a hint belongs to this very attempt.
    // Keep its assisted status instead of reclassifying it as free practice.
    puzzle.free=mark.free || (!mark.assisted && puzzle.free)
    puzzle.alternative=mark.alternative??null
    if(mark.hints) {
      if(puzzle.card&&!challengeNotes.has(puzzle.card)) puzzle.hints=mark.hints
      else paintHint(puzzle,false,mark.hints)
    }
  }
  function initStudy() {
    recent=[]; count=0; filter='Todos'; band='auto'
    const marks=bookmarks(profile)
    resumeLesson(marks.find(m=>m?.mode==='learn'))
    resumeExercise(marks.find(m=>m?.mode==='puzzles'))
  }
  function resumed(mark) {
    if(!mark || notice || !['learn','puzzles'].includes(mode)) return
    const state=active()
    const frame=state.frames.at(-1)
    const side=frame.color==='w'?tr('Las blancas','White'):tr('Las negras','Black')
    const last=frame.san?' '+side+(frame.captured?tr(' capturaron en ',' captured on ')+state.last[1]+' ('+frame.es+')':
      tr(' jugaron ',' played ')+frame.es)+'.':''
    const step=state.step+1, total=mode==='learn'?state.item.steps.length:Math.floor(state.item.moves.length/2)
    info(tr('Has retomado el paso '+step+' de '+total+'.','Resuming step '+step+' of '+total+'.')+last)
  }
  function continueStudy() {
    doingPlan=false
    const mark=continuation(profile,Date.now(),unconfirmed)
    if(mark?.mode==='puzzles') {
      enter('puzzles')
      resumeExercise(mark)
      resumed(mark)
    } else if(mark||nextLesson(profile,lessons)>=0) {
      enter('learn')
      resumeLesson(mark)
      resumed(mark)
    } else {
      enter('puzzles')
      filter='Todos';band='auto'
      choose()
    }
  }
  function reviewDue() {
    const first=firstReview(profile,Date.now(),unconfirmed)
    if(!first) {info(tr('Ya no hay repasos pendientes.','You have no reviews due right now.'));return}
    doingPlan=false
    openReview(first)
  }
  function openReview(first) {
    const mark=bookmarks(profile).find(m=>isReview(m,first,profile))
    if(mark && !mark.assisted && !mark.free) {
      enter('puzzles')
      resumeExercise(mark)
      if(!mark.personal) puzzle.review=true
    } else if(first.index!==undefined) openChallenge(first.index)
    else {
      enter('puzzles')
      filter='Todos';band='auto'
      loadPuzzle(puzzles.find(p=>p.id===first.id),true)
    }
  }
  async function restore(file) {
    if(!store||conflict) {
      info(tr('El guardado no está disponible. Conserva la copia y vuelve a abrir la academia antes de restaurar.','Saving is unavailable. Keep the backup and reopen the academy before restoring.'),'error')
      show()
      return
    }
    if(mode!=='progress') enter('progress')
    restoring=true
    revision++
    show()
    try {
      if(!file || file.size>2e6) throw Error()
      const report={}
      const next=decode(JSON.parse(await file.text()),lessons,puzzles,Date.now(),report)
      const skipped=report.retired+(report.damaged||0)-Number(!!report.match)-Number(!!report.rating)
      const warning=(report.match?tr('La partida guardada en la copia no se podrá recuperar. ','The game in the backup cannot be restored. '):'')+
        (report.rating?tr('El nivel volverá a 800 puntos. ','Your rating will reset to 800. '):'')+
        (skipped?(skipped===1?tr('Se descartará o corregirá un registro. ','One entry will be skipped or corrected. '):tr('Se descartarán o corregirán ','Entries to skip or correct · ')+skipped+tr(' registros. ','. ')):'')
      if(!await io.confirm(warning+tr('La copia sustituirá tu progreso local y la partida guardada. ¿Quieres restaurarla?','The backup will replace your local progress and saved game. Restore it?'))) return
      try {await write(next)} catch {return}
      blocked=false
      profile=next
      doingPlan=false
      if(profile.preferences) io.applyPreferences?.(profile.preferences)
      initStudy()
      play=newMatch(profile.match??{color:'w',level:1})
      info(warning+tr('Copia restaurada y guardada.','Backup restored and saved.'),'success')
    } catch { info(tr('Esta copia está dañada o corresponde a otra versión. Se conserva tu progreso.','This backup is damaged or incompatible. Your progress is safe.'),'error') }
    finally {restoring=false;refresh()}
  }
  function startTask(type) {
    const task=plan().find(t=>t.type===type&&!t.done)
    if(!task) return
    doingPlan=true
    if(type==='lesson') {
      enter('learn')
      if(lesson.index!==task.index||lesson.complete) loadLesson(task.index)
    }
    if(type==='tactics') {
      enter('puzzles')
      filter='Todos';band='auto'
      dailyPuzzle()
    }
    if(type==='personal') openReview({index:task.index})
    if(type==='turns') enter('play')
  }
  function dailyPuzzle() {
    const used=today(profile).tactics
    const due=pending(profile).find(id=>!used.includes(id))
    if(due) return openReview({id:due})
    const training=transferPuzzle(profile,puzzles,used)
    if(!training) return choose(false,used[0])
    loadPuzzle(training)
    info(tr('La misma idea en otro tablero. Busca el patrón que has practicado.',
      'A familiar idea on a different board. Look for the pattern you practised.'))
  }
  function dispatch(action,value) {
    if(restoring||disposed||explorer) return
    if(action==='roomHelp' && rooms && !inRoom() && !study) {
      doingPlan=false
      enter('play')
      notice=null
      return rooms.action('roomsOpen')
    }
    if(action==='explore') return explore(value)
    if(study) {
      if(action==='study') return study.dispatch(value.action,value.value)
      if(action!=='mode') return
      closeStudy()
      if(value==='play') return show()
    } else if(action==='study') return
    if(action.startsWith('rooms')) {
      if(!rooms || mode!=='play' || active().promotion && action!=='roomsLeave') return
      if(action==='roomsStudy'||action==='roomsTogether') {
        const room=rooms.state.current
        if(!machine || preview || job || rooms.state.open || rooms.state.busy ||
          play!==rooms.board || !play.over || room?.state!=='finished' || room.result==='*') return
        try {
          notice=null
          study=studySession({room,rooms,engine,version,helpNotice:studyHelpNotice,changed(content){if(content) revision++;show()},
            exit(){closeStudy();show()}})
          revision++
          if(action==='roomsTogether') return study.connect()
        } catch {
          closeStudy()
          info(tr('No se pudo abrir la revisión.','Could not open the review.'),'error')
        }
        return show()
      }
      // Only a deliberately requested review of a completed human game.
      // The WebMCP bridge and all live engine actions remain locked.
      if(action==='roomsAnalyze') {
        const r=rooms.state.current
        if(machine && !preview && !job && !rooms.state.open && !rooms.state.busy &&
          play===rooms.board && play.over && r?.state==='finished' && r.result!=='*' &&
          play.moves.length>(play.color==='w'?0:1)) {
          notice=null
          return guardedCalculation(()=>review()?.catch(()=>{}))
        }
        return
      }
      if(action==='roomsOpen') {
        enter('play')
        notice=null
      }
      return rooms.action(action,value)
    }
    if(inRoom() && ['undo','resume','hint','analyze','line','compare','reviewGame','import','explainLast','showAttacks'].includes(action)) return
    if(action==='trainerOpen'||action==='trainerClose') return toggleTrainer(action==='trainerOpen')
    notice=null
    if(action==='explainLast'||action==='showAttacks') return inspectPosition(action)
    try {
      switch(action) {
        case 'mode': {
          const returning=value==='play' && mode!=='play'
          doingPlan=false
          enter(value)
          const restored=returning && rooms?.restore()
          if(restored) return restored
          break
        }
        case 'continueStudy': continueStudy();break
        case 'reviewDue': reviewDue();break
        case 'daily': startTask(value);break
        case 'jump':
          if(mode!=='play'||play.promotion||job?.kind==='reply') return
          stop()
          report=undefined
          play.flipped=(preview??play).flipped
          play.selected=null
          preview=previousPosition(play,value)
          break
        case 'drag': {
          if(!canMove() || value.version!==version() || active().b.get(value.from)?.color!==active().b.turn()) return
          if(!/^[a-h][1-8]$/.test(value.to) || value.to===value.from) return
          active().selected=value.from
          if(active().b.get(value.to)?.color!==active().b.turn()) click(value.to)
          else if(mode==='learn') retryLesson(value.from,value.to,false,illegalDestination(lesson.b,value.from,value.to))
          break
        }
        case 'relatedLesson': {
          const index=lessons.findIndex(item=>item.id===value)
          if(index<0||inRoom()||helpBlocked()||job) return
          doingPlan=false
          enter('learn')
          if(lesson.index!==index||lesson.complete) loadLesson(index)
          break
        }
        case 'relatedPuzzle': {
          const item=puzzles.find(item=>item.id===value)
          if(!item||inRoom()||helpBlocked()||job) return
          doingPlan=false
          enter('puzzles')
          filter='Todos';band='auto'
          loadPuzzle(item)
          puzzle.free=true
          puzzle.assessment=false
          // A puzzle studied here cannot be a new rated attempt later, even after a reload.
          if(!profile.records[item.id]&&!profile.exploring.includes(item.id)) profile.exploring.push(item.id)
          break
        }
        case 'lesson': enter('learn');loadLesson(value);break
        case 'nextLesson': enter('learn');loadLesson((lesson.index+1)%lessons.length);break
        case 'practiceLesson':
          if(mode!=='learn'||!lesson.complete||!lesson.practice) return
          seriesPuzzle(lesson.practice,0)
          break
        case 'track':
          if(mode!=='puzzles'||puzzle.card||!['learn','assess'].includes(value)||job) return
          if(profile.track===value && !doingPlan && filter==='Todos' && band==='auto') return
          doingPlan=false
          profile.track=value
          enter('puzzles')
          filter='Todos';band='auto'
          choose(false,puzzle.item.id)
          checkpoint(true)
          break
        case 'theme':
          if(!themes.includes(value)) return
          enter('puzzles');filter=value;choose();break
        case 'band':
          if(!['auto','700','1200','1750'].includes(value)) return
          enter('puzzles');band=value;choose();break
        case 'nextPuzzle':
          if(puzzle.series) {seriesPuzzle(puzzle.series,puzzle.series.index+1);break}
          enter('puzzles')
          if(doingPlan && puzzle.complete && !puzzle.card && today(profile).tactics.length<2) dailyPuzzle()
          else choose(puzzle.review,puzzle.item.id)
          break
        case 'review': {
          const id=pending(profile)[0]
          if(id) openReview({id})
          else {enter('puzzles');choose(true)}
          break
        }
        case 'challenge': openChallenge(value);break
        case 'retry':
          if(mode==='play') return
          stop()
          report=undefined
          if(mode==='learn') loadLesson(lesson.index)
          if(mode==='puzzles') loadPuzzle(puzzle.item,puzzle.review,true,puzzle.card)
          break
        case 'flip': active().flipped=!active().flipped;break
        case 'square': click(value);break
        case 'promote': {
          const base=active().promotion
          active().promotion=null
          if(base && ['q','r','n','b'].includes(value)) attempt(base+value)
          break
        }
        case 'hint': giveHint();break
        case 'newGame':
          rooms?.forget()
          if(inRoom()) leaveRoom()
          enter('play')
          play=newMatch({color:value.color,level:value.level})
          saveMatch()
          break
        case 'resume': if(mode==='play') play.failed=false;break
        case 'undo':
          if(mode==='play'&&!preview&&!play.over&&play.moves.length>(play.color==='b'?1:0)) {
            stop();report=undefined;undo(play);play.coverage=play.recentCard=play.findings=null;play.helped=true;saveMatch()
          }
          break
        case 'claim':
          if(mode==='play'&&!preview&&play.claimable) {
            if(machine) return rooms.action('claim')
            stop();report=undefined;finishGame(true)
          }
          break
        case 'analyze': analysis().catch(()=>{});return
        case 'line':
          if(helpBlocked()) return show()
          check(value.version)
          return guardedCalculation(()=>analysis(value.moves.slice(),true).catch(()=>{}))
        case 'compare': compare()?.catch(()=>{});return
        case 'reviewGame': review()?.catch(()=>{});return
        case 'cancel': if(job?.kind!=='reply') stop();break
        case 'pgn': io.download('chess-academy-web.pgn',play.b.pgn(),'application/x-chess-pgn');return
        case 'original':
          io.download('chess-academy-original.json',JSON.stringify(recovery===undefined?store?.recovery:recovery),'application/json')
          return
        case 'export':
          syncClock(profile)
          io.download('chess-academy-web.json',JSON.stringify({...profile,preferences:io.preferences?.(),savedAt:Date.now()}),'application/json')
          return
        case 'import': return restore(value)
      }
    } catch { info(tr('La acción no está disponible en esta posición.','This action is unavailable in this position.'),'error') }
    return refresh()
  }
  function read() {
    if(study) return study.read(version())
    const state=active()
    const goal=mode==='learn'?lesson.item.title+' · '+(lesson.complete?lesson.item.summary:lesson.item.steps[lesson.step].prompt):
      mode==='puzzles'&&puzzle.assessment&&!puzzle.complete?tr('Encuentra la mejor continuación.','Find the best continuation.'):
      mode==='puzzles'?(puzzle.card?.kind==='mateInOne'||puzzle.item.theme==='Mate en 2' && puzzle.step===1 && !puzzle.complete?themeLabel('Mate en 1'):
        puzzle.card?tr('Busca una mejora sobre tu jugada de la partida.','Find an improvement on your move in the game.'):themeLabel(puzzle.item.theme)):
      mode==='play'?(preview?tr('Historial de la partida','Game history'):tr('Partida de entrenamiento','Practice game')):tr('Progreso','Progress')
    if(mode==='progress') return {mode,goal,status:goal,version:version(),fen:null,canMove:false}
    return {version:version(),mode,canMove:canMove(),goal,fen:state.b.fen(),color:state.color,
      browsing:!!preview,complete:!!state.complete,over:!!state.over,hint:state.hint,history:state.frames.slice(1).map(f=>f.san),historyKeys:state.keys.slice(),
      marks:(visibleReport()?.squares??notice?.attempt?.marks??state.marks).slice(),turn:state.b.turn(),
      status:mode==='play'?state.status:state.complete?tr('Actividad completada','Activity completed'):goal}
  }
  function check(v) {
    if(inRoom()) throw Error(tr('La ayuda está desactivada entre jugadores.','Assistance is disabled in games with friends.'))
    if(helpBlocked()) throw Error(roomHelpNotice)
    if(explorer||v!==version() || mode==='progress' || restoring) throw Error(tr('La posición ha cambiado.','The position has changed.'))
  }
  function consent(v,message,apply) {
    const finish=accepted=>{
      if(accepted!==true) throw Error(tr('Solicitud cancelada.','Request cancelled.'))
      check(v)
      return apply()
    }
    const result=io?.confirm?.(message,{expires:true})
    return result?.then?result.then(finish):finish(result)
  }
  const bridge={
    roomHelpBlocked:helpBlocked,roomHelpNotice,checkRoomHelp:()=>rooms?.checkHelp?.(),
    explorerData(){
      if(inRoom()||helpBlocked()) throw Error(roomHelpNotice)
      return explorerData()
    },
    explorerState:()=>explorer?{...(explorer.position??{guessing:true}),version:version()}:null,
    read,progress:data,inRoom,inReview:()=>!!study,
    status(value){available=value==='available';show()},
    hint(v){
      check(v)
      const s=active()
      if(mode==='play'||!canMove()||s.hints>=3) throw Error(tr('No hay pistas disponibles.','No hints available.'))
      const warning=mode==='puzzles'&&!puzzle.assisted&&!puzzle.free?(scored()?
        tr(' La primera pista cuenta como ayuda y puede bajar tu nivel.',' The first hint counts as assistance and may lower your rating.'):
        tr(' Puedes usar esta ayuda sin perder puntos.',' You can use this help without losing points.')):''
      const reveal=s.hints===2?tr(' Esta pista muestra la jugada.',' This hint reveals the move.'):''
      return consent(v,tr('El agente externo pide mostrar una pista.','The external assistant wants to show a hint.')+warning+reveal+tr(' ¿Mostrarla?',' Show it?'),()=>{
        giveHint();refresh();return read()
      })
    },
    move(uci,v){
      check(v)
      if(mode!=='play'||!canMove()) throw Error(tr('Solo se puede jugar en el turno del alumno.','The student can only move on their turn.'))
      const m=lookup(play.b,uci)
      if(!m) throw Error(tr('Jugada ilegal.','Illegal move.'))
      return consent(v,tr('El agente externo propone jugar ','The external assistant suggests ')+sanEs(m.san)+' ('+m.from+tr(' a ',' to ')+m.to+tr('). Contará como ayuda. ¿Jugar ahora?','). This counts as assistance. Play now?'),()=>{
        play.helped=true;attempt(uci);refresh();return read()
      })
    },
    mark(squares,v){
      if(study && !helpBlocked() && v===version()) {study.mark(squares);return read()}
      check(v)
      if(squares.length>8||!squares.every(s=>/^[a-h][1-8]$/.test(s))) throw Error(tr('Casilla inválida.','Invalid square.'))
      if(job?.kind==='explain') stop()
      report=null
      if(notice?.attempt) notice=null
      active().marks=squares.slice()
      refresh()
      return read()
    },
    analyze(v,moves=[]){
      if(study && !helpBlocked() && v===version()) {
        const session=study
        return session.analyze(moves).then(result=>{
          if(session!==study || result.version!==version()) throw Error(tr('La posición ha cambiado.','The position has changed.'))
          return result
        })
      }
      check(v)
      if(mode!=='play' || play.over) return analysis(moves,true)
      if(!canMove() || job) throw Error(tr('Análisis no disponible.','Analysis unavailable.'))
      const line=moves.slice()
      traceLine({fen:play.b.fen(),historyKeys:play.keys},line)
      return consent(v,tr('El agente externo pide analizar ','The external assistant wants to analyse ')+(line.length?tr('una variante','a line'):tr('la posición','the position'))+
        tr(' con Stockfish. Verás una recomendación y esta partida contará como asistida. ¿Analizar?',' with Stockfish. You will see a recommendation and the game will count as assisted. Analyse?'),()=>analysis(line,true))
    }
  }
  initStudy()
  mode=initialMode??profile.bookmark?.mode??'learn'
  resumed(bookmarks(profile).find(mark=>mark.mode===mode))
  // Opening the page must not create or replace a study bookmark.
  if(mode!=='play' || !rooms?.restore()) resumeActivity()
  function updateTime() {
    syncClock(profile)
    if(!restoring && clockAdjusted(profile)) save()
    if(mode==='puzzles'||mode==='progress') show()
  }
  async function flush() {
    // Let a pending write complete before navigating to the other language.
    while(true) {
      const current=queue
      await current
      if(current===queue) return saved&&!conflict&&!blocked
    }
  }
  return {bridge,dispatch,show,updateTime,flush,
    reconnect(reason){if(updateHelp()) show();const r=rooms?.reconnect(mode==='play',reason);study?.resume();return r},
    suspend:offline=>rooms?.suspend(offline),
    dispose(){disposed=true;explorer?.dialog?.close();explorer=null;closeStudy();rooms?.dispose();stop()}}
}
