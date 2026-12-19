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
  'primera-jugada': '',
  'primera-captura': 'e4 d5',
  caballo: 'e4 d5 exd5 Qxd5',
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
const matingLessons = new Set(['primer-mate', 'pastor', 'pasillo', 'mate-coz', 'doble-jaque', 'mate-dama', 'mate-torre']);
const beginners = ['primera-jugada', 'primera-captura', 'torre', 'alfil', 'dama', 'caballo',
  'rey', 'primer-jaque', 'evitar-jaque', 'primer-mate'];
const preparation = ['valor-piezas', 'sin-defensa', 'intercambios', 'prevenir-mate'];
assert.deepEqual(lessons.filter(l => l.section === 'Desde cero').map(l => l.id), beginners);
assert.deepEqual(lessons.filter(l => l.section === 'Antes de practicar').map(l => l.id), preparation);
assert.deepEqual(lessons.slice(0, beginners.length).map(l => l.id), beginners);
assert.deepEqual(lessons.slice(beginners.length).map(l => l.id), [
  ...preparation,
  'pastor', 'defensa-pastor', 'italiana', 'enroque-corto', 'enroque-largo', 'captura-peon',
  'al-paso', 'bloqueo', 'pasillo', 'doble', 'clavada', 'enfilada', 'descubierta', 'mate-coz',
  'doble-jaque', 'promocion', 'mate-dama', 'mate-torre', 'oposicion', 'subpromocion'
]);
assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);

function checkText(lesson) {
  const {id, title, section, description, level, summary, steps} = lesson;
  for (const text of [title, section, description, level, summary,
    ...steps.flatMap(s => [s.prompt, s.hint, s.explanation])]) {
    assert.equal(typeof text, 'string', id);
    assert(text.trim() && text.trim() === text && text === text.normalize('NFC'), id);
    assert.doesNotMatch(text, /[\u0000-\u001f\ufffdÃÂ]|â€|ðŸ|\b(?:undefined|null|NaN)\b|\[object Object\]/u, id);
    assert.doesNotMatch(text, /\b[a-z](?:[09]|\d{2})\b|\b[i-z]\d\b/i, id);
  }
  if (id === 'doble') {
    const text = JSON.stringify(steps);
    assert.doesNotMatch(text, /a8/);
    // Estos enunciados concretos se demuestran en checkFork. Un cambio de
    // sentido exige revisar tanto la frase como las variantes que la avalan.
    assert.equal(steps[0].explanation, 'En c7 el caballo ataca al rey de e8 y a la dama de a6. El rey elige d7, una de sus cuatro salidas.');
    assert.equal(steps[1].explanation, 'El caballo captura la dama en a6. Tras cualquier respuesta negra puede saltar a b4 sin quedar atacado allí.');
    assert.match(summary, /comprueba si el caballo tendrá una salida segura/);
  }
  if (id === 'torre') assert.equal(summary,'La torre no puede saltar sobre una pieza. Si la primera pieza del camino es rival, la torre puede capturarla si su rey queda a salvo.');
  if (id === 'subpromocion') {
    assert.match(summary,/^La torre conserva la posibilidad de ganar\. Con alfil o caballo quedaría material insuficiente para dar mate\.$/);
  }
}

// Las soluciones de cada objetivo inicial deben coincidir con TODAS las opciones
// legales que lo cumplen, incluso si hay dos maneras de dar o quitar el jaque.
function checkBeginner(g, id, index, solutions) {
  const legal = g.moves({verbose: true});
  const matching = fn => legal.filter(fn).map(m => m.lan).sort();
  const captures = (type, victim) => matching(m => m.piece === type && m.captured === victim);
  let valid;
  switch (id) {
    case 'primera-jugada':
      assert.equal(g.get('e1').type, 'k');
      assert(!g.get('e3') && !g.get('e4'));
      valid = matching(m => m.from === 'e2' && m.isBigPawn());
      break;
    case 'primera-captura':
      valid = captures('p', 'p');
      assert(examine(g, 'exd5', b => b.moves({square:'d8'}).includes('Qxd5')));
      break;
    case 'torre':
      valid = captures('r', index === 0 ? 'n' : 'p');
      if (index===0) {
        assert(!lookupLan(g,'d2d7') && !lookupLan(g,'d2d8'));
        const clear = new Chess(g.fen());
        clear.remove('d6');
        assert(lookupLan(clear,'d2d7') && lookupLan(clear,'d2d8'));
      }
      break;
    case 'alfil': {
      valid = matching(m => m.piece === 'b' && m.isCapture());
      assert.deepEqual(g.get('e3'), {color:'w', type:'p'});
      assert(!g.moves({square:'c1'}).includes('Bxg5'));
      const clear = new Chess(g.fen());
      clear.remove('e3');
      assert(clear.moves({square:'c1'}).includes('Bxg5'));
      break;
    }
    case 'dama':
      valid = captures('q', index === 0 ? 'r' : 'p');
      break;
    case 'caballo':
      assert.deepEqual(g.get('d5'), {color:'b', type:'q'});
      valid = matching(m => m.piece === 'n' && examine(g, m, b => b.attackers('d5','w').includes(m.to)));
      break;
    case 'rey':
      assert.deepEqual(g.attackers('e5','b'), ['d6']);
      assert(!g.isAttacked('d3','b'));
      valid = captures('k', 'p');
      break;
    case 'primer-jaque':
      valid = movesWhere(g, b => b.inCheck() && !b.isCheckmate());
      assert.equal(valid.length, 2);
      break;
    case 'evitar-jaque':
      assert.deepEqual(g.attackers('e1','b'), ['e8']);
      valid = matching(() => true);
      assert.equal(valid.length, 2);
      break;
    case 'primer-mate':
      for (const sq of ['g3', 'g4', 'g5']) assert(g.attackers(sq,'w').includes('f4'));
      valid = movesWhere(g, b => b.isCheckmate());
      break;
    default: assert.fail(id);
  }
  assert.deepEqual(valid, solutions, id);
}

