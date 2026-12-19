import {fresh,decode,summary,pending,record} from './profile.js'
import {createBoard,boardView,move,lookup,adjudicate,undo,standard,names,describeLine} from './game.js'

export function academy({puzzles,lessons,profile=fresh(),store,engine,render,io,initialNotice=null}) {
  const themes = ['Todos',...new Set(puzzles.map(p=>p.theme))]
  const id = Math.random().toString(36).slice(2)
  let mode = 'learn', revision=0, notice=initialNotice, job=null, available=false, saved=!!store
  let filter='Todos', count=0, lesson, puzzle, play, recent=[]
  const version = ()=>id+'-'+revision
  const active = ()=>mode==='puzzles'?puzzle:mode==='play'?play:lesson
  const canMove = ()=>mode!=='progress' && !active().promotion && (mode==='play'
    ? !play.over && play.b.turn()===play.color : !active().complete)
  const info=(text,type='info')=>notice={text,type}
  const data = ()=>summary(profile,puzzles)
  function show() {
    const stats=data()
    render({
      mode,notice,mcp:available,stats:{...stats,saved},
      board:boardView(active(),!canMove()),
      lesson:{index:lesson.index,items:lessons.map(({id,title,section,level,description})=>
        ({id,title,section,level,description,done:profile.lessons.includes(id)})),
        step:lesson.step,total:lesson.item.steps.length,prompt:lesson.item.steps[lesson.step].prompt,
        hint:lesson.hint,hints:lesson.hints,complete:lesson.complete,summary:lesson.item.summary},
      puzzle:{id:puzzle.item.id,theme:puzzle.item.theme,rating:puzzle.item.rating,themes,filter,step:puzzle.step,
        hint:puzzle.hint,hints:puzzle.hints,complete:puzzle.complete,due:stats.due,review:puzzle.review,number:count},
      play:{level:play.level,color:play.color,thinking:job?.kind==='reply',history:play.b.history(),
        status:play.status,over:play.over,analysis:play.analysis,analyzing:job?.kind==='analysis',
        claimable:play.claimable,failed:play.failed}
    },dispatch)
  }
  function save() {
    profile.savedAt=Date.now()
    if (store) store.write(profile).catch(error=>{
      saved=false
      info(error?.message==='conflict'
        ?'Otra pestaña ha guardado cambios. Exporta esta sesión antes de recargar para no perderla.'
        :'No se pudo guardar. Exporta una copia desde Progreso.','error')
      show()
    })
  }
  function loadLesson(i) {
    const item=lessons[i]
    lesson={...createBoard(item.fen),item,index:i}
  }
  function loadPuzzle(item,review=false,retry=false) {
    const same = puzzle?.item===item
    puzzle={...createBoard(item.fen),item,review,assisted:!!(same && retry && puzzle.assisted)}
    move(puzzle,item.moves[0])
    puzzle.flipped=puzzle.b.turn()==='b'
    if (!retry) {
      count++
      recent.push(item.id)
      if (recent.length>24) recent.shift()
    }
  }
  function choose(review=false,skipId=null) {
    const due = pending(profile)
    const next = due.length ? due[(due.indexOf(skipId)+1)%due.length] : null
    if (review && next && next!==skipId) {
      filter='Todos'
      loadPuzzle(puzzles.find(p=>p.id===next),true)
      return
    }
    const group = puzzles.filter(p=>(filter==='Todos' || p.theme===filter) && (p.id!==skipId || puzzles.length===1))
    const unseen = group.filter(p=>!recent.includes(p.id))
    const pool = unseen.length ? unseen : group
    const fresh = pool.filter(p=>!profile.records[p.id])
    const candidates = (fresh.length?fresh:pool)
      .sort((a,b)=>Math.abs(a.rating-profile.rating)-Math.abs(b.rating-profile.rating))
    loadPuzzle(candidates[Math.floor(Math.random()*Math.min(12,candidates.length))])
    if (review && due.length) info('El repaso sigue pendiente. Continúa con un ejercicio de práctica.')
    else if (review) info('Has terminado los repasos pendientes. Sigue con un ejercicio de práctica.','success')
  }
  function newGame({color,level}) {
    if (!['w','b'].includes(color) || !Number.isInteger(level) || level<1 || level>5) throw Error()
    play={...createBoard(),color,level,flipped:color==='b'}
    play.b.setHeader('Event','Chess Academy Web')
    play.b.setHeader('White',color==='w'?'Estudiante':'Stockfish 18')
    play.b.setHeader('Black',color==='b'?'Estudiante':'Stockfish 18')
    adjudicate(play)
  }
  function stop() {
    job?.controller.abort()
    job=null
  }
  function finishGame(claim=false) {
    const result=adjudicate(play,claim)
    if (result) {
      profile.played++
      if (result===(play.color==='w'?'1-0':'0-1')) profile.wins++
      save()
    }
  }
  async function search(kind) {
    if (mode!=='play' || job || play.over || play.promotion || (kind==='analysis')!==(play.color===play.b.turn())) {
      throw Error('Espera al turno del jugador.')
    }
    const pendingJob=job={kind,controller:new AbortController()}
    const analysis=kind==='analysis'
    play.failed=false
    play.analysis=null
    show()
    try {
      const result=await engine.search(standard,{
        level:analysis?20:[0,0,4,9,15,20][play.level],
        ms:analysis?900:[0,120,240,350,500,700][play.level],
        signal:pendingJob.controller.signal,moves:play.moves.slice()
      })
      if (job!==pendingJob) throw Error('La posición ha cambiado.')
      if (analysis) {
        play.analysis=describeLine(play.b,result)
        play.marks=[result.bestmove.slice(0,2),result.bestmove.slice(2,4)]
      } else {
        move(play,result.bestmove)
        finishGame()
      }
      revision++
      return {version:version(),analysis:play.analysis}
    } catch (e) {
      if (job===pendingJob) {
        play.failed=!analysis
        info('El motor no pudo calcular la jugada. Vuelve a intentarlo.','error')
      }
      throw e
    } finally {
      if (job===pendingJob) { job=null; show() }
    }
  }
  function refresh() {
    revision++
    if (mode==='play' && !job && !play.over && !play.failed && play.color!==play.b.turn()) {
      search('reply').catch(()=>{})
    } else show()
  }
  function enter(next) {
    if (!['learn','puzzles','play','progress'].includes(next)) throw Error()
    stop()
    active().promotion=active().selected=null
    mode=next
  }
  function solveLesson(uci) {
    const step=lesson.item.steps[lesson.step]
    if (uci!==step.answer && !step.alternatives?.includes(uci)) {
      info('Es una jugada legal. Busca otra que cumpla el objetivo de este paso.')
      return
    }
    move(lesson,uci)
    if (step.reply) move(lesson,step.reply)
    info(step.explanation,'success')
    if (lesson.step+1===lesson.item.steps.length) {
      lesson.complete=true
      if (!profile.lessons.includes(lesson.item.id)) {
        profile.lessons.push(lesson.item.id)
        save()
      }
    } else lesson.step++
  }
  function assist() {
    if (puzzle.assisted) return
    puzzle.assisted=true
    record(profile,puzzle.item,false,false)
    save()
  }
  function solvePuzzle(uci,m) {
    const {item,step}=puzzle
    const expected=item.moves[step*2+1]
    const mate=m.san.endsWith('#')
    if (uci!==expected && !mate) {
      if (item.theme.startsWith('Mate en ')) {
        assist()
        info(step*2+2===item.moves.length ? 'No es mate en este turno. Prueba otra jugada.' :
          'Esta jugada no fuerza el mate en dos. Prueba otra.','error')
      } else info('Jugada legal fuera de la variante de Lichess. Prueba otra para seguir la línea.')
      return
    }
    move(puzzle,uci)
    const reply=item.moves[step*2+2]
    if (!mate && reply) {
      move(puzzle,reply)
      puzzle.step++
      info('Bien. Continúa después de la respuesta del rival.','success')
      return
    }
    puzzle.complete=true
    if (puzzle.assisted) {
      // The first hint or a proven miss already scheduled this attempt.
      profile.records[item.id].solved=true
    } else record(profile,item,true,true)
    save()
    info((mate?'¡Jaque mate!':'Has completado la variante de Lichess.')+
      (puzzle.assisted?' Se ha programado un repaso.':''),'success')
  }
  function attempt(uci) {
    if (!canMove()) throw Error('Ahora no puedes mover.')
    const state=active()
    const m=lookup(state.b,uci)
    if (!m) throw Error('Jugada ilegal.')
    state.selected=null
    if (mode==='learn') solveLesson(uci)
    else if (mode==='puzzles') solvePuzzle(uci,m)
    else { stop(); move(play,uci); finishGame() }
  }
  function click(square) {
    if (!canMove()) return
    const state=active()
    const b=state.b
    if (b.get(square)?.color===b.turn()) {
      state.selected=state.selected===square?null:square
      return
    }
    if (!state.selected) return
    const candidates=b.moves({square:state.selected,verbose:true}).filter(m=>m.to===square)
    if (!candidates.length) {
      state.selected=null
      info('No puedes mover esa pieza a esa casilla.','error')
    } else if (candidates[0].promotion) {
      stop()
      state.promotion=state.selected+square
    } else attempt(candidates[0].lan)
  }
  function giveHint() {
    if (!['learn','puzzles'].includes(mode) || !canMove() || active().hints===3) {
      throw Error('No hay otra pista disponible en esta posición.')
    }
    const state=active()
    const step=mode==='learn'?lesson.item.steps[lesson.step]:null
    const uci=step?.answer || puzzle.item.moves[puzzle.step*2+1]
    const m=lookup(state.b,uci)
    if (mode==='puzzles') assist()
    const hints=[
      step?.hint || 'En la línea de Lichess mueve una pieza de tipo '+names[m.piece]+'.',
      'Fíjate en la pieza de '+m.from+'.',
      'Prueba '+m.san+' ('+m.from+' a '+m.to+').'
    ]
    state.hint=hints[state.hints++]
    state.marks=state.hints===1?[]:state.hints===2?[m.from]:[m.from,m.to]
  }

  async function restore(file) {
    try {
      if (!file || file.size>2e6) throw Error()
      const next=decode(JSON.parse(await file.text()),lessons,puzzles)
      if (!io.confirm('La copia sustituirá tu progreso local. ¿Quieres restaurarla?')) return
      enter('progress')
      profile=next
      recent=[]; count=0; filter='Todos'
      choose()
      loadLesson(0)
      save()
      info('Copia restaurada.','success')
    } catch { info('Esta copia está dañada o corresponde a otra versión. Se conserva tu progreso.','error') }
    refresh()
  }
  async function copy() {
    const token=version()
    const {goal,fen,history,status}=read()
    const line=fen ? [
      'Ayúdame a estudiar ajedrez en español. Comprueba los movimientos antes de explicar. Dame una pista sin revelar la solución.',
      'Objetivo: '+goal,'FEN: '+fen,'Contexto: '+status,
      'Historial parcial SAN: '+history.join(' '),
      ...(mode==='play' && play.analysis?[play.analysis]:[])
    ].join('\n') : 'Prepara una sesión de ajedrez en español con estos datos de práctica: '+JSON.stringify(data())
    if (await io.copy(line) && token===version()) {
      info(mode==='progress'?'Resumen copiado.':'Posición copiada.','success')
      show()
    }
  }
  function dispatch(action,value) {
    notice=null
    try {
      switch(action) {
        case 'mode': enter(value); break
        case 'lesson': enter('learn'); loadLesson(value); break
        case 'nextLesson': enter('learn'); loadLesson((lesson.index+1)%lessons.length); break
        case 'theme':
          if (!themes.includes(value)) return
          enter('puzzles'); filter=value; choose(); break
        case 'nextPuzzle': enter('puzzles'); choose(puzzle.review,puzzle.review?puzzle.item.id:null); break
        case 'review': enter('puzzles'); choose(true); break
        case 'retry':
          if (mode==='learn') loadLesson(lesson.index)
          if (mode==='puzzles') loadPuzzle(puzzle.item,puzzle.review,true)
          break
        case 'flip': active().flipped=!active().flipped; break
        case 'square': click(value); break
        case 'promote': {
          const base=active().promotion
          active().promotion=null
          if (base && value && ['q','r','n','b'].includes(value)) attempt(base+value)
          break
        }
        case 'hint': giveHint(); break
        case 'newGame': enter('play'); newGame(value); break
        case 'resume': if (mode==='play') play.failed=false; break
        case 'undo': if (mode==='play') {stop();undo(play)} break
        case 'claim': if (mode==='play' && play.claimable) {stop();finishGame(true)} break
        case 'analyze': search('analysis').catch(()=>{}); return
        case 'pgn': io.download('chess-academy-web.pgn',play.b.pgn(),'application/x-chess-pgn'); return
        case 'export': io.download('chess-academy-web.json',JSON.stringify(profile),'application/json'); return
        case 'import': return restore(value)
        case 'copy': return copy()
        default: return
      }
    } catch { info('La acción no está disponible en esta posición.','error') }
    refresh()
  }
  function read() {
    const state=active()
    const goal=mode==='learn'?lesson.item.title+' · '+(lesson.complete?lesson.item.summary:lesson.item.steps[lesson.step].prompt):
      mode==='puzzles'?(puzzle.item.theme==='Mate en 2' && puzzle.step===1?'Mate en 1':puzzle.item.theme):mode==='play'?'Partida contra Stockfish':'Progreso'
    return {version:version(),mode,canMove:canMove(),goal,fen:mode==='progress'?null:state.b.fen(),
      hint:state.hint,history:state.b.history(),marks:state.marks.slice(),turn:state.b.turn(),
      status:mode==='play'?play.status:state.complete?'Actividad completada':goal}
  }
  function check(v) {
    if (v!==version() || mode==='progress') throw Error('La posición ha cambiado.')
    notice=null
  }
  const bridge={
    read,progress:data,
    status(value){available=value==='available';show()},
    hint(v){check(v);giveHint();refresh();return read()},
    move(uci,v){
      check(v)
      if (mode!=='play') throw Error('Solo se puede jugar en una partida.')
      attempt(uci);refresh();return read()
    },
    mark(squares,v){
      check(v)
      if (squares.length>8 || !squares.every(s=>/^[a-h][1-8]$/.test(s))) throw Error('Casilla inválida.')
      active().marks=squares.slice()
      refresh()
      return read()
    },
    analyze(v){check(v);return search('analysis')}
  }
  loadLesson(0)
  choose()
  newGame({color:'w',level:1})
  show()
  return {bridge,dispatch,show}
}
