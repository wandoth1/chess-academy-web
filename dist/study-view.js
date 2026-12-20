import {tr,themeLabel} from './language.js'

// The viewed ply owns the captures. Flipping the camera never changes the
// player's colour, and a promoted pawn is only lost if the new piece is taken.
export function playerLosses({color,material}) {
  return material.taken[color==='w'?'b':'w'].map(type=>color+type.toUpperCase())
}

// Selection, orientation and notices can change without changing the analysis.
// The same FEN in a new game or a different exercise is a new presentation.
function detailKey(s,simple,detail) {
  if(!simple||!detail) return null
  const {positionId,ply,key}=s.board
  return JSON.stringify([s.mode,positionId,ply,s.fen||key,simple,detail])
}
export const analysisKey=s=>detailKey(s,s.analysis,s.analysisDetail)
export const comparisonKey=s=>s.mode==='puzzles'&&s.puzzle.complete?
  detailKey(s,s.puzzle.comparison,s.puzzle.comparisonDetail):null

function details(kind,title,text,{icon,esc},bar='') {
  return `<details class="analysis-detail${kind==='comparison'?' comparison-detail':''}">
    <summary>${title}${icon('chevron')}</summary>
    <div class="analysis-extra">${bar}<p>${esc(text)}</p></div>
  </details>`
}

export function advancedAnalysis(s,controls) {
  if(!s.analysis||!s.analysisDetail) return ''
  // A different activity may still have the last game in memory.
  const score=s.mode==='play'?s.play.evaluation:null
  // The text already contains the score and whose perspective it uses.
  const bar=Number.isFinite(score?.width)?
    `<div class="evaluation" aria-hidden="true"><div><i style="width:${Math.max(0,Math.min(100,score.width))}%"></i></div></div>`:''
  return details('position',tr('Ver análisis avanzado','View advanced analysis'),s.analysisDetail,controls,bar)
}

export function advancedComparison(p,controls) {
  if(!p.complete||!p.comparison||!p.comparisonDetail) return ''
  return details('comparison',tr('Ver comparación avanzada','View advanced comparison'),p.comparisonDetail,controls)
}

export function reviewOutcome(s,{esc,icon}) {
  const p=s.play
  if(s.mode!=='play'||!p.coverage||p.browsing||p.thinking||p.reviewing||p.analyzing||s.trainer.busy) return null
  const {done,total,unclear=0}=p.coverage
  const i=p.recentChallenge
  const practice=Number.isInteger(i)&&i>=0&&!!s.challenges[i]&&!s.challenges[i].solved
  const message=s.notice?.kind==='review'?s.notice.text:
    practice?'':tr('No hay un reto nuevo que mostrar.','There is no new challenge to show.')
  const html=`<div class="review-result" tabindex="-1">
    <p>${icon('check')}${tr('Tus jugadas evaluadas','Your moves evaluated')}
      <strong>${esc(done-unclear)} ${tr('de','of')} ${esc(total)}</strong></p>
    ${message?'<p>'+esc(message)+'</p>':''}
    ${practice?`<button type="button" class="primary" data-challenge="${i}">${icon('target')}${tr('Practicar este reto','Practise this challenge')}</button>`:''}
  </div>`
  return {html,practice}
}

export function puzzleSource(p,{esc,num}) {
  if(p.assessment&&!p.complete) return ''
  if(p.personal) return esc(tr('Jugaste ','You played ')+p.played+tr('. Vuelve a intentarlo sin cambiar tu partida.','. Try again without changing your game.'))
  const label=tr('Ver el ejercicio en Lichess (se abre en otra pestaña)','View puzzle on Lichess (opens in a new tab)')
  const link=/^[A-Za-z0-9]{5}$/.test(p.id??'')?
    `<a class="puzzle-source" href="https://lichess.org/training/${p.id}" target="_blank" rel="noopener noreferrer" aria-label="${label}">Lichess</a>`:'Lichess'
  return link+' · '+num(p.rating)+tr(' puntos',' points')
}

