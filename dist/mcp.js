import { Chess } from './vendor/chess.js';
import { themeLabel, tr } from './language.js';
import { traceLine, automaticEnd, endings, standard } from './game.js';
import { structuredAnalysis, explainMove } from './coach.js';
import { guidedQuestion, teachingNote } from './tutor.js';

const uci = {type: 'string', pattern: '^[a-h][1-8][a-h][1-8][qrbn]?$'};
const version = {type: 'string', minLength: 1, description: tr('Versión exacta devuelta por chess_get_position.', 'Exact version returned by chess_get_position.')};
const moves = {type: 'array', minItems: 1, maxItems: 12, items: uci};
const squares = {type: 'array', maxItems: 8, uniqueItems: true, items: {type: 'string', pattern: '^[a-h][1-8]$'}};
const explorerFields = {
  explore: {type:'string', enum:['library','game','openings','position'],
    description:tr('Usa con version para consultar la biblioteca, una partida, las aperturas o material de esta posición.',
      'Use with version to look up the library, a game, openings or material for this position.')},
  version,
  query: {type:'string', maxLength:80, pattern:'^[^\\u0000-\\u001f\\u007f]*$',
    description:tr('En library, jugador, año o título. En game, id exacto. En openings, nombre o ECO. Omite en position.',
      'For library, player, year or title. For game, exact id. For openings, name or ECO. Omit for position.')}
};

// Keep validation local, even when the browser has checked the JSON Schema.
function matches(value, spec) {
  if (spec.type === 'array') {
    return Array.isArray(value) && value.length >= (spec.minItems || 0)
      && value.length <= spec.maxItems
      && (!spec.uniqueItems || new Set(value).size === value.length)
      && [...value].every(item => matches(item, spec.items));
  }
  return typeof value === 'string' && value.length >= (spec.minLength || 0)
    && (!spec.maxLength || value.length <= spec.maxLength)
    && (!spec.enum || spec.enum.includes(value))
    && (!spec.pattern || new RegExp(spec.pattern).test(value));
}

function assertInput(input, properties) {
  const optional = properties === explorerFields;
  const fields = Object.keys(input ?? {});
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || (!optional && fields.length !== Object.keys(properties).length)
    || !fields.every(key => Object.hasOwn(properties, key) && matches(input[key], properties[key]))) {
    if (optional) throw new Error(tr('Parámetros inválidos. Revisa explore, version y query.',
      'Invalid parameters. Check explore, version and query.'));
    throw new Error(tr('Parámetros inválidos. Revisa los campos y usa notación UCI en minúsculas.', 'Invalid parameters. Check the fields and use lowercase UCI notation.'));
  }
  if (optional && fields.length && (!fields.includes('version') || !fields.includes('explore') ||
      input.explore === 'game' && (!fields.includes('query') || !input.query.trim()) ||
      input.explore === 'position' && fields.includes('query'))) {
    throw new Error(tr('Usa {} para leer el tablero. Las consultas requieren explore y version, y game requiere el id en query.',
      'Use {} to read the board. Lookups require explore and version, and game requires the id in query.'));
  }
}

function canAnalyze(state) {
  if (state.mode === 'review') return state.complete;
  return !state.browsing && ((state.mode === 'play' && (state.canMove || state.over)) ||
    (['learn','puzzles'].includes(state.mode) && state.complete === true));
}

function canStudy(state) {
  return state.mode === 'play' || (state.mode === 'review' && state.complete) ||
    (['learn','puzzles'].includes(state.mode) && state.complete === true);
}

function position(state) {
  // Return only information already visible to the student, never the answer key.
  const {version, mode, color, goal, hint, history, marks, status, canMove, fen} = state;
  if (!fen || mode === 'progress') return {version, mode, status, fen: null};
  const board = new Chess(fen);
  const terminal = automaticEnd(board,state.historyKeys) || (state.over ? 'claimedDraw' : null);
  const legal = terminal ? [] : board.moves({verbose: true});
  return {
    version, mode, color, goal, hint, history, marks, status, fen, terminal,
    complete: Boolean(state.complete), over: Boolean(state.over), browsing:Boolean(state.browsing),
    canAnalyze: Boolean(canAnalyze(state)), canStudy: !terminal && canStudy(state),
    pieces: board.board().flat().filter(Boolean).map(({square,type,color})=>({square,type,color})),
    turn: board.turn(), check: board.inCheck(), checkmate: board.isCheckmate(),
    stalemate: board.isStalemate(), legalMoves: legal.map(m => m.lan),
    // SAN would highlight the answer to an active mate-in-one with '#'.
    ...(canAnalyze(state) ? {legalSan:legal.map(m => m.san)} : {}),
    canPlayViaTool: mode === 'play' && !state.browsing && !terminal && canMove
  };
}

