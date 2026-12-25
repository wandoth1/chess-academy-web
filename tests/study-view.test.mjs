import {test} from 'node:test'
import assert from 'node:assert/strict'
import {advancedAnalysis,advancedComparison,analysisKey,comparisonKey,puzzleSource,reviewOutcome,reviewTime,trainingToday} from '../dist/study-view.js'
import {trainerPanel} from '../dist/trainer-panel.js'

const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const controls={
  esc,icon:key=>`<svg data-icon="${key}"></svg>`,
  linkButton:(key,text,icon,style)=>`<button data-action="${key}" class="${style}">${esc(text)}</button>`,
  uiButton:(key,text)=>`<button data-ui="${key}">${esc(text)}</button>`
}
const position={
  mode:'play',analysis:'El caballo controla el centro.',analysisDetail:'Stockfish estima +0,35 para las blancas. Cf3 d5.',
  board:{positionId:7,key:'inicio',ply:0,turn:'w'},trainer:{open:true,canAnalyze:true},
  play:{color:'w',history:[],ply:0,status:'Tu turno',evaluation:{width:53,label:'+0,35 para blancas'}},
  lesson:{items:[{title:'El caballo'}],index:0,complete:true,summary:'Desarrolla las piezas.'},
  puzzle:{theme:'Clavada',complete:true,explanation:'Mira la columna.'},challenges:[]
}

test('El análisis técnico empieza cerrado y la valoración solo se representa dentro del desplegable',()=>{
  const html=advancedAnalysis(position,controls)
  assert.match(html,/^<details class="analysis-detail">\s*<summary>Ver análisis avanzado/)
  assert.match(html,/data-icon="chevron"/)
  assert.match(html,/class="evaluation".*width:53%/)
  assert.equal(html.split('+0,35').length,2)
  assert.equal(advancedAnalysis({...position,analysisDetail:null},controls),'')
  assert.equal(advancedAnalysis({...position,analysis:null},controls),'')
  const invalid=advancedAnalysis({...position,analysisDetail:'<img src=mal>',play:{evaluation:{width:'0" onload=mal'}}},controls)
  assert.doesNotMatch(invalid,/<img|onload|class="evaluation"/)
  assert.match(invalid,/&lt;img/)
})

test('El entrenador separa la explicación del detalle en los tres modos sin arrastrar la barra de otra partida',()=>{
  for(const mode of ['play','learn','puzzles']) {
    const html=trainerPanel({...position,mode},controls)
    const simple=html.replace(/<details[\s\S]*?<\/details>/g,'')
    assert.ok(simple.includes(position.analysis))
    assert.doesNotMatch(simple,/\+0,35|Cf3 d5|class="evaluation"/)
    assert.ok(html.includes(position.analysisDetail))
    assert.equal(html.includes('class="evaluation"'),mode==='play')
  }
  const report={title:'Otra decisión',text:'Jugaste d4.'}
  const previous=trainerPanel({...position,trainer:{...position.trainer,report}},controls)
  assert.ok(previous.includes(report.text))
  assert.doesNotMatch(previous,/analysis-detail|\+0,35|Cf3 d5/)
})

test('El entrenador respeta el bloqueo de la biblioteca y da acceso a Mis partidas',()=>{
  const buttons={...controls,linkButton:(key,text,icon,style,disabled)=>`<button data-action="${key}"${disabled?' disabled':''}>${esc(text)}</button>`}
  const warning={roomHelpBlocked:true,roomHelpNotice:'Revisa <la partida> en curso.'}
  for(const mode of ['play','learn']) {
    const html=trainerPanel({...position,mode,...warning},buttons)
    assert.match(html,/data-action="explore" disabled/)
    assert.match(html,/Revisa &lt;la partida&gt; en curso\.[\s\S]*data-action="roomHelp">Mis partidas/)
    const normal=trainerPanel({...position,mode},buttons)
    assert.match(normal,/data-action="explore">/)
    assert.doesNotMatch(normal,/roomHelp|library-warning/)
  }
})