// Keep the panel, trainer and expanded board in sync. A rated attempt may
// already have been counted before the student reaches the end of the line.
export function puzzleTask(p) {
  if(p.unverified) return {title:tr('Posición guardada','Saved position'),goal:''}
  const best=tr('Encuentra la mejor continuación.','Find the best continuation.')
  if(p.assessment&&!p.complete) return {title:tr('Evaluación','Assessment'),goal:best}
  const mateInOne=p.mateGoal||p.theme==='Mate en 1'||(p.theme==='Mate en 2'&&p.step===1&&!p.complete)
  const title=p.mateGoal?tr('Mate en una','Mate in one'):p.personal?tr('Encuentra la mejora','Find an improvement'):
    p.theme==='Mate en 2'&&mateInOne?tr('Ahora, mate en una','Now mate in one'):themeLabel(p.theme)
  const goal=p.complete?p.explanation:
    mateInOne?tr('Da mate en una jugada.','Checkmate in one move.'):
    p.personal?tr('Busca una mejora sobre tu jugada de la partida.','Find a better move than the one you played.'):
    p.theme==='Mate en 2'?tr('Fuerza el mate en dos jugadas.','Force checkmate in two moves.'):best
  return {title,goal}
}

export function puzzleNote(p,doingPlan) {
  if(p.complete||p.assessing||p.unverified) return ''
  if(p.rated) return tr('Tu primer intento puntúa. Si pides una pista, tu nivel puede bajar.','Your first attempt counts. Asking for a hint can lower your rating.')
  if(p.free) return tr('Práctica libre. Tu nivel y tus repasos no cambian.','Free practice. Your rating and review schedule stay the same.')
  if(p.series) return tr('Esta práctica no cambia tu nivel.','This practice does not affect your rating.')
  if(p.personal) return p.assisted?'':tr('Al pedir una pista, este reto quedará para repasar.','If you ask for a hint, this challenge will be scheduled for review.')
  if(p.review) return tr('El repaso ajusta tu calendario. Las pistas no restan puntos.','Reviews adjust your schedule. Hints cost no points.')
  if(p.assessment) return tr('Puedes terminar el ejercicio sin que vuelva a cambiar tu nivel.','Finish this puzzle without further changes to your rating.')
  if(doingPlan) return tr('La sesión de hoy no cambia tu nivel.','Today’s session does not affect your rating.')
  if(p.track==='assess') {
    if(p.filter!=='Todos'||p.band!=='auto') return tr('Para puntuar, elige Todos los temas y Mi nivel.','To count towards your rating, select All themes and My level.')
    return tr('Solo puntúan los ejercicios nuevos.','Only new puzzles count towards your rating.')
  }
  return tr('Practica con pistas sin cambiar tu nivel.','Practise with hints without changing your rating.')
}

export function trackControl(p) {
  if(p.personal||p.series) return ''
  const choices=[['learn',tr('Aprender','Learn')],['assess',tr('Evaluar','Assess')]]
  return `<div class="puzzle-track" role="group" aria-label="${tr('Modo de ejercicios','Puzzle mode')}">
    ${choices.map(([id,label])=>`<button type="button" data-track="${id}" aria-pressed="${id===p.track}"${p.assessing?' disabled':''}>${label}</button>`).join('')}
  </div>`
}

export function seriesText({series}) {
  if(!series) return ''
  return tr('Práctica ','Practice ')+series.index+tr(' de ',' of ')+series.total+' · '+series.label
}

export function nextPuzzleText({series}) {
  return series&&series.index===series.total?tr('Volver a la lección','Back to lesson'):tr('Siguiente ejercicio','Next puzzle')
}

export const workshopTitle=tr('Predice y defiende','Predict and defend')

export function lessonPractice(l,{icon,esc}) {
  if(!l.complete||!(l.practiceCount>0)) return ''
  return `<button type="button" class="lesson-practice" data-action="practiceLesson">
    ${icon('puzzles')}<span>${tr('Practicar la idea','Practise this idea')} · ${esc(l.practiceCount)}
    ${l.practiceLabel?'<small>'+esc(l.practiceLabel)+'</small>':''}</span></button>`
}

export function lessonIndex(l,{esc,icon,uiButton,select}) {
  // Keep the original lesson indexes for saved progress and controller actions.
  const sections=new Map()
  l.items.forEach((item,index)=>{
    if(!sections.has(item.section)) sections.set(item.section,[])
    sections.get(item.section).push({item,index})
  })
  const jump=tr('Ir a una sección','Jump to section')
  const options=['<option value="">'+jump+'</option>']
  const entries=[...sections].map(([title,items],i)=>{
    const done=items.filter(({item})=>item.done).length
    const progress=done+tr(' de ',' of ')+items.length
    options.push(`<option value="${i}">${esc(title)} · ${progress}</option>`)
    return `<section aria-labelledby="unit-${i}">
      <h3 id="unit-${i}" tabindex="-1">${esc(title)}<small>${progress}${tr(' completadas',' complete')}</small></h3>
      <div class="lessons">${items.map(({item,index})=>`
        <button data-index="${index}" ${index===l.index?'aria-current="true"':''}>
          <span class="index">${item.done?icon('check')+'<span class="sr">'+tr('Completada','Completed')+'</span>':index+1}</span>
          <span>${esc(item.title)}<small>${esc(item.level)}</small></span>
        </button>`).join('')}</div>
    </section>`
  })
  return `<div class="course-options">
    ${select('unit',jump,options.join(''))}
    ${uiButton('workshop',workshopTitle,'target','plain')}
  </div>
  <div class="course-index">${entries.join('')}</div>`
}

