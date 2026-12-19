import { Chess } from './vendor/chess.js';
import { traceLine, automaticEnd, endings } from './game.js';
import { structuredAnalysis, explainMove } from './coach.js';
import { guidedQuestion, teachingNote } from './tutor.js';

const uci = {type: 'string', pattern: '^[a-h][1-8][a-h][1-8][qrbn]?$'};
const version = {type: 'string', minLength: 1, description: 'Versión exacta devuelta por chess_get_position.'};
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
    throw new Error('Parámetros inválidos. Revisa los campos y usa notación UCI en minúsculas.');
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
    themes: themes.map(({theme, solved, total}) => ({theme, solved, total}))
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
  if (!canStudy(state)) throw new Error('Completa la actividad antes de comprobar variantes.');
  return variation(state, moves);
}

function tutorTools(bridge, signal) {
  function current(version) {
    const state = bridge.read();
    if (version !== state.version) throw new Error('Posición desactualizada. Usa chess_get_position.');
    if (!state.fen || state.mode === 'progress') throw new Error('Abre una posición en el tablero.');
    return state;
  }
  async function updated(action) {
    const result = await action;
    return position(current(result.version));
  }
  async function analyze({version, moves = []}, state) {
    if (state.browsing) throw new Error('Vuelve a la posición actual para usar el motor.');
    if (!canAnalyze(state)) throw new Error(state.mode === 'play'
      ? 'Espera a tu turno antes de analizar.' : 'Completa la actividad antes de usar el motor.');
    const {fen, mode} = state;
    const line = variation(state, moves);
    const result = await bridge.analyze(version, moves.slice());
    const latest = current(result.version);
    if (latest.fen !== fen || latest.mode !== mode || !canAnalyze(latest)) {
      throw new Error('La posición ha cambiado. Repite el análisis.');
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
        signal.throwIfAborted();
        assertInput(input, properties);
        const result = await run(input, properties.version ? current(input.version) : null);
        signal.throwIfAborted();
        return result;
      }
    };
  }
  return [
    tool('chess_get_position',
      'Lee las piezas, color del estudiante (color), turno (turn), objetivo, historial SAN internacional, marcas, jugadas legales UCI y versión. w son blancas y b negras.',
      {}, true, () => position(bridge.read())),
    tool('chess_get_progress',
      'Lee solo estadísticas de aprendizaje y repasos pendientes de este navegador.',
      {}, true, () => progress(bridge.progress())),
    tool('chess_try_line',
      'Comprueba de 1 a 12 jugadas UCI desde el tablero visible. Solo en partidas, su historial y actividades completadas. Devuelve SAN y posición hipotética sin modificar el tablero.',
      {version, moves}, true, ({moves}, state) => studyLine(state, moves)),
    tool('chess_study_move',
      'Estudia una jugada legal sin ejecutarla ni usar motor. Devuelve una pregunta guiada, los efectos de la jugada y una observación del tablero. Solo en partidas, su historial y actividades completadas.',
      {version, move: uci}, true, ({move}, state) => {
        const line = studyLine(state, [move]);
        const explanation = line.terminal === 'fivefold' ? endings.fivefold : explainMove(state.fen, move);
        const {historyKeys} = state;
        const question = guidedQuestion(state.fen,move,{historyKeys}).text;
        const note = teachingNote(state.fen,move,{historyKeys});
        return {version:state.version, hypothetical:true, move, san:line.san[0], question, explanation, note};
      }),
    tool('chess_mark_squares',
      'Resalta hasta ocho casillas del tablero para explicar una idea. Una lista vacía quita las marcas.',
      {version, squares}, false, ({version, squares}) => updated(bridge.mark(squares.slice(), version))),
    tool('chess_request_hint',
      'Pide confirmación al alumno antes de mostrar la siguiente pista de una lección o ejercicio. Puede afectar al resultado o revelar la jugada. Úsala solo si pide una pista.',
      {version}, false, ({version}, state) => {
        if (!['learn','puzzles'].includes(state.mode) || state.browsing || state.complete || !state.canMove) {
          throw new Error('No hay pistas disponibles en esta posición.');
        }
        return updated(bridge.hint(version));
      }),
    tool('chess_make_move',
      'Pide confirmación al alumno y juega la jugada UCI solicitada en su partida. Solo en modo play. La partida contará como asistida.',
      {version, move: uci}, false, async ({version, move}, state) => {
        if (state.mode !== 'play' || state.browsing || state.over || !state.canMove) throw new Error('No se puede jugar en este turno o actividad.');
        variation(state, [move]);
        return updated(bridge.move(move, version));
      }),
    tool('chess_analyze_position',
      'Muestra y marca la recomendación de Stockfish en la posición actual o tras completar una actividad. Devuelve UCI y SAN internacional. La estimación (cp o mate) se mide desde score.pov. En partida activa pide confirmación y cuenta como ayuda.',
      {version}, false, analyze),
    tool('chess_evaluate_line',
      'Muestra la estimación de Stockfish tras 1 a 12 jugadas hipotéticas UCI, sin jugarlas. Solo en partidas o actividades completadas. La puntuación (cp o mate) se lee desde score.pov, el turno al final de la variante. En partida activa pide confirmación y cuenta como ayuda.',
      {version, moves}, false, analyze)
  ];
}

let unregister;

export function registerTutor(bridge) {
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
    const registrations = tutorTools(bridge, signal).map(async tool => {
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
