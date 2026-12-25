import { Chess } from './vendor/chess.js';
import { tr } from './language.js';

const uci = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const cancelled = () => new DOMException(tr('Búsqueda cancelada.', 'Search cancelled.'), 'AbortError');

function applyMove(board, move) {
  if (typeof move !== 'string' || !uci.test(move)) throw new Error(tr('Jugada UCI inválida.', 'Invalid UCI move.'));
  const result = board.move({from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4]});
  if (result.lan !== move) throw new Error(tr('Promoción inválida.', 'Invalid promotion.'));
}

// UCI gives the score from the perspective of the side to move at the root.
// Ignore search bounds: they are not the engine's final evaluation.
function readInfo(line) {
  const depth = line.match(/^info depth (\d+) /);
  const score = line.match(/ score (cp|mate) (-?\d+) /);
  const pv = line.split(' pv ')[1];
  if (!depth || !score || !pv || /\b(lowerbound|upperbound)\b/.test(line)) return;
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
  #game = null;
  #reject = null;
  #tail = Promise.resolve();
  #lifetime = new AbortController();

  // Only one UCI exchange can own the worker. After 'stop', drain 'bestmove'
  // before the next request, even though the caller has already been released.
  async search(fen, {level = 20, ms = 500, nodes, moves = [], signal, gameId, searchmove} = {}) {
    if (typeof fen !== 'string' || !Array.isArray(moves)
      || (nodes !== undefined && (!Number.isSafeInteger(nodes) || nodes <= 0))
      || !Number.isFinite(level) || !Number.isFinite(ms)) {
      throw new TypeError(tr('Parámetros de búsqueda inválidos.', 'Invalid search parameters.'));
    }
    const history = [...moves];
    const lifetime = this.#lifetime.signal;
    const aborted = () => lifetime.aborted || signal?.aborted;
    if (aborted()) throw cancelled();
    return new Promise((resolve, reject) => {
      let ownsWorker = false, searching = false, drainTimer;
      const cancel = () => {
        reject(cancelled());
        if (ownsWorker && this.#reject && !drainTimer) {
          // Also guard the uci and isready handshakes. A queued cancellation
          // must never interrupt the exchange belonging to another search.
          const exchange = this.#reject;
          drainTimer = setTimeout(() => {
            if (exchange && this.#reject === exchange) this.#drop(cancelled());
          }, 1500);
          if (searching) this.#worker?.postMessage('stop');
        }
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
          const legal = board.moves({verbose: true});
          if (searchmove !== undefined && !legal.some(m => m.lan === searchmove)) {
            throw new Error(tr('Jugada de comparación inválida.', 'Invalid move for comparison.'));
          }
          if (!legal.length) {
            resolve({bestmove: null, depth: 0, pv: [], score: null});
            return;
          }
          ownsWorker = true;
          if (!this.#worker) await this.#start();
          if (aborted()) return;
          const skill = Math.max(0, Math.min(20, Math.round(level)));
          // Consecutive searches in one game share the transposition table.
          const game = gameId ?? start;
          await this.#exchange([
            ...(this.#game === game ? [] : ['ucinewgame']),
            'setoption name Skill Level value ' + skill,
            'isready'
          ], line => line === 'readyok', 15000);
          this.#game = game;
          if (aborted()) return;
          const position = 'position fen ' + start + (history.length ? ' moves ' + history.join(' ') : '');
          const time = Math.max(1, Math.min(60000, Math.round(ms)));
          let info, searched = 0;
          searching = true;
          const limit = nodes ? ' nodes ' + nodes : '';
          const go = 'go' + limit + ' movetime ' + time + (searchmove ? ' searchmoves ' + searchmove : '');
          const bestmove = await this.#exchange([position, go], line => {
            if (line.startsWith('info depth ')) {
              // A final search bound still records work completed. Never use
              // its score in place of the most recent exact principal line.
              const count = line.match(/\bnodes (\d+)\b/);
              if (count) searched = Math.max(searched, Number(count[1]));
              info = readInfo(line) || info;
            }
            return line.match(/^bestmove (\S+)/)?.[1];
          }, time + 15000);
          if (aborted()) return;
          if (searchmove && bestmove !== searchmove) throw new Error(tr('Comparación del motor inválida.', 'Invalid engine comparison.'));
          resolve({...checkedResult(board, bestmove, info), nodes: searched});
        } catch (error) {
          reject(error);
        } finally {
          ownsWorker = searching = false;
          clearTimeout(drainTimer);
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
      if (worker === this.#worker) this.#drop(new Error(tr('Stockfish no se pudo iniciar.', 'Stockfish could not start.')));
    };
    // The worker loads and compiles the WASM. Only its handshake tells us it
    // is ready, regardless of whether the bytes came from storage or the network.
    const startup = this.#exchange(['uci'], line => line === 'uciok', 60000);
    const notify = busy => {
      if (typeof globalThis.document?.dispatchEvent === 'function' && typeof CustomEvent === 'function')
        document.dispatchEvent(new CustomEvent('stockfish-preparing', {detail: busy}));
    };
    notify(true);
    try { await startup; }
    finally { notify(false); }
  }

  #exchange(commands, accept, timeout) {
    return new Promise((resolve, reject) => {
      const worker = this.#worker;
      if (!worker) return reject(new Error(tr('Stockfish no está disponible.', 'Stockfish is unavailable.')));
      const active = () => this.#worker === worker && this.#reject === fail;
      const timer = setTimeout(() => {
        if (active()) this.#drop(new Error(tr('Stockfish no responde.', 'Stockfish is not responding.')));
      }, timeout);
      const finish = () => {
        clearTimeout(timer);
        this.#reject = null;
        worker.onmessage = null;
      };
      const fail = error => {
        finish();
        reject(error);
      };
      this.#reject = fail;
      worker.onmessage = event => {
        if (!active()) return;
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
    this.#game = null;
  }

  dispose() {
    this.#lifetime.abort();
    this.#lifetime = new AbortController();
    this.#drop(cancelled());
  }
}
