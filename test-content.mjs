// node test-content.mjs [--deep]
// El modo profundo comprueba también todos los mates forzados en dos de cada turno del alumno.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Chess } from './dist/vendor/chess.js';
import { spanishLessons as lessons,originalLessons } from './dist/lessons.js';
import { englishText, inEnglish } from './dist/lessons-en.js';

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
  'apertura-espanola': 'e4 e5 Nf3 Nc6',
  'apertura-escocesa': 'e4 e5 Nf3 Nc6',
  'defensa-francesa': 'e4 e6 d4',
  'defensa-caro-kann': 'e4 c6 d4',
  'gambito-dama': 'd4 d5',
  'defensa-alekhine': 'e4 Nf6',
  'mate-coz': 'e4 c6 Nc3 d5 Nf3 dxe4 Nxe4 Nd7 Qe2 Ngf6',
  'doble-jaque': 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4'
};
const matingLessons = new Set(['primer-mate', 'pastor', 'pasillo', 'mate-coz', 'doble-jaque', 'mate-dama', 'mate-torre', 'escalera']);
for (const key of [
  '0Jx1O 06TaJ 0AlPt 0Chud 1KvP5 1Pjbe 0Rv7W 0HeCr 16NOm 1MDO1 04fG0 0Vr35 1Hs8W 15r64',
  '1GP9x 0Jyd0 0exDs 1eu62 0XzVS 0KtCO 0Vhy9 1TlL2 0yDv9 0DogY 0UC4S 0XF2X 0P5MT 0aRkO 0U8f9 0u8qV',
  '1eWEZ 0RKIF 0PU2S 0HeDL 0CG8J 0yd8H 0ovL9 0ZHHt 1Pvqj 0yGU6 0kqX7 1DIJ5 0Wk7h 0flnN 1Sb5n 0Abz9 15t9S 0Xyxz'
].join(' ').split(' ')) matingLessons.add('case-'+key);
const beginners = ['primera-jugada', 'primera-captura', 'torre', 'alfil', 'dama', 'caballo',
  'rey', 'primer-jaque', 'evitar-jaque', 'primer-mate'];
const preparation = ['valor-piezas', 'sin-defensa', 'intercambios', 'prevenir-mate', 'promocion', 'subpromocion', 'tablas'];
assert.deepEqual(lessons.filter(l => l.section === 'Desde cero').map(l => l.id), beginners);
assert.deepEqual(lessons.filter(l => l.section === 'Antes de practicar').map(l => l.id), preparation);
assert.deepEqual(lessons.slice(0, beginners.length).map(l => l.id), beginners);
assert.deepEqual(originalLessons.slice(beginners.length).map(l => l.id), [
  ...preparation,
  'pastor', 'defensa-pastor', 'italiana', 'enroque-corto', 'enroque-largo', 'captura-peon',
  'al-paso', 'bloqueo', 'apertura-espanola', 'apertura-escocesa', 'defensa-francesa',
  'defensa-caro-kann', 'gambito-dama', 'defensa-alekhine',
  'pasillo', 'doble', 'clavada', 'enfilada', 'descubierta', 'mate-coz', 'doble-jaque',
  'mate-dama', 'mate-torre', 'oposicion', 'cuadrado', 'rey-peon', 'escalera', 'simplificar',
  'recurso-ahogado', 'corte-torre'
]);
assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);
assert.equal(lessons.length,300);
assert.deepEqual(lessons.map(l=>l.stage),Array.from({length:300},(_,i)=>1+Math.floor(i/50)));
assert.equal(new Set(lessons.map(l=>l.title)).size,300);
assert.equal(new Set(lessons.map(l=>inEnglish(l).title)).size,300);
// Review text, moves, stage membership and English translations together.
// The generator cannot update these independent review checkpoints.
const courseRevisions=[
  '44acc5747ef76f20ba41925382369564dba97f2c5dc3c24f387afbb51873684d',
  '7f16eb5f933e30f7be6115f15283571e15af0aba01eca7ec305c613df7818735',
  '93cd161a13059d2adc046513d9ffe1f74aa0fe9cdc7af7790c28992b613c7a12',
  'c61b63be238c9f828d1243bed89cbb4fbaed509e5835592730db086a55c75099',
  'f7d1c56de2654761db75233de02dfc09d7e29f4886514b12bf723b86650b73d4',
  'b8633002979ef6c4dbca0bca846da13e991ca8a9e777767a4ee588f1801939b1'
];
for(const [i,expected] of courseRevisions.entries()) {
  const rows=lessons.filter(l=>l.stage===i+1).map(l=>[l,inEnglish(l)]);
  assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),expected,'Revisar el nivel '+(i+1));
}

