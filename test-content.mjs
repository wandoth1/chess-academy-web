// node test-content.mjs [--deep]
// El modo profundo comprueba también todos los mates forzados en dos de cada turno del alumno.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Chess } from './dist/vendor/chess.js';
import { lessons } from './dist/lessons.js';

function legalMove(g, uci) {
  const match = g.moves({ square: uci.slice(0, 2), verbose: true }).find(m => m.lan === uci);
  assert(match, 'Jugada ilegal ' + uci + ' en ' + g.fen());
  return g.move(match);
}
function examine(g, move, test) {
  g.move(move);
  try { return test(g); }
  finally { g.undo(); }
}
function movesWhere(g, test) {
  return g.moves({ verbose: true }).filter(m => examine(g, m, test)).map(m => m.lan).sort();
}
function verifyPosition(g) {
  const inactive = g.turn() === 'w' ? 'b' : 'w';
  const [king] = g.findPiece({ type: 'k', color: inactive });
  assert(!g.isAttacked(king, g.turn()), 'Jaque al bando que no mueve ' + g.fen());
}

// Compara con las partidas, incluidos el turno, los derechos de enroque y la casilla al paso.
const openings = {
  pastor: 'e4 e5 Bc4 Nc6 Qh5 Nf6',
  'defensa-pastor': 'e4 e5 Bc4 Nc6 Qh5',
  italiana: '',
  'enroque-corto': 'e4 e5 Nf3 Nc6 Bc4 Bc5',
  'enroque-largo': 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nc6 Nf3 Bg4 Be2',
  'captura-peon': 'e4 c5 Nf3 d6 d4',
  'al-paso': 'e4 a6 e5 d5',
  'mate-coz': 'e4 c6 Nc3 d5 Nf3 dxe4 Nxe4 Nd7 Qe2 Ngf6',
  'doble-jaque': 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4'
};
const matingLessons = new Set(['pastor', 'pasillo', 'mate-coz', 'doble-jaque', 'mate-dama', 'mate-torre']);
assert.equal(lessons.length, 20);
assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);
let count = 0;
for (const lesson of lessons) {
  const { id, fen, steps } = lesson;
  const g = new Chess(fen);
  verifyPosition(g);
  if (Object.hasOwn(openings, id)) {
    const replay = new Chess();
    for (const move of openings[id].split(' ').filter(Boolean)) replay.move(move, { strict: true });
    assert.equal(replay.fen(), fen, id);
  }
  const student = g.turn();
  assert(lesson.title && lesson.section && lesson.description && lesson.level && lesson.summary && steps.length, id);
  for (const [index, step] of steps.entries()) {
    count++;
    const last = index === steps.length - 1;
    const solutions = [step.answer, ...(step.alternatives || [])].sort();
    assert(step.prompt && step.hint && step.explanation, id);
    assert.equal(g.turn(), student, id);
    assert.equal(g.isGameOver(), false, id);
    if (!last) assert(step.reply && solutions.length === 1, id);
    else assert(!step.reply, id);
    // Comprueba las alternativas además de la jugada principal.
    for (const solution of solutions) {
      legalMove(g, solution);
      g.undo();
    }
    if (last && matingLessons.has(id)) assert.deepEqual(movesWhere(g, b => b.isCheckmate()), solutions, id);
    if (id === 'bloqueo') assert.deepEqual(g.moves({verbose: true}).map(m => m.lan), solutions);
    if (id === 'promocion' || id === 'subpromocion') {
      const winning = g.moves({verbose: true}).filter(m => m.promotion &&
        examine(g, m, b => !b.isStalemate() && !b.isInsufficientMaterial())).map(m => m.lan).sort();
      assert.deepEqual(winning, solutions, id);
    }
    if (id === 'subpromocion') assert(examine(g, 'c8=Q', b => b.isStalemate()));
    if (id === 'doble-jaque' && index === 1) {
      assert.deepEqual(movesWhere(g, b => b.attackers('d8', 'w').length === 2 &&
        !b.moves().includes('Ke7')), solutions, id);
    }
    const played = legalMove(g, step.answer);
    if (id === 'al-paso') assert(played.isEnPassant() && !g.get('d5'));
    if (id === 'clavada') {
      assert(g.isAttacked('d5', 'b'));
      assert(!g.moves({square: 'e7'}).length);
    }
    if (id === 'doble' && index === 0) {
      assert(g.inCheck() && g.attackers('a8', 'w').includes('c7'));
      for (const move of g.moves()) assert(examine(g, move, b => b.moves().includes('Nxa8')));
    }
    if (id === 'descubierta' && index === 0) {
      assert(g.inCheck() && g.attackers('a8', 'w').includes('a1'));
      for (const move of g.moves()) assert(examine(g, move, b => b.moves().some(m => m.startsWith('Rxa8'))));
    }
    if (id === 'doble-jaque' && index === 0) assert.deepEqual(g.moves(), ['Kxd8']);
    if (id === 'doble-jaque' && index === 1) {
      assert.deepEqual(g.moves().sort(), ['Kc7', 'Ke8']);
      assert(examine(g, 'Ke8', b => b.moves().includes('Rd8#')));
    }
    if (id === 'subpromocion') assert.deepEqual(g.moves(), ['Ka6']);
    if (step.reply) legalMove(g, step.reply);
  }
  assert.equal(g.isCheckmate(), matingLessons.has(id), id);
}
console.log(lessons.length, 'lecciones y', count, 'turnos de alumno validados.');

