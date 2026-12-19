import { Chess } from './vendor/chess.js';

const uci = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const cancelled = () => new DOMException('Búsqueda cancelada.', 'AbortError');

function applyMove(board, move) {
  if (typeof move !== 'string' || !uci.test(move)) throw new Error('Jugada UCI inválida.');
  const result = board.move({from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4]});
  if (result.lan !== move) throw new Error('Promoción inválida.');
}

// UCI gives the score from the perspective of the side to move at the root.
// Ignore search bounds: they are not the engine's final evaluation.
function readInfo(line) {
  const depth = line.match(/^info depth (\d+) /);
  const score = line.match(/ score (cp|mate) (-?\d+) /);
  const pv = line.split(' pv ')[1];
  if (!depth || !score || !pv || / (lowerbound|upperbound) /.test(line)) return;
  return {
    depth: Number(depth[1]),
    score: {type: score[1], value: Number(score[2])},
    pv: pv.trim().split(/\s+/).slice(0, 16)
  };
}

function checkedResult(board, bestmove, info) {
  applyMove(board, bestmove);
  // At lower skill Stockfish can choose a different move from the best line.
  if (info?.pv[0] !== bestmove) {
    return {bestmove, score: null, depth: 0, pv: [bestmove]};
  }
  for (const move of info.pv.slice(1)) applyMove(board, move);
  return {bestmove, ...info};
}

export class Engine {
  #worker = null;
  #reject = null;
  #tail = Promise.resolve();
  #lifetime = new AbortController();

  // Only one UCI exchange can own the worker. After 'stop', drain 'bestmove'
  // before the next request, even though the caller has already been released.
  async search(fen, {level = 20, ms = 500, moves = [], signal} = {}) {
    if (typeof fen !== 'string' || !Array.isArray(moves)
      || !Number.isFinite(level) || !Number.isFinite(ms)) {
      throw new TypeError('Parámetros de búsqueda inválidos.');
    }
    const history = [...moves];
    const lifetime = this.#lifetime.signal;
    const aborted = () => lifetime.aborted || signal?.aborted;
    if (aborted()) throw cancelled();
    return new Promise((resolve, reject) => {
      let searching = false;
      const cancel = () => {
        reject(cancelled());
        if (searching) this.#worker?.postMessage('stop');
      };
      lifetime.addEventListener('abort', cancel, {once: true});
      signal?.addEventListener('abort', cancel, {once: true});
      this.#tail = this.#tail.then(async () => {
        try {
          if (aborted()) return;
          const board = new Chess(fen);
          const start = board.fen({forceEnpassantSquare: true});
          for (let i = 0; i < history.length; ++i) {
            if (i && i % 32 === 0) await new Promise(done => setTimeout(done, 0));
            if (aborted()) return;
            applyMove(board, history[i]);
          }
          if (!board.moves().length) {
            resolve({bestmove: null, depth: 0, pv: [], score: null});
            return;
          }
          if (!this.#worker) await this.#start();
          if (aborted()) return;
          const skill = Math.max(0, Math.min(20, Math.round(level)));
          await this.#exchange([
            'setoption name Skill Level value ' + skill,
            'ucinewgame', 'isready'
          ], line => line === 'readyok', 15000);
          if (aborted()) return;
          const position = 'position fen ' + start + (history.length ? ' moves ' + history.join(' ') : '');
          const time = Math.max(1, Math.min(60000, Math.round(ms)));
          let info;
          searching = true;
          const bestmove = await this.#exchange([position, 'go movetime ' + time], line => {
            if (line.startsWith('info depth ')) info = readInfo(line) || info;
            return line.match(/^bestmove (\S+)/)?.[1];
          }, time + 15000);
          if (!aborted()) resolve(checkedResult(board, bestmove, info));
        } catch (error) {
          reject(error);
        } finally {
          searching = false;
          lifetime.removeEventListener('abort', cancel);
          signal?.removeEventListener('abort', cancel);
        }
      });
    });
  }

  async #start() {
    const worker = new Worker(new URL('./vendor/stockfish.js', import.meta.url));
    this.#worker = worker;
    worker.onerror = worker.onmessageerror = () => {
      if (worker === this.#worker) this.#drop(new Error('Stockfish no se pudo iniciar.'));
    };
    await this.#exchange(['uci'], line => line === 'uciok', 60000);
  }

  #exchange(commands, accept, timeout) {
    return new Promise((resolve, reject) => {
      const worker = this.#worker;
      const timer = setTimeout(() => this.#drop(new Error('Stockfish no responde.')), timeout);
      const finish = () => {
        clearTimeout(timer);
        this.#reject = null;
        worker.onmessage = null;
      };
      this.#reject = error => {
        finish();
        reject(error);
      };
      worker.onmessage = event => {
        for (const row of String(event.data).split('\n')) {
          const result = accept(row.trim());
          if (result) {
            finish();
            resolve(result);
            return;
          }
        }
      };
      try {
        for (const command of commands) worker.postMessage(command);
      } catch (error) {
        this.#drop(error);
      }
    });
  }

  #drop(error) {
    this.#reject?.(error);
    this.#worker?.terminate();
    this.#worker = null;
  }

  dispose() {
    this.#lifetime.abort();
    this.#lifetime = new AbortController();
    this.#drop(cancelled());
  }
}