test('Al preparar Stockfish el entrenador distingue el arranque del cálculo y conserva Cancelar',()=>{
  const loading={...controls,preparing:'Preparando Stockfish…'}
  const busy={...position,analyzing:true}
  assert.match(trainerPanel(busy,loading),/Preparando Stockfish…[\s\S]*data-action="cancel"/)
  assert.match(trainerPanel(busy,controls),/Analizando la posición con Stockfish…/)
  assert.doesNotMatch(trainerPanel(position,loading),/Preparando Stockfish/)
})

test('Seleccionar, girar o mostrar avisos conserva el desplegable, pero cambia al mover, reiniciar o analizar una variante',()=>{
  const id=analysisKey(position)
  const board={...position.board,selected:'e2',flipped:true,targets:['e4']}
  assert.equal(analysisKey({...position,board,notice:{text:'Aviso'},version:'2'}),id)
  for(const patch of [{key:'e4'},{ply:4},{positionId:8}]) {
    assert.notEqual(analysisKey({...position,board:{...board,...patch}}),id)
  }
  assert.notEqual(analysisKey({...position,analysisDetail:'Otra variante'}),id)
  assert.notEqual(analysisKey({...position,mode:'learn'}),id)
  assert.equal(analysisKey({...position,analysisDetail:null}),null)
})

test('La comparación conserva su propio desplegable sin revelar la variante ni el análisis de otra posición',()=>{
  const puzzle={...position.puzzle,comparison:'El alfil defiende la torre.',comparisonDetail:'+0,22 · Ab5 <img>'}
  const state={...position,mode:'puzzles',puzzle}
  const detail=advancedComparison(puzzle,controls)
  assert.match(detail,/^<details class="analysis-detail comparison-detail">\s*<summary>Ver comparación avanzada/)
  assert.match(detail,/\+0,22 · Ab5 &lt;img&gt;/)
  assert.doesNotMatch(detail,/<img|class="evaluation"/)
  for(const analysis of [null,position.analysis]) {
    const html=trainerPanel({...state,analysis},controls)
    const visible=html.replace(/<details[\s\S]*?<\/details>/g,'')
    assert.ok(visible.includes(puzzle.comparison))
    assert.doesNotMatch(visible,/Ab5|Cf3|\+0,/)
    assert.equal(html.split(detail).length,2)
    assert.equal(html.split('<details ').length,analysis?3:2)
    assert.equal(comparisonKey({...state,analysis}),comparisonKey(state))
  }
  const flipped={...state.board,selected:'e2',flipped:true}
  assert.equal(comparisonKey({...state,board:flipped}),comparisonKey(state))
  assert.notEqual(comparisonKey({...state,board:{...flipped,positionId:21}}),comparisonKey(state))
  assert.notEqual(comparisonKey({...state,puzzle:{...puzzle,comparisonDetail:'otra'}}),comparisonKey(state))
  for(const patch of [{comparison:null},{comparisonDetail:null},{complete:false}]) {
    assert.equal(advancedComparison({...puzzle,...patch},controls),'')
    assert.equal(comparisonKey({...state,puzzle:{...puzzle,...patch}}),null)
  }
})

test('La revisión distingue la cobertura del motor y enlaza el reto correcto, incluido el índice cero',()=>{
  const play={...position.play,coverage:{done:21,total:21,unclear:3},recentChallenge:0}
  const notice={kind:'review',type:'success',text:'Hay un reto de esta partida en Mis retos.'}
  const state={...position,play,notice,challenges:[{ply:5,played:'e4',solved:false}]}
  const result=reviewOutcome(state,controls)
  assert.ok(result.practice)
  assert.match(result.html,/18 de 21/)
  assert.match(result.html,/class="primary" data-challenge="0"/)
  const html=trainerPanel(state,controls)
  assert.ok(html.includes(result.html))
  assert.equal(html.split(notice.text).length,2)
  assert.equal(html.split('class="primary"').length,2)
  for(const patch of [{coverage:null},{reviewing:true},{browsing:true},{analyzing:true}])
    assert.equal(reviewOutcome({...state,play:{...play,...patch}},controls),null)
  for(const i of [null,-1,1,'0']) {
    const empty=reviewOutcome({...state,notice:null,play:{...play,recentChallenge:i}},controls)
    assert.match(empty.html,/No hay un reto nuevo/)
    assert.doesNotMatch(empty.html,/data-challenge/)
  }
  const solved=reviewOutcome({...state,challenges:[{solved:true}]},controls)
  assert.equal(solved.practice,false)
  const noCard=trainerPanel({...state,play:{...play,recentChallenge:null},
    notice:{kind:'review',text:'No se pudo confirmar un reto.'}},controls)
  assert.equal(noCard.split('No se pudo confirmar un reto.').length,2)
  assert.doesNotMatch(noCard,/data-challenge/)
})

