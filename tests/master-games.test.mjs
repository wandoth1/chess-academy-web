import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {Chess, SQUARES} from '../dist/vendor/chess.js'
import {automaticEnd, key} from '../dist/game.js'
import {masterGames} from '../dist/master-games.js'
import {openings} from '../curriculum/openings.mjs'
import {evidenceFor} from './master-game-facts.mjs'

// Result, plies, decision SAN, final SAN, digest of the independently
// transcribed main line (English SAN separated by one space, no result).
// A legal yet historically inaccurate change should fail this check too.
const records = {
  'morphy-opera-1858': ['1-0', 33, 'Qb3 O-O-O Qb8+ Rd8#', 'Rd8#',
    '82d5d7bae06425a7bdd2c4a2217fd29df71fba1225e47ed1c6e790182924b725'],
  'lasker-bauer-1889': ['1-0', 75, 'Bxh7+ Bxg7 Rf3 Qd7', 'Qxd3',
    '511730bca8493b8dae47121dee65ca25a96e54a5fd68ed1d0f5cca327cc45479'],
  'rotlewi-rubinstein-1907': ['0-1', 50, 'Rxc3 Rd2 Rh3', 'Rh3',
    '56281673c38eec66a8051ded611f2c2a3c6c237a7ca295f986acfddc9dd06929'],
  'capablanca-marshall-1918': ['1-0', 71, 'd4 Kc2 Ra6 Bxf7+', 'Bxf7+',
    '2858afa8464ae5b1e1debf499059eea782c61e64b9295c1216f694d1c9d9d1d0'],
  'byrne-fischer-1956': ['0-1', 82, 'Na4 Be6 Ne2+ Rc2#', 'Rc2#',
    '1dd5650933477b4ffc5af58e35a71f406f10a81a15e11fb5b0f2e5b9e5fd08ef'],
  'fischer-spassky-1972': ['1-0', 81, 'e4 Rcf1 e6 Rxf6', 'Qf4',
    '4de0af9a1c7809ee5eab3e41156e656a6faa35750ec6f7a0d816be221531ba72'],
  'karpov-kasparov-1985': ['0-1', 80, 'Nd3 b4 Nf2+ Re1+', 'Re1+',
    '94e52420a1010c4bd3662f8a994c4ac1d4a9189df3d97f1e252526a3467328a0'],
  'kasparov-topalov-1999': ['1-0', 87, 'Rxd4 Re7+ b4+ Bf1', 'Qa7',
    '10b13f60eca13356d65b7309548fc2d8e68dd1f7298fc1740bb0c0d15442a71d'],
  'polgar-kasparov-2002': ['1-0', 84, 'Rd1+ Rexd6+ Rd7 Rcc7', 'Kc8',
    '50ac06b74de2dbf232b7d19c0b1860a99c95fbdb671ef0d70615215a6cfadf5b'],
  'anand-kramnik-2008': ['1-0', 93, 'f6 Bh6 g8=Q+ Bg7+', 'Bg7+',
    '4c2ff41a66d9f1a5a612da68acfa52ee7ad202be8dd7c14b905b715cc1db4f4d'],
  'carlsen-karjakin-2016': ['1-0', 99, 'Nd4 Rc1 Rc8+ Qh6+', 'Qh6+',
    '00a725947766a81daa0fed59983032ccb146c1416cdd7460ce28c310938bb7f2'],
  'carlsen-caruana-2018': ['1/2-1/2', 160, 'Nxe2 Bxb4 Bxh6', 'Bxh6',
    '6b32b0f48e571996f78db6206dbcf714c61515c70f0676c7c38ee2da36c30e57'],
  'ju-lei-2023': ['1-0', 123, 'd5 Nxc3 Nc6+ Rb8', 'Rb8',
    'b0518446dbe30c8110d9a791f59ee499b7ed944ddd491084447c5b82d4e0b304'],
  'ding-gukesh-2024': ['0-1', 116, 'bxa3 Rxf2 Bd5 Ke5', 'Ke5',
    'cfa72294a323f496a6a73aee987a7dc4bfec4fb4b8423a02de24908308d47b4b']
}

