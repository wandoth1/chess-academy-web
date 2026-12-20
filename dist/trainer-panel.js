import {advancedAnalysis,advancedComparison,reviewOutcome} from './study-view.js'
import {tr,themeLabel} from './language.js'

// Render only the position the student is looking at. The controller decides
// which engine actions are legal and whether a first use requires consent.
const side=color=>color==='w'?'blancas':'negras'

function exercise(p) {
  if(p.unverified) return {title:'Posición guardada',goal:''}
  const mateInOne=p.mateGoal||p.theme==='Mate en 1'||(p.theme==='Mate en 2'&&p.step===1&&!p.complete)
  const title=p.mateGoal?'Mate en una':p.personal?'Encuentra la mejora':
    p.theme==='Mate en 2'&&mateInOne?'Ahora, mate en una':themeLabel(p.theme)
  const goal=p.complete?p.explanation:
    mateInOne?'Da mate en una jugada.':
    p.personal?'Busca una mejora sobre tu jugada de la partida.':
    p.theme==='Mate en 2'?'Fuerza el mate en dos jugadas.':'Encuentra la mejor continuación.'
  return {title,goal}
}

function position(s) {
  const turn='Juegan '+side(s.board.turn)
  if(s.mode==='play') {
    const p=s.play, n=p.ply
    const last=n?Math.ceil(n/2)+(n%2?'. ':'… ')+p.history[n-1]:''
    const title=p.over&&!p.browsing?'Fin de la partida':last?'Tras '+last:'Posición inicial'
    const caption=p.browsing?'Historial · '+turn+(s.board.check?' · Jaque':''):
      p.over?p.status:'Juegas con '+side(p.color)+' · '+p.status
    return {title,caption,last}
  }
  if(s.mode==='learn') {
    const l=s.lesson
    const caption=l.complete?'Lección completada':turn+(l.total>1?' · Paso '+(l.step+1)+' de '+l.total:'')
    return {title:l.items[l.index].title,caption,goal:l.complete?l.summary:l.prompt}
  }
  const p=s.puzzle
  const caption=p.unverified?'Mis retos':p.complete?(p.assisted?'Resuelto con ayuda':'Ejercicio resuelto'):
    turn+(p.personal?' · De tu partida':p.free?' · Práctica libre':p.review?' · Repaso':'')
  return {...exercise(p),caption}
}

function history(p,esc) {
  if(!p.history.length) return ''
  const jump=(n,label)=>`<button type="button" data-ply="${esc(n)}">${label}</button>`
  const latest=p.history.length
  return `<div class="trainer-history" role="group" aria-label="Recorrer la partida">
    ${p.ply>0?jump(p.ply-1,p.browsing?'Anterior':'Posición anterior'):''}
    ${p.browsing&&p.ply+1<latest?jump(p.ply+1,'Siguiente'):''}
    ${p.browsing?jump(latest,p.over?'Volver al final':'Volver a la partida'):''}
  </div>`
}

function progress(s) {
  if(s.trainer.busy) return 'Comprobando la posición…'
  if(s.analyzing) return 'Analizando la posición con Stockfish…'
  if(s.comparing) return 'Comparando jugadas con Stockfish…'
  if(s.play.reviewing) {
    const p=s.play.progress
    return 'Revisando la partida'+(p?' · '+p.done+' de '+p.total:'')+'…'
  }
  if(s.play.thinking) return 'El rival está pensando…'
  if(s.puzzle.assessing) return 'Comprobando tu alternativa…'
  if(s.puzzle.checking) return 'Comprobando la posición con Stockfish…'
  return ''
}

