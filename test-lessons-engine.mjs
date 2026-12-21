// Ejecuta el mismo motor local que usa la academia. La puntuación en la raíz
// siempre está vista desde el turno del alumno, también cuando lleva negras.
import assert from 'node:assert/strict';
import { Chess } from './dist/vendor/chess.js';
import { spanishLessons as lessons } from './dist/lessons.js';
import { inEnglish } from './dist/lessons-en.js';
import { wasmEngine } from './tests/wasm-worker.mjs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

if (isMainThread) {
  // Independent engines run only in the verification script, never on a student's device.
  const count = Math.min(6, Math.max(1, availableParallelism() - 1));
  const totals = await Promise.all(Array.from({length:count}, (_, index) =>
    new Promise((resolve,reject) => {
      const worker = new Worker(new URL(import.meta.url), {workerData:{index,count}});
      let result;
      worker.once('message', data => { result = data; });
      worker.once('error', reject);
      worker.once('exit', code => code || !result ? reject(Error('Stockfish worker '+index+' stopped')) : resolve(result));
    })
  ));
  const sum = name => totals.reduce((n,r) => n + r[name], 0);
  assert.equal(sum('turns'), lessons.reduce((n,l) => n+l.steps.length,0));
  assert.equal(sum('answers'), lessons.flatMap(l=>l.steps.flatMap(s=>[s.answer,...s.alternatives??[]])).length);
  console.log(lessons.length, 'lecciones,',sum('turns'),'turnos y',sum('answers'),'respuestas de ambos idiomas contrastadas con Stockfish.');
} else await checkGroup();

async function checkGroup() {
let cleanup;
const { engine } = wasmEngine({ after(fn) { cleanup = fn; } });
let searches = 0, turns = 0, answers = 0;
const problems = [];

async function evaluate(fen, searchmove) {
  const result = await engine.search(fen, {
    gameId: 'lesson-' + ++searches, level: 20, nodes: 2_000_000, ms: 60_000, searchmove
  });
  const { bestmove, score, depth } = result;
  if (searchmove) assert.equal(bestmove, searchmove, fen);
  // Al cambiar la primera jugada en la última iteración puede faltar una
  // puntuación exacta para ella. Vuelve a evaluarla como única candidata.
  if (!score && !searchmove && bestmove) return evaluate(fen, bestmove);
  assert(score && depth > 0, 'Evaluación incompleta en ' + fen + ' ' + bestmove);
  return { bestmove, cp: score.type === 'mate' ? Math.sign(score.value) * 100000 : score.value };
}

function check(id, best, guided) {
  if (['case-0xxmT','case-1VSCb'].includes(id)) return Math.abs(best)<=75 && Math.abs(guided)<=75;
  if (id.startsWith('case-')) return guided>=-30 && (guided>=250 || best-guided<75);
  // Una lección puede pedir una jugada temática entre varias buenas.
  // Exige igualdad en el intercambio que antes dejaba un peón pasado.
  if (id === 'intercambios') return Math.abs(best) <= 25 && Math.abs(guided) <= 25;
  if (['cuadrado', 'tablas', 'recurso-ahogado'].includes(id)) {
    return Math.abs(best) <= 75 && Math.abs(guided) <= 75;
  }
  if (['rey-peon', 'escalera', 'simplificar', 'corte-torre'].includes(id)) return guided >= 250;
  if (guided >= 250 || best <= -250) return true;
  return best - guided < 150 && !(best >= -40 && guided <= -100);
}

try {
  // Las dos versiones comparten una búsqueda por posición y jugada.
  // Una discrepancia en cualquier dato de juego invalida esa comparación.
  for (const [i,lesson] of lessons.entries()) {
    if (i%workerData.count !== workerData.index) continue;
    const { id, fen, steps } = lesson;
    const en = inEnglish(lesson);
    const moves = l => l.steps.map(({ answer, reply, alternatives }) => ({ answer, reply, alternatives }));
    assert.equal(en.fen, fen, id);
    assert.deepEqual(moves(en), moves(lesson), id);
    const board = new Chess(fen);
    for (const step of steps) {
      turns++;
      const root = board.fen();
      const best = await evaluate(root);
      for (const move of [step.answer, ...(step.alternatives ?? [])]) {
        answers++;
        const guided = move === best.bestmove && id !== 'intercambios' ? best : await evaluate(root, move);
        const line = id + ' ' + move + ' (' + guided.cp + ') frente a ' + best.bestmove + ' (' + best.cp + ')';
        if (id === 'intercambios' || move !== best.bestmove) console.log(line);
        if (!check(id, best.cp, guided.cp)) problems.push(line + ' en ' + root);
      }
      board.move(step.answer);
      if (step.reply) board.move(step.reply);
    }
  }
  assert.deepEqual(problems, [], 'Revisar con el motor:\n' + problems.join('\n'));
  parentPort.postMessage({turns,answers});
} finally {
  cleanup();
}
}
