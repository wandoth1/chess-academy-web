import {advancedAnalysis,advancedComparison,lessonPractice,nextPuzzleText,puzzleNote,puzzleTask,
  relatedStudy,reviewOutcome,seriesText,workshopTitle} from './study-view.js'
import {tr} from './language.js'

// Render only the position the student is looking at. The controller decides
// which engine actions are legal and whether a first use requires consent.
const side=color=>color==='w'?tr('blancas','White'):tr('negras','Black')

function position(s) {
  const turn=tr('Juegan '+side(s.board.turn),side(s.board.turn)+' to move')
  if(s.mode==='play') {
    const p=s.play, n=p.ply
    const last=n?Math.ceil(n/2)+(n%2?'. ':'… ')+p.history[n-1]:''
    const title=p.over&&!p.browsing?tr('Fin de la partida','Game over'):last?tr('Tras ','After ')+last:tr('Posición inicial','Starting position')
    const caption=p.browsing?tr('Historial · ','History · ')+turn+(s.board.check?tr(' · Jaque',' · Check'):''):
      p.over?p.status:tr('Juegas con ','You play ')+side(p.color)+' · '+p.status
    return {title,caption,last}
  }
  if(s.mode==='learn') {
    const l=s.lesson
    const caption=l.complete?tr('Lección completada','Lesson complete'):turn+(l.total>1?tr(' · Paso ',' · Step ')+(l.step+1)+tr(' de ',' of ')+l.total:'')
    return {title:l.items[l.index].title,caption,goal:l.complete?l.summary:l.prompt}
  }
  const p=s.puzzle
  const caption=p.unverified?tr('Mis retos','My challenges'):p.complete?(p.assisted?tr('Resuelto con ayuda','Solved with help'):tr('Ejercicio resuelto','Puzzle solved')):
    turn+(p.personal?tr(' · De tu partida',' · From your game'):p.free?tr(' · Práctica libre',' · Free practice'):p.review?tr(' · Repaso',' · Review'):'')
  return {...puzzleTask(p),caption:p.series?seriesText(p)+' · '+caption:caption}
}

function history(p,esc) {
  if(!p.history.length) return ''
  const jump=(n,label)=>`<button type="button" data-ply="${esc(n)}">${label}</button>`
  const latest=p.history.length
  return `<div class="trainer-history" role="group" aria-label="${tr('Recorrer la partida','Browse game moves')}">
    ${p.ply>0?jump(p.ply-1,p.browsing?tr('Anterior','Previous'):tr('Posición anterior','Previous position')):''}
    ${p.browsing&&p.ply+1<latest?jump(p.ply+1,tr('Siguiente','Next')):''}
    ${p.browsing?jump(latest,p.over?tr('Volver al final','Back to the end'):tr('Volver a la partida','Back to the game')):''}
  </div>`
}

function progress(s) {
  if(s.trainer.busy) return tr('Comprobando la posición…','Checking the position…')
  if(s.analyzing) return tr('Analizando la posición con Stockfish…','Analysing the position with Stockfish…')
  if(s.comparing) return tr('Comparando jugadas con Stockfish…','Comparing moves with Stockfish…')
  if(s.play.reviewing) {
    const p=s.play.progress
    return tr('Revisando la partida','Reviewing the game')+(p?' · '+p.done+tr(' de ',' of ')+p.total:'')+'…'
  }
  if(s.play.thinking) return tr('El rival está pensando…','Your opponent is thinking…')
  if(s.puzzle.assessing) return tr('Comprobando tu alternativa…','Checking your alternative…')
  if(s.puzzle.checking) return tr('Comprobando la posición con Stockfish…','Checking the position with Stockfish…')
  return ''
}

export function libraryWarning(s,{esc,linkButton}) {
  if(!s.roomHelpBlocked)return ''
  return `<div class="library-warning"><p role="status">${esc(s.roomHelpNotice)}</p>
    ${linkButton('roomHelp',tr('Mis partidas','My games'),'friends','inline')}</div>`
}

