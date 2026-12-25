// Test-only checks. The browser does not import these fixtures or any source documents.
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'

// FEN case distinguishes White ('N') from Black ('n'). Geometric attacks are
// deliberately separate from legal captures and from king safety.
class Position extends Chess {
  has(square, symbol) {
    const piece = this.get(square)
    const actual = piece?.color === 'w' ? piece.type.toUpperCase() : piece?.type
    assert.equal(actual, symbol, square + ' in ' + this.fen())
    return this
  }
  vacant(...squares) {
    for (const square of squares) this.has(square, undefined)
    return this
  }
  count(symbol, expected, file) {
    const cells = this.board().flat().filter(p => p && (!file || p.square[0] === file))
    const same = p => (p.color === 'w' ? p.type.toUpperCase() : p.type) === symbol
    assert.equal(cells.filter(same).length, expected, 'count ' + symbol + ' in ' + this.fen())
    return this
  }
  controls(from, ...squares) {
    const piece = this.get(from)
    assert(piece, 'no piece on ' + from)
    assert.equal(new Set(squares).size, squares.length, 'repeated target from ' + from)
    for (const to of squares)
      assert(this.attackers(to, piece.color).includes(from), from + ' does not control ' + to + ' in ' + this.fen())
    return this
  }
  // A slider can attack squares on several rays. A claim about the route of
  // one attack requires every intervening square in order, on that same ray.
  ray(from, to, ...via) {
    this.controls(from, to)
    assert(['b','r','q'].includes(this.get(from).type))
    const dx = to.charCodeAt(0) - from.charCodeAt(0)
    const dy = Number(to[1]) - Number(from[1])
    const distance = Math.max(Math.abs(dx), Math.abs(dy))
    const path = []
    for (let i = 1; i < distance; i++) {
      const file = String.fromCharCode(from.charCodeAt(0) + i * Math.sign(dx))
      path.push(file + (Number(from[1]) + i * Math.sign(dy)))
    }
    assert.deepEqual(via, path, 'ray from ' + from + ' to ' + to)
    return this.vacant(...path)
  }
  pin(attacker, pinned, king) {
    const target = this.get(pinned)
    const from = this.get(attacker)
    assert.notEqual(from.color, target.color)
    this.controls(attacker, pinned).has(king, target.color === 'w' ? 'K' : 'k')
    assert(!this.attackers(king, from.color).includes(attacker))
    const opened = new Position(this.fen())
    opened.remove(pinned)
    opened.controls(attacker, king)
    return this
  }
  passed(square) {
    const {color, type} = this.get(square)
    assert.equal(type, 'p')
    const ahead = rank => color === 'w' ? rank > square[1] : rank < square[1]
    const nearby = file => Math.abs(file.charCodeAt(0) - square.charCodeAt(0)) <= 1
    assert(!this.board().flat().some(p => p?.type === 'p' && p.color !== color &&
      nearby(p.square[0]) && ahead(p.square[1])), 'not passed on ' + square)
    return this
  }
}

