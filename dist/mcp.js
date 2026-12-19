import { Chess } from './vendor/chess.js';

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

function position(state) {
  // Return only information already visible to the student, never the answer key.
  const {version, mode, goal, hint, history, marks, status, canMove, fen} = state;
  if (!fen || mode === 'progress') return {version, mode, status, fen: null};
  const board = new Chess(fen);
  return {
    version, mode, goal, hint, history, marks, status, fen,
    turn: board.turn(), check: board.inCheck(), checkmate: board.isCheckmate(),
    stalemate: board.isStalemate(), legalMoves: board.moves({verbose: true}).map(m => m.lan),
    canPlayViaTool: mode === 'play' && canMove
  };
}

function progress(state) {
  const {lessons, solved, attempts, correct, rating, due, played, wins, themes} = state;
  return {
    lessons, solved, attempts, correct, rating, due, played, wins,
    themes: themes.map(({theme, solved, total}) => ({theme, solved, total}))
  };
}

function variation(state, moves) {
  const board = new Chess(state.fen);
  const san = [];
  for (const move of moves) {
    try {
      const played = board.move({from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4]});
      if (played.lan !== move) throw new Error();
      san.push(played.san);
    } catch {
      throw new Error('Jugada ilegal en el paso ' + (san.length + 1) + '.');
    }
  }
  return {
    version: state.version, hypothetical: true, san, fen: board.fen(), turn: board.turn(),
    check: board.inCheck(), checkmate: board.isCheckmate(), stalemate: board.isStalemate()
  };
}

function tutorTools(bridge, signal) {
  function current(version) {
    const state = bridge.read();
    if (version !== state.version) throw new Error('Posición desactualizada. Usa chess_get_position.');
    if (!state.fen || state.mode === 'progress') throw new Error('Abre una posición en el tablero.');
    return state;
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
      'Lee el tablero y el objetivo actuales, el historial SAN, las marcas, las jugadas legales UCI y la versión. Sin soluciones.',
      {}, true, () => position(bridge.read())),
    tool('chess_get_progress',
      'Lee solo estadísticas de aprendizaje y repasos pendientes de este navegador.',
      {}, true, () => progress(bridge.progress())),
    tool('chess_try_line',
      'Comprueba de 1 a 12 jugadas UCI consecutivas desde el tablero actual. Devuelve SAN y posición hipotética, sin modificar la partida ni calificar la respuesta.',
      {version, moves}, true, ({moves}, state) => variation(state, moves)),
    tool('chess_mark_squares',
      'Resalta hasta ocho casillas del tablero para explicar una idea. Una lista vacía quita las marcas.',
      {version, squares}, false, async ({version, squares}) => position(await bridge.mark(squares, version))),
    tool('chess_request_hint',
      'Muestra al alumno la siguiente pista de la interfaz. Puede afectar al resultado del ejercicio. Úsala solo si pide una pista.',
      {version}, false, async ({version}) => position(await bridge.hint(version))),
    tool('chess_make_move',
      'Juega una jugada UCI solicitada por el alumno en su partida contra la máquina. Solo en modo play, nunca en ejercicios o lecciones.',
      {version, move: uci}, false, async ({version, move}, state) => {
        if (state.mode !== 'play' || !state.canMove) throw new Error('No se puede jugar en este turno o actividad.');
        variation(state, [move]);
        return position(await bridge.move(move, version));
      }),
    tool('chess_analyze_position',
      'Calcula y muestra el análisis de Stockfish de la posición actual. Solo en modo play. Es una estimación del motor.',
      {version}, false, async ({version}, state) => {
        if (state.mode !== 'play') throw new Error('El análisis solo está disponible en una partida.');
        const result = await bridge.analyze(version);
        current(result.version);
        return {analysis: result.analysis, version: result.version};
      })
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
    const registry = globalThis.document?.modelContext;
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