export function themeProgress(themes,{esc,num}) {
  return `<h2 id="theme-progress">${tr('Ejercicios por tema','Puzzles by theme')}</h2>
    <p>${tr('Un ejercicio cuenta como dominado si lo acertaste sin ayuda en su último repaso registrado.',
      'A puzzle counts as mastered if you solved it without help in its most recent recorded review.')}</p>
    <table class="theme-progress" aria-labelledby="theme-progress">
      <thead><tr><th scope="col">${tr('Tema','Theme')}</th><th scope="col">${tr('Resueltos','Solved')}</th><th scope="col">${tr('Dominados','Mastered')}</th></tr></thead>
      <tbody>${themes.map(t=>`<tr>
        <th scope="row">${esc(themeLabel(t.theme))}<progress aria-hidden="true" value="${t.solved}" max="${t.total}"></progress></th>
        <td>${num(t.solved)} / ${num(t.total)}</td><td>${num(t.mastered)}</td>
      </tr>`).join('')}</tbody>
    </table>`
}

function sameDay(a,b) {
  return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate()
}

export function reviewTime(timestamp,now=new Date()) {
  if(!Number.isFinite(timestamp)||timestamp<=0) return ''
  const when=new Date(timestamp)
  if(!Number.isFinite(when.getTime())) return ''
  if(timestamp>now.getTime() && timestamp-now.getTime()<60000) return tr('en menos de un minuto','in less than a minute')
  // Compare local calendar days, including 23- and 25-hour days.
  const tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)
  const locale=tr('es-ES','en-GB')
  const day=sameDay(when,now)?tr('hoy','today'):sameDay(when,tomorrow)?tr('mañana','tomorrow'):
    tr('el ','on ')+when.toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric'})
  return day+tr(' a las ',' at ')+when.toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
}

export function trainingToday({training,stats},{icon,esc,linkButton,uiButton},now=new Date()) {
  const {due,nextDue,resume}=training
  const time=reviewTime(nextDue,now)
  const schedule=time?
    `${tr('Próximo repaso','Next review')} <time datetime="${new Date(nextDue).toISOString()}">${esc(time)}</time>`:
    due?'':tr('Sin repasos pendientes','No reviews due')
  const pending=due===1?tr('1 repaso pendiente','1 review due'):due.toLocaleString(tr('es-ES','en-GB'))+tr(' repasos pendientes',' reviews due')
  const start=resume?.started?tr('Continuar','Continue'):resume?.mode==='learn'?tr('Empezar lección','Start lesson'):tr('Practicar','Practise')
  return `<header class="training-today">
    <div class="stats-head">
      <h1>${tr('Tu entrenamiento de hoy','Today’s training')}</h1>
      ${uiButton('plan',tr('Sesión de hoy','Today’s session'),'list','inline')}
    </div>
    <div class="training-list">
      ${due?`<div class="training-row">
        ${icon('clock')}<div><h2>${esc(pending)}</h2>${schedule?'<p>'+schedule+'</p>':''}</div>
        ${linkButton('reviewDue',tr('Repasar ahora','Review now'),null,'primary',stats.restoring)}
      </div>`:''}
      ${resume?`<div class="training-row">
        ${icon(resume.mode==='learn'?'learn':'puzzles')}
        <div><h2>${esc(resume.title)}</h2>${resume.detail?'<p>'+esc(resume.detail)+'</p>':''}</div>
        ${linkButton('continueStudy',start,null,due?'secondary':'primary',stats.restoring)}
      </div>`:''}
      ${!due?`<div class="training-schedule">${icon(time?'clock':'check')}<span>${time?tr('Nada para repasar ahora · ','Nothing due now · '):''}${schedule}</span></div>`:''}
    </div>
  </header>`
}