const exercises = JSON.parse(await readFile(new URL('./dist/puzzles.json', import.meta.url), 'utf8'));
assert.equal(exercises.length, 1140);
assert.equal(new Set(exercises.map(p => p.id)).size, exercises.length);
assert.equal(new Set(exercises.map(p => p.theme)).size, 10);
const deep = process.argv.includes('--deep');
let turns = 0, alternatives = 0;

function mateNextTurn(g) {
  // Sin defensa legal ya habría mate inmediato o ahogado.
  const defenses = g.moves({ verbose: true });
  return defenses.length > 0 && defenses.every(m =>
    examine(g, m, b => b.moves().some(san => san.endsWith('#'))));
}

for (const p of exercises) {
  assert(Number.isSafeInteger(p.rating) && p.rating > 0 && p.moves.length >= 2 && p.moves.length % 2 === 0, p.id);
  const g = new Chess(p.fen);
  verifyPosition(g);
  const mateInOne = p.theme === 'Mate en 1';
  const mateInTwo = p.theme === 'Mate en 2';
  if (mateInOne) assert.equal(p.moves.length, 2, p.id);
  if (mateInTwo) assert.equal(p.moves.length, 4, p.id);
  for (const [i, move] of p.moves.entries()) {
    if (i % 2 === 1) {
      turns++;
      const winning = g.moves({ verbose: true }).filter(m => m.san.endsWith('#')).map(m => m.lan);
      const finalMate = (mateInOne || mateInTwo) && i === p.moves.length - 1;
      if (finalMate) {
        assert(winning.includes(move), p.id);
        alternatives += winning.length - 1;
      } else {
        assert.equal(winning.length, 0, p.id);
      }
      if (mateInTwo && i === 1) {
        // En modo normal basta comprobar todas las defensas a la línea publicada.
        if (!deep) assert(examine(g, {from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4]}, mateNextTurn), p.id);
      }
      if (deep && !finalMate) {
        assert.deepEqual(movesWhere(g, mateNextTurn), mateInTwo && i === 1 ? [move] : [], p.id);
      }
    }
    legalMove(g, move);
  }
  assert.equal(g.isCheckmate(), mateInOne || mateInTwo, p.id);
}
assert.equal(turns, 2394);
assert.equal(alternatives, 12);
console.log(exercises.length, 'ejercicios y', turns, 'turnos de alumno validados.');
console.log(alternatives, 'mates alternativos a la línea de Lichess.');