function checkPair(pair, id) {
  assert.equal(pair.length, 2, id)
  const [es, en] = pair
  assert.notEqual(es, en, id)
  for (const t of pair) {
    assert.equal(typeof t, 'string', id)
    assert(t && t === t.trim(), id)
    assert.doesNotMatch(t, /[\u0000-\u001f\ufffd]|<|>|Ã|Â|â€|undefined|null/u, id)
    assert.doesNotMatch(t, /\b(?:la única|la mejor|the only|the best) (?:jugada|move)\b/i, id)
  }
  const squares = t => (t.match(/[a-h][1-8]|\b\d+\b/g) ?? []).sort()
  assert.deepEqual(squares(es), squares(en), id)
}

test('Masters have credited, linked sources and distinct Spanish and English prompts', () => {
  const sources = readFileSync(new URL('../docs/sources-master-games.md', import.meta.url), 'utf8')
  const seen = new Set()
  assert.deepEqual(masterGames.map(g => g.id).sort(), Object.keys(records).sort())
  for (const {id, white, black, year, event, result, source, title, intro, moments} of masterGames) {
    assert.match(id, /^[a-z0-9-]+$/)
    assert(Number.isInteger(year) && id.endsWith('-' + year), id)
    assert(white && black && event && white !== black, id)
    assert.equal(new URL(source).protocol, 'https:')
    const row = sources.split('\n').find(line => line.includes('| ' + id + ' |'))
    for (const value of [white, black, year, event, result, source]) assert(row?.includes(value), id + ' ' + value)
    for (const pair of [title, intro, ...moments.flatMap(m => [m.question, m.note])]) {
      checkPair(pair, id)
      for (const t of pair) {
        assert(!seen.has(t), id + ' repeated text ' + t)
        seen.add(t)
      }
    }
    for (const m of moments) {
      assert.match(m.question[0], /¿.+\?$/)
      assert.match(m.question[1], /\?$/)
    }
  }
})

for (const {id, moves, result, moments} of masterGames) {
  test('Historical main line and pre-move decisions — ' + id, () => {
    const [outcome, length, choices, last, digest] = records[id]
    assert.equal(result, outcome)
    assert.equal(moves.length, length)
    const b = new Chess(), keys = [key(b)], san = []
    for (const [ply, move] of moves.entries()) {
      assert.equal(automaticEnd(b, keys), null, 'extra move at ply ' + ply)
      assert.match(move, /^[a-h][1-8][a-h][1-8][qrbn]?$/)
      const m = b.move({from:move.slice(0, 2), to:move.slice(2, 4), promotion:move[4]})
      assert.equal(m.lan, move)
      san.push(m.san)
      keys.push(key(b))
    }
    assert.equal(san.at(-1), last)
    assert.equal(createHash('sha256').update(san.join(' ')).digest('hex'), digest)
    if (last.endsWith('#')) {
      assert(b.isCheckmate())
      assert.equal(result, b.turn() === 'b' ? '1-0' : '0-1')
    } else {
      // The record may end by resignation or agreement before any forced ending.
      assert.equal(automaticEnd(b, keys), null)
      assert(b.moves().length > 0)
    }
    assert(moments.length >= 2 && moments.length <= 4)
    for (const [i, {ply}] of moments.entries()) {
      assert(Number.isInteger(ply) && ply >= 0 && ply < moves.length)
      if (i) assert(ply > moments[i-1].ply)
      assert.equal(ply % 2, moments[0].ply % 2)
      if (result !== '1/2-1/2') assert.equal(ply % 2, result === '1-0' ? 0 : 1)
    }
    assert.equal(moments.map(m => san[m.ply]).join(' '), choices)
  })
}

function board(id, n) {
  const {moves} = masterGames.find(g => g.id === id)
  const b = new Chess()
  for (const move of moves.slice(0, n)) b.move(move)
  return b
}

test('The Opera queen supports the bishop but its direct path to f7 is blocked', () => {
  const b = board('morphy-opera-1858', 13)
  assert(b.attackers('b7', 'w').includes('b3'))
  assert(b.attackers('c4', 'w').includes('b3'))
  assert.deepEqual(b.attackers('f7', 'w'), ['c4'])
  const end = board('morphy-opera-1858')
  assert(end.attackers('d8', 'w').includes('g5'))
})