function progress(state) {
  const {lessons, solved, attempts, correct, prior, retried, hints, rating, due,
    upcoming, nextDue, played, wins, helpedWins, themes} = state;
  return {
    lessons, solved, attempts, correct, prior, retried, hints, rating, due,
    upcoming, nextDue, played, wins, helpedWins,
    themes: themes.map(({theme, solved, total}) => ({theme: themeLabel(theme), solved, total}))
  };
}

function variation(state, moves) {
  const {b:board,san,end} = traceLine(state,moves);
  return {
    version: state.version, hypothetical: true, san, terminal:end || (state.over?'claimedDraw':null), fen: board.fen(), turn: board.turn(),
    check: board.inCheck(), checkmate: board.isCheckmate(), stalemate: board.isStalemate()
  };
}

// Even without a '#' in the SAN, the terminal flag, resulting FEN or the
// rejection of a second move would reveal mates by trial and error.
function studyLine(state, moves) {
  if (!canStudy(state)) throw new Error(tr('Completa la actividad antes de comprobar variantes.', 'Finish the activity before trying variations.'));
  return variation(state, moves);
}

// A modal board must never redirect a command intended for the game behind
// it. An open/close cycle during an async command also invalidates the reply.
function dialogGuard(signal) {
  const doc = globalThis.document;
  let tour = 0, explorer = 0, home = 0, observer;
  const changed = records => {
    if (records.some(r => r.target.id === 'tour')) tour++;
    if (records.some(r => r.target.id === 'explorer')) explorer++;
    if (records.some(r => r.target.id === 'home')) home++;
  };
  if (doc?.documentElement && typeof globalThis.MutationObserver === 'function') {
    observer = new MutationObserver(changed);
    observer.observe(doc.documentElement, {subtree: true, attributeFilter: ['open']});
    const homeElement = doc.getElementById?.('home');
    if (homeElement) observer.observe(homeElement, {attributeFilter: ['hidden']});
    signal.addEventListener('abort', () => observer.disconnect(), {once: true});
  }
  return started => {
    signal.throwIfAborted();
    if (observer) changed(observer.takeRecords());
    const homeElement = doc?.getElementById?.('home');
    if ((homeElement && !homeElement.hidden) || (started && started.home !== home)) {
      throw new Error(tr('Abre una actividad antes de usar la ayuda externa.',
        'Open an activity before using external assistance.'));
    }
    const open = id => doc?.getElementById?.(id)?.open ?? !!doc?.querySelector?.('dialog#'+id+'[open]');
    if (open('tour') || (started && started.tour !== tour)) {
      throw new Error(tr('El recorrido interrumpe la ayuda externa. Cuando termine, vuelve a leer la posición.',
        'The tour interrupts external assistance. Read the position again once the tour ends.'));
    }
    const visible = open('explorer');
    if (started && (started.explorer !== explorer || started.visible !== visible)) stale();
    return {tour, explorer, home, visible};
  };
}

function stale() {
  throw new Error(tr('Posición desactualizada. Usa chess_get_position.', 'Position out of date. Use chess_get_position.'));
}

function explorerBoard(view) {
  const {version, fen, tab, gameId, ply} = view;
  const status = tr('Explorador de ajedrez', 'Chess explorer');
  const result = {version, mode:'explorer', fen:fen || null, status, tab};
  if (!fen) return result;
  // Only replay the displayed line. Never read the rest of a master game
  // or infer the diagram from a game hidden behind the dialog.
  const {san,keys,b} = traceLine({fen:view.startFen || standard}, view.moves || []);
  if (view.moves?.length && b.fen() !== new Chess(fen).fen()) stale();
  return {...position({...result, history:san, historyKeys:keys, goal:status, marks:[], hint:null, canMove:false}),
    tab, gameId, ply};
}

