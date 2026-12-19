// Source: Lichess puzzle database (CC0), https://database.lichess.org/#puzzles.
// Usage: node prepare-puzzles.mjs PATH_TO_puzzles.txt
// This is an offline, one-way import. The deployed Site needs only puzzles.json.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { Chess } from './dist/vendor/chess.js';

const names = new Map([
  ['MateIn1', 'Mate en 1'],
  ['MateIn2', 'Mate en 2'],
  ['HangingPiece', 'Pieza sin defensa'],
  ['Fork', 'Ataque doble'],
  ['Pin', 'Clavada'],
  ['Skewer', 'Enfilada'],
  ['DiscoveredAttack', 'Ataque a la descubierta'],
  ['CapturingDefender', 'Captura del defensor'],
  ['Deflection', 'Desviación'],
  ['TrappedPiece', 'Pieza atrapada']
]);

assert(process.argv[2], 'Indica la ruta de puzzles.txt');
const raw = await readFile(process.argv[2], 'utf8');
const puzzles = [];
const seen = new Set();
const counts = new Map();
let theme;
for (const rawLine of raw.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) continue;
  if (line.startsWith('[')) {
    theme = names.get(line.slice(1, -1));
    assert(theme, 'Tema desconocido ' + line);
    continue;
  }
  const fields = line.split(';');
  assert.equal(fields.length, 4);
  const [id, ratingText, fen, lineUci] = fields;
  assert(theme && /^[A-Za-z0-9]{5}$/.test(id) && !seen.has(id), id);
  seen.add(id);
  const rating = Number(ratingText);
  assert(Number.isSafeInteger(rating) && rating > 0, id);
  const moves = lineUci.split(/\s+/);
  assert(moves.length >= 2 && moves.length % 2 === 0, id);
  const board = new Chess(fen);
  for (const move of moves) {
    // Comparing LAN against the legal move list also rejects a spurious promotion.
    assert(board.moves({ verbose: true, square: move.slice(0, 2) }).some(m => m.lan === move), id + ' ' + move);
    board.move({from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4]});
  }
  if (theme === 'Mate en 1' || theme === 'Mate en 2') {
    assert.equal(moves.length, theme === 'Mate en 1' ? 2 : 4, id);
    assert(board.isCheckmate(), id);
  }
  counts.set(theme, (counts.get(theme) || 0) + 1);
  puzzles.push({id, rating, theme, fen, moves});
}
assert.equal(counts.size, names.size);
assert.equal(puzzles.length, 1140);
await writeFile(new URL('./dist/puzzles.json', import.meta.url), '[\n' + puzzles.map(p => JSON.stringify(p)).join(',\n') + '\n]\n');
console.log(puzzles.length, Object.fromEntries(counts));