test('Lasker forks both bishops. Rubinstein’s remaining rook and knight attack h2', () => {
  const attack = board('lasker-bauer-1889', 32)
  assert.deepEqual(attack.attackers('h8','w'),['h5'])
  attack.move('Bxg7')
  assert.deepEqual(attack.attackers('h8','w').sort(),['g7','h5'])
  const fork = board('lasker-bauer-1889', 43)
  for (const sq of ['b7','e7']) {
    assert.equal(fork.get(sq).type, 'b')
    assert(fork.attackers(sq, 'w').includes('d7'))
  }
  const end = board('rotlewi-rubinstein-1907')
  for (const from of ['g4','h3']) assert(end.attackers('h2','b').includes(from))
  assert(!end.isCheck())
})

test('Fischer supports the advance to e5, not the pawn on e4', () => {
  const b = board('fischer-spassky-1972', 41)
  assert.deepEqual(b.attackers('e4','w'),[])
  assert.deepEqual(b.attackers('e5','w'),['f4'])
  assert.equal(board('fischer-spassky-1972', 43).get('e5').type,'p')
  for (const note of masterGames.find(g=>g.id==='fischer-spassky-1972').moments[0].note)
    assert.match(note,/f4.*e5/)
})

test('Fischer’s knight uncovers the bishop check, and the 1972 rook can recapture', () => {
  const c = board('byrne-fischer-1956', 44)
  assert.equal(c.get('c3').type, 'n')
  assert.deepEqual(c.attackers('f1', 'b'), ['c4'])
  const f = board('fischer-spassky-1972', 76)
  assert(f.moves().includes('Rxf6'))
  assert.equal(f.move('Rxf6').from, 'f3')
})

test('Kasparov’s two knights and Polgár’s two rooks are disambiguated', () => {
  const fork = board('karpov-kasparov-1985', 32)
  for (const sq of ['c1','e1','b2','f2']) assert(fork.attackers(sq, 'b').includes('d3'))
  const check = board('karpov-kasparov-1985', 68)
  assert(check.isCheck())
  assert(check.attackers('d3','b').includes('g6'))
  const rooks = board('polgar-kasparov-2002', 60)
  assert.deepEqual(rooks.moves({verbose:true}).filter(m => m.to === 'd6').map(m => m.from).sort(), ['d2','e6'])
  const king = board('kasparov-topalov-1999', 71)
  assert(king.attackers('c4','w').includes('f1'))
})

test('Anand’s promotion and Gukesh’s en passant capture hit the stated targets', () => {
  const promoted = board('anand-kramnik-2008')
  assert.equal(promoted.get('g8').type,'q')
  assert(promoted.attackers('g7','w').includes('g8'))
  const ep = board('ding-gukesh-2024', 51)
  assert(ep.move('b4a3').isEnPassant())
  assert(!ep.get('a4'))
  assert.equal(ep.get('b2').type,'q')
  assert(ep.attackers('b2','b').includes('a3'))
  const end = board('ding-gukesh-2024')
  assert.equal(end.get('e3').type, 'k')
  assert.equal(end.get('e5').type, 'k')
  assert.equal(end.turn(), 'w')
})

test('Both Karjakin replies lead to different mates, neither appended to the score', () => {
  const b = board('carlsen-karjakin-2016')
  assert.deepEqual(b.moves().sort(), ['Kxh6','gxh6'])
  for (const [reply, mate, from] of [['Kxh6','Rh8#','c8'],['gxh6','Rxf7#','f5']]) {
    const line = new Chess(b.fen())
    line.move(reply, {strict:true})
    assert.equal(line.move(mate, {strict:true}).from, from)
    assert(line.isCheckmate())
  }
})

test('Passed pawns, rook support and the final drawn position are on the board', () => {
  const c = board('capablanca-marshall-1918', 61)
  assert(c.attackers('a6','w').includes('b5'))
  assert(c.attackers('d6','w').includes('a6'))
  const ju = board('ju-lei-2023', 81)
  for (const sq of ['c3','f4']) assert(ju.attackers('d5','w').includes(sq))
  const final = board('ju-lei-2023')
  for (const sq of ['d8','b8']) assert(final.attackers(sq,'w').includes('c6'))
  const draw = board('carlsen-caruana-2018')
  assert.equal(draw.get('f5').color, 'w')
  assert.equal(draw.get('f6').color, 'b')
  assert.equal(draw.isGameOver(), false)
})
test('The rapid tiebreak fork, the draw and both passed pawns match the decisions', () => {
  const fork = board('carlsen-karjakin-2016', 69)
  assert.equal(fork.get('c6').type, 'q')
  assert.equal(fork.get('b3').type, 'r')
  for (const sq of ['c6','b3']) assert(fork.attackers(sq, 'w').includes('d4'))
  const drawn = board('carlsen-caruana-2018', 102)
  assert.equal(drawn.get('b4').type, 'b')
  assert(drawn.attackers('a2','b').includes('c3'))
  const end = board('ju-lei-2023', 95)
  assert.equal(end.get('c3').type, 'n')
  for (const sq of ['d3','c2']) assert(end.attackers('c3','w').includes(sq))
  assert.equal(end.get('d5').type, 'p')
})