export function trainerPanel(s,{icon,esc,uiButton,linkButton}) {
  const t=s.trainer, p=s.play
  const playing=s.mode==='play', learning=s.mode==='learn'
  const task=learning?s.lesson:s.puzzle
  const {title,caption,goal,last}=position(s)
  const working=progress(s)
  const review=working?null:reviewOutcome(s,{esc,icon})
  const comparison=!working&&s.mode==='puzzles'&&task.complete&&task.comparison
  const actions=[]
  const style=()=>actions.length||review?.practice?'inline':'primary'
  const action=(key,label,glyph,disabled=false)=>actions.push(linkButton(key,label,glyph,style(),disabled))
  const dialog=(key,label,glyph)=>actions.push(uiButton(key,label,glyph,style()))
  let note='',navigation='',report=null

  if(working) {
    if(t.busy||s.analyzing||s.comparing||p.reviewing||s.puzzle.assessing)
      action('cancel','Cancelar','close')
  } else if(playing) {
    const ended=p.over&&!p.browsing
    navigation=history(p,esc)
    report=t.report
    if(p.failed&&!p.browsing) action('resume','Reintentar','reset')
    else {
      if(ended&&t.canReview) action('reviewGame','Revisar partida','search')
      if(t.canExplain&&last) action('explainLast','Explicar última jugada','bulb')
      if(t.canAnalyze&&!ended) {
        action('analyze','Analizar posición','search')
        dialog('lab','Probar variante','star')
      }
      if(t.canInspect) action('showAttacks','Piezas atacadas','target')
      if(!ended&&t.canReview) action('reviewGame','Revisar partida','list')
      if(ended&&t.canReview&&!s.notice&&!review) note='La revisión busca hasta tres posiciones para practicar en Mis retos.'
      else if(!p.over&&p.helped) note='Partida con ayuda.'
      else if(!p.over&&t.canInspect) note='Usar el análisis o las pistas del entrenador cuenta como ayuda en esta partida.'
    }
  } else if(!learning&&task.unverified) {
    note='Aún no hay una mejora verificada para esta posición.'
    action('retry','Volver a comprobar','reset')
  } else if(!task.complete) {
    const count=task.hints
    if(task.hint) report={title:'Pista '+count+' de 3',text:task.hint}
    if(!learning&&!task.free&&!task.assisted&&count===0) {
      note=task.personal?'Al pedir una pista, este reto quedará para repasar.':
        'Pedir una pista cuenta como ayuda y puede bajar tu nivel.'
    }
    action('hint',count>=3?'Pistas agotadas':count===2?'Ver la jugada':count?'Otra pista':'Pedir pista','bulb',count>=3)
  } else {
    if(learning&&task.index+1<task.items.length) action('nextLesson','Siguiente lección','skip')
    if(!learning&&!task.personal) action('nextPuzzle','Siguiente ejercicio','skip')
    if(!s.terminal&&t.canAnalyze) {
      action('analyze','Analizar posición','search')
      dialog('lab','Probar variante','star')
    }
    if(!learning&&task.alternative) action('compare','Comparar jugadas','search')
    if(!learning&&task.reconstruction) dialog('replay','Reconstruir la jugada','reset')
  }
  if(!working) {
    if(learning) dialog('library','Temario','list')
    if(s.challenges.length) dialog('challenges','Mis retos','target')
    if(!report&&s.analysis) report={title:'Análisis de Stockfish',text:s.analysis,position:true}
  }
  const notice=review&&s.notice?.kind==='review'?null:s.notice
  const feedback=notice?.text&&notice.text!==report?.text&&notice.text!==goal
  const tone=notice?.type==='error'?'error':notice?.type==='success'?'success':'info'
  return `<div class="content trainer">
    <div class="trainer-head">
      <span><img src="./knight.svg" width="30" height="30" alt="">Entrenador</span>
      <button type="button" class="tool" aria-label="Cerrar entrenador" title="Cerrar entrenador" data-action="trainerClose">${icon('close')}</button>
    </div>
    <div class="trainer-body">
      <h1 id="trainer-title">${esc(title)}</h1>
      <p class="trainer-caption">${esc(caption)}</p>
      ${review?.html||''}
      ${goal?'<p class="trainer-goal">'+esc(goal)+'</p>':''}
      ${navigation}
      ${working?`<p class="trainer-working" role="status"><i class="spinner" aria-hidden="true"></i>${esc(working)}</p>`:''}
      ${report||comparison?`<div id="trainer-report" ${report?.position?'':'role="status"'} tabindex="-1">
        ${report?`<h2>${esc(report.title)}</h2><p>${esc(report.text)}</p>`:''}
        ${report?.position?advancedAnalysis(s,{icon,esc}):''}
        ${comparison?`<h2>${tr('Comparación','Comparison')}</h2><p>${esc(comparison)}</p>${advancedComparison(task,{icon,esc})}`:''}
      </div>`:''}
      ${feedback?`<p class="notice ${tone}">${icon(tone==='success'?'check':'info')}<span>${esc(notice.text)}</span></p>`:''}
      ${note?`<small class="trainer-note">${esc(note)}</small>`:''}
      ${actions.length?'<div class="trainer-actions">'+actions.join('')+'</div>':''}
      <a class="credits" href="./credits.html" target="_blank" rel="noopener">Créditos y licencias</a>
    </div>
  </div>`
}