function checkFork(g) {
  assert(g.inCheck() && g.attackers('a6','w').includes('c7'));
  const escapes = g.moves().sort();
  assert.deepEqual(escapes, ['Kd7', 'Kd8', 'Ke7', 'Kf8']);
  let branches = 0;
  for (const escape of escapes) {
    g.move(escape);
    assert.equal(legalMove(g, 'c7a6').san, 'Nxa6');
    for (const reply of g.moves()) {
      g.move(reply);
      assert.match(legalMove(g, 'a6b4').san, /^Nb4\+?$/);
      assert(!g.isAttacked('b4', 'b'), escape + ' Nxa6 ' + reply + ' Nb4');
      branches++;
      g.undo(); g.undo();
    }
    g.undo(); g.undo();
  }
  assert.equal(branches, 45);
}

const lookupLan = (b,uci) => b.moves({square:uci.slice(0,2),verbose:true}).find(m=>m.lan===uci);
const values = {p:1,b:3,n:3,r:5,q:9,k:0};
const balance = b => b.board().flat().reduce((n,p) => p ? n+(p.color==='w'?1:-1)*values[p.type] : n, 0);
const pawns = (b,color) => b.findPiece({color,type:'p'}).length;

function checkPreparation(g, lesson, index, solutions) {
  const {id} = lesson;
  const legal = g.moves({verbose:true});
  const captures = legal.filter(m=>m.captured);
  const codes = moves => moves.map(m=>m.lan).sort();
  if (id==='valor-piezas') {
    assert.match(lesson.description,/1 punto por peón, 3 por caballo o alfil, 5 por torre y 9 por dama/);
    const options = captures.filter(m=>m.from==='d4');
    assert.deepEqual(codes(options), ['d4b5','d4f3','d4f5']);
    const best = Math.max(...options.map(m=>values[m.captured]));
    assert.equal(best,9);
    assert.deepEqual(codes(options.filter(m=>values[m.captured]===best)),solutions);
    assert(examine(g,'Nxb5',b=>!b.moves().some(s=>s.includes('xb5'))));
  } else if (id==='sin-defensa') {
    assert.deepEqual(codes(captures),['d4a4','d4d6']);
    assert.deepEqual(g.attackers('d6','b'),['e7']);
    assert.deepEqual(g.attackers('a4','b'),[]);
    assert(examine(g,'Rxd6',b=>b.moves().includes('exd6')));
    const safe = captures.filter(m=>examine(g,m,b=>!b.moves().some(s=>s.includes('x'+m.to))));
    assert.deepEqual(codes(safe),solutions);
  } else if (id==='intercambios') {
    assert.equal(balance(g),index===0?-2:0);
    if (index===0) {
      assert.deepEqual(codes(captures.filter(m=>m.piece==='b' && values[m.captured]>values.b)),solutions);
      assert.equal(lesson.steps[0].reply,'g8f7');
    } else {
      assert.deepEqual(codes(captures.filter(m=>m.piece==='n' && values[m.captured]===values.n)),solutions);
      assert(examine(g,'Nxb5',b=>examine(b,'cxb5',c=>
        balance(c)===0 && pawns(c,'w')===3 && pawns(c,'b')===3 && c.board().flat().filter(Boolean).length===8)));
    }
  } else if (id==='prevenir-mate') {
    assert(examine(g,'a3',b=>b.moves().includes('Re1#')));
    const escapes = legal.filter(m=>m.from==='h2' && examine(g,m,b=>
      !b.moves().some(s=>s.endsWith('#')) && examine(b,'Re1+',c=>c.moves().join()==='Kh2')));
    assert.deepEqual(codes(escapes),solutions);
    assert.equal(escapes.length,2);
  }
}

