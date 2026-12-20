import { Chess } from './vendor/chess.js';
import { themeLabel, tr } from './language.js';
import { traceLine, automaticEnd, endings } from './game.js';
import { structuredAnalysis, explainMove } from './coach.js';
import { guidedQuestion, teachingNote } from './tutor.js';

const uci = {type: 'string', pattern: '^[a-h][1-8][a-h][1-8][qrbn]?$'};
const version = {type: 'string', minLength: 1, description: tr('Versión exacta devuelta por chess_get_position.', 'Exact version returned by chess_get_position.')};
const moves = {type: 'array', minItems: 1, maxItems: 12, items: uci};
const squares = {type: 'array', maxItems: 8, uniqueItems: true, items: {type: 'string', pattern: '^[a-h][1-8]$'}};

// Keep validation local, even when the browser has checked the JSON Schema.
function matches(value, spec) {
  if (spec.type === 'array') {
    return Array.isArray(value) && value.length >= (spec.minItems || 0)
      && value.length <= spec.maxItems
      && (!spec.uniqueItems || new Set(value).size === value.length)
      && [...value].every(item => matches(item, spec.items));
  }
  return typeof value === 'string' && value.length >= (spec.minLength || 0)
    && (!spec.pattern || new RegExp(spec.pattern).test(value));
}

function assertInput(input, properties) {
  const keys = Object.keys(properties);
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== keys.length
    || !keys.every(key => Object.hasOwn(input, key) && matches(input[key], properties[key]))) {
    throw new Error(tr('Parámetros inválidos. Revisa los campos y usa notación UCI en minúsculas.', 'Invalid parameters. Check the fields and use lowercase UCI notation.'));
  }
}

function canAnalyze(state) {
  return !state.browsing && ((state.mode === 'play' && (state.canMove || state.over)) ||
    (['learn','puzzles'].includes(state.mode) && state.complete === true));
}

function canStudy(state) {
  return state.mode === 'play' ||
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

// The tour can display its own diagram while the academy retains the actual
// game. Never read or modify that game through a tool while the tour is open.
// Also reject a pending response if a tour opened and closed during the wait.
function tourGuard(signal) {
  const doc = globalThis.document;
  let revision = 0, observer;
  const changed = records => {
    if (records.some(r => r.target.id === 'tour')) revision++;
  };
  if (doc?.documentElement && typeof globalThis.MutationObserver === 'function') {
    observer = new MutationObserver(changed);
    observer.observe(doc.documentElement, {subtree: true, attributeFilter: ['open']});
    signal.addEventListener('abort', () => observer.disconnect(), {once: true});
  }
  return started => {
    signal.throwIfAborted();
    if (observer) changed(observer.takeRecords());
    const dialog = doc?.getElementById?.('tour');
    const open = dialog ? dialog.open : doc?.querySelector?.('dialog#tour[open]');
    if (open || (started !== undefined && started !== revision)) {
      throw new Error(tr('El recorrido interrumpe la ayuda externa. Cuando termine, vuelve a leer la posición.',
        'The tour interrupts external assistance. Read the position again once the tour ends.'));
    }
    return revision;
  };
}

function tutorTools(bridge, signal, onActivity) {
  const checkTour = tourGuard(signal);
  function current(version) {
    const state = bridge.read();
    if (version !== state.version) throw new Error(tr('Posición desactualizada. Usa chess_get_position.', 'Position out of date. Use chess_get_position.'));
    if (!state.fen || state.mode === 'progress') throw new Error(tr('Abre una posición en el tablero.', 'Open a position on the board.'));
    return state;
  }
  async function updated(action, started) {
    const result = await action;
    checkTour(started);
    return position(current(result.version));
  }
  async function analyze({version, moves = []}, state, started) {
    if (state.browsing) throw new Error(tr('Vuelve a la posición actual para usar el motor.', 'Return to the current position to use the engine.'));
    if (!canAnalyze(state)) throw new Error(state.mode === 'play'
      ? tr('Espera a tu turno antes de analizar.', 'Wait for your turn before analysing.') : tr('Completa la actividad antes de usar el motor.', 'Complete the activity before using the engine.'));
    const {fen, mode} = state;
    const line = variation(state, moves);
    const result = await bridge.analyze(version, moves.slice());
    checkTour(started);
    const latest = current(result.version);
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
  function tool(name, description, properties, readOnlyHint, run) {
    return {
      name, description,
      inputSchema: {type: 'object', properties, required: Object.keys(properties), additionalProperties: false},
      annotations: {readOnlyHint, untrustedContentHint: true},
      async execute(input) {
        const started = checkTour();
        assertInput(input, properties);
        onActivity?.();
        try {
          return await run(input, properties.version ? current(input.version) : null, started);
        } finally {
          checkTour(started);
        }
      }
    };
  }
  return [
    tool('chess_get_position',
      tr('Lee las piezas, color del estudiante (color), turno (turn), objetivo, historial SAN internacional, marcas, jugadas legales UCI y versión. w son blancas y b negras.',
        'Read pieces, learner colour (color), side to move (turn), goal, history in international SAN, highlights, legal UCI moves and version. w means White and b means Black.'),
      {}, true, () => position(bridge.read())),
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
      tr('Resalta hasta ocho casillas del tablero para explicar una idea. Una lista vacía quita las marcas.', 'Highlight up to eight squares to explain an idea. An empty list clears the highlights.'),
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