test('La atribución conserva el enlace de Lichess sin exponer códigos al alumno ni enlazar retos privados',()=>{
  const source=puzzle=>puzzleSource(puzzle,{esc,num:String})
  const html=source({id:'BKLTK',rating:920})
  assert.match(html,/href="https:\/\/lichess\.org\/training\/BKLTK"/)
  assert.match(html,/rel="noopener noreferrer"/)
  assert.equal(html.replace(/<[^>]*>/g,''),'Lichess · 920 puntos')
  assert.doesNotMatch(source({id:'" onload="bad',rating:800}),/href|onload/)
  assert.doesNotMatch(source({personal:true,played:'e4 <img>',id:'BKLTK'}),/href|Lichess|BKLTK|<img>/)
})

test('La fecha de repaso usa los días del calendario y la hora local al cruzar el año',()=>{
  const now=new Date(2026,11,31,23,55)
  assert.equal(reviewTime(now.getTime()+32500,now),'en menos de un minuto')
  assert.equal(reviewTime(new Date(2026,11,31,23,59).getTime(),now),'hoy a las 23:59')
  assert.equal(reviewTime(new Date(2027,0,1,0,4).getTime(),now),'mañana a las 00:04')
  assert.match(reviewTime(new Date(2027,0,2,7,30).getTime(),now),/^el 2 de enero de 2027 a las 07:30$/)
  for(const invalid of [0,null,NaN,Infinity,-1,1e16]) assert.equal(reviewTime(invalid,now),'')
})

test('El repaso pendiente precede a la actividad guardada y el próximo aviso se muestra una sola vez',()=>{
  const now=new Date(2026,10,1,10,0)
  const resume={title:'Mate en 2',mode:'puzzles',detail:'Ejercicio #42 · Paso 2',started:true}
  const training={due:2,nextDue:new Date(2026,10,2,7,30).getTime(),resume}
  const html=trainingToday({training,stats:{due:0}},controls,now)
  assert.match(html,/2 repasos pendientes/)
  assert.match(html,/data-action="reviewDue" class="primary">Repasar ahora/)
  assert.match(html,/data-action="continueStudy" class="secondary">Continuar/)
  assert.ok(html.indexOf('reviewDue')<html.indexOf('continueStudy'))
  assert.equal(html.split('Próximo repaso').length,2)
  assert.match(html,/mañana a las 07:30/)
  assert.ok(html.includes(resume.detail))
  const same=trainingToday({training:{due:1,nextDue:0,resume:null},stats:{}},controls)
  assert.match(same,/1 repaso pendiente/)
  assert.doesNotMatch(same,/continueStudy|Sin repasos pendientes|Próximo repaso/)
})

test('Sin repasos pendientes se puede empezar una lección o practicar ejercicios, sin fechas ficticias',()=>{
  for(const [mode,action] of [['learn','Empezar lección'],['puzzles','Practicar']]) {
    const training={due:0,nextDue:0,resume:{mode,title:'<nombre>',detail:'<detalle>',started:false}}
    const html=trainingToday({training,stats:{}},controls)
    assert.ok(html.includes(action))
    assert.match(html,/data-action="continueStudy" class="primary"/)
    assert.doesNotMatch(html,/reviewDue|<nombre>|<detalle>|<time/)
  }
})
