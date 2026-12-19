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
import {reviewGame,compareMoves} from './dist/coach.js';
import {academy} from './dist/academy.js';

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
  const restricted = await engine.search(start, {
    moves:['f2f3', 'e7e5'], searchmove:'g2g4', ms: 160
  });
  assert.equal(restricted.bestmove, 'g2g4');
  assert.deepEqual(restricted.score, {type: 'mate', value: -1});
  assert.deepEqual(restricted.pv.slice(0, 2), ['g2g4','d8h4']);
  const game = ['f2f3','e7e5','g2g4','d8h4'];
  const challenges = await reviewGame(engine, {moves:game,color:'w',gameId:1});
  const mistake = challenges.find(c => c.played === 'g2g4');
  assert.ok(mistake);
  assert.equal(mistake.ply,3);
  assert.notEqual(mistake.answer, mistake.played);
  assert.equal(mistake.line[0], mistake.answer);
  assert.match(mistake.explanation,/Dh4#/);
  const board = new Chess(mistake.fen);
  for (const move of mistake.line) board.move(move);
  const comparison = await compareMoves(engine, {...mistake,gameId:1});
  assert.match(comparison.explanation,/mate en 1 para las negras/);
  await assert.rejects(engine.search(start, {searchmove:'e2e4\nquit'}));
  await assert.rejects(engine.search(start, {searchmove:'e2e5'}));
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
  const stale = engine.search(start, {gameId:1, signal: first.signal});
  const next = engine.search(start, {gameId:1, level: 3, moves: ['e2e4']});
  const never = engine.search(start, {signal: queued.signal});
  await tick();
  first.abort();
  queued.abort();
  await Promise.all([assert.rejects(stale, abortError), assert.rejects(never, abortError)]);
  assert.equal(commands.at(-1), 'stop');
  const staleHandler = worker.onmessage;
  worker.emit('bestmove e2e4');
  await tick();
  staleHandler({data:'bestmove e2e4'});
  assert.equal(commands.filter(cmd => cmd==='ucinewgame').length,1);
  assert.equal(commands.filter(cmd => cmd.startsWith('go ')).length, 2);
  assert.ok(commands.includes('setoption name Skill Level value 3'));
  worker.emit('info depth 11 score cp -32 nodes 124 pv e7e5 g1f3\nbestmove c7c5');
  const result = await next;
  assert.equal(result.bestmove, 'c7c5');
  assert.equal(result.score, null);
  const a = engine.search(start,{gameId:2});
  const b = engine.search(start);
  await tick();
  assert.equal(commands.filter(cmd => cmd==='ucinewgame').length,2);
  engine.dispose();
  await Promise.all([assert.rejects(a, abortError), assert.rejects(b, abortError)]);
});

test('Cancelar un inicio bloqueado en uci o isready libera la cola sin esperar el tiempo máximo del motor', {timeout:8000}, async t => {
  const saved = globalThis.Worker;
  t.after(() => { if(saved) globalThis.Worker=saved; else delete globalThis.Worker; });
  for(const stuck of ['uci','isready']) {
    let workers=0;
    globalThis.Worker = class {
      constructor() { this.id=++workers; }
      postMessage(data) {
        if(this.id===1 && data===stuck) return;
        if(data==='uci') this.onmessage({data:'uciok'});
        if(data==='isready') this.onmessage({data:'readyok'});
        if(data.startsWith('go ')) this.onmessage({data:'bestmove e2e4'});
      }
      terminate() {}
    };
    const engine = new Engine();
    t.after(()=>engine.dispose());
    const cancel=new AbortController();
    const waiting=engine.search(start,{signal:cancel.signal});
    const next=engine.search(start);
    await tick();
    cancel.abort();
    await assert.rejects(waiting,abortError);
    assert.equal((await next).bestmove,'e2e4');
    assert.equal(workers,2);
  }
});