// Registro editorial. Incluye la posición, cada respuesta, las pistas y los textos.
// Un cambio exige volver a contrastar esa lección y renovar solo su huella.
// No demuestra que una frase sea cierta. Para eso están las pruebas de tablero,
// la evaluación del motor y la revisión del significado.
const lessonRevisions = {
  'primera-jugada': 'cea29c2b7c9c2738a76e74e58dd47d766f129317b9eca7b10f4296ad6e6aea7f',
  'primera-captura': '2aa3980c6c207e07aee646c57913a0353ead698882956b1ee01a8d7eafa0a208',
  'torre': 'd333e3e55bcf3390692a21072398722f7ec702ef79d77ff2be29e632007ef11d',
  'alfil': '959428f218998e48d768ec00ac6191c6878c59ac8fdaeb7a4c1d36fd76a10ecc',
  'dama': 'c04da15277c3ccb683f0b0633f8e502c6dd25986b69dee46e1d09f7f60962838',
  'caballo': '165208413e92aa339b0c7335ecec81386b9b37df94ed1b2a5f89aa703ebef468',
  'rey': '4e595a2d6e1a9976117a6131a98d1199a07a86c54b0473fa61b7587f35fe6e7d',
  'primer-jaque': '9c9bbe8250d048629406217614d4910d220117cff22b0e89da8d5b0bb0e50885',
  'evitar-jaque': 'd25708cfdef634ea9090e8af09e17ba62422d8b6338210758d796db7bef3ab06',
  'primer-mate': 'b2ba9dda74da4267cb4ecd143fa947fe0f613c4570cbca46be74a95c1db0105e',
  'valor-piezas': '33461d68a32bc51f785c7576f78f8ae1bff834bc3f26873a7294c34c637c557d',
  'sin-defensa': 'b72b45626f282dc5447a472db34fdf16a04935dcc66f2daedbe38ddc2d5153cf',
  'intercambios': '030fa7a8d4564d93d0f1fc9593538972784fe5920a65dd7a14fb68a95a6b18e4',
  'prevenir-mate': 'c51c5ca36c2ce618563a825f776905c37c22b380d5e545399ec4c65dc537daf7',
  'promocion': 'cc08295dde5d7217de0151a091fc3227f42106b27492de8e551185dcfe9352c7',
  'subpromocion': '56bf25c3188b84d476753ed9c8dbe9fa462132660c227faaa5fc2aad671e5971',
  'tablas': 'ee70e98d28c705117c673245d032e7c9ad4205af43f72c7a1aad63a2cb8aee9d',
  'pastor': 'e16be1488447dab0a46d139e0f7ee9475c3d5217ff52176d368a7d69e35d0b2e',
  'defensa-pastor': '17d27439c3d1787a8a7d469f9656fb2db573f5c319530244438645d1179bd640',
  'italiana': '58efcd6f97699e021c657170891c8ffc7a48129ae5513c1d205e3dad6dd57a4f',
  'enroque-corto': '37a4aca5d4c97d2886ba9e1c2848159d2d99feb27f15c133c7dd4cf9b143de75',
  'enroque-largo': '46319f9b8f1a56e2051f0e9229743c8f01336a23af5b13745534c12af84d00f5',
  'captura-peon': '44e348664081ed8efdcee1961830c58c06db88d571a307d1834b46c9ef635638',
  'al-paso': '937e31ffc0e57462526d7d2c1497489d5a7a8486ee31ea296d47693a79e1579a',
  'bloqueo': '2da2fdd59dc2f708f4710dd744cab1eb7505aaeb2efc620712479838202d542b',
  'apertura-espanola': '4099a011749f763be5f65a334bc469d142546aae678a63d87d5badcc1b77f468',
  'apertura-escocesa': '5af73c29ff96f8286f96b4e763f173a5d3d3f12d053faecf0bc5a8a7d7e36023',
  'defensa-francesa': '505b80d5345b9b34fd51af7808a186e566d50f7877598af490d0c9bbf2d98357',
  'defensa-caro-kann': '00a302c68795830db8c4f7bac3f73e3c5ccfdc4bb89636ef4538f0fc3d645016',
  'gambito-dama': '649ab06ec82bcaef53bd7109a67e837738a427b4b91531df9d25722bded49af5',
  'defensa-alekhine': '5f8ae772a40c53080eaf51868c39ebd29ef4d5d035f66d64c8f80f4f4a81071e',
  'pasillo': '8811cd49b5d2db46dc1e40ef910b14d7d2297143362c96b6d9805601ca54cf6c',
  'doble': 'ed2359e71340eb3b224107b1f079bb10fc04b5db7c0d7ea64845f15a372fe699',
  'clavada': 'cc570cf044e3c3240078e62402fe47f031318aafb23fa239efa378364f162710',
  'enfilada': 'f9aa7e45f4d166d1669687bb00ff720a025b411cc575967b255b4735ba357b2b',
  'descubierta': '08dfe519e89f2a3a8b6031eaaa3754fe83fdcf9e28929da464a2b81b7cbeb428',
  'mate-coz': '37c9813f7c28ad60c312ed8fcbfbd7f54e9ac1300aac87f4777e46c0ceb2f106',
  'doble-jaque': 'e483c273fffef9c7c71a7e6f6207b95fa9c767ff47d7d3bbef19c28029d343ed',
  'mate-dama': 'a33a9e245c14a5fe109b2238ddaaae3b58cfd548023a516d1e0103efbe6dad45',
  'mate-torre': 'b0510031923a98194aa9a492b031beb3ddaa5aee9b972468e99d605e42b2fc85',
  'oposicion': 'a15d3fc06317af17020b2ba8f41d69ada754c534977b2e4c9b5f6cc159221d20',
  'cuadrado': '8ad35f2ae97352076bb65749923bb1791465b2d29acbda5834cd823cd9a6a5ee',
  'rey-peon': '6197042862af33d870420779f134ea55d307b32c0d714c921d0f20139c7c7022',
  'escalera': '75dc234b2119fef3af57abfea0d6e57f61beb016aedc0f2a99b9a7be3afb7e85',
  'simplificar': 'ee5a4bf069fa66723c9b5c960c1741cc1219407984240a78d172a98f31790bdb',
  'recurso-ahogado': '51737d50de9208b45df69a098be487e0786809892e5a8aa5b2ba470cf92b59ec',
  'corte-torre': '944531702d6e8bc171f2d6136247f104eee83b6e53b127e1d2b0301203831c49',
};
const englishRevisions = {
  'primera-jugada': '4064a06c3b15c62820a010df6df2d8ba1c8579c861844856f995487baed1a126',
  'primera-captura': '6c6304456a8b50280a85b0a922b9148c6d927969597a857e5c099b688fdb37f9',
  'torre': '09e9e9cdd2439a43a0a1734e0c4afc69024972daea1cdb19cd725fd01127d97c',
  'alfil': '77a8bcb9fb30f2fa50822bb7d2e6b472088b57abbb25b512e305f4c40d8a16c4',
  'dama': '869128d82acd92de430a26dda91d77ebf07c3325a2b3299556b7df60594a5568',
  'caballo': 'f77ea33f52c92db3899415983f0a991a44b1db3d746abd9726da7212d1e8a72d',
  'rey': 'eade1c9c53a9a15859eb60fd33c1e3e4d166a348e72be595172e6a705e9d2854',
  'primer-jaque': '8d15850eff9c246d5c4be71ccf17de4e2ee2001c2edc23f4d459e41a00fbbc1d',
  'evitar-jaque': '6fde3476bb9cb7f84bb9e4e4daa2a1b6f7ea7ab1cd0ea9f453f22da139884894',
  'primer-mate': '1b702d688dd1deb96ccfb42b621a0b3d400cd982e9fe60e91ae6c5eb7f2e5cb9',
  'valor-piezas': '814cad55a1a354c9971b4131172007c46e530fde6587f50052289e71fc8f4507',
  'sin-defensa': '6d8050c22dc47d48fb1fe4d4d1d39bb8c20f59f7c42cfd6e5a023c491f2259cb',
  'intercambios': 'c65efb1e479e26f311e75fbc23de22bbbbd1543e36d57c7e582009b7422930f2',
  'prevenir-mate': '2ba92bb0ad77b4ff881bb57ba5f73f607849b3fa04fcc594cb7acf721bddf7d7',
  'promocion': '8cd178a6ce93fd0cc983307bf10fef54df661a778b2706b1071c17fa66700aac',
  'subpromocion': 'c3d764e4423f9e262228f4fe5bd130095dd9978d808929324e97a2805a2a085d',
  'tablas': '18d4e7d0add246a7082d65cffb9522abf26fc9b1ec68310ff008f3c23a83611e',
  'pastor': '18ae3ceab2afcb0d593ecb244e6219bf6da243e67d2dbf32407ba8d94970e99e',
  'defensa-pastor': '768e8411b34b33100941b2f8b2eb0521bdc219b49247449b0d7107249db1647c',
  'italiana': '93a28d6da7f306cb24320d865e735c4c5b9018da2f0aea392864b8c11a54b5d9',
  'enroque-corto': 'be72ddf262d264793daf8784f461f654ac7bd0622af5aade49bf163d8a201f01',
  'enroque-largo': 'a31ad349c93db4aa1807e4f589494664080a6c326d3224063adcdad39b60bda2',
  'captura-peon': '9710e1f6fa4ddbcc6cc06427d1f3a6c8d5cf9ad40ab1aa77f0ec67b6316ae365',
  'al-paso': '2e5bc5ec8b922c20065ed9951b06b53c9f28a4ddfcbf0ca6511179e0a0f26dce',
  'bloqueo': '641cc6b0a6df27338cc8a0e13a6909f9207a2c3076726958936545d1a2085ef9',
  'apertura-espanola': '426b6603d7cafbef1246159d428f307481d35d062245b4eeb60ae5d88bd1d2c2',
  'apertura-escocesa': '1cf8a8cb7e812d33ebe94b3eef2a35ebf2c25a6a2bf149ee4ad1343fa8cc9fe3',
  'defensa-francesa': '6a8cada688b74c79c0b42d57c849cab2ed9054157343b0ae6787e92ec0be1d8a',
  'defensa-caro-kann': 'a8e92c36d68fc4ee136c92a65135448a406e3a22229bcbc6d24f6810a1731fea',
  'gambito-dama': '3f13c0db33dfb68cc506892a39623640da8aec87cd6784eface4868a8679a223',
  'defensa-alekhine': '3f96f7904030b102ea73d5d3a68945c93a2b9e357c5b6c532a005c9bd78a7593',
  'pasillo': '29d2a4fb55221ae5f9f93ad541f6ce2000117388cf61782cb98ed5f5b546dd33',
  'doble': '679e83ebcc87a2e2459ffc6ccd5e64c796f2fbb2ca9aae05cce96c46ab5137f7',
  'clavada': 'f1fe489f308e383bff8550be9c04814761f7e49cd45fa5f8d42cdfdac87a69f4',
  'enfilada': '251eeee8c82d746ff0afda50851e3c8924cf1c5b802b65bf89e19b162578b7fb',
  'descubierta': 'f9d825152b2abcd7cd144d6c6710acfabe7aa55241f1d489dd0abc5ae1d8551c',
  'mate-coz': 'd61ed7dd14d4556cb5bf72b36a5d3f0bdbfcbf0f7e502915ca051939e922d6e5',
  'doble-jaque': '19d5db606e9b1db2cd9d9d25ce29d6bca5fe5faaf6fe4fe151ec64a36f00aedb',
  'mate-dama': '1159b03b04b1bdd204de5de7f8c0b96f01264040c8daca7d01ba3a839925cef9',
  'mate-torre': '5bb0ac2e65c97979324fb377a038c6e40cf67d03a44208a16c4f34bd3fa8c1a2',
  'oposicion': '7c1e7ba2175bb8f87490bd2d6c7d85c807ccad0c808d7a36e4aea5f74bbc3f80',
  'cuadrado': '59d51c7cb909b52ab72ab6f96fb129a3867a630d18d4545a3274e0edf92c998a',
  'rey-peon': 'cb4dfb731f74a494da9f763a335426d6b163ac8b1c44b5dffe9cc8745765064f',
  'escalera': 'a23c72ff3b1ba72f1e9dfb7233f3fd336833e6b25afb586db4ada3b1f0901460',
  'simplificar': '45d25b5f0c6abe1d2f13fda1c877ed5a292fc5952a052c70d445a9b053aaec81',
  'recurso-ahogado': '79c16718c8f1fa6ed6c204a9c39440bdab8a599de7a4d28da6bfa2f56e762f20',
  'corte-torre': '5fd0333348e9ab010e4f55ca942ed6fb80c6a3c3f117e28e31c545ac4c52f016',
};
function checkRevision(lesson, revisions) {
  const hash = createHash('sha256').update(JSON.stringify(lesson)).digest('hex');
  assert.equal(hash, revisions[lesson.id], 'Revisión pendiente de la lección ' + lesson.id);
}
assert.deepEqual(Object.keys(englishText).sort(), lessons.map(l=>l.id).sort());
for (const lesson of originalLessons) {
  for (const [item,revisions] of [[lesson,lessonRevisions],[inEnglish(lesson),englishRevisions]]) {
    checkRevision(item,revisions);
    const changed = structuredClone(item);
    changed.steps.at(-1).explanation += ' ?';
    assert.throws(() => checkRevision(changed,revisions), assert.AssertionError, item.id);
  }
}

