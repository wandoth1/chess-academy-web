// node --test test-tools.mjs
// Purely local contract tests. Real WebMCP registration still needs a supported browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {setImmediate as tick} from 'node:timers/promises';
import {Chess} from './dist/vendor/chess.js';
import {Engine} from './dist/engine.js';
import {registerTutor} from './dist/mcp.js';

const start = new Chess().fen();
const abortError = {name: 'AbortError'};

test('Real Stockfish WASM, simulated Worker transport, no network', async t => {
  const requests = [];
  globalThis.Worker = class {
    constructor(url) {
      assert.equal(url.href, new URL('./dist/vendor/stockfish.js', import.meta.url).href);
      this.context = {
        importScripts() {}, location: new URL('https://example.invalid/vendor/stockfish.js'),
        performance, TextDecoder, TextEncoder, console, WebAssembly, setTimeout, clearTimeout,
        onmessage: null, postMessage: data => queueMicrotask(() => this.onmessage?.({data})),
        fetch: async path => {
          requests.push(path);
          assert.equal(path, 'https://example.invalid/vendor/stockfish.wasm');
          const wasm = readFileSync(new URL('./dist/vendor/stockfish.wasm', import.meta.url));
          return new Response(wasm, {headers: {'Content-Type': 'application/wasm'}});
        }
      };
      this.context.self = this.context;
      vm.runInNewContext(readFileSync(url, 'utf8'), this.context);
    }
    postMessage(data) { queueMicrotask(() => this.context.onmessage({data})); }
    terminate() {}
  };
  const engine = new Engine();
  t.after(() => { engine.dispose(); delete globalThis.Worker; });
  const mate = engine.search(start, {moves:['f2f3', 'e7e5', 'g2g4'], ms: 200});
  const reply = engine.search(start, {level: 0, ms: 100});
  const answer = await mate;
  assert.equal(answer.bestmove, 'd8h4');
  assert.deepEqual(answer.score, {type: 'mate', value: 1});
  assert.equal(answer.pv[0], answer.bestmove);
  const chosen = await reply;
  assert.ok(new Chess().moves({verbose: true}).some(m => m.lan === chosen.bestmove));
  assert.equal(chosen.pv[0], chosen.bestmove);
  assert.equal(requests.length, 1);
  assert.equal((await engine.search(start, {moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4']})).bestmove, null);
  await assert.rejects(engine.search(start, {moves:['e2e4\nquit']}));
  await assert.rejects(engine.search(start, {moves:['e2e5']}));
});

test('Abort drains the old bestmove, queued work is isolated and inactive jobs are cancelled', async t => {
  const commands = [];
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    emit(data) { this.onmessage?.({data}); }
    postMessage(data) {
      commands.push(data);
      if (data === 'uci') this.emit('uciok');
      if (data === 'isready') this.emit('readyok');
    }
    terminate() {}
  };
  const engine = new Engine();
  t.after(() => { engine.dispose(); delete globalThis.Worker; });
  const first = new AbortController();
  const queued = new AbortController();
  const stale = engine.search(start, {signal: first.signal});
  const next = engine.search(start, {level: 3, moves: ['e2e4']});
  const never = engine.search(start, {signal: queued.signal});
  await tick();
  first.abort();
  queued.abort();
  await Promise.all([assert.rejects(stale, abortError), assert.rejects(never, abortError)]);
  assert.equal(commands.at(-1), 'stop');
  worker.emit('bestmove e2e4');
  await tick();
  assert.equal(commands.filter(cmd => cmd.startsWith('go ')).length, 2);
  assert.ok(commands.includes('setoption name Skill Level value 3'));
  worker.emit('info depth 11 score cp -32 nodes 124 pv e7e5 g1f3\nbestmove c7c5');
  const result = await next;
  assert.equal(result.bestmove, 'c7c5');
  assert.equal(result.score, null);
  const a = engine.search(start);
  const b = engine.search(start);
  await tick();
  engine.dispose();
  await Promise.all([assert.rejects(a, abortError), assert.rejects(b, abortError)]);
});

test('WebMCP mock: strict schemas, stale version checks, legality, no graded answers or private records', async t => {
  const tools = new Map();
  const statuses = [];
  let state = {
    version: 'v1', mode: 'puzzles', canMove: true, fen: start, marks: [], solution: ['d2d4']
  };
  const bridge = {
    status: value => statuses.push(value),
    read: () => state,
    progress: () => ({lessons: 1, themes: [], records: {private: true}}),
    mark: (marks, version) => { assert.equal(version, state.version); state.marks = marks; return state; },
    hint: () => { state.hint = 'Observa el centro'; return state; },
    move: (uci, version) => {
      assert.equal(version, state.version);
      const board = new Chess(state.fen);
      board.move(uci);
      state = {...state, version: 'v2', fen: board.fen()};
      return state;
    },
    analyze: async version => ({version, analysis: 'Análisis de prueba'})
  };
  t.after(() => { delete globalThis.document; });
  registerTutor(bridge);
  assert.equal(statuses.at(-1), 'unsupported');
  globalThis.document = {modelContext: {
    registerTool(tool, {signal}) {
      tools.set(tool.name, tool);
      signal.addEventListener('abort', () => tools.delete(tool.name));
    }
  }};
  const unregister = registerTutor(bridge);
  await tick();
  assert.equal(statuses.at(-1), 'available');
  assert.equal(tools.size, 7);
  const call = (name, args = {}) => tools.get('chess_' + name).execute(args);
  const position = await call('get_position');
  const {version} = position;
  assert.equal(position.legalMoves.length, 20);
  assert.ok(!('solution' in position));
  assert.ok(!('records' in await call('get_progress')));
  const line = await call('try_line', {version, moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4']});
  assert.ok(line.checkmate);
  assert.equal(line.san.at(-1), 'Qh4#');
  assert.equal((await call('get_position')).fen, start);
  await assert.rejects(call('make_move', {version, move: 'd2d4'}));
  await assert.rejects(call('analyze_position', {version}));
  await assert.rejects(call('mark_squares', {version, squares: ['z9']}));
  await assert.rejects(call('mark_squares', {version, squares: ['a2', 'a2']}));
  await assert.rejects(call('mark_squares', {version: 'v0', squares: ['a1']}));
  await assert.rejects(call('try_line', {version, moves: ['e2e5']}));
  await assert.rejects(call('try_line', {version, moves: ['e2e4q']}));
  await assert.rejects(call('get_progress', {unexpected: true}));
  assert.deepEqual(state.marks, []);
  await call('mark_squares', {version, squares: ['e4']});
  assert.deepEqual((await call('get_position')).marks, ['e4']);
  assert.ok((await call('request_hint', {version})).hint);
  state.mode = 'play';
  assert.ok((await call('analyze_position', {version})).analysis);
  await assert.rejects(call('make_move', {version, move: 'd2d5'}));
  const played = await call('make_move', {version, move: 'e2e4'});
  assert.equal(played.turn, 'b');
  await assert.rejects(call('make_move', {version, move: 'e7e5'}));
  assert.equal((await call('get_position')).fen, played.fen);
  unregister();
  assert.equal(tools.size, 0);
  document.modelContext.registerTool = async () => { throw new Error('registration denied'); };
  registerTutor(bridge);
  await tick();
  assert.equal(statuses.at(-1), 'error');
});