test('WebMCP mock: strict schemas, stale version checks, legality, no graded answers or private records', async t => {
  const tools = new Map();
  const statuses = [];
  let state = {
    version: 'v1', mode: 'puzzles', color:'w', canMove: true, fen: start, marks: [], solution: ['d2d4']
  };
  let analyses = 0;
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
    analyze: async (version,moves) => {
      ++analyses;
      const pv = moves.length ? ['g8f6','g1f3'] : ['g1f3'];
      return {version, analysis:'Análisis de prueba',
        result:{bestmove:pv[0],pv,depth:10,score:{type:'cp',value:-40},solution:'privado'}};
    }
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
  assert.equal(tools.size, 8);
  const call = (name, args = {}) => tools.get('chess_' + name).execute(args);
  const position = await call('get_position');
  const {version} = position;
  assert.equal(position.legalMoves.length, 20);
  assert.equal(position.color, 'w');
  assert.equal(position.pieces.length, 32);
  assert.equal(position.canAnalyze,false);
  assert.ok(!('legalSan' in position));
  assert.ok(!('solution' in position));
  assert.ok(!('records' in await call('get_progress')));
  const line = await call('try_line', {version, moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4']});
  assert.ok(line.checkmate);
  assert.equal(line.san.at(-1), 'Qh4#');
  assert.equal((await call('get_position')).fen, start);
  await assert.rejects(call('make_move', {version, move: 'd2d4'}));
  await assert.rejects(call('analyze_position', {version}));
  await assert.rejects(call('evaluate_line', {version,moves:['e2e4']}));
  state.mode = 'learn';
  await assert.rejects(call('evaluate_line', {version,moves:['e2e4']}));
  await assert.rejects(call('analyze_position', {version}));
  assert.equal(analyses,0);
  state.complete = true;
  assert.equal((await call('analyze_position',{version})).result.bestSan,'Nf3');
  state.mode = 'puzzles';
  await assert.rejects(call('evaluate_line',{version,moves:['a1b8']}));
  await assert.rejects(call('evaluate_line',{version,moves:[]}));
  assert.equal(analyses,1);
  const hypothetical = await call('evaluate_line',{version,moves:['e2e4']});
  assert.equal(hypothetical.hypothetical,true);
  assert.equal(hypothetical.turn,'b');
  assert.deepEqual(hypothetical.san,['e4']);
  assert.deepEqual(hypothetical.result.pvSan,['Nf6','Nf3']);
  assert.deepEqual(hypothetical.result.score,{type:'cp',value:-40,pov:'b'});
  assert.ok(!('solution' in hypothetical.result));
  assert.equal((await call('get_position')).fen,start);
  state.complete = false;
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
  assert.equal(played.color,'w');
  assert.ok(played.legalSan.includes('Nf6'));
  await assert.rejects(call('make_move', {version, move: 'e7e5'}));
  assert.equal((await call('get_position')).fen, played.fen);
  bridge.analyze = async version => {
    state.version = 'v3';
    return {version,analysis:'Resultado tardío'};
  };
  await assert.rejects(call('analyze_position', {version:'v2'}),/desactualizada/);
  unregister();
  assert.equal(tools.size, 0);
  document.modelContext.registerTool = async () => { throw new Error('registration denied'); };
  registerTutor(bridge);
  await tick();
  assert.equal(statuses.at(-1), 'error');
});

test('Real academy bridge: MCP consent, turn and hypothetical analysis without moving pieces', async t => {
  const tools = new Map();
  globalThis.document = {modelContext:{registerTool(tool){ tools.set(tool.name,tool.execute); }}};
  let agree = false, calls = 0;
  const engine = {async search(fen,opts) {
    calls++;
    const b = new Chess(fen);
    for (const move of opts.moves) b.move(move);
    const bestmove = b.moves({verbose:true})[0].lan;
    return {bestmove,pv:[bestmove],score:{type:'cp',value:36},depth:3};
  }};
  const lessons = [{id:'demo',fen:start,title:'Centro',steps:[{answer:'e2e4',prompt:'Avanza'}]}];
  const puzzles = [{id:'sample',rating:800,fen:start,theme:'Centro',moves:['e2e4','e7e5']}];
  const ui = academy({lessons,puzzles,engine,render(){},io:{confirm:()=>agree}});
  const unregister = registerTutor(ui.bridge);
  t.after(() => { ui.dispatch('mode','learn'); unregister(); delete globalThis.document; });
  const run = (name,args={}) => tools.get('chess_'+name)(args);
  const version = async () => (await run('get_position')).version;
  ui.dispatch('mode','puzzles');
  await assert.rejects(run('request_hint',{version:await version()}));
  assert.equal((await run('get_progress')).attempts,0);
  agree = true;
  await run('request_hint',{version:await version()});
  assert.equal((await run('get_progress')).attempts,1);
  await assert.rejects(run('analyze_position',{version:await version()}));
  assert.equal(calls,0);
  ui.dispatch('square','e7');
  ui.dispatch('square','e5');
  assert.ok((await run('get_position')).complete);
  const res = await run('analyze_position',{version:await version()});
  assert.ok(res.analysis);
  assert.equal(calls,1);
  ui.dispatch('mode','play');
  const line = await run('evaluate_line',{version:await version(),moves:['e2e4','e7e5','g1f3']});
  assert.deepEqual(line.san,['e4','e5','Nf3']);
  assert.equal(line.result.score.pov,'b');
  assert.equal((await run('get_position')).fen,start);
  agree = false;
  await assert.rejects(run('make_move',{version:await version(),move:'g1f3'}));
  assert.equal((await run('get_position')).fen,start);
  agree = true;
  const played = await run('make_move',{version:await version(),move:'g1f3'});
  assert.deepEqual(played.history,['Nf3']);
  assert.equal(played.turn,'b');
  assert.equal(played.color,'w');
});