// Keep the actor, action and object in both languages. Read square names back
// from the actual words and pass them to the position checks. '@' stands for
// a square, including the destination within a SAN move. No reference is taken
// from the translation alone. This is a contract for this vocabulary, not NLP.
function readClaims(pair, es, en, label) {
  const refs = pair.map((sentence, language) => {
    const square = /[a-h][1-8]/g
    const text = sentence.replace(square, '@')
    const expected = language ? en : es
    assert.match(text, expected, label + ' ' + sentence)
    // An inserted negation reverses a positive assertion even if a shorter
    // matched phrase still survives. Only the empty f-file uses a negative.
    const positive = text.replace(/Ya no hay peones blancos en esa columna|No white pawns remain on that file/g, '')
    assert.doesNotMatch(positive, /\b(no|not|never|cannot|nunca|tampoco|jamás)\b|n['’]t\b/i, label)
    return sentence.match(square) || []
  })
  assert.deepEqual(refs[0], refs[1], label + ' mismatched references')
  return refs[0]
}

export function evidenceFor(game) {
  const b = new Chess()
  const history = game.moves.map(move => b.move(move))
  const decisions = facts[game.id]
  assert(decisions, 'missing evidence for ' + game.id)
  assert.deepEqual(Object.keys(decisions).map(Number), game.moments.map(m => m.ply))
  return moment => {
    const {ply, question, note} = moment
    const id = game.id + ' ply ' + ply
    // Offset 0 is the board in the question, 1 is after the guessed move.
    const at = offset => new Position(offset + ply === history.length ?
      b.fen() : history[offset + ply].before)
    const played = (san, offset = 0) => {
      const expected = san.split(' ')
      const actual = history.slice(ply + offset, ply + offset + expected.length)
      assert.deepEqual(actual.map(m => m.san), expected, id)
      return actual
    }
    const ask = (es, en) => readClaims(question, es, en, id + ' question')
    const explain = (es, en) => readClaims(note, es, en, id + ' note')
    decisions[ply]({ask, explain, at, played})
  }
}

const facts = {
  'morphy-opera-1858': {
    12({ask, explain, at, played}) {
      const [pawn] = ask(/alfil apunta a @.*apoyarlo y atacar un peón/, /bishop eyes @.*support it and attack a pawn/)
      const [queen, bishop, target, ray] = explain(
        /Desde @ la dama apoya al alfil de @ y ataca @\. El propio alfil ocupa la diagonal hacia @/,
        /From @ the queen backs the bishop on @ and attacks @\. The bishop itself occupies the diagonal towards @/)
      played('Qb3')
      assert.equal(ray, pawn)
      at(0).has(bishop,'B').has(pawn,'p').controls(bishop,pawn)
      const b = at(1).has(queen,'Q').has(target,'p').controls(queen,bishop,target)
      assert.deepEqual(b.attackers(pawn,'w'), [bishop])
      // A real obstruction, not a second attacker. The b-pawn can legally move.
      assert(b.moves({square:target}).length > 0)
      b.remove(bishop)
      b.controls(queen,ray)
    },
    22({ask, explain, at, played}) {
      ask(/aparta al rey y ataca con una torre al caballo clavado/, /king out of the way and attacks the pinned knight with a rook/)
      const [king, rook, bishop, knight] = explain(
        /enroque largo lleva el rey a @ y la torre a @.*alfil de @ clava el caballo de @/,
        /Queenside castling puts the king on @ and the rook on @.*bishop on @ pins the knight on @/)
      played('O-O-O')
      at(0).has('e1','K').has('a1','R').has(bishop,'B').has(knight,'n').pin(bishop,knight,'e8')
      at(1).has(king,'K').has(rook,'R').controls(rook,knight).pin(bishop,knight,'e8')
    },
    30({ask, explain, at, played}) {
      ask(/jaque puede desviar al caballo que tapa la columna d/, /check can lure away the knight blocking the d-file/)
      const [offer, cleared] = explain(
        /dama se ofrece en @.*caballo la captura, deja @ libre para la torre/,
        /queen offers herself on @.*knight takes her, it clears @ for the rook/)
      played('Qb8+ Nxb8 Rd8#')
      at(1).has(offer,'Q').has(cleared,'n').controls(cleared,offer)
      const b = at(2).vacant(cleared).has(offer,'n').has('d1','R').controls('d1','d8')
      assert(b.moves({square:'d1'}).includes('Rd8#'))
    },
    32({ask, explain, at, played}) {
      ask(/último alfil blanco para dar mate/, /remaining bishop to deliver mate/)
      const [rook, bishop, via, through] = explain(
        /torre da mate en @.*alfil de @ la protege a través de @ y @/,
        /rook gives mate on @.*bishop on @ protects it through @ and @/)
      played('Rd8#')
      assert(at(1).count('B',1).has(rook,'R').has(bishop,'B')
        .ray(bishop,rook,via,through).isCheckmate())
    }
  },
  'lasker-bauer-1889': {
    28({ask, explain, at, played}) {
      const [target] = ask(/caballo negro acaba de capturar en @.*rey a salir de su enroque antes de capturar ese caballo/,
        /black knight has just captured on @.*king out of its shelter before you take that knight/)
      const [lure, capture] = explain(/jaque en @ atrae al rey.*dama toma el caballo en @ con otro jaque/,
        /check on @ draws out the king.*queen takes the knight on @ with another check/)
      played('Nxh5 Bxh7+ Kxh7 Qxh5+', -1)
      assert.equal(target,capture)
      at(0).has(target,'n').has('g8','k')
      at(1).has(lure,'B').controls(lure,'g8')
      at(2).has(lure,'k').has(capture,'n')
      at(3).has(capture,'Q').controls(capture,lure)
    },
    32({ask, explain, at, played}) {
      const [goal] = ask(/elimina un peón del enroque y refuerza el control blanco de @/, /removes a pawn.*reinforces White’s control of @/)
      const [bishop, square] = explain(/alfil toma en @ y protege @.*rey captura ese alfil.*jaque de dama/,
        /bishop takes on @ and guards @.*king captures that bishop.*queen check/)
      assert.equal(goal,square)
      played('Bxg7 Kxg7 Qg4+')
      at(0).has(bishop,'p').controls('h5',goal)
      at(1).has(bishop,'B').controls(bishop,goal).controls('h5',goal)
      at(3).has(bishop,'k').has('g4','Q').vacant('g5','g6').controls('g4',bishop)
    },
    36({ask, explain, at, played}) {
      ask(/entrada de una torre por la columna h/, /bring a rook onto the h-file/)
      const [lift, push, check] = explain(/torre sube a @.*avance negro a @, cruza a @ con jaque/,
        /rook rises to @.*Black advances to @, it crosses to @ with check/)
      const [rise, advance, cross] = played('Rf3 e5 Rh3+')
      assert.equal(rise.to,lift)
      assert.equal(advance.to,push)
      assert.equal(cross.lan,lift + check)
      at(1).has(lift,'R').controls(lift,check)
      at(2).has(push,'p')
      at(3).has(check,'R').controls(check,'h7')
    },
    42({ask, explain, at, played}) {
      ask(/dama negra ha desaparecido.*atacar a la vez los dos alfiles negros/, /queen is gone.*attack both black bishops at once/)
      const [queen, left, right] = explain(/dama se coloca en @ entre los alfiles de @ y @.*captura el otro/,
        /queen lands on @ between the bishops on @ and @.*captures the other/)
      played('Qd7 Bf6 Qxb7')
      at(0).count('q',0)
      at(1).has(queen,'Q').has(left,'b').has(right,'b').controls(queen,left,right)
      at(3).vacant(right).has(left,'Q').count('b',1)
    }
  },
  'rotlewi-rubinstein-1907': {
    43({ask, explain, at, played}) {
      const [bishop] = ask(/dama está atacada.*eliminar el caballo que protege al alfil de @/,
        /queen is attacked.*remove the knight defending the bishop on @/)
      const [rook, pawn, goal] = explain(/torre captura en @.*toman la dama con el peón de @ y despejan la tercera fila hacia @/,
        /rook takes on @.*captures the queen with the pawn from @, opening the third rank towards @/)
      const [take, reply] = played('Rxc3 gxh4')
      assert.equal(take.to,rook)
      assert.equal(reply.from,pawn)
      assert.equal(played('Rh3',6)[0].lan,rook + goal)
      at(0).has(rook,'N').has(bishop,'B').controls(rook,bishop).has(pawn,'P').has('h4','q').controls(pawn,'h4')
      at(2).has(rook,'r').has('h4','P').ray(rook,goal,'d3','e3','f3',pawn)
    },
    45({ask, explain, at, played}) {
      const [guarded] = ask(/dama blanca aún defiende @.*atraerla a otra casilla con una torre/,
        /queen still guards @.*rook lure her to another square/)
      const [decoy, bishop] = explain(/torre ataca a la dama desde @.*dama deja @ y el alfil negro entra allí con jaque/,
        /rook attacks the queen from @.*queen away from @, where the black bishop lands with check/)
      assert.equal(guarded,bishop)
      played('Rd2 Qxd2 Bxe4+')
      at(0).has('e2','Q').controls('e2',guarded)
      at(1).has(decoy,'r').controls(decoy,'e2')
      assert(!at(2).has(decoy,'Q').attackers(guarded,'w').includes(decoy))
      at(3).has(bishop,'b').controls(bishop,'h1')
    },
    49({ask, explain, at, played}) {
      const [bishop, pawn] = ask(/alfil de @ clava la dama.*captura en @/, /bishop on @ pins the queen.*capture on @/)
      const [rook, target, knight] = explain(/Desde @ la torre ataca @ con el apoyo del caballo de @.*antes del mate/,
        /From @ the rook targets @ with support from the knight on @.*before mate/)
      assert.equal(pawn,target)
      played('Rh3')
      at(0).has(bishop,'b').has('g2','Q').pin(bishop,'g2','h1')
      const b = at(1).count('r',1).has(rook,'r').has(knight,'n').has(pawn,'P')
        .controls(rook,target).controls(knight,target)
      assert(!b.isCheckmate())
    }
  },
  'capablanca-marshall-1918': {
    28({ask, explain, at, played}) {
      const [threat, goal] = ask(/negras apuntan a @.*abrir la diagonal del alfil de dama y controlar @ con un peón/,
        /Black is targeting @.*open the queen’s bishop diagonal and control @ with a pawn/)
      const [pawn, cleared, bishop, support] = explain(/avance a @ libera @.*alfil de @ podrá salir.*peón de @ apoya/,
        /push to @ clears @.*bishop on @ can come out.*@-pawn supports/)
      played('d4')
      at(0).has('d6','b').ray('d6',threat,goal,'f4','g3')
        .has('g4','n').controls('g4',threat).has('g1','K').controls('g1',threat).has(cleared,'P')
      at(1).has(pawn,'P').controls(pawn,goal).vacant(cleared).has(bishop,'B')
        .controls(bishop,cleared,'e3').has(support,'P').controls(support,pawn)
    },
    46({ask, explain, at, played}) {
      const [attacker] = ask(/dama da jaque desde @.*refugiarse el rey/, /queen gives check from @.*king shelter/)
      const [king, a, b, via, beyond] = explain(/rey entra en @, junto a sus peones de @ y @.*diagonal de la dama pasa por @ y @/,
        /king reaches @, next to its pawns on @ and @.*queen’s diagonal runs through @ and @/)
      played('Kc2')
      assert(at(0).has(attacker,'q').has(via,'K').controls(attacker,via).isCheck())
      const pos = at(1).has(king,'K').has(a,'P').has(b,'P').controls(king,a,b).ray(attacker,beyond,'e2',via)
      assert(!pos.attackers(king,'b').length)
    },
    60({ask, explain, at, played}) {
      ask(/torre ataca al alfil negro por la sexta fila/, /rook invasion attacks Black’s bishop along the sixth rank/)
      const [rook, bishop, pawn] = explain(/torre sube a @ por una columna sin peones y ataca al alfil de @.*peón de @ protege a la torre/,
        /rook climbs to @ on a pawn-free file and attacks the bishop on @.*pawn on @ guards the rook/)
      played('Ra6')
      at(1).has(rook,'R').has(bishop,'b').count('P',0,rook[0]).count('p',0,rook[0])
        .controls(rook,bishop).has(pawn,'P').controls(pawn,rook)
    },
    70({ask, explain, at, played}) {
      const [passed] = ask(/peón de @ está a un paso de coronar.*captura de alfil/, /@-pawn is one step from promotion.*bishop capture/)
      const [bishop, queen, pawn] = explain(/alfil toma en @ con jaque, respaldado por la dama de @.*peón aún en @/,
        /bishop captures on @ with check, backed by the queen on @.*pawn still on @/)
      played('Bxf7+')
      assert.equal(passed,pawn)
      at(0).has(pawn,'P').vacant('b8').has(bishop,'p')
      assert(at(1).has(bishop,'B').has(queen,'Q').controls(queen,bishop).has(pawn,'P').isCheck())
    }
  },
  'byrne-fischer-1956': {
    21({ask, explain, at, played}) {
      const [target] = ask(/salto al borde ataca simultáneamente la dama y el caballo de @/, /jump to the rim attacks the queen and the knight on @/)
      const [from, to, queen, knight] = explain(/caballo salta de @ a @.*retirada de la dama de @, captura el caballo de @/,
        /knight jumps from @ to @.*queen retreats from @, it captures the knight on @/)
      assert.equal(target,knight)
      const [jump, retreat, take] = played('Na4 Qa3 Nxc3')
      assert.equal(jump.lan,from + to)
      assert.equal(retreat.from,queen)
      assert.equal(take.lan,to + knight)
      at(0).has(from,'n')
      at(1).has(to,'n').has(queen,'Q').has(knight,'N').controls(to,queen,knight)
      at(3).has(knight,'n').vacant(queen)
    },
    33({ask, explain, at, played}) {
      const [threat, goal] = ask(/alfil de @ ataca tu dama.*esa captura con jaque en @/, /bishop on @ attacks your queen.*that capture with check on @/)
      const [bishop, target, via, queen] = explain(/Desde @ el alfil apunta a @ por @.*toman la dama en @.*serie de jaques/,
        /From @ the bishop targets @ through @.*takes the queen on @.*series of checks/)
      assert.equal(target,goal)
      played('Be6 Bxb6 Bxc4+ Kg1 Ne2+')
      at(0).has(threat,'B').has(queen,'q').controls(threat,queen)
      at(1).has(bishop,'b').has(target,'B').ray(bishop,target,via)
      at(3).has(queen,'B').has(target,'b').controls(target,'f1')
    },
    41({ask, explain, at, played}) {
      const [bishop, line] = ask(/jaque de caballo.*entre el alfil de @ y la casilla @/, /check with a knight.*between the bishop on @ and the square @/)
      const [check, king, retreat, square] = explain(/Desde @ el caballo da jaque al rey de @.*rey vuelve a @, el caballo salta a @ y descubre un jaque de alfil/,
        /From @ the knight checks the king on @.*king returns to @, the knight jumps to @ and uncovers a bishop check/)
      assert.equal(line,retreat)
      played('Ne2+ Kf1 Nc3+')
      at(1).has(king,'K').has(check,'n').controls(check,king)
      assert(!at(2).has(bishop,'b').attackers(line,'b').includes(bishop))
      assert.deepEqual(at(3).has(square,'n').has(retreat,'K').attackers(line,'b'),[bishop])
    },
    81({ask, explain, at, played}) {
      const [bishop] = ask(/jaque de torre remata la partida con el apoyo del alfil de @/, /rook check finishes the game with support from the bishop on @/)
      const [rook, knight, left, right] = explain(/torre de @ da mate.*caballo de @ cubre @ y @, dos salidas laterales/,
        /rook on @ gives mate.*knight on @ covers @ and @, two sideways escape squares/)
      played('Rc2#')
      const b = at(1).has(rook,'r').has(bishop,'b').controls(bishop,rook).has(knight,'n')
        .controls(knight,left,right).has('c1','K').controls('c1',left,right)
      assert(b.isCheckmate())
    }
  },
  'fischer-spassky-1972': {
    38({ask, explain, at, played}) {
      const [c,d] = ask(/peones en @ y @.*atacar al segundo con un peón central/, /pawns on @ and @.*challenge the second with a central pawn/)
      const [pawn, target, reply, support, advance] = explain(/avance a @ ataca @.*respuesta @, Fischer juega @ para apoyar el posterior avance del peón a @/,
        /push to @ attacks @.*replies with @, Fischer plays @ to support the subsequent pawn advance to @/)
      assert.equal(d,target)
      assert.equal(played('bxc5',-9)[0].to,c)
      const [push, answer, back, ,next] = played('e4 d4 f4 Qe7 e5')
      assert.equal(push.to,pawn)
      assert.equal(answer.lan,d + reply)
      assert.equal(back.to,support)
      assert.equal(next.lan,pawn + advance)
      at(1).has(c,'p').has(d,'p').has(pawn,'P').controls(pawn,target)
      at(3).has(reply,'p').has(support,'P').controls(support,advance)
      assert(!at(3).attackers(pawn,'w').includes(support))
      at(5).has(advance,'P').controls(support,advance)
    },
    54({ask, explain, at, played}) {
      ask(/torre ya está activa en la quinta fila.*apoyo desde atrás/, /rook is already active on the fifth rank.*support it from behind/)
      const [from, rook, other] = explain(/torre de @ llega a @ y defiende a la de @.*no hay peones blancos en esa columna/,
        /rook from @ reaches @ and defends the rook on @.*No white pawns remain on that file/)
      assert.equal(played('Rcf1')[0].lan,from + rook)
      at(0).has(from,'R').has(other,'R')
      at(1).has(rook,'R').has(other,'R').controls(rook,other).count('P',0,rook[0])
    },
    60({ask, explain, at, played}) {
      const [goal] = ask(/controlar @ con un peón que quede protegido por el alfil/, /cover @ with a pawn protected by your bishop/)
      const [pawn, a, b, bishop, via] = explain(/peón de @ controla @ y @.*alfil de @ lo sostiene a través de @/,
        /pawn on @ covers @ and @.*bishop on @ backs it through @/)
      played('e6')
      assert.equal(a,goal)
      at(1).has(pawn,'P').controls(pawn,a,b).has(bishop,'B').ray(bishop,pawn,via)
    },
    74({ask, explain, at, played}) {
      ask(/caballo ataca la dama.*torres dobladas/, /knight attacks the queen.*doubled rooks/)
      const [first, pawn, second] = explain(/primera torre captura en @.*recaptura del peón de @, la segunda torre llega a @/,
        /first rook takes on @.*@-pawn recaptures, the second rook reaches @/)
      const [capture, recapture, last] = played('Rxf6 gxf6 Rxf6')
      assert.equal(first,second)
      at(0).has(first,'n').controls(first,'e4').has('e4','Q').has(pawn,'p').controls(last.from,capture.from)
      assert.equal(recapture.from,pawn)
      at(2).has(first,'p').vacant(pawn)
      at(3).has(second,'R').count('R',1).count('p',0,pawn[0])
    }
  },
  'karpov-kasparov-1985': {
    31({ask, explain, at, played}) {
      const [a,b] = ask(/salto permite controlar @ y @.*protegida por tu alfil/, /jump controls @ and @.*your bishop protects/)
      const [knight, c, d, bishop] = explain(/En @ el caballo vigila las dos casillas y ataca @ y @.*alfil de @ lo protege/,
        /On @ the knight covers both squares and attacks @ and @.*bishop on @ guards it/)
      played('Nd3')
      at(1).has(knight,'n').controls(knight,a,b,c,d).has('d1','R').controls('d1',a,b)
        .has(c,'P').has(d,'P').has(bishop,'b').controls(bishop,knight)
    },
    35({ask, explain, at, played}) {
      const [goal] = ask(/atacar al caballo de @ con un peón/, /attack the knight on @ with a pawn/)
      const [pawn, target, retreat, anchor] = explain(/peón de @ ataca @.*retira el caballo a @.*caballo negro sigue en @/,
        /pawn on @ attacks @.*retreats the knight to @.*black knight remains on @/)
      assert.equal(goal,target)
      const [push, move] = played('b4 Na4')
      assert.equal(push.to,pawn)
      assert.equal(move.lan,target + retreat)
      assert.equal(played('Nd3',-4)[0].to,anchor)
      at(1).has(pawn,'p').has(target,'N').controls(pawn,target).has(anchor,'n')
      at(2).has(retreat,'N').has(anchor,'n')
    },
    67({ask, explain, at, played}) {
      ask(/dama acaba de capturar tu caballo.*jaque despeja la diagonal de tu alfil hacia la dama/,
        /queen has just taken your advanced knight.*check clears the diagonal from your bishop to the queen/)
      const [from, check, bishop, queen] = explain(/de @ a @ el segundo caballo da jaque.*captura de torre, el alfil de @ toma la dama de @/,
        /from @ to @ the second knight gives check.*rook captures, the bishop on @ takes the queen on @/)
      played('Qxd3 Nf2+ Rxf2 Bxd3',-1)
      at(-1).has(queen,'n')
      at(0).has(queen,'Q').has(from,'n').has(bishop,'b').controls(bishop,from)
      at(1).has(check,'n').controls(check,'h1').controls(bishop,queen)
      at(3).has(queen,'b').has(check,'R').count('Q',0)
    },
    79({ask, explain, at, played}) {
      ask(/jaque por la primera fila.*torre protegida por la dama/, /back-rank check with a rook protected by the queen/)
      const [rook, queen] = explain(/torre invade @ con el apoyo de la dama de @.*terminó.*rey blanco en jaque/,
        /rook invades @ with support from the queen on @.*ended.*white king in check/)
      played('Re1+')
      const b = at(1).has(rook,'r').has(queen,'q').controls(queen,rook).controls(rook,'h1')
      assert(b.isCheck() && !b.isCheckmate())
    }
  },
  'kasparov-topalov-1999': {
    46({ask, explain, at, played}) {
      ask(/apartar de la columna c un peón negro ofreciendo una torre/, /draw a black pawn off the c-file by offering a rook/)
      const [rook, pawn] = explain(/torre toma en @.*acepta la entrega con el peón de @ y deja esa casilla libre/,
        /rook captures on @.*accepts the offer with the pawn from @, leaving that square free/)
      played('Rxd4 cxd4')
      at(1).has(rook,'R').has(pawn,'p').controls(pawn,rook).count('R',2)
      at(2).has(rook,'p').vacant(pawn).count('R',1)
    },
    48({ask, explain, at, played}) {
      ask(/jaque de torre.*rey negro está en la séptima fila/, /rook check.*black king being on the seventh rank/)
      const [rook, king, via] = explain(/torre entra por @.*rey va a @.*captura de dama da jaque a través de @/,
        /rook enters on @.*king moves to @.*queen capture gives check through @/)
      played('Re7+ Kb6 Qxd4+')
      at(1).has(rook,'R').has('a7','k').controls(rook,'a7')
      at(3).has(king,'k').has('d4','Q').ray('d4',king,via)
    },
    52({ask, explain, at, played}) {
      const [support] = ask(/jaque con un peón protegido por tu peón de @/, /check with a pawn guarded by your @-pawn/)
      const [pawn, king, escape, queen] = explain(/Desde @ el peón ataca al rey de @.*rey baja a @.*dama blanca se acerca por @/,
        /From @ the pawn attacks the king on @.*king moves down to @.*queen approaches via @/)
      played('b4+ Ka4 Qc3')
      at(1).has(support,'P').controls(support,pawn).has(pawn,'P').has(king,'k').controls(pawn,king)
      at(3).has(escape,'k').has(queen,'Q')
    },
    70({ask, explain, at, played}) {
      ask(/rey negro ha llegado a tu primera fila.*atacar a la dama desde esa misma fila con una pieza menor/,
        /black king has reached your back rank.*minor piece attack the queen from that same rank/)
      const [bishop, target, threat, queen, offer, capture, win] = explain(
        /36\.A@ ataca la dama de @.*36…T@, peligra la dama blanca de @.*37\.T@ Tx@ Kasparov sacrifica una torre para desviar a la negra de la segunda fila.*38\.Ax@ gana la dama negra/,
        /36\.B@ attacks the queen on @.*36…R@, White’s queen on @ is in danger.*37\.R@ Rx@ Kasparov sacrifices a rook to draw the black rook off the second rank.*38\.Bx@ wins Black’s queen/)
      const [,defence, sacrifice, takes, wins] = played('Bf1 Rd2 Rd7 Rxd7 Bxc4')
      assert.equal(defence.to,threat)
      assert.equal(sacrifice.to,offer)
      assert.equal(takes.from,threat)
      assert.equal(takes.to,capture)
      assert.equal(takes.captured,'r')
      assert.equal(wins.from,bishop)
      assert.equal(wins.to,win)
      assert.equal(wins.captured,'q')
      assert.equal(win,target)
      at(1).has('d1','k').has(bishop,'B').has(target,'q').controls(bishop,target)
      at(2).has(threat,'r').has(queen,'Q').controls(threat,queen).count('R',1).count('r',2)
      at(3).has(offer,'R').controls(threat,offer)
      // No black rook was traded off. The rook which took on d7 survives.
      const b = at(4).vacant(threat).has(capture,'r').count('R',0).count('r',2)
      assert(!b.attackers(queen,'b').includes(capture))
      at(5).has(win,'B').has(queen,'Q').count('q',0).count('R',0).count('r',2)
      assert.equal(played('Rd3',7)[0].from,capture)
      const alternative = at(2)
      alternative.move('Bxc4',{strict:true})
      assert(alternative.moves({square:threat}).includes('Rxb2+'))
    }
  },
  'polgar-kasparov-2002': {
    18({ask, explain, at, played}) {
      ask(/jaque aprovecha la columna que acaban de dejar las damas/, /check exploits the file the queens have just vacated/)
      const [from, rook, king, retreat] = explain(/torre de @ llega a @ y da jaque al rey de @.*rey regresa a @.*perdió el enroque/,
        /rook from @ reaches @ and checks the king on @.*king returns to @.*lost castling rights/)
      const [check, back] = played('Rd1+ Ke8')
      assert.equal(check.lan,from + rook)
      assert.equal(back.lan,king + retreat)
      at(0).has(from,'R').count('Q',0).count('q',0)
      at(1).has(rook,'R').has(king,'k').controls(rook,king)
      assert.doesNotMatch(at(2).has(retreat,'k').fen().split(' ')[2], /[kq]/)
    },
    60({ask, explain, at, played}) {
      ask(/Ambas torres pueden tomar el mismo peón.*manteniendo la torre de la segunda fila/,
        /Both rooks can take the same pawn.*keeping the second-rank rook in place/)
      const [from, target, rear, king] = explain(/torre de @ toma en @.*torre de @ la protege desde atrás.*rey negro se retira a @/,
        /rook on @ takes on @.*rook on @ guards it from behind.*black king retreats to @/)
      played('Rexd6+ Kc8')
      const options = at(0).has(target,'p').moves({verbose:true})
        .filter(m => m.piece === 'r' && m.to === target && m.san.endsWith('+'))
      assert.deepEqual(options.map(m=>m.from).sort(),[rear,from].sort())
      assert.equal(rear[1],'2')
      at(2).has(target,'R').has(rear,'R').controls(rear,target).has(king,'k')
    },
    72({ask, explain, at, played}) {
      const [left,right] = ask(/entrada de torre ataca a la vez los peones de @ y @ sin que las negras puedan capturar la torre de inmediato/,
        /rook entry attacks the pawns on @ and @ at once without allowing Black to capture the rook immediately/)
      const [from, to, other, trap, king, guard, next] = explain(
        /torre de @ entra en @.*de @ entrara primero en @, el rey de @ podría capturarla.*torre de @ protege @/,
        /rook on @ enters @.*rook on @ went first to @, the king on @ could take it.*rook on @ guards @/)
      const [actual] = played('Rd7')
      assert.notEqual(left,right)
      const b = at(0).has(left,'p').has(right,'p').has(king,'k')
      const candidates = []
      for (const move of b.moves({verbose:true}).filter(m => m.piece === 'r')) {
        const after = new Position(move.after)
        if (![left,right].every(s => after.attackers(s,'w').includes(move.to))) continue
        const replies = after.moves({verbose:true}).filter(m => m.to === move.to && m.captured === 'r')
        candidates.push([move.lan,replies.map(m => m.lan)])
      }
      assert.equal(actual.lan, from + to)
      assert.deepEqual(candidates.sort(), [[actual.lan,[]],[other + trap,[king + trap]]].sort())
      at(1).has(guard,'R').controls(guard,next)
      assert.equal(guard,to)
      assert.equal(next,trap)
    },
    76({ask, explain, at, played}) {
      ask(/reunir las dos torres en la séptima fila/, /bring both rooks together on the seventh rank/)
      const [from, to, checking, goal] = explain(/torre de @ llega a @.*torres se protegen entre sí.*de @ podrá dar jaque en @/,
        /rook from @ reaches @.*rooks protect each other.*on @ can give check on @/)
      const [entry, ,check] = played('Rcc7 Rxf5 Rb7+')
      assert.equal(entry.lan, from + to)
      assert.equal(check.lan, checking + goal)
      at(1).has(to,'R').has('d7','R').controls(to,'d7').controls('d7',to)
      assert(at(3).isCheck())
    }
  },
  'anand-kramnik-2008': {
    76({ask, explain, at, played}) {
      const [goal, support] = ask(/atacar @ con un peón apoyado por su compañero de @/,
        /attack @ with a pawn supported by its neighbour on @/)
      const [pawn, target, king] = explain(/avance a @ amenaza el peón de @.*rey negro va a @ y bloquea la marcha recta.*captura en diagonal/,
        /advance to @ attacks the pawn on @.*king goes to @ to block the straight path.*diagonal capture remains/)
      assert.equal(goal,target)
      played('f6 Kf7')
      const b = at(2).has(pawn,'P').has(target,'p').has(support,'P').has(king,'k')
        .controls(support,pawn).controls(pawn,target)
      assert.deepEqual(b.moves({square:pawn}), ['fxg7'])
    },
    84({ask, explain, at, played}) {
      ask(/rey negro bloquea tu peón.*defenderlo con el alfil desde el borde/, /black king blocks your pawn.*guard it with the bishop from the rim/)
      const [bishop, pawn, knight, check] = explain(/Desde @ el alfil defiende @.*caballo de @.*dar jaque al rey con un salto a @/,
        /From @ the bishop guards @.*knight on @.*check the king with a jump to @/)
      const [,,jump] = played('Bh6 Nxe5 Nf6+')
      at(1).has('g8','k').has(bishop,'B').has(pawn,'P').controls(bishop,pawn)
      assert.equal(jump.lan, knight + check)
      at(3).has(check,'N').controls(check,'g8')
    },
    90({ask, explain, at, played}) {
      ask(/tomar tu torre.*promoción de dama da jaque/, /rook has just been taken.*promotion to a queen gives check/)
      const [queen, knight, support] = explain(/nueva dama da jaque desde @.*rey toma el caballo de @.*apoyar al alfil en @/,
        /new queen checks from @.*king takes the knight on @.*support the bishop on @/)
      played('Rxc3 g8=Q+ Kxf6 Bg7+', -1)
      at(1).has(queen,'Q').has(knight,'N').controls(queen,'f7')
      at(3).has(knight,'k').has(support,'B').controls(queen,support)
    },
    92({ask, explain, at, played}) {
      ask(/jaque de alfil.*apoyo directo de la nueva dama/, /bishop check.*direct support from the new queen/)
      const [from, bishop, queen] = explain(/alfil de @ entra en @, protegido por la dama de @.*terminó con ese jaque/,
        /bishop from @ moves to @, protected by the queen on @.*ended with that check/)
      played('Bg7+')
      at(0).has(from,'B')
      assert(at(1).has(bishop,'B').has(queen,'Q').controls(queen,bishop).controls(bishop,'f6').isCheck())
    }
  },
  'carlsen-karjakin-2016': {
    68({ask, explain, at, played}) {
      const [goal] = ask(/salto central ataca la dama y la torre de @ a la vez/, /central jump attacks both the queen and the rook on @/)
      const [knight, queen, pawn, rook] = explain(/caballo llega a @.*dama de @ captura en @, el caballo toma la torre de @/,
        /knight lands on @.*queen from @ captures on @, the knight takes the rook on @/)
      assert.equal(goal,rook)
      played('Nd4 Qxc4 Nxb3')
      at(1).has(knight,'N').has(queen,'q').has(rook,'r').controls(knight,queen,rook)
      at(3).has(pawn,'q').has(rook,'N')
    },
    90({ask, explain, at, played}) {
      const [goal] = ask(/enfrentar una torre a la torre negra.*presión sobre el peón de @/,
        /oppose the black rook with one rook.*pressure on the @-pawn/)
      const [rook, opposing, other, pawn] = explain(/Desde @ la torre mira a la de @.*otra torre blanca sigue en @ y ataca @/,
        /From @ the rook faces the one on @.*other rook remains on @, attacking @/)
      assert.equal(goal,pawn)
      played('Rc1')
      at(0).has(other,'R').controls(other,pawn)
      at(1).has(rook,'R').has(opposing,'r').controls(rook,opposing).has(other,'R').has(pawn,'p').controls(other,pawn)
    },
    96({ask, explain, at, played}) {
      ask(/amenaza a tu rey.*jaque por la última fila/, /king is under threat.*checking along the back rank/)
      const [rook, king] = explain(/torre entra en @ y el rey va a @.*otra torre sigue lista para entrar por la columna f/,
        /rook reaches @ and the king goes to @.*other rook is ready to enter along the f-file/)
      played('Rc8+ Kh7')
      at(0).has('a2','r').has('f2','q').controls('f2','h2')
      at(1).has(rook,'R').controls(rook,'g8')
      at(2).has(king,'k').has('f5','R').controls('f5','f7')
    },
    98({ask, explain, at, played}) {
      ask(/jaque de dama prepara un mate de torre ante cualquiera de las dos respuestas/,
        /queen check sets up a rook mate against either reply/)
      const [queen, a, endA, b, endB] = explain(
        /terminó con el jaque en @.*Si tomara el rey, la torre de @ daría mate en @.*Si tomara el peón, la de @ daría mate en @/,
        /ended with the check on @.*If the king took, the rook on @ would mate on @.*If the pawn took, the rook on @ would mate on @/)
      played('Qh6+')
      const final = at(1).has(queen,'Q')
      assert.deepEqual(final.moves().sort(), ['Kxh6','gxh6'])
      for (const [reply, from, to] of [['Kxh6',a,endA],['gxh6',b,endB]]) {
        const line = new Position(final.fen())
        assert.equal(line.move(reply,{strict:true}).captured,'q')
        const mate = line.moves({square:from,verbose:true}).find(m => m.to === to)
        assert(mate && mate.piece === 'r' && mate.san.endsWith('#'))
        line.move(mate)
        assert(line.isCheckmate())
      }
    }
  },
  'carlsen-caruana-2018': {
    15({ask, explain, at, played}) {
      ask(/caballo blanco acaba de tomar tu dama.*igualdad material sin capturar ese caballo/,
        /white knight has just taken your queen.*material equality without capturing that knight/)
      const [from, to] = explain(/caballo de @ toma la dama de @.*ambos caballos.*vuelven a sus casillas anteriores/,
        /knight on @ takes the queen on @.*both knights.*return to their previous squares/)
      const [white,black,wBack,bBack] = played('Nxe7 Nxe2 Nd5 Nd4',-1)
      assert.equal(black.lan,from + to)
      assert.equal(white.captured,'q')
      assert.equal(black.captured,'q')
      assert.equal(wBack.lan,white.to + white.from)
      assert.equal(bBack.lan,black.to + black.from)
      const board = at(1).has(white.to,'N').has(to,'n').board().flat().filter(Boolean)
      const pieces = color => board.filter(p => p.color === color).map(p=>p.type).sort()
      assert.deepEqual(pieces('w'),pieces('b'))
    },
    101({ask, explain, at, played}) {
      ask(/peón de la columna b acaba de avanzar.*pieza menor puede eliminarlo desde el borde/,
        /b-pawn has just advanced.*minor piece can remove it from the edge/)
      const [bishop, target, knight, pawn] = explain(/alfil de @ captura el peón de @.*caballo sigue en @ y todavía ataca al peón de @/,
        /bishop from @ takes the pawn on @.*knight remains on @, still attacking the pawn on @/)
      played('b4 Bxb4',-1)
      at(0).has(bishop,'b').has(target,'P').controls(bishop,target)
      at(1).has(target,'b').has(knight,'n').has(pawn,'P').controls(knight,pawn)
    },
    159({ask, explain, at, played}) {
      ask(/peón de torre se acerca a la coronación.*captura eligió Caruana/, /rook pawn is nearing promotion.*capture did Caruana choose/)
      const [bishop, target] = explain(/alfil de @ captura en @.*terminó en tablas.*jugadas legales y un peón de cada color en la columna f/,
        /bishop on @ captures on @.*game was drawn.*legal moves remaining and a pawn of each colour on the f-file/)
      played('Bxh6')
      at(0).has(bishop,'b').has(target,'P').controls(bishop,target)
      assert(at(1).has(target,'b').count('P',1,'f').count('p',1,'f').moves().length > 0)
    }
  },
  'ju-lei-2023': {
    80({ask, explain, at, played}) {
      ask(/avanzar tu peón pasado con el apoyo de ambos caballos/, /passed pawn advance with support from both knights/)
      const [pawn, a, b, enemy] = explain(/peón llega a @.*caballos de @ y @ lo protegen.*peón negro de @ ya ha quedado atrás/,
        /pawn reaches @.*knights on @ and @ protect it.*Black’s pawn on @ is already behind it/)
      assert.equal(played('d5')[0].to,pawn)
      assert.equal(played('c3',9)[0].from,enemy)
      assert.notEqual(a,b)
      at(0).passed('d4')
      at(1).has(pawn,'P').passed(pawn).has(a,'N').has(b,'N').controls(a,pawn).controls(b,pawn).has(enemy,'p')
      assert(enemy[1] < pawn[1])
    },
    94({ask, explain, at, played}) {
      ask(/torre negra acaba de bajar a la primera fila.*eliminar ahora su peón pasado más avanzado/,
        /Black’s rook has just reached the first rank.*eliminate the most advanced black passed pawn/)
      const [from, target, king, rook, pawn] = explain(/caballo de @ toma en @ con el apoyo del rey de @ y de la torre de @.*peón de @ sigue vivo/,
        /knight from @ captures on @ with support from the king on @ and the rook on @.*@-pawn survives/)
      const [entry,take] = played('Rb1 Nxc3',-1)
      assert.equal(entry.to[1],'1')
      assert.equal(take.lan,from + target)
      assert.equal(played('d5',-14)[0].to,pawn)
      const b = at(0).has(from,'N').has(target,'p').passed(target)
      assert(!b.board().flat().some(p=>p?.color === 'b' && p.type === 'p' && p.square[1] < target[1]))
      at(1).has(target,'N').has(king,'K').has(rook,'R').controls(king,target).controls(rook,target).has(pawn,'P')
    },
    116({ask, explain, at, played}) {
      const [goal] = ask(/jaque de caballo controla también la casilla de coronación y @/, /knight check also covers the promotion square and @/)
      const [knight, king, promotion, other] = explain(/Desde @ el caballo da jaque al rey de @ y vigila @ y @.*avanzar su peón/,
        /From @ the knight checks the king on @ and covers @ and @.*push the pawn/)
      assert.equal(goal,other)
      played('Nc6+ Ke4 d7')
      at(1).has(knight,'N').has(king,'k').controls(knight,king,promotion,other)
      at(3).has('d7','P')
      assert.equal(promotion,'d8')
    },
    122({ask, explain, at, played}) {
      const [enemy] = ask(/interrumpir la línea de la torre de @ hacia la casilla de coronación/,
        /cut off the rook on @ from the promotion square/)
      const [rook, knight, pawn] = explain(/torre ocupa @ y el caballo de @ la protege.*acabó con el peón en @, antes de la promoción/,
        /rook occupies @ and the knight on @ protects it.*ended with the pawn on @, before promotion/)
      assert.equal(played('Rb8')[0].to,rook)
      assert.equal(played('d7',-4)[0].to,pawn)
      const promotion = pawn[0] + '8'
      at(0).has(enemy,'r').controls(enemy,promotion)
      const end = at(1).has(pawn,'P').has(rook,'R').has(knight,'N').controls(knight,rook).controls(enemy,rook)
      assert(!end.attackers(promotion,'b').includes(enemy))
    }
  },
  'ding-gukesh-2024': {
    51({ask, explain, at, played}) {
      ask(/peón blanco ha avanzado dos casillas.*captura especial ataca a la dama/,
        /White’s pawn has advanced two squares.*special capture attacks the queen/)
      const [from, to, gone, queen] = explain(/peón negro de @ captura al paso en @.*Desaparece el peón de @ y queda atacada la dama de @/,
        /Black’s pawn on @ captures en passant on @.*@-pawn disappears and the queen on @ comes under attack/)
      const [push, take] = played('a4 bxa3',-1)
      assert(push.isBigPawn() && take.isEnPassant())
      at(0).has(from,'p').has(gone,'P').vacant(to)
      at(1).vacant(from,gone).has(to,'p').has(queen,'Q').controls(to,queen)
    },
    109({ask, explain, at, played}) {
      ask(/Tienes un peón de más.*cambio elimina las piezas de mayor valor/,
        /You have an extra pawn.*trade removes the most valuable pieces/)
      const [trade] = explain(/torre negra toma en @.*rey recaptura y quedan dos alfiles de casillas claras/,
        /black rook takes on @.*king recaptures, leaving two light-squared bishops/)
      played('Rxf2 Kxf2')
      at(0).count('P',1).count('p',2).count('Q',0).count('q',0).has(trade,'R')
      at(1).has(trade,'r')
      const b = at(2).has(trade,'K').count('r',0).count('R',0).count('b',1).count('B',1)
      for (const p of b.board().flat()) if (p?.type === 'b') assert.equal(b.squareColor(p.square),'light')
    },
    111({ask, explain, at, played}) {
      ask(/cambio de alfiles en una casilla protegida por tu rey/, /bishop trade on a square guarded by your king/)
      const [move, from, target] = explain(/alfil negro entra en @.*blanco lo toma desde @ y el rey recaptura en @.*dos peones negros contra uno blanco/,
        /black bishop reaches @.*White takes it from @ and the king recaptures on @.*Two black pawns remain against one white pawn/)
      assert.equal(move,target)
      played('Bd5 Bxd5 Kxd5')
      at(1).has(move,'b').has(from,'B').has('e5','k').controls('e5',target).controls(from,target)
      at(3).has(target,'k').count('b',0).count('B',0).count('p',2).count('P',1)
    },
    115({ask, explain, at, played}) {
      const [pawn] = ask(/paso de rey protege el peón de @.*reyes frente a frente/, /king move protects the @-pawn.*kings facing each other/)
      const [black, white, gap] = explain(/reyes quedan en @ y @, con @ entre ellos.*negras tienen la oposición.*mover a las blancas/,
        /kings stand on @ and @ with @ between them.*Black has the opposition and White is to move/)
      played('Ke5')
      const b = at(1).has(black,'k').has(white,'K').vacant(gap).has(pawn,'p')
        .controls(black,pawn,gap).controls(white,gap)
      assert.equal(black[0], white[0])
      assert.equal(gap[0], black[0])
      assert.equal(Number(black[1]) - Number(white[1]), 2)
      assert.equal(b.turn(),'w')
    }
  }
}