for (const game of masterGames) {
  test('Board evidence for both languages — ' + game.id, async t => {
    const verify = evidenceFor(game)
    for (const decision of game.moments) {
      await t.test('ply ' + decision.ply, () => verify(decision))
    }
  })
}

test('Both Lasker–Bauer move orders transpose, with the longer score documented', () => {
  const sources = readFileSync(new URL('../docs/sources-master-games.md', import.meta.url), 'utf8')
  const note = sources.split('\n').find(line => line.includes('\x60lasker-bauer-1889\x60'))
  assert.match(note,/discrepancia.*en inglés.*6\.Cc3 Ab7 7\.Cf3.*en alemán.*PGN Mentor.*6\.Cf3 Ab7 7\.Cc3/)
  assert.match(note,/33\.Dg7\+.*38\.Dxd3.*sin confirmación/)
  const game = masterGames.find(g => g.id === 'lasker-bauer-1889')
  assert.deepEqual(game.moves.slice(10,13),['b1c3','c8b7','g1f3'])
  const first = board(game.id,10), second = board(game.id,10)
  for (const m of ['Nc3','Bb7','Nf3']) first.move(m,{strict:true})
  for (const m of ['Nf3','Bb7','Nc3']) second.move(m,{strict:true})
  assert.equal(first.fen(),second.fen())
  assert(game.moments.every(m => m.ply > 13))
  const rest = game.moves.slice(13).map(move => second.move(move).san)
  assert.equal(rest[65-14],'Qg7+')
  assert.equal(rest.at(-1),'Qxd3')
})

// An independently recorded last position is important here. 41.Qf3 is
// legal and could be accompanied by a freshly calculated score digest.
function checkReykjavikFinish(b) {
  assert.equal(b.get('f4')?.type,'q')
  assert.equal(b.get('f4').color,'w')
  assert.equal(b.get('h6').type,'p')
  assert.deepEqual(b.attackers('h6','w').sort(),['f4','f6'])
}
test('Fischer ended with two attacks on h6, including the queen on f4', () => {
  const id = 'fischer-spassky-1972'
  checkReykjavikFinish(board(id))
  const alternative = board(id,80)
  alternative.move('Qf3',{strict:true})
  assert.throws(() => checkReykjavikFinish(alternative), assert.AssertionError)
})

function verifySpanishPlan(row) {
  const [eco, line,,, es, en] = row
  assert.equal(eco,'C60')
  assert.match(es,/El alfil de b5 ataca al caballo que defiende e5\..*recapturarían las negras/)
  assert.match(en,/The bishop on b5 attacks the knight defending e5\..*Black might recapture/)
  assert.doesNotMatch(es,/a la fuerza|forzad|ganan el peón/i)
  assert.doesNotMatch(en,/by force|forced|win[s]? the pawn/i)
  const b = new Chess()
  for (const move of line.split(' ')) b.move(move,{strict:true})
  assert.equal(b.get('b5').type,'b')
  assert.equal(b.get('c6').type,'n')
  assert.equal(b.get('e5').type,'p')
  assert(b.attackers('c6','w').includes('b5'))
  assert(b.attackers('e5','b').includes('c6'))
  // One concrete counter-line to the supposed immediate pawn win.
  for (const move of ['a6','Bxc6']) b.move(move,{strict:true})
  const replies = b.moves({verbose:true}).filter(m => m.to === 'c6' && m.captured === 'b')
  assert.deepEqual(replies.map(m => m.from).sort(),['b7','d7'])
  for (const move of ['dxc6','Nxe5','Qd4','Nf3','Qxe4+']) b.move(move,{strict:true})
  for (const color of ['w','b'])
    assert.equal(b.board().flat().filter(p => p?.color === color && p.type === 'p').length,7)
}

