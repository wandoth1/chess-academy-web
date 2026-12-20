import {tr} from './language.js'

const symbols={
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  time:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  book:'<path d="M12 6C9 4 5 4 2.5 5v14c2.5-1 6.5-1 9.5 1 3-2 7-2 9.5-1V5C19 4 15 4 12 6Zm0 0v14"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  board:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18m6-18v18"/><path fill="currentColor" stroke="none" d="M9 3h6v6H9zM3 9h6v6H3zm12 0h6v6h-6zM9 15h6v6H9z"/>',
  light:'<path d="M9 17c0-4-4-3-4-8a7 7 0 1 1 14 0c0 5-4 4-4 8H9Zm1 4h4m-2-4v-6l-2-2m2 2 2-2"/>',
  flag:'<path d="M5 22V4c6-5 8 4 15-1v10c-7 5-9-4-15 1"/>',
  chart:'<path d="M3 21h18M5 17v-4m7 4V8m7 9V3"/>',
  adjust:'<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  review:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5m-14-10 2.5 2.5 4-5"/>',
  save:'<path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 3v12m-5-5 5 5 5-5"/>',
  pawn:'<path d="M5 21h14l-1-3H6l-1 3Zm2-3c3-4 3-6 3-8a4 4 0 1 1 4 0c0 2 0 4 3 8M8 11h8"/>',
  rook:'<path d="M4 21h16l-1-3H5l-1 3Zm2-3 1-8-2-2V3h3v3h3V3h2v3h3V3h3v5l-2 2 1 8M7 10h10"/>',
  knight:'<path d="M4 21h16l-1-3H5l-1 3Zm14-3c0-9-1-14-9-14L7 2v4l-4 6 2 2 5-3c0 3-4 4-4 7m6-11c3 2 3 5 3 7M8 8h.1"/>',
  queen:'<path d="m6 15-3-8 5 4 4-7 4 7 5-4-3 8H6Zm0 0 1 3-2 3h14l-2-3 1-3M7 18h10"/><circle cx="12" cy="3" r="1"/>',
  tick:'<path d="m5 12 4 4L19 6"/>'
}
const icon=name=>`<svg class="tour-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${symbols[name]}</svg>`
const esc=text=>String(text??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const count=n=>Number(n).toLocaleString(tr('es-ES','en-GB'),{useGrouping:'always'})
const title=(text,symbol)=>`<h2 id="tour-title" tabindex="-1">${symbol?icon(symbol):''}${text}</h2>`
const skip=()=>`<button type="button" class="tour-quiet" data-tour="skip">${tr('Saltar recorrido','Skip tour')}</button>`
const back=()=>`<button type="button" class="tour-quiet" data-tour="back">${tr('Anterior','Back')}</button>`

// Decorative landscape. The central files and both pieces stay in frame on a narrow phone.
const landscape=`<svg class="tour-art" viewBox="0 0 520 164" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="tour-sky" x2="0" y2="1">
      <stop stop-color="#ecf5eb"/><stop offset=".7" stop-color="#fff0c8"/>
    </linearGradient>
    <linearGradient id="tour-jade" x2="1" y2=".25">
      <stop stop-color="#4f9274"/><stop offset=".5" stop-color="#195b49"/><stop offset="1" stop-color="#0e3c33"/>
    </linearGradient>
    <path id="tour-tree" d="M0 0c-12-24-3-58 0-67 3 9 12 43 0 67Z"/>
  </defs>
  <path fill="url(#tour-sky)" d="M0 0h520v164H0z"/>
  <circle cx="263" cy="69" r="55" fill="#ffda88"/>
  <path fill="#c6ddba" d="M0 48Q40 26 110 64T240 81C317 78 342 27 426 59L520 51v68H0Z"/>
  <path fill="#93bca0" d="M0 29c110 0 127 72 240 65C374 86 431 20 520 36v86H0Z"/>
  <path fill="#57947b" d="M0 73Q83 52 157 91T325 95Q437 41 520 62v68H0Z"/>
  <g fill="#36765f">
    <use href="#tour-tree" transform="translate(135 100) scale(.5)"/><use href="#tour-tree" transform="translate(144 100) scale(.65)"/>
    <use href="#tour-tree" transform="translate(153 101) scale(.45)"/><use href="#tour-tree" transform="translate(406 86) scale(.76)"/>
    <use href="#tour-tree" transform="translate(418 86) scale(.51)"/>
  </g>
  <g fill="#205947">
    <path d="M0 71C115 85 146 117 287 108S443 81 520 73v62H0Z"/>
    <use href="#tour-tree" x="68" y="92"/><use href="#tour-tree" transform="translate(83 92) scale(.7)"/>
    <use href="#tour-tree" x="466" y="88"/><use href="#tour-tree" transform="translate(480 89) scale(.8)"/>
  </g>
  <path fill="none" stroke="#326753" stroke-linecap="round" stroke-width="1.7" d="M122 28q6 0 9 5 3-6 10-7m8 16q4 0 7 4 2-5 7-6m204-19q5 0 8 4 2-5 7-6"/>
  <path fill="#fcf0ce" d="M0 112h520v52H0z"/>
  <path fill="#31705c" d="M0 112h32l-76 18H0zm89 0h57l-38 18H32zm114 0h57v18h-76zm114 0h57l38 18h-76zm114 0h57l76 18h-76zM32 130h76l-64 32H-64zm152 0h76v32H152zm152 0h76l64 32H368zm152 0h76v32h-12z"/>
  <path fill="#194b3d" d="M0 161h520v3H0z"/>
  <g fill="#0c382c" opacity=".3">
    <ellipse cx="365" cy="125" rx="35" ry="4"/><ellipse cx="243" cy="148" rx="64" ry="8"/>
  </g>
  <g fill="url(#tour-jade)" stroke="#123f34" stroke-width="2" stroke-linejoin="round">
    <path d="M330 118c0-9 10-6 13-27H336l-2-6h10a14 14 0 1 1 14 0h9l-2 6h-6c2 21 13 18 13 27Z"/>
    <path d="M329 117h44q6 0 6 8h-56q0-8 6-8Z"/>
  </g>
  <path d="M341 71q1-8 9-9m-13 25h23m-23 27h23" stroke="#b5d8a0" stroke-linecap="round" fill="none" stroke-width="2"/>
  <g stroke="#184c41" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
    <path fill="#e6c793" d="M213 33 228 12l1 24"/>
    <path fill="#fffcdf" d="M193 128c0-28 31-31 34-57l-24 6-11 13-14-3-5-11 27-40 7-6-2-18 17 12c41 1 58 45 52 103Z"/>
    <path fill="#e5c28c" stroke="none" d="M205 126c0-24 32-27 30-58l-8 3c15-6 19-17 19-17 19 24 20 41 16 72Z"/>
    <path fill="none" d="M201 36q13-8 20-6m-15 19 6-2m-29 30 3-3m8-27 16 28m17-4q9-2 14-12"/>
    <path fill="#28604f" d="M222 24c30 7 46 46 33 103h20l-4-16 13 5-7-28 10 5C278 43 253 23 222 24Z"/>
    <path fill="none" stroke="#9fbf93" stroke-width="1.5" d="M247 37c12 6 22 21 26 34m-7 3q5 13 4 23"/>
    <path fill="#fcf8df" d="M193 121h78a5 5 0 1 1 0 10h-78a5 5 0 0 1 0-10Zm0 10h78q13 4 13 15H180q0-11 13-15Z"/>
    <path fill="none" stroke="#d7ae77" d="M239 126h31m-61 15h68"/>
  </g>
</svg>`

function welcome(maySwitch,counts,saved) {
  const language=maySwitch?`<button type="button" class="tour-quiet" data-tour="language" lang="${tr('en','es')}">${icon('globe')}${tr('English','Español')}</button>`:''
  return `<div class="tour-frame tour-welcome">
    <div class="tour-header">${language}${skip()}</div>
    <div class="tour-body">
      ${landscape}
      <div class="tour-copy">${title(tr('Bienvenido a Chess Academy','Welcome to Chess Academy'))}
        <p>${tr('Aprende paso a paso, juega a tu ritmo y revisa tus partidas con Stockfish, un potente motor de ajedrez.',
          'Learn step by step, play at your own pace and review your games with Stockfish, a powerful chess engine.')}</p>
        ${counts?`<div class="tour-counts">
          <span><b>${count(counts.lessons)}</b> ${tr('lecciones','lessons')}</span>
          <span><b>${count(counts.puzzles)}</b> ${tr('ejercicios','puzzles')}</span>
          <span><b>${count(counts.rivals)}</b> ${tr('rivales','opponents')}</span>
        </div>`:''}
        <small class="tour-privacy">${saved?tr('Gratis · Sin cuenta · Progreso guardado en este navegador',
          'Free · No account needed · Progress saved in this browser'):
          tr('Sin guardado local. Exporta una copia desde Progreso antes de cerrar.',
            'Local saving is unavailable. Export a copy from Progress before closing.')}</small>
      </div>
    </div>
    <div class="tour-footer">
      <button type="button" class="tour-primary" data-tour="start">${tr('Empezar recorrido','Start tour')}</button>
      <span class="tour-time">${icon('time')}${tr('1 min aprox.','About 1 min')}</span>
    </div>
  </div>`
}

function note(symbol,heading,text) {
  return `<div class="tour-note">${icon(symbol)}<div><strong>${heading}</strong><p>${text}</p></div></div>`
}

function steps({lessons,puzzles,rivals}) {
  const demo='<div id="tour-demo"></div>'
  return [
    ['book',tr('Aprender','Learn'),
      tr(`El Temario tiene ${count(lessons)} lecciones. Pide una pista si te atascas.`,
        `Explore ${count(lessons)} lessons. Ask for a hint if you get stuck.`),demo],
    ['target',tr('Ejercicios','Puzzles'),
      tr(`Practica con ${count(puzzles)} posiciones de partidas de Lichess.`,`Practise with ${count(puzzles)} positions from Lichess games.`),
      note('book',tr('Aprender','Learn'),tr('Prueba ideas y usa pistas sin que cambie tu nivel.',
        'Try ideas and use hints without affecting your rating.'))+
      note('chart',tr('Evaluar','Assess'),tr('Con Todos los temas y Mi nivel, cuenta el primer intento de cada ejercicio nuevo. Una pista puede restar puntos.',
        'With All themes and My level, your first try at a new puzzle counts. A hint can cost points.'))],
    ['board',tr('Jugar','Play'),
      tr(`Elige blancas o negras y uno de los ${count(rivals)} rivales. Puedes empezar con el Aprendiz y subir la dificultad a tu ritmo.`,
        `Choose White or Black and one of ${count(rivals)} opponents. Start with Beginner and work your way up at your own pace.`),
      note('review',tr('Revisar partida','Review game'),tr('Al terminar, vuelve a tus decisiones y busca otras jugadas con ayuda del motor.',
        'After the game, revisit your decisions and explore other moves with the engine.'))],
    ['light',tr('Entrenador','Coach'),
      tr('Explora jugadas con Stockfish. En partida, el análisis cuenta como ayuda.',
        'Explore moves with Stockfish. In a game, analysis counts as assistance.'),demo],
    ['flag',tr('Mis retos','My challenges'),
      tr('Prueba «Predice y defiende» del Temario. Revisar partidas puede crear retos en Progreso → Mis retos.',
        'Try Predict and defend in Lessons. Game reviews can add challenges to Progress → My challenges.'),demo],
    ['chart',tr('Progreso','Progress'),
      tr('Retoma tu última actividad, consulta los repasos pendientes y abre la Sesión de hoy para saber qué practicar.',
        'Pick up where you left off, check your reviews and open Today’s session to see what to practise.'),
      note('save',tr('Preparar sin conexión','Prepare for offline use'),tr('Si tu navegador lo admite, guarda la academia para practicar sin internet. Usa Exportar para hacer una copia de tu progreso.',
        'On supported browsers, save the academy to practise without internet access. Use Export to back up your progress.'))],
    ['adjust',tr('Personalización','Customisation'),
      tr('Alterna entre 2D y 3D. En Aspecto y sonido puedes elegir el acabado del tablero, la calidad 3D y el sonido de las jugadas.',
        'Switch between 2D and 3D. Open Board and sound to choose your board finish, 3D quality and move sounds.'),demo]
  ]
}

function step(page,counts) {
  const items=steps(counts)
  const [symbol,heading,copy,extra]=items[page]
  const n=page+1,total=items.length
  const progress=items.map((_,i)=>`<i${i<=page?' class="tour-done"':''}></i>`).join('')
  return `<div class="tour-frame tour-step">
    <div class="tour-header">
      <span class="tour-index"><span aria-hidden="true">${n}/${total}</span><span class="sr">${tr(`Paso ${n} de ${total}`,`Step ${n} of ${total}`)}</span></span>
      <span class="tour-track" aria-hidden="true">${progress}</span>${skip()}
    </div>
    <div class="tour-body">
      <div class="tour-copy">${title(heading,symbol)}<p>${copy}</p></div>
      ${extra}
    </div>
    <div class="tour-footer">${back()}<button type="button" class="tour-primary" data-tour="next">${tr('Siguiente','Next')}</button></div>
  </div>`
}

const levels=[
  ['new','pawn',tr('Empiezo de cero','I’m new to chess')],
  ['rules','rook',tr('Conozco las reglas','I know the rules')],
  ['regular','knight',tr('Juego a menudo','I play regularly')],
  ['advanced','queen',tr('Tengo nivel avanzado','I’m an advanced player')]
]
function levelChoice(level,recommendation,canStart) {
  const choices=levels.map(([value,symbol,label])=>
    `<button type="button" data-tour="level" data-level="${value}" aria-pressed="${level===value}">
      ${icon(symbol)}${label}<span class="tour-check">${icon('tick')}</span>
    </button>`).join('')
  const choice=levels.some(([value])=>level===value)&&recommendation
  const suggest=choice?`<div class="tour-recommend">
    <strong>${tr('Lección recomendada','Recommended lesson')}</strong>
    <h3>${esc(choice.title)}</h3><p>${esc(choice.reason)}</p>
    ${canStart?'':`<p>${tr('Sigue con tu actividad. La lección te espera en el Temario.',
      'Carry on with your activity. Find this topic later in Lessons.')}</p>`}
  </div>`:''
  const go=choice&&canStart
  return `<div class="tour-frame tour-level">
    <div class="tour-header">${back()}</div>
    <div class="tour-body">
      <div class="tour-copy">
        ${title(tr('¿Cuál es tu nivel?','What’s your level?'))}
        <p>${tr('Elige tu nivel para descubrir por dónde empezar.','Choose your level to find a starting point.')}</p>
      </div>
      <div class="tour-choices" role="group" aria-labelledby="tour-title">${choices}</div>
      <div role="status" aria-atomic="true">${suggest}</div>
    </div>
    <div class="tour-footer">
      <button type="button" class="${go?'tour-quiet':'tour-primary'}" data-tour="finish">${tr('Seguir donde estaba','Pick up where I left off')}</button>
      ${go?`<button type="button" class="tour-primary" data-tour="go">${tr('Empezar lección','Start lesson')}</button>`:''}
    </div>
  </div>`
}

export function tourView({page,counts,level,recommendation,maySwitch,canStart,saved}) {
  if(page==='welcome') return welcome(maySwitch,counts,saved)
  if(page==='level') return levelChoice(level,recommendation,canStart)
  return step(page,counts)
}