function allowLookup(state, mode, requested) {
  if (state.version !== requested) stale();
  const initial = state.mode === 'play' && !state.browsing && state.history?.length === 0 && state.fen === standard;
  if (!(state.mode === 'explorer' || state.mode === 'progress' || initial ||
       state.mode === 'play' && state.over || ['learn','puzzles'].includes(state.mode) && state.complete === true)) {
    throw new Error(tr('Termina la actividad o abre el Explorador desde la academia para consultar el catálogo.',
      'Finish the activity or open the explorer in the academy to consult the catalogue.'));
  }
  if (mode === 'position' && !state.fen)
    throw new Error(tr('Abre una posición en el tablero.', 'Open a position on the board.'));
}

function tutorTools(bridge, signal, onActivity) {
  const checkDialogs = dialogGuard(signal);
  const explorer = typeof bridge.explorerData === 'function' && typeof bridge.explorerState === 'function';
  // Even a finished study can reconstruct an unrelated live game. Its six
  // tools become available only when all human games have ended.
  const reviewTools = new Set(['chess_get_position','chess_try_line','chess_study_move',
    'chess_mark_squares','chess_analyze_position','chess_evaluate_line']);
  function disabled() {
    throw new Error(tr('La ayuda está desactivada entre jugadores.', 'Assistance is disabled in games with friends.'));
  }
  function access(name) {
    const human = bridge.inRoom?.();
    const review = bridge.inReview?.() === true;
    if (!human && !review) {
      if (bridge.roomHelpBlocked?.()) {
        if (bridge.roomHelpNotice) throw new Error(bridge.roomHelpNotice);
        disabled();
      }
      return false;
    }
    if (!human || !review || bridge.roomHelpBlocked?.() || !reviewTools.has(name)) disabled();
    return true;
  }
  function overlay(started) {
    if (started.review && (started.lookup || started.dialogs.visible)) disabled();
    const view = bridge.explorerState?.();
    if (view || started.dialogs.visible) {
      if (started.review) disabled();
      if (!view || view.guessing !== false || !['games','openings'].includes(view.tab) ||
          typeof view.version !== 'string' || !view.version) {
        throw new Error(tr('La ayuda se pausa mientras carga el Explorador o adivinas jugadas.',
          'Assistance is paused while the explorer loads or you guess moves.'));
      }
      if (started.name !== 'chess_get_position')
        throw new Error(tr('Con el Explorador abierto solo puedes consultar chess_get_position.',
          'While the explorer is open only chess_get_position is available.'));
    }
    return view;
  }
  function verify(started) {
    checkDialogs(started.dialogs);
    if (started.review !== access(started.name)) disabled();
    const view = overlay(started);
    if (started.overlayVersion !== view?.version) stale();
    return view;
  }
  function current(version, started) {
    const view = verify(started);
    if (view) return {mode:'explorer', version:view.version, fen:view.fen || null, view};
    const state = bridge.read();
    if (started.review !== (state.mode === 'review')) disabled();
    if (started.review && (!state.fen || state.complete !== true || state.canMove !== false)) disabled();
    if (started.name !== 'chess_get_position') {
      if (version !== state.version) stale();
      if (!state.fen || state.mode === 'progress') throw new Error(tr('Abre una posición en el tablero.', 'Open a position on the board.'));
    }
    if (!started.review) return state;
    // Resignation or an agreement ended the game, not necessarily this
    // diagram. Only return chess information, never room or sharing details.
    const {fen, mode, color, history, historyKeys, marks} = state;
    const goal = tr('Estudio de una partida terminada', 'Study of a completed game');
    return {fen, mode, color, history, historyKeys, marks, version: state.version, goal, status:goal,
      hint:null, complete:true, canMove:false, over:!!automaticEnd(new Chess(fen),historyKeys)};
  }
  async function updated(action, started) {
    const result = await action;
    return position(current(result.version, started));
  }
  async function analyze({version, moves = []}, state, started) {
    if (state.browsing) throw new Error(tr('Vuelve a la posición actual para usar el motor.', 'Return to the current position to use the engine.'));
    if (!canAnalyze(state)) throw new Error(state.mode === 'play'
      ? tr('Espera a tu turno antes de analizar.', 'Wait for your turn before analysing.') : tr('Completa la actividad antes de usar el motor.', 'Complete the activity before using the engine.'));
    const {fen, mode} = state;
    const line = variation(state, moves);
    const result = await bridge.analyze(version, moves.slice());
    const latest = current(result.version, started);
    if (latest.fen !== fen || latest.mode !== mode || !canAnalyze(latest)) {
      throw new Error(tr('La posición ha cambiado. Repite el análisis.', 'The position has changed. Run the analysis again.'));
    }
    const report = structuredAnalysis(line.fen, result.result);
    report.terminal = line.terminal;
    return {
      ...line, hypothetical: moves.length > 0, version: result.version,
      analysis: result.analysis, result: report
    };
  }
  async function catalogue(input, state, started) {
    allowLookup(state, input.explore, input.version);
    const {mode,fen} = state;
    let data, module;
    try {
      [module, data] = await Promise.all([import('./explorer-mcp.js'), bridge.explorerData()]);
    } catch {
      throw new Error(tr('No se pudo cargar el catálogo de ajedrez.', 'Could not load the chess catalogue.'));
    }
    const latest = current(input.version, started);
    allowLookup(latest, input.explore, input.version);
    if (mode !== latest.mode || fen !== latest.fen) stale();
    return module.lookupCatalogue(data, latest, input);
  }
  function readPosition(input, state, started) {
    if (started.lookup) return catalogue(input, state, started);
    return state.mode === 'explorer' ? explorerBoard(state.view) : position(state);
  }
  function tool(name, description, properties, readOnlyHint, run) {
    return {
      name, description,
      inputSchema: {type: 'object', properties, required: properties === explorerFields ? [] : Object.keys(properties), additionalProperties: false},
      annotations: {readOnlyHint, untrustedContentHint: true},
      async execute(input) {
        const started = {name, dialogs:checkDialogs(), review:access(name)};
        assertInput(input, properties);
        input = {...input};
        started.lookup = properties === explorerFields && !!input.explore;
        started.overlayVersion = overlay(started)?.version;
        const checking = bridge.checkRoomHelp?.();
        if (checking) {
          await checking;
          verify(started);
        }
        onActivity?.();
        try {
          const state = name === 'chess_get_progress' ? null : current(input.version, started);
          const result = await run(input, state, started);
          verify(started);
          if (started.lookup && !started.overlayVersion)
            allowLookup(bridge.read(), input.explore, input.version);
          if (started.review && bridge.read().version !== result.version)
            throw new Error(tr('La posición ha cambiado. Vuelve a leer el estudio.', 'The position changed. Read the study again.'));
          return result;
        } finally {
          checkDialogs(started.dialogs);
        }
      }
    };
  }
  return [
    tool('chess_get_position',
      tr('Lee las piezas, color del estudiante (color), turno (turn), objetivo, historial SAN internacional, marcas, jugadas legales UCI y versión. w son blancas y b negras. Entre jugadores solo funciona en el estudio de una partida terminada.',
        'Read pieces, learner colour (color), side to move (turn), goal, history in international SAN, highlights, legal UCI moves and version. w means White and b means Black. For games between people, available only in the study of a completed game.') +
      (explorer ? tr(' Primero usa {}. Con explore y esa version consulta partidas históricas (library, game), aperturas (openings) o continuaciones y lecciones para el diagrama visible (position). El Explorador usa su propio tablero y versión. El catálogo está cerrado en salas y al adivinar.',
        ' Start with {}. With explore and that version, look up historical games (library, game), openings (openings) or continuations and lessons for the visible diagram (position). The explorer has its own board and version. No catalogue in rooms or when guessing moves.') : ''),
      explorer ? explorerFields : {}, true, readPosition),
    tool('chess_get_progress',
      tr('Lee solo estadísticas de aprendizaje y repasos pendientes de este navegador.', 'Read only learning statistics and reviews due in this browser.'),
      {}, true, () => progress(bridge.progress())),
    tool('chess_try_line',
      tr('Comprueba de 1 a 12 jugadas UCI desde el tablero visible. Solo en partidas, su historial y actividades completadas. Devuelve SAN y posición hipotética sin modificar el tablero.',
        'Check 1 to 12 UCI moves from the displayed position. Only available in games, game history and completed activities. Returns SAN and a hypothetical position without changing the board.'),
      {version, moves}, true, ({moves}, state) => studyLine(state, moves)),
    tool('chess_study_move',
      tr('Estudia una jugada legal sin ejecutarla ni usar motor. Devuelve una pregunta guiada, los efectos de la jugada y una observación del tablero. Solo en partidas, su historial y actividades completadas.',
        'Study a legal move without playing it or using an engine. Returns a guiding question, the effects of the move and a board observation. Only available in games, game history and completed activities.'),
      {version, move: uci}, true, ({move}, state) => {
        const line = studyLine(state, [move]);
        const explanation = line.terminal === 'fivefold' ? endings.fivefold : explainMove(state.fen, move);
        const {historyKeys} = state;
        const question = guidedQuestion(state.fen,move,{historyKeys}).text;
        const note = teachingNote(state.fen,move,{historyKeys});
        return {version:state.version, hypothetical:true, move, san:line.san[0], question, explanation, note};
      }),
    tool('chess_mark_squares',
      tr('Resalta hasta ocho casillas del tablero para explicar una idea. Una lista vacía quita las marcas. En un estudio compartido estas marcas son locales.',
        'Highlight up to eight squares to explain an idea. An empty list clears the highlights. In a shared study these highlights stay local.'),
      {version, squares}, false, ({version, squares}, state, started) => updated(bridge.mark(squares.slice(), version), started)),
    tool('chess_request_hint',
      tr('Pide confirmación al alumno antes de mostrar la siguiente pista de una lección o ejercicio. Puede afectar al resultado o revelar la jugada. Úsala solo si pide una pista.',
        'Ask the learner to confirm before showing the next lesson or puzzle hint. It may affect the result or reveal the move. Only use when the learner asks for a hint.'),
      {version}, false, ({version}, state, started) => {
        if (!['learn','puzzles'].includes(state.mode) || state.browsing || state.complete || !state.canMove) {
          throw new Error(tr('No hay pistas disponibles en esta posición.', 'No hints are available in this position.'));
        }
        return updated(bridge.hint(version), started);
      }),
    tool('chess_make_move',
      tr('Pide confirmación al alumno y juega la jugada UCI solicitada en su partida. Solo en modo play. La partida contará como asistida.',
        'Ask the learner to confirm and play the requested UCI move in their game. Only available in play mode. The game will count as assisted.'),
      {version, move: uci}, false, async ({version, move}, state, started) => {
        if (state.mode !== 'play' || state.browsing || state.over || !state.canMove) throw new Error(tr('No se puede jugar en este turno o actividad.', 'You cannot play a move on this turn or in this activity.'));
        variation(state, [move]);
        return updated(bridge.move(move, version), started);
      }),
    tool('chess_analyze_position',
      tr('Muestra y marca la recomendación de Stockfish en la posición actual o tras completar una actividad. Devuelve UCI y SAN internacional. La estimación (cp o mate) se mide desde score.pov. En partida activa pide confirmación y cuenta como ayuda.',
        'Show and highlight the Stockfish recommendation for the current game position or a completed activity. Returns UCI and international SAN. The estimate (cp or mate) is from the perspective of score.pov. In an active game this requires confirmation and counts as assistance.'),
      {version}, false, analyze),
    tool('chess_evaluate_line',
      tr('Muestra la estimación de Stockfish tras 1 a 12 jugadas hipotéticas UCI, sin jugarlas. Solo en partidas o actividades completadas. La puntuación (cp o mate) se lee desde score.pov, el turno al final de la variante. En partida activa pide confirmación y cuenta como ayuda.',
        'Show the Stockfish estimate after 1 to 12 hypothetical UCI moves without playing them. Only available in games and completed activities. The score (cp or mate) is from the perspective of score.pov, the side to move at the end of the line. In an active game this requires confirmation and counts as assistance.'),
      {version, moves}, false, analyze)
  ];
}

let unregister;

export function registerTutor(bridge, onActivity = null) {
  unregister?.();
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  unregister = () => lifecycle.abort();
  function failed() {
    if (signal.aborted) return;
    lifecycle.abort();
    bridge.status('error');
  }
  try {
    const current = globalThis.document?.modelContext;
    const registry = typeof current?.registerTool === 'function' ? current : globalThis.navigator?.modelContext;
    if (typeof registry?.registerTool !== 'function') {
      bridge.status('unsupported');
      return unregister;
    }
    const registrations = tutorTools(bridge, signal, onActivity).map(async tool => {
      await registry.registerTool(tool, {signal});
    });
    Promise.all(registrations).then(() => {
      if (!signal.aborted) bridge.status('available');
    }).catch(failed);
    globalThis.addEventListener?.('pagehide', event => {
      if (!event.persisted) lifecycle.abort();
    }, {signal});
  } catch {
    failed();
  }
  return unregister;
}