test('The Spanish bishop pressures the defender of e5 without proving a forced pawn win', () => {
  const row = openings.find(([,san]) => san === 'e4 e5 Nf3 Nc6 Bb5')
  verifySpanishPlan(row)
  for (const [i, falseClaim] of [[4,'Las blancas ya ganan el peón de e5 a la fuerza.'],
                                [5,'White already wins the pawn on e5 by force.']]) {
    const changed = row.slice()
    changed[i] = falseClaim
    assert.throws(() => verifySpanishPlan(changed), assert.AssertionError)
    changed[i] = row[i] + ' ' + falseClaim
    assert.throws(() => verifySpanishPlan(changed), assert.AssertionError)
  }
})

test('Paired false statements and single-language reversals fail independently of content hashes', () => {
  const cases = [
    ['morphy-opera-1858',12,'note',[
      ['ataca b7. El propio alfil ocupa la diagonal hacia f7','clava b7. La propia dama ocupa también la diagonal hacia f7'],
      ['attacks b7. The bishop itself occupies the diagonal towards f7','pins b7. The queen herself also occupies the diagonal towards f7']
    ]],
    ['morphy-opera-1858',30,'note',[
      ['deja d7 libre para la torre','mantiene d7 protegida contra la torre'],
      ['it clears d7 for the rook','it keeps d7 guarded against the rook']
    ]],
    ['kasparov-topalov-1999',70,'note',[
      ['sacrifica una torre','cambia su torre por otra'],
      ['sacrifices a rook','trades rooks']
    ]],
    ['polgar-kasparov-2002',72,'question',[
      [' sin que las negras puedan capturar la torre de inmediato',''],
      [' without allowing Black to capture the rook immediately','']
    ]],
    ['ding-gukesh-2024',115,'note',[
      ['Las negras tienen la oposición','Las blancas tienen la oposición'],
      ['Black has the opposition','White has the opposition']
    ]]
  ]
  for (const [id,ply,field,changes] of cases) {
    const game = masterGames.find(g => g.id === id)
    const verify = evidenceFor(game)
    const original = game.moments.find(m => m.ply === ply)
    verify(original)
    for (const languages of [[0],[1],[0,1]]) {
      const bad = structuredClone(original)
      for (const lang of languages) {
        const [from,to] = changes[lang]
        bad[field][lang] = bad[field][lang].replace(from,to)
        assert.notEqual(bad[field][lang],original[field][lang])
      }
      checkPair(bad[field],id) // A matching list of squares alone accepts it.
      assert.throws(() => verify(bad), assert.AssertionError)
    }
  }
})

test('A bilingual change of the knight’s targets fails on the actual board', () => {
  const game = masterGames.find(g => g.id === 'byrne-fischer-1956')
  const verify = evidenceFor(game)
  const bad = structuredClone(game.moments.at(-1))
  bad.note = bad.note.map(t => t.replace('b1','a1').replace('d1','d2'))
  checkPair(bad.note,game.id)
  assert.throws(() => verify(bad), /c3 does not control a1/)
})

test('Board evidence rejects every single-square substitution made in both languages', () => {
  let references = 0
  let mutations = 0
  for (const game of masterGames) {
    const verify = evidenceFor(game)
    for (const moment of game.moments) {
      verify(moment)
      for (const field of ['question','note']) {
        const pair = moment[field]
        const refs = pair.map(s => [...s.matchAll(/[a-h][1-8]/g)])
        // Change just one occurrence in each language, even when the same
        // square occurs twice. Language parity and text hashes cannot help.
        for (const [i,[square]] of refs[0].entries()) {
          references++
          for (const other of SQUARES) {
            if (square === other) continue
            const changed = pair.map((sentence,lang) => {
              const start = refs[lang][i].index
              return sentence.slice(0,start) + other + sentence.slice(start + 2)
            })
            assert.throws(() => verify({...moment,[field]:changed}), assert.AssertionError,
              `${game.id} ply ${moment.ply} ${field}[${i}] ${square} → ${other}`)
            mutations++
          }
        }
      }
    }
  }
  assert.equal(references,224)
  assert.equal(mutations,224 * 63)
})
