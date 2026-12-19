import {fresh,decode,summary,pending,record,schedule,syncClock,eligible,clockAdjusted,clockCaptured} from './profile.js'
import {createBoard,boardView,move,lookup,adjudicate,undo,standard,names,sanEs,traceLine,automaticEnd,endings} from './game.js'
import {newMatch,snapshot,addChallenges,checkChallenge} from './sessions.js'
import {beginnerMove} from './beginner.js'
import {reviewGame,verifyChallenge,explainMove,describeAnalysis,compareMoves,assessMove} from './coach.js'
import {guidedQuestion,teachingNote,threatAfter} from './tutor.js'
import {today,dailyPlan,startingPool,previousPosition,material,evaluation} from './training.js'
import {Chess} from './vendor/chess.js'
import {answerQuestion,panelChat} from './dialogue.js'
import {explainChoice} from './chat-engine.js'
import {coachingPrompt,checkedReply} from './chat-language.js'
import {connectModel,generateReply} from './chat-model.js'

export function academy({puzzles,lessons,profile=fresh(),store,engine,render,io,initialNotice=null,
  recovery,blocked=false}) {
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
  let doingPlan=false
  const version=()=>id+'-'+revision
  const active=()=>mode==='puzzles'?puzzle:mode==='play'?(preview??play):lesson
  // Conversations belong to their board. They never enter a save or a WebMCP response.
  const conversations=new WeakMap()
  const basic=()=>({provider:'basic',model:'',models:[],checking:false,notice:''})
  let ai=basic(),connection=null,shared=new WeakSet()
  async function configureChat(provider,model) {
    if(!['basic','ollama'].includes(provider)||model&&!ai.models.includes(model)) return
    connection?.abort()
    connection=null
    if(job?.kind==='chat') stop()
    shared=new WeakSet()
    if(model) {
      ai={...ai,model,notice:''}
      return show()
    }
    ai=basic()
    if(provider==='basic') return show()
    const attempt=connection=new AbortController()
    ai.checking=true
    show()
    try {
      const result=await connectModel(provider,attempt.signal)
      if(connection!==attempt) return
      ai={...basic(),provider,...result}
    } catch(error) {
      if(connection!==attempt) return
      ai={...basic(),notice:error.message||'No se pudo conectar con Gemma.'}
    }
    connection=null
    show()
  }
  const conversationKey=()=>mode==='progress'?profile:active()
  const needsCheck=()=>mode==='puzzles' && puzzle.card && !challengeNotes.has(puzzle.card)
  const canMove=()=>!restoring && !preview && job?.kind!=='assess' && !needsCheck() && mode!=='progress' && !active().promotion && (mode==='play'
    ? !play.over && play.b.turn()===play.color : !active().complete)
  const info=(text,type='info')=>notice={text,type}
  function data() {
    const stats=summary(profile,puzzles)
    if(!restoring && clockAdjusted(profile)) save()
    return stats
  }
  const cardDue=c=>!!c.due && c.due<=Date.now()
  function show() {
    const stats=data()
    const terminal=active().over || !!(active().complete && automaticEnd(active().b,active().keys))
    const chat=panelChat({mode,fen:active().b.fen(),moves:active().moves,terminal,
      locked:mode!=='play'&&!active().complete,complete:active().complete,title:lesson.item.title},
      conversations.get(conversationKey()),job?.kind==='chat')
    chat.ai={...ai,eligible:mode==='play'}
    render({
      mode,notice,chat,mcp:available,version:version(),fen:active().b.fen(),
      plan:plan(),doingPlan,
      stats:{...stats,saved,conflict,restoring,blocked,
        original:recovery!==undefined || store?.recovery!==undefined},
      challenges:profile.challenges.map(c=>({ply:c.ply,played:challengeTitle(c),
        solved:c.solved,review:cardDue(c),color:c.fen.split(' ')[1]})),
      historyKeys:active().keys.slice(),terminal,
      analysis:active().analysis, analyzing:job?.kind==='analysis',comparing:job?.kind==='compare',
      board:boardView(active(),!canMove()),
      lesson:{index:lesson.index,items:lessons.map(({id,title,section,level,description})=>
        ({id,title,section,level,description,done:profile.lessons.includes(id)})),
        step:lesson.step,total:lesson.item.steps.length,prompt:lesson.item.steps[lesson.step].prompt,
        hint:lesson.hint,hints:lesson.hints,complete:lesson.complete,summary:lesson.item.summary},
      puzzle:{id:puzzle.item.id,theme:puzzle.item.theme,rating:puzzle.item.rating,themes,filter,band,step:puzzle.step,
        hint:puzzle.hint,hints:puzzle.hints,complete:puzzle.complete,due:stats.due,review:puzzle.review,number:count,
        free:puzzle.free,personal:!!puzzle.card,unverified:!!needsCheck(),checking:job?.kind==='verify',
        played:puzzle.card?challengeTitle(puzzle.card):null,assisted:puzzle.assisted,
        mateGoal:puzzle.card?.kind==='mateInOne',assessing:job?.kind==='assess',
        reconstruction:puzzle.complete&&puzzle.card?puzzle.reconstruction:null,
        explanation:puzzle.explanation,comparison:puzzle.comparison,
        alternative:!!puzzle.alternative},
      play:{level:play.level,color:play.color,thinking:job?.kind==='reply',history:play.frames.slice(1).map(f=>f.es),
        browsing:!!preview,ply:(preview??play).moves.length,material:mode==='play'?material(preview??play):null,
        evaluation:preview?null:play.evaluation,status:(preview??play).status,over:play.over,analysis:preview?null:play.analysis,analyzing:job?.kind==='analysis',
        reviewing:job?.kind==='review',progress:job?.progress,helped:play.helped,
        claimable:play.claimable,failed:play.failed}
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
      info(conflict?'Otra pestaña ha guardado cambios. Exporta esta sesión antes de recargar.':
        'No se pudo guardar. Exporta una copia desde Progreso.','error')
      show()
    })
    return result
  }
  function save() {
    if(store && !blocked && !conflict) write(profile)
  }
  function saveMatch() {
    profile.match=snapshot(play)
    save()
  }
  function loadLesson(i) {
    const item=lessons[i]
    lesson={...createBoard(item.fen),item,index:i,color:item.fen.split(' ')[1]}
    if(item.id==='primera-jugada') lesson.marks=['e2','e4']
  }
  function loadPuzzle(item,review=false,retry=false,card=null) {
    syncClock(profile)
    const repeat=retry && puzzle?.item===item
    const free=repeat ? puzzle.free || puzzle.complete : card ? !!(card.solved||card.due) && !cardDue(card) :
      !eligible(profile.records[item.id])
    puzzle={...createBoard(item.fen),item,review,free,card,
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
  function openChallenge(i) {
    const card=profile.challenges[i]
    if(!card) throw Error()
    enter('puzzles')
    loadPuzzle({fen:card.fen,theme:'Tu jugada',moves:[null,card.answer]},false,false,card)
  }
  function verifyCard() {
    const card=puzzle.card
    return run('verify',async(signal,check)=>{
      const current=await verifyChallenge(engine,card,{gameId:puzzle.positionId,signal})
      check()
      if(!current) {
        unconfirmed.add(card)
        puzzle.failed=true
        info('El motor no confirma una mejora clara en esta posición. Elige otro reto.')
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
    const intro=filter==='Todos'&&band==='auto'?startingPool(profile,puzzles,skipId):[]
    const group=intro.length?intro:puzzles.filter(p=>filter==='Todos'||p.theme===filter)
    const candidates=group.filter(p=>p.id!==skipId)
    const pool=candidates.length?candidates:group
    const unseen=pool.filter(p=>!recent.includes(p.id))
    const preferred=unseen.length?unseen:pool
    const fresh=preferred.filter(p=>!profile.records[p.id])
    const target=band==='auto'?profile.rating:Number(band)
    const sorted=(fresh.length?fresh:preferred).sort((a,b)=>Math.abs(a.rating-target)-Math.abs(b.rating-target))
    loadPuzzle(sorted[Math.floor(Math.random()*Math.min(12,sorted.length))])
    if(review && due.length) info('El repaso sigue pendiente. Continúa con un ejercicio de práctica.')
    else if(review) info('Has terminado los repasos pendientes. Sigue con un ejercicio de práctica.','success')
  }

  function stop() {
    if(job?.kind==='chat') job.onCancel?.()
    job?.controller.abort()
    job=null
  }
  function finishGame(claim=false) {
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
  async function run(kind,task) {
    if(job || restoring) throw Error('Espera a que termine el cálculo.')
    const token=job={kind,controller:new AbortController()}
    const state=active()
    const assertCurrent=()=>{
      if(job!==token || active()!==state || token.controller.signal.aborted) throw Error('La posición ha cambiado.')
    }
    show()
    try {
      return await task(token.controller.signal,assertCurrent)
    } catch (error) {
      if(job===token) {
        if(kind==='reply') play.failed=true
        if(kind==='verify') puzzle.failed=true
        info('No se pudo completar el cálculo. Vuelve a intentarlo.','error')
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
        await engine.search(standard,{level:[0,4,9,15,20][play.level-3],ms:[120,240,350,500,700][play.level-3],
          signal,gameId:play.positionId,moves:play.moves.slice()})
      check()
      move(play,result.bestmove)
      finishGame()
      revision++
    })
  }
  function analysis(moves=[]) {
    const s=active()
    if(mode==='progress' || preview || job || restoring || s.promotion || (mode==='play'
      ? !s.over && s.color!==s.b.turn() : !s.complete)) throw Error('Análisis no disponible hasta terminar la actividad.')
    if(!Array.isArray(moves)||moves.length>12) throw Error('Variante inválida')
    const root=mode==='play'?standard:s.item.fen
    const {b,san,end,keys}=traceLine({fen:s.b.fen(),historyKeys:s.keys,over:s.over},moves)
    s.analysis=null
    s.evaluation=null
    s.marks=[]
    return run('analysis',async(signal,check)=>{
      const terminal=!moves.length && s.over
      const result=terminal||end?null:await engine.search(root,{
        level:20,ms:900,signal,gameId:s.positionId,moves:s.moves.concat(moves)})
      check()
      const explanation=terminal?s.status:end?endings[end]:describeAnalysis(b.fen(),result)
      const note=result?.bestmove?teachingNote(b.fen(),result.bestmove,{historyKeys:keys}):''
      const text=(moves.length?'Si se juega '+san.map(sanEs).join(' ')+' · ':'')+explanation+(note?' '+note:'')
      s.analysis=text
      if(!moves.length) s.evaluation=evaluation(b.turn(),result?.score)
      if(!moves.length && result?.bestmove) s.marks=[result.bestmove.slice(0,2),result.bestmove.slice(2,4)]
      if(mode==='play'&&!s.over) {s.helped=true;saveMatch()}
      revision++
      return {version:version(),analysis:text,result}
    })
  }
  function compare() {
    if(mode!=='puzzles'||!puzzle.complete||!puzzle.alternative) return
    return run('compare',async(signal,check)=>{
      const result=await compareMoves(engine,{...puzzle.alternative,gameId:puzzle.positionId,signal})
      check()
      puzzle.comparison=result.explanation
    })
  }
  function review() {
    if(mode!=='play'||preview||!play.moves.length || (!play.over && !canMove())) return
    return run('review',async(signal,check)=>{
      const items=await reviewGame(engine,{moves:play.moves.slice(),color:play.color,gameId:play.positionId,signal,
        onProgress(done,total){if(!signal.aborted){job.progress={done,total};show()}}})
      check()
      const previous=puzzle.card && {played:puzzle.card.played,answer:puzzle.card.answer,kind:puzzle.card.kind}
      const total=addChallenges(profile,items)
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
        info(total===1?'Hay un reto de esta partida en Mis retos.':'Hay '+total+' retos de esta partida en Mis retos.','success')
      } else info('En las jugadas revisadas el motor no encontró una mejora clara para practicar.')
    })
  }
  function refresh() {
    revision++
    if(needsCheck() && !job && !puzzle.failed) {
      return verifyCard().catch(()=>{})
    } else if(mode==='play'&&!preview&&!job&&!play.over&&!play.failed&&play.color!==play.b.turn()) {
      reply().catch(()=>{})
    } else show()
  }
  function enter(next) {
    if(!['learn','puzzles','play','progress'].includes(next)) throw Error()
    stop()
    active().promotion=active().selected=null
    if(preview) play.flipped=preview.flipped
    preview=null
    mode=next
  }
  function solveLesson(uci) {
    const step=lesson.item.steps[lesson.step]
    if (uci!==step.answer && !step.alternatives?.includes(uci)) {
      lesson.mistake=uci
      const threat=threatAfter(lesson.b.fen(),uci)
      info(threat || 'Es una jugada legal. Busca otra que cumpla el objetivo de este paso.',threat?'error':'info')
      return
    }
    lesson.mistake=null
    move(lesson,uci)
    if(step.reply) move(lesson,step.reply)
    info(step.explanation,'success')
    if(lesson.step+1===lesson.item.steps.length) {
      lesson.complete=true
      if(!profile.lessons.includes(lesson.item.id)) profile.lessons.push(lesson.item.id)
      today(profile).lesson=true
      save()
    } else lesson.step++
  }
  function assist(reason) {
    if(puzzle.assisted) return
    puzzle.assisted=true
    if(puzzle.free) return
    if(puzzle.card) schedule(puzzle.card,false)
    else record(profile,puzzle.item,false,false,Date.now(),reason)
    save()
  }
  function solvePuzzle(uci,m) {
    const {item,step,card,free}=puzzle
    const expected=item.moves[step*2+1]
    if(uci===expected || m.san.endsWith('#')) return finishPuzzleMove(uci,m)
    const fen=puzzle.b.fen()
    const threat=threatAfter(fen,uci)
    if(card?.kind==='mateInOne' || item.theme.startsWith('Mate en ')) {
      assist('miss')
      info(threat || (card || step*2+2===item.moves.length?'No es mate en este turno. Prueba otra jugada.':
        'Esta jugada no fuerza el mate en dos. Prueba otra.'),'error')
      return
    }
    const candidate={fen,played:uci,answer:expected}
    puzzle.alternative??=candidate
    if(threat || (card && uci===card.played)) {
      assist('miss')
      info(threat || 'Esa fue la jugada de la partida. Busca otra continuación.','error')
      return
    }
    // A cancelled or failed evaluation is never scored as a clean first try.
    const first=!card && !free && !puzzle.assisted && !profile.exploring.includes(item.id)
    if(first) {profile.exploring.push(item.id);save()}
    const uncertain='No puedo confirmar si esta jugada es igual de buena. No te resta puntos. Prueba otra continuación.'
    if(!engine?.search) {info(uncertain);return}
    return run('assess',async(signal,check)=>{
      const result=await assessMove(engine,{...candidate,original:card?.played,signal,gameId:puzzle.positionId})
      check()
      revision++
      if(result.verdict==='equivalent') {
        if(first) profile.exploring=profile.exploring.filter(id=>id!==item.id)
        finishPuzzleMove(uci,m,result)
      } else if(result.verdict==='worse') {
        assist('miss')
        info(result.explanation || 'El motor encontró una continuación más fuerte. Inténtalo otra vez.','error')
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
      info(explanation+' Continúa tras la respuesta del rival.','success')
      return
    }
    puzzle.complete=true
    puzzle.explanation=explanation+(assessment&&reply?' La respuesta prevista era para otra jugada. Aquí termina esta variante.':'')
    let result=mate?'¡Jaque mate!':assessment?'El motor acepta tu alternativa.':'Variante completada.'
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
      result+=' Compara la jugada de la partida con tu solución.'
    } else {
      if(d.tactics.length<2&&!d.tactics.includes(item.id)) d.tactics.push(item.id)
      if(free) {
        if(profile.records[item.id]) profile.records[item.id].solved=true
        result+=' Práctica libre, sin cambios de nivel ni de repaso.'
      } else if(puzzle.assisted) {
        profile.records[item.id].solved=true
        result+=' Repaso programado.'
      } else {
        const retried=profile.exploring.includes(item.id)
        record(profile,item,true,true)
        result+=retried?' Tu nivel se mantiene tras el intento sin evaluar.':' Acertaste a la primera.'
      }
    }
    save()
    info(result,'success')
  }
  function attempt(uci) {
    if(!canMove()) throw Error('Ahora no puedes mover.')
    const state=active()
    const m=lookup(state.b,uci)
    if(!m) throw Error('Jugada ilegal.')
    if(job?.kind==='chat') stop()
    state.selected=null
    if(mode==='learn') solveLesson(uci)
    else if(mode==='puzzles') solvePuzzle(uci,m)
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
      state.selected=null
      info('No puedes mover esa pieza a esa casilla.','error')
    } else if(candidates[0].promotion) {
      stop()
      state.promotion=state.selected+square
    } else attempt(candidates[0].lan)
  }
  function giveHint() {
    if(!['learn','puzzles'].includes(mode)||!canMove()||active().hints===3)
      throw Error('No hay otra pista disponible en esta posición.')
    const state=active()
    const step=mode==='learn'?lesson.item.steps[lesson.step]:null
    const uci=step?.answer || puzzle.item.moves[puzzle.step*2+1]
    const m=lookup(state.b,uci)
    if(mode==='puzzles') assist('hint')
    const guide=step?null:guidedQuestion(state.b.fen(),uci)
    const hints=[
      step?.hint || guide?.text || '¿Qué puede hacer '+('qr'.includes(m.piece)?'la ':'el ')+names[m.piece]+'?',
      'Fíjate en la pieza de '+m.from+'.',
      'Prueba '+sanEs(m.san)+' ('+m.from+' a '+m.to+').'
    ]
    state.hint=hints[state.hints++]
    state.marks=state.hints===1?(guide?.squares??[]):state.hints===2?[m.from]:[m.from,m.to]
  }
  async function restore(file) {
    if(!store||conflict) {
      info('El guardado no está disponible. Conserva la copia y vuelve a abrir la academia antes de restaurar.','error')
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
      const warning=(report.match?'La partida guardada en la copia no se podrá recuperar. ':'')+
        (report.rating?'El nivel volverá a 800 puntos. ':'')+
        (skipped?(skipped===1?'Se descartará o corregirá un registro. ':'Se descartarán o corregirán '+skipped+' registros. '):'')
      if(!await io.confirm(warning+'La copia sustituirá tu progreso local y la partida guardada. ¿Quieres restaurarla?')) return
      try {await write(next)} catch {return}
      blocked=false
      profile=next
      doingPlan=false
      if(profile.preferences) io.applyPreferences?.(profile.preferences)
      recent=[]; count=0; filter='Todos'; band='auto'
      choose()
      loadLesson(0)
      play=newMatch(profile.match??{color:'w',level:1})
      info(warning+'Copia restaurada y guardada.','success')
    } catch { info('Esta copia está dañada o corresponde a otra versión. Se conserva tu progreso.','error') }
    finally {restoring=false;refresh()}
  }
  async function copy() {
    const token=version()
    const {goal,fen,history,status}=read()
    const line=fen ? [
      'Ayúdame a estudiar ajedrez en español. Comprueba los movimientos antes de explicar. Dame una pista sin revelar la solución.',
      'Objetivo: '+goal,'FEN: '+fen,'Contexto: '+status,
      'Historial parcial SAN: '+history.join(' '),
      ...(mode==='play' && !preview && play.analysis?[play.analysis]:[])
    ].join('\n') : 'Prepara una sesión de ajedrez en español con estos datos de práctica: '+JSON.stringify(data())
    if (await io.copy(line) && token===version()) {
      info(mode==='progress'?'Resumen copiado.':'Posición copiada.','success')
      show()
    }
  }
  function chatContext() {
    if(mode==='progress') return {mode,stats:data(),plan:plan(),totalLessons:lessons.length}
    const s=active(),locked=mode!=='play'&&!s.complete
    const previous=lesson.step-(lesson.complete?0:1)
    return {...read(),moves:s.moves,frames:s.frames,selected:s.selected,locked,finished:play.over,
      terminal:!!s.complete && automaticEnd(s.b,s.keys),mistake:s.mistake,
      title:lesson.item.title,summary:lesson.item.summary,description:lesson.item.description,
      explanation:mode==='learn'?lesson.item.steps[previous]?.explanation:puzzle.explanation}
  }
  // A factual answer (e.g. a list of legal captures) can give away a
  // lesson. Use the same progressive hints unless the student proposed it.
  function revealsLesson(answer) {
    if(mode!=='learn'||lesson.complete||answer.hint||lesson.hints===3) return false
    const step=lesson.item.steps[lesson.step]
    return [step.answer,...(step.alternatives??[])].some(move=>{
      if(answer.choice?.move===move && answer.choice.fen===lesson.b.fen()) return false
      const san=sanEs(lookup(lesson.b,move).san).replace(/[+#]$/,'')
      const named=answer.text?.split(/[^a-zA-Z0-9=-]+/).includes(san)
      const highlighted=answer.squares?.includes(move.slice(0,2)) && answer.squares.includes(move.slice(2,4))
      return (named && !step.prompt.includes(san)) || (highlighted && !step.prompt.includes(move.slice(2,4)))
    })
  }
  async function ask(input) {
    if(typeof input!=='string'||!input.trim()||job?.kind==='chat') return
    const question=input.trim().slice(0,500)
    const c=chatContext(),key=conversationKey(),last=c.frames?.at(-1)
    const useAI=c.mode==='play' && ai.provider==='ollama'
    const thread=conversations.get(key)??{messages:panelChat(c).messages}
    conversations.set(key,thread)
    const label=last?.es?'Tras '+last.es:undefined
    const request={role:'user',text:question,label}
    thread.messages.push(request)
    // Keep at most twenty exchanges, plus the welcome message.
    if(thread.messages.length>40) thread.messages.splice(1,2)
    const respond=(text,label)=>thread.messages.push({role:'coach',text,...(label?{label}:{})})
    if(ai.checking) {
      respond('Estoy comprobando si Gemma está disponible. Espera un momento y vuelve a preguntar.')
      show()
      return
    }
    if(job || needsCheck() || active().promotion) {
      respond('Hay una acción pendiente en el tablero. Termínala antes de preguntar por esta posición.')
      show()
      return
    }
    return run('chat',async(signal,current)=>{
      job.onCancel=()=>respond('Consulta cancelada. Puedes volver a preguntar sobre el tablero actual.')
      let answer=answerQuestion(question,c,thread)
      if(revealsLesson(answer)) {
        answer={text:'Esa explicación revelaría la jugada del ejercicio. '+lesson.item.steps[lesson.step].prompt+
          ' Puedes pedirme una pista para avanzar paso a paso.',suggestions:['Dame una pista','¿Cuál es el objetivo?']}
      }
      if(useAI && !c.finished) answer.assistance=true
      const confirm=async text=>{
        const approved=await io?.confirm?.(text)
        current()
        return approved && c.version===version()
      }
      if(answer.hint) {
        if(!canMove() || key.hints>=3) return respond(key.hint??'No hay más pistas disponibles.')
        const warning=mode!=='puzzles'||puzzle.free||puzzle.assisted?'':puzzle.card?
          ' El reto se programará para repasar.':' Cuenta como ayuda y puede bajar tu nivel.'
        if(!await confirm('¿Mostrar una pista?'+warning+(key.hints===2?' Esta pista muestra la jugada.':'')))
          return respond('Seguimos sin pedir pista.')
        giveHint()
        answer.text=key.hint
        revision++
      }
      if(answer.assistance && !play.helped && !await confirm(
        '¿Recibir ayuda sobre la partida actual? Quedará registrada como asistida. Podrás seguir preguntando durante esta partida.'))
        return respond('No he aplicado la ayuda. Puedes seguir jugando por tu cuenta.')
      if(answer.calculate) {
        const result=await explainChoice(engine,{...answer.calculate,signal,gameId:'chat-'+key.positionId})
        current()
        answer.text=(answer.prefix??'')+result.text
        if(result.suggested && !answer.choice) {
          answer.choice={...answer.calculate,move:result.suggested}
        }
        // Never paint a hypothetical reply or an old suggestion on a different board.
        if(!answer.hypothetical && answer.calculate.fen===c.fen) answer.squares=result.squares
      }
      let generated=null,problem=''
      if(useAI) {
        const history=thread.messages.filter(m=>shared.has(m))
        try {
          const ground=coachingPrompt(c,question,history,answer)
          if(ground.hintsOnly) {
            answer.text='Mira qué cambió con la última jugada y qué pieza te gustaría mejorar.'
            answer.squares=[]
          }
          const raw=await generateReply({provider:ai.provider,model:ai.model,
            system:ground.system,prompt:ground.prompt,format:ground.format,signal})
          generated=checkedReply(raw,ground)
          if(!generated) problem='He descartado la respuesta de Gemma porque no pude comprobarla.'
        } catch {
          problem='Gemma no ha podido responder. Comprueba la conexión local en las opciones del entrenador.'
        }
      }
      current()
      if(answer.assistance && !play.helped && (generated||!answer.unresolved)) {play.helped=true;saveMatch();revision++}
      if(answer.squares?.length && mode!=='progress') {
        key.marks=answer.squares.slice(0,8)
        revision++
      }
      thread.previous=answer
      thread.fen=c.fen
      if(generated) {
        respond(generated,'Gemma · IA local')
        shared.add(request)
        shared.add(thread.messages.at(-1))
      } else if(problem) respond(problem+(answer.unresolved?'':'\n\n'+answer.text),'Modo básico')
      else respond(answer.text)
    }).catch(()=>{
      if(thread.messages.at(-1)===request) {
        respond('No he podido comprobar esa idea. Prueba a escribir la jugada con su origen y su destino.')
        show()
      }
    })
  }
  function startTask(type) {
    const task=plan().find(t=>t.type===type&&!t.done)
    if(!task) return
    doingPlan=true
    if(type==='lesson') {enter('learn');loadLesson(task.index)}
    if(type==='tactics') {
      enter('puzzles')
      filter='Todos';band='auto'
      const used=today(profile).tactics
      const due=pending(profile).find(id=>!used.includes(id))
      if(due) loadPuzzle(puzzles.find(p=>p.id===due),true)
      else choose(false,used[0])
    }
    if(type==='personal') openChallenge(task.index)
    if(type==='turns') enter('play')
  }
  function dispatch(action,value) {
    if(restoring) return
    if(action==='chatAI') return configureChat(value)
    if(action==='chatModel' && ai.provider==='ollama' && ai.models.includes(value))
      return configureChat('ollama',value)
    if(action==='ask') return ask(value)
    if(action==='clearChat'||action==='cancelChat') {
      if(job?.kind==='chat') stop()
      if(action==='clearChat') conversations.delete(conversationKey())
      show()
      return
    }
    notice=null
    try {
      switch(action) {
        case 'mode': doingPlan=false;enter(value);break
        case 'daily': startTask(value);break
        case 'jump':
          if(mode!=='play'||play.promotion||job?.kind==='reply') return
          stop()
          play.flipped=(preview??play).flipped
          play.selected=null
          preview=previousPosition(play,value)
          break
        case 'drag': {
          if(!canMove() || value.version!==version() || active().b.get(value.from)?.color!==active().b.turn()) return
          active().selected=value.from
          if(value.to!==value.from && active().b.get(value.to)?.color!==active().b.turn()) click(value.to)
          break
        }
        case 'lesson': enter('learn');loadLesson(value);break
        case 'nextLesson': enter('learn');loadLesson((lesson.index+1)%lessons.length);break
        case 'theme':
          if(!themes.includes(value)) return
          enter('puzzles');filter=value;choose();break
        case 'band':
          if(!['auto','700','1200','1750'].includes(value)) return
          enter('puzzles');band=value;choose();break
        case 'nextPuzzle': enter('puzzles');choose(puzzle.review,puzzle.item.id);break
        case 'review': enter('puzzles');choose(true);break
        case 'challenge': openChallenge(value);break
        case 'retry':
          if(mode==='play') return
          stop()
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
          enter('play')
          play=newMatch({color:value.color,level:value.level})
          saveMatch()
          break
        case 'resume': if(mode==='play') play.failed=false;break
        case 'undo':
          if(mode==='play'&&!preview&&!play.over&&play.moves.length>(play.color==='b'?1:0)) {
            stop();undo(play);play.helped=true;saveMatch()
          }
          break
        case 'claim': if(mode==='play'&&!preview&&play.claimable) {stop();finishGame(true)} break
        case 'analyze': analysis().catch(()=>{});return
        case 'line':
          check(value.version)
          analysis(value.moves.slice()).catch(()=>{});return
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
        case 'copy': return copy()
      }
    } catch { info('La acción no está disponible en esta posición.','error') }
    return refresh()
  }
  function read() {
    const state=active()
    const goal=mode==='learn'?lesson.item.title+' · '+(lesson.complete?lesson.item.summary:lesson.item.steps[lesson.step].prompt):
      mode==='puzzles'?(puzzle.card?.kind==='mateInOne'||puzzle.item.theme==='Mate en 2' && puzzle.step===1?'Mate en 1':
        puzzle.card?'Busca una mejora sobre tu jugada de la partida.':puzzle.item.theme):
      mode==='play'?(preview?'Historial de la partida':'Partida de entrenamiento'):'Progreso'
    if(mode==='progress') return {mode,goal,status:goal,version:version(),fen:null,canMove:false}
    return {version:version(),mode,canMove:canMove(),goal,fen:state.b.fen(),color:state.color,
      browsing:!!preview,complete:!!state.complete,over:!!state.over,hint:state.hint,history:state.frames.slice(1).map(f=>f.san),historyKeys:state.keys.slice(),
      marks:state.marks.slice(),turn:state.b.turn(),
      status:mode==='play'?state.status:state.complete?'Actividad completada':goal}
  }
  function check(v) {
    if(v!==version() || mode==='progress' || restoring) throw Error('La posición ha cambiado.')
  }
  function consent(v,message,apply) {
    const finish=accepted=>{
      if(accepted!==true) throw Error('Solicitud cancelada.')
      check(v)
      return apply()
    }
    const result=io?.confirm?.(message,{expires:true})
    return result?.then?result.then(finish):finish(result)
  }
  const bridge={
    read,progress:data,
    status(value){available=value==='available';show()},
    hint(v){
      check(v)
      const s=active()
      if(mode==='play'||!canMove()||s.hints>=3) throw Error('No hay pistas disponibles.')
      const warning=mode==='puzzles'&&!puzzle.card&&!puzzle.assisted&&!puzzle.free?
        ' La primera pista cuenta como ayuda y puede bajar tu nivel.':''
      const reveal=s.hints===2?' Esta pista muestra la jugada.':''
      return consent(v,'El entrenador pide mostrar una pista.'+warning+reveal+' ¿Mostrarla?',()=>{
        giveHint();refresh();return read()
      })
    },
    move(uci,v){
      check(v)
      if(mode!=='play'||!canMove()) throw Error('Solo se puede jugar en el turno del alumno.')
      const m=lookup(play.b,uci)
      if(!m) throw Error('Jugada ilegal.')
      return consent(v,'El entrenador propone jugar '+sanEs(m.san)+' ('+m.from+' a '+m.to+'). Contará como ayuda. ¿Jugar ahora?',()=>{
        play.helped=true;attempt(uci);refresh();return read()
      })
    },
    mark(squares,v){
      check(v)
      if(squares.length>8||!squares.every(s=>/^[a-h][1-8]$/.test(s))) throw Error('Casilla inválida.')
      active().marks=squares.slice()
      refresh()
      return read()
    },
    analyze(v,moves=[]){
      check(v)
      if(mode!=='play' || play.over) return analysis(moves)
      if(!canMove() || job) throw Error('Análisis no disponible.')
      const line=moves.slice()
      traceLine({fen:play.b.fen(),historyKeys:play.keys},line)
      return consent(v,'El entrenador pide analizar '+(line.length?'una variante':'la posición')+
        ' con Stockfish. Verás una recomendación y esta partida contará como asistida. ¿Analizar?',()=>analysis(line))
    }
  }
  loadLesson(0)
  choose()
  show()
  function updateTime() {
    syncClock(profile)
    if(!restoring && clockAdjusted(profile)) save()
    if(mode==='puzzles'||mode==='progress') show()
  }
  return {bridge,dispatch,show,updateTime}
}
