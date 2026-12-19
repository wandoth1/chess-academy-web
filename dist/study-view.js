// Selection, orientation and notices can change without changing the analysis.
// The same FEN in a new game or a different exercise is a new presentation.
export function analysisKey(s) {
  if(!s.analysis||!s.analysisDetail) return null
  const {positionId,ply,key}=s.board
  return JSON.stringify([s.mode,positionId,ply,s.fen||key,s.analysis,s.analysisDetail])
}

export function advancedAnalysis(s,{esc,icon}) {
  if(!s.analysis||!s.analysisDetail) return ''
  // A different activity may still have the last game in memory.
  const score=s.mode==='play'?s.play.evaluation:null
  // The text already contains the score and whose perspective it uses.
  const bar=Number.isFinite(score?.width)?
    `<div class="evaluation" aria-hidden="true"><div><i style="width:${Math.max(0,Math.min(100,score.width))}%"></i></div></div>`:''
  return `<details class="analysis-detail">
    <summary>Ver análisis avanzado${icon('chevron')}</summary>
    <div class="analysis-extra">${bar}<p>${esc(s.analysisDetail)}</p></div>
  </details>`
}

function sameDay(a,b) {
  return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate()
}

export function reviewTime(timestamp,now=new Date()) {
  if(!Number.isFinite(timestamp)||timestamp<=0) return ''
  const when=new Date(timestamp)
  if(!Number.isFinite(when.getTime())) return ''
  if(timestamp>now.getTime() && timestamp-now.getTime()<60000) return 'en menos de un minuto'
  // Compare local calendar days, including 23- and 25-hour days.
  const tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)
  const day=sameDay(when,now)?'hoy':sameDay(when,tomorrow)?'mañana':
    'el '+when.toLocaleDateString('es-ES',{day:'numeric',month:'long',year:'numeric'})
  return day+' a las '+when.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
}

export function trainingToday({training,stats},{icon,esc,linkButton,uiButton},now=new Date()) {
  const {due,nextDue,resume}=training
  const time=reviewTime(nextDue,now)
  const schedule=time?
    `Próximo repaso <time datetime="${new Date(nextDue).toISOString()}">${esc(time)}</time>`:
    due?'':'Sin repasos pendientes'
  const pending=due===1?'1 repaso pendiente':due.toLocaleString('es-ES')+' repasos pendientes'
  const start=resume?.started?'Continuar':resume?.mode==='learn'?'Empezar lección':'Practicar'
  return `<header class="training-today">
    <div class="stats-head">
      <h1>Tu entrenamiento de hoy</h1>
      ${uiButton('plan','Sesión de hoy','list','inline')}
    </div>
    <div class="training-list">
      ${due?`<div class="training-row">
        ${icon('clock')}<div><h2>${esc(pending)}</h2>${schedule?'<p>'+schedule+'</p>':''}</div>
        ${linkButton('reviewDue','Repasar ahora',null,'primary',stats.restoring)}
      </div>`:''}
      ${resume?`<div class="training-row">
        ${icon(resume.mode==='learn'?'learn':'puzzles')}
        <div><h2>${esc(resume.title)}</h2>${resume.detail?'<p>'+esc(resume.detail)+'</p>':''}</div>
        ${linkButton('continueStudy',start,null,due?'secondary':'primary',stats.restoring)}
      </div>`:''}
      ${!due?`<div class="training-schedule">${icon(time?'clock':'check')}<span>${time?'Nada para repasar ahora · ':''}${schedule}</span></div>`:''}
    </div>
  </header>`
}