export function trainerPanel(s,{icon,esc,uiButton,linkButton,preparing}) {
  const t=s.trainer, p=s.play
  const playing=s.mode==='play', learning=s.mode==='learn'
  const task=learning?s.lesson:s.puzzle
  const {title,caption,goal,last}=position(s)
  const taskStatus=progress(s)
  const working=taskStatus&&(preparing||taskStatus)
  const review=working?null:reviewOutcome(s,{esc,icon})
  const comparison=!working&&s.mode==='puzzles'&&task.complete&&task.comparison
  const actions=[]
  const style=()=>actions.length||review?.practice?'inline':'primary'
  const action=(key,label,glyph,disabled=false)=>actions.push(linkButton(key,label,glyph,style(),disabled,key==='hint'&&note?'trainer-note':''))
  const dialog=(key,label,glyph)=>actions.push(uiButton(key,label,glyph,style()))
  let note='',navigation='',report=null

  if(working) {
    if(t.busy||s.analyzing||s.comparing||p.reviewing||s.puzzle.assessing)
      action('cancel',tr('Cancelar','Cancel'),'close')
  } else if(playing) {
    const ended=p.over&&!p.browsing
    navigation=history(p,esc)
    report=t.report
    if(p.failed&&!p.browsing) action('resume',tr('Reintentar','Try again'),'reset')
    else {
      if(ended&&t.canReview) action('reviewGame',tr('Revisar partida','Review game'),'search')
      if(t.canExplain&&last) action('explainLast',tr('Explicar última jugada','Explain last move'),'bulb')
      if(t.canAnalyze&&!ended) {
        action('analyze',tr('Analizar posición','Analyse position'),'search')
        dialog('lab',tr('Probar variante','Try a variation'),'star')
      }
      if(t.canInspect) action('showAttacks',tr('Piezas atacadas','Attacked pieces'),'target')
      if(!ended&&t.canReview) action('reviewGame',tr('Revisar partida','Review game'),'list')
      if(ended&&t.canReview&&!s.notice&&!review) note=tr('La revisión busca hasta tres posiciones para practicar en Mis retos.','A review looks for up to three positions to practise in My challenges.')
      else if(!p.over&&p.helped) note=tr('Partida con ayuda.','Assisted game.')
      else if(!p.over&&t.canInspect) note=tr('Usar el análisis o las pistas del entrenador cuenta como ayuda en esta partida.','Using analysis or a hint from the coach counts as assistance in this game.')
    }
  } else if(!learning&&task.unverified) {
    note=tr('Aún no hay una mejora verificada para esta posición.','No improvement has been verified for this position yet.')
    action('retry',tr('Volver a comprobar','Check again'),'reset')
  } else if(!task.complete) {
    const count=task.hints
    if(task.hint) report={title:tr('Pista ','Hint ')+count+tr(' de 3',' of 3'),text:task.hint}
    if(!learning) note=puzzleNote(task,s.doingPlan)
    action('hint',count>=3?tr('Pistas agotadas','No hints left'):count===2?tr('Ver la jugada','Show the move'):count?tr('Otra pista','Another hint'):tr('Pedir pista','Get a hint'),'bulb',count>=3)
  } else {
    if(learning&&task.index+1<task.items.length) action('nextLesson',tr('Siguiente lección','Next lesson'),'skip')
    if(!learning&&!task.personal) action('nextPuzzle',nextPuzzleText(task),'skip')
    if(learning&&task.practiceCount>0) actions.push(lessonPractice(task,{icon,esc}))
    if(!s.terminal&&t.canAnalyze) {
      action('analyze',tr('Analizar posición','Analyse position'),'search')
      dialog('lab',tr('Probar variante','Try a variation'),'star')
    }
    if(!learning&&task.alternative) action('compare',tr('Comparar jugadas','Compare moves'),'search')
    if(!learning&&task.reconstruction) dialog('replay',tr('Reconstruir la jugada','Replay the move'),'reset')
    if(learning) dialog('workshop',workshopTitle,'target')
  }
  if(!working) {
    if(learning) dialog('library',tr('Temario','Lessons'),'list')
    if(playing||learning) action('explore',tr('Aperturas y maestros','Openings and masters'),'learn',!!s.roomHelpBlocked)
    if(s.challenges.length) dialog('challenges',tr('Mis retos','My challenges'),'target')
    if(!report&&s.analysis) report={title:tr('Análisis de Stockfish','Stockfish analysis'),text:s.analysis,position:true}
  }
  const notice=review&&s.notice?.kind==='review'?null:s.notice
  const feedback=notice?.text&&notice.text!==report?.text&&notice.text!==goal
  const tone=notice?.type==='error'?'error':notice?.type==='success'?'success':'info'
  return `<div class="content trainer">
    <div class="trainer-head">
      <span><img src="./knight.svg" width="30" height="30" alt="">${tr('Entrenador','Coach')}</span>
      <button type="button" class="tool" aria-label="${tr('Cerrar entrenador','Close coach')}" title="${tr('Cerrar entrenador','Close coach')}" data-action="trainerClose">${icon('close')}</button>
    </div>
    <div class="trainer-body">
      <h1 id="trainer-title">${esc(title)}</h1>
      <p class="trainer-caption">${esc(caption)}</p>
      ${review?.html||''}
      ${playing&&!working?relatedStudy(s,{icon,esc}):''}
      ${goal?'<p class="trainer-goal">'+esc(goal)+'</p>':''}
      ${navigation}
      ${working?`<p class="trainer-working" role="status"><i class="spinner" aria-hidden="true"></i>${esc(working)}</p>`:''}
      ${report||comparison?`<div id="trainer-report" ${report?.position?'':'role="status"'} tabindex="-1">
        ${report?`<h2>${esc(report.title)}</h2><p>${esc(report.text)}</p>`:''}
        ${report?.position?advancedAnalysis(s,{icon,esc}):''}
        ${comparison?`<h2>${tr('Comparación','Comparison')}</h2><p>${esc(comparison)}</p>${advancedComparison(task,{icon,esc})}`:''}
      </div>`:''}
      ${feedback?`<p class="notice ${tone}">${icon(tone==='success'?'check':'info')}<span>${esc(notice.text)}</span></p>`:''}
      ${note?`<small id="trainer-note" class="trainer-note${!learning&&!playing&&task.rated?' rated':''}">${esc(note)}</small>`:''}
      ${actions.length?'<div class="trainer-actions">'+actions.join('')+'</div>':''}
      ${!working&&(playing||learning)?libraryWarning(s,{esc,linkButton}):''}
      <a class="credits" href="./credits.html?lang=${tr('es','en')}" target="_blank" rel="noopener">${tr('Créditos y licencias','Credits and licences')}</a>
    </div>
  </div>`
}