function checkText(lesson, locale='es') {
  const {id, title, section, description, level, summary, steps} = lesson;
  for (const text of [title, section, description, level, summary,
    ...steps.flatMap(s => [s.prompt, s.hint, s.explanation])]) {
    assert.equal(typeof text, 'string', id);
    assert(text.trim() && text.trim() === text && text === text.normalize('NFC'), id);
    assert.doesNotMatch(text, /[\u0000-\u001f\ufffdÃÂ]|â€|ðŸ|\b(?:undefined|null|NaN)\b|\[object Object\]/u, id);
    assert.doesNotMatch(text, /\b[a-z](?:[09]|\d{2})\b|\b[i-z]\d\b/i, id);
  }
  if (locale==='en') return;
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
      examine(g,'Nxb5',b=>examine(b,'cxb5',c=>{
        assert.equal(balance(c),0);
        assert.equal(pawns(c,'w'),3);
        assert.equal(pawns(c,'b'),3);
        assert.equal(c.board().flat().filter(Boolean).length,8);
        // Con el peón blanco en f2 la cuenta también cuadra, pero b5 queda
        // pasado. Comprobamos la estructura tras la recaptura y un bloqueo
        // legal de ejemplo, sin inferir de ello la valoración del final.
        assert.deepEqual(c.get('b5'),{color:'b',type:'p'});
        const ahead = c.findPiece({color:'w',type:'p'}).filter(sq =>
          'abc'.includes(sq[0]) && Number(sq[1])<5);
        assert.deepEqual(ahead,['b2'],'El peón negro de b5 debe tener delante al blanco de b2');
        examine(c,'b4',blocked=>{
          assert.deepEqual(blocked.moves({square:'b5'}),[]);
        });
      }));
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
  checkText(inEnglish(lesson),'en');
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
    if (last && ['promocion','subpromocion','rey-peon','simplificar'].includes(id)) {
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
assert.equal(count, 755);
console.log(lessons.length, 'lecciones y', count, 'turnos de alumno validados en español e inglés.');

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