let count = 0;
for (const lesson of lessons) {
  const { id, fen, steps } = lesson;
  checkText(lesson);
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
    if (beginners.includes(id)) checkBeginner(g, id, index, solutions);
    if (preparation.includes(id)) checkPreparation(g,lesson,index,solutions);
    if (id === 'doble' && index === 0) {
      assert.equal(step.reply,'e8d7');
      assert.deepEqual(g.moves().filter(s => s.endsWith('+')).sort(), ['Nc7+', 'Nf6+']);
      assert.deepEqual(movesWhere(g, b => b.inCheck() && b.isAttacked('a6','w')), solutions, id);
    }
    if (id === 'doble' && index === 1) assert.deepEqual(solutions,['c7a6']);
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
    if (id === 'pastor') assert.deepEqual(g.attackers('f7', 'w'), ['c4']);
    if (id === 'defensa-pastor') {
      if (index === 0) assert(g.attackers('h5', 'b').includes('g6'));
      assert(!g.moves().some(san => san.startsWith('Qxf7')));
    }
    if (id === 'italiana' && index === 1) assert(g.attackers('e5','w').includes('f3'));
    if (id === 'italiana' && index === 2) {
      assert(!g.get('f1') && !g.get('g1'));
      for (const sq of ['f7','d5']) assert(g.attackers(sq,'w').includes('c4'));
    }
    if (id === 'enroque-corto') {
      assert(played.isKingsideCastle());
      assert.equal(g.get('g1').type, 'k');
      assert.equal(g.get('f1').type, 'r');
    }
    if (id === 'enroque-largo') {
      assert(played.isQueensideCastle());
      assert.equal(g.get('c8').type, 'k');
      assert.equal(g.get('d8').type, 'r');
    }
    if (id === 'captura-peon' && index===0) {
      assert(g.moves({square:'f3'}).includes('Nxd4'));
      assert.equal(step.reply,'f3d4');
    }
    if (id === 'captura-peon' && index===1) {
      assert.equal(pawns(g,'w'),7);
      assert.equal(pawns(g,'b'),7);
      for (const sq of ['d6','e7']) assert.deepEqual(g.get(sq),{type:'p',color:'b'});
      assert(g.attackers('e4','b').includes('f6'));
      assert(examine(g,'Nc3',b=>b.attackers('e4','w').includes('c3')));
    }
    if (id === 'al-paso') assert(played.isEnPassant() && !g.get('d5'));
    if (id === 'clavada') {
      assert(g.isAttacked('d5', 'b'));
      assert(!g.moves({square: 'e7'}).length);
    }
    if (id === 'doble' && index === 0) checkFork(g);
    if (id === 'enfilada' && index === 0) {
      assert(g.inCheck());
      for (const escape of g.moves()) {
        assert(examine(g, escape, b => b.moves({square:'a7'}).includes('Rxh7')));
      }
    }
    if (id === 'oposicion' && index === 1) {
      for (const sq of ['e5','e6','e7']) assert(g.attackers(sq, 'w').includes('f6'));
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
    if (id === 'defensa-pastor' && index === 0) assert(g.attackers('f7','w').includes('f3'));
    if (id === 'italiana' && index === 1) assert(g.attackers('e5','b').includes('c6'));
  }
  assert.equal(g.isCheckmate(), matingLessons.has(id), id);
}
assert.equal(count, 48);
console.log(lessons.length, 'lecciones y', count, 'turnos de alumno validados.');

const exercises = JSON.parse(await readFile(new URL('./dist/puzzles.json', import.meta.url), 'utf8'));
assert.equal(exercises.length, 1140);
assert.equal(new Set(exercises.map(p => p.id)).size, exercises.length);
assert.equal(new Set(exercises.map(p => p.theme)).size, 10);
// La selección original está agrupada por temas. Verificar cada bloque detecta
// una etiqueta cambiada incluso cuando el conjunto de nombres sigue intacto.
const catalogue = [
  ['Mate en 1',120],['Mate en 2',120],['Pieza sin defensa',120],['Ataque doble',120],
  ['Clavada',120],['Enfilada',120],['Ataque a la descubierta',120],['Captura del defensor',99],
  ['Desviación',105],['Pieza atrapada',96]
];
function checkThemes(data) {
  let offset=0;
  for (const [theme,size] of catalogue) {
    for (const p of data.slice(offset,offset+size)) assert.equal(p.theme,theme,p.id);
    offset+=size;
  }
  assert.equal(offset,data.length);
}
checkThemes(exercises);

// Inject known teaching errors into copies and run the very same validators.
// This guards specific reviewed claims. It cannot certify arbitrary prose.
const mutations=[
  ['doble', l=>l.steps[0].explanation=l.steps[0].explanation.replace('cuatro','tres')],
  ['doble', l=>l.steps[1].explanation=l.steps[1].explanation.replace('b4','b5')],
  ['torre', l=>l.summary=l.summary.replace('no puede','puede')],
  ['subpromocion', l=>l.summary=l.summary.replace('insuficiente','suficiente')]
];
for(const [id,change] of mutations) {
  const lesson=structuredClone(lessons.find(l=>l.id===id));
  change(lesson);
  assert.throws(()=>checkText(lesson),assert.AssertionError,id);
}
const altered=exercises.slice();
altered[625]={...altered[625],theme:'Clavada'};
assert.throws(()=>checkThemes(altered),assert.AssertionError);
console.log(mutations.length+1, 'errores deliberados de contenido detectados.');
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
