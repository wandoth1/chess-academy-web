import { Chess } from './vendor/chess.js'
import { automaticEnd, endings, key, lookup, names, sanEs } from './game.js'

const kingOf = (b, color) => b.findPiece({color,type:'k'})[0]
const article = type => (type==='r' || type==='q' ? 'la ' : 'el ') + names[type]
const at = (b, square) => article(b.get(square).type)+' de '+square
const upper = text => text[0].toUpperCase()+text.slice(1)
const central = ['e4','d4','e5','d5']

// Siempre analizamos la posición anterior al intento. No cambiamos de turno
// artificialmente. La FEN no basta para deducir una quíntuple repetición.
function position(fen, uci, {historyKeys}={}) {
  if (typeof fen!=='string' || typeof uci!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return
  let before
  try { before = new Chess(fen) } catch { return }
  const keys = historyKeys ?? [key(before)]
  if (automaticEnd(before, keys)) return
  const us = before.turn(), them = us==='w'?'b':'w'
  const king = kingOf(before, them)
  if (before.isAttacked(king,us)) return
  const m = lookup(before,uci)
  if (!m) return
  const b = new Chess(m.after)
  const trail = [...keys,key(b)]
  const end = automaticEnd(b,trail)
  const replies = end ? [] : b.moves()
  const mate = replies.find(s => s.endsWith('#'))
  return {before,b,m,us,them,king,trail,end,replies,mate}
}

const warning = mate => 'El rival puede dar mate en una jugada con '+sanEs(mate)+'.'

export function threatAfter(fen,uci,options) {
  const x = position(fen,uci,options)
  return x?.mate ? warning(x.mate) : null
}

// Casillas posteriores a "from" en la dirección de "towards", hasta el borde.
function ray(from,towards) {
  const dx = towards.charCodeAt(0)-from.charCodeAt(0)
  const dy = Number(towards[1])-Number(from[1])
  if ((!dx && !dy) || (dx && dy && Math.abs(dx)!==Math.abs(dy))) return []
  const squares = []
  let file=from.charCodeAt(0), rank=Number(from[1])
  for (;;) {
    file+=Math.sign(dx)
    rank+=Math.sign(dy)
    if (file<97 || file>104 || rank<1 || rank>8) return squares
    squares.push(String.fromCharCode(file)+rank)
  }
}

// Primera pieza de su bando entre el rey y una pieza rival de largo alcance.
// Una pieza clavada puede moverse por la línea, incluso capturar al atacante.
function pin(b,king,towards) {
  const color = b.get(king).color
  const path = ray(king,towards)
  const [shield,attacker] = path.filter(s => b.get(s))
  if (!attacker || b.get(shield).color!==color || b.get(attacker).color===color) return
  const straight = king[0]===attacker[0] || king[1]===attacker[1]
  if (!(straight?'rq':'bq').includes(b.get(attacker).type)) return
  return {shield,attacker,line:path.slice(0,path.indexOf(attacker)+1)}
}

// El ataque a una pieza no demuestra por sí solo que pueda capturarse. En
// jaques con pocos recursos comprobamos la captura tras cada respuesta rival.
function canAlwaysTake(x,from,target) {
  if (!x.b.inCheck() || !x.replies.length || x.replies.length>8) return false
  return x.replies.every(san => {
    const next = new Chess(x.b.fen())
    next.move(san)
    if (automaticEnd(next,[...x.trail,key(next)])) return false
    return next.get(target)?.color===x.them && !!lookup(next,from+target)
  })
}

function tactic(x,show) {
  const {before,b,m,us,them,king,replies} = x
  const checkers = b.attackers(king,us)
  const moved = b.get(m.to)
  if (checkers.length===2 && replies.every(san=>san.startsWith('K'))) {
    return show('Jaque doble desde '+checkers.join(' y ')+'. El rival tiene que mover el rey.',
      '¿Cómo podrías dar jaque con dos piezas a la vez?',king)
  }
  // Una captura aparentemente defendida. Exigimos un rayo concreto y que
  // la recaptura apartase de ese rayo a la pieza que protege a su propio rey.
  if (m.captured && !m.isEnPassant()) {
    for (const defender of b.attackers(m.to,them)) {
      const p = pin(b,king,defender)
      if (p?.shield!==defender || p.line.includes(m.to) ||
          b.moves({square:defender,verbose:true}).some(r=>r.to===m.to)) continue
      return show('Clavada absoluta. Si '+at(b,defender)+' capturara en '+m.to+
        ', dejaría a su rey en jaque por '+at(b,p.attacker)+'.',
        '¿Qué defensor no puede apartarse de la línea que protege a su rey?',king,defender,p.attacker)
    }
  }
  if ('brq'.includes(moved.type) && !checkers.length) {
    const p = pin(b,king,m.to)
    if (p?.attacker===m.to) {
      return show('Clavada absoluta. '+upper(at(b,p.shield))+' no puede salir de la línea entre '+m.to+
        ' y su rey de '+king+'.',
        '¿Puedes alinear una pieza de largo alcance con el rey y una pieza rival interpuesta?',p.shield,king)
    }
  }

  const targets = b.board().flat().filter(p => p?.color===them && 'qrbn'.includes(p.type))
  const ours = kingOf(b,us)
  // Una descubierta debe haber abierto un rayo real al vaciar el origen.
  for (const target of [king,...targets.map(t=>t.square)]) {
    for (const source of b.attackers(target,us)) {
      if (source===m.to || !'brq'.includes(b.get(source).type) ||
          before.get(source)?.type!==b.get(source).type) continue
      const path = ray(source,target)
      if (!path.slice(0,path.indexOf(target)).includes(m.from)) continue
      if (target!==king && pin(b,ours,source)?.shield===source) continue
      const note = target===king ? 'Jaque a la descubierta. ' : 'Ataque a la descubierta. '
      return show(note+'Al quedar libre '+m.from+', '+at(b,source)+' apunta a la casilla '+target+'.',
        '¿Qué pieza puedes apartar para despejar el camino a otra de tu color?',source,target)
    }
  }

  if (checkers.includes(m.to) && 'brq'.includes(moved.type)) {
    const beyond = ray(m.to,king)
    const target = beyond.slice(beyond.indexOf(king)+1).find(s=>b.get(s))
    if (targets.some(p=>p.square===target) && canAlwaysTake(x,m.to,target)) {
      return show('Enfilada. Tras cualquier respuesta al jaque, '+at(b,m.to)+' puede capturar '+at(b,target)+'.',
        '¿Qué pieza está detrás del rey si das jaque a lo largo de la misma línea?',king,target)
    }
  }
  const attacked = targets.filter(t => b.attackers(t.square,us).includes(m.to))
  if (checkers.includes(m.to)) {
    const other = attacked.find(t=>canAlwaysTake(x,m.to,t.square))
    if (other) {
      return show((moved.type==='n'?'Horquilla. ':'Ataque doble. ')+upper(at(b,m.to))+
        ' da jaque y puede capturar '+at(b,other.square)+' tras cualquier defensa.',
        '¿Puedes dar jaque y atacar otra pieza rival con la misma jugada?',king,other.square)
    }
  } else if (attacked.length>=2 && 'np'.includes(moved.type) &&
      !b.isAttacked(m.to,them) && pin(b,ours,m.to)?.shield!==m.to) {
    const [a,c] = attacked
    return show('Horquilla. '+upper(at(b,m.to))+' ataca a la vez '+at(b,a.square)+' y '+at(b,c.square)+'.',
      '¿Qué dos piezas rivales puedes atacar a la vez con una sola pieza?',a.square,c.square)
  }
  if (checkers.length) {
    let detail = 'Compara las '+replies.length+' respuestas legales al jaque.'
    if (replies.length===1) {
      const answer = new Chess(b.fen()).move(replies[0])
      detail = answer.piece==='k' ? 'El rey solo puede ir a '+answer.to+'.' :
        answer.captured ? 'La única defensa es capturar en '+answer.to+'.' :
        'El rival solo puede bloquear el jaque en '+answer.to+'.'
    }
    return show(detail,
      '¿Qué jaques puedes dar y qué respuestas tendría el rival?',king)
  }
}

// Para una jugada tranquila comprobamos qué ataque empieza o termina. Solo
// afirmamos algo del tablero actual, nunca que se vaya a ganar la pieza.
function quiet(x,show) {
  const {before,b,m,us,them,replies} = x
  const king = kingOf(b,us)
  if (m.piece==='p' && b.attackers(m.from,us).includes(king)) {
    for (const check of replies.filter(s=>s.endsWith('+'))) {
      const next = new Chess(b.fen())
      next.move(check)
      const escape = lookup(next,king+m.from)
      if (escape) {
        return show('Si el rival da jaque con '+sanEs(check)+', puedes responder '+sanEs(escape.san)+
          '. La casilla '+m.from+' acaba de quedar libre.',
          '¿Qué salida puedes abrir para tu rey si el rival da jaque?',king)
      }
    }
  }
  for (const p of b.board().flat()) {
    if (!p || p.square===m.to) continue
    if (p.color===us) {
      const source = before.attackers(p.square,them).find(s=>
        'brq'.includes(before.get(s).type) && !b.attackers(p.square,them).includes(s))
      if (source) {
        return show(upper(at(b,m.to))+' corta la línea de '+at(b,source)+' hacia '+p.square+'.',
          '¿Cómo podrías interrumpir la línea de ataque de '+at(b,source)+'?',source,p.square)
      }
    } else if (b.attackers(p.square,us).includes(m.to) &&
        !before.attackers(p.square,us).includes(m.from) && pin(b,king,m.to)?.shield!==m.to) {
      return show('Desde '+m.to+', '+article(m.piece)+' apunta a la casilla '+p.square+'. ¿Cómo podría responder el rival?',
        '¿Qué pieza tuya podría atacar '+at(b,p.square)+'?',p.square)
    }
  }
  if (central.includes(m.to)) return show('La pieza ocupa '+m.to+', una de las cuatro casillas centrales.',
    '¿Qué pieza puedes llevar a una de las cuatro casillas centrales?')
}

function explain(x) {
  const {before,b,m,us,them,king,end,mate,replies} = x
  // La pregunta no da la jugada. Solo resalta objetivos o piezas de apoyo.
  const show = (note,text,...squares) => ({
    note,question:{text,squares:squares.filter(s => s!==m.from && s!==m.to)}
  })
  if (mate) return show(warning(mate),'¿Qué jaque decisivo podría dar el rival después de esa idea?',kingOf(before,us))
  if (end==='checkmate') {
    const checker = b.attackers(king,us)[0]
    const support = b.attackers(checker,us)[0]
    const adjacent = b.attackers(checker,them).includes(king)
    const detail = support && adjacent ?
      upper(at(b,support))+' protege '+checker+'. El rey rival no puede capturar allí.' :
      'El rey no puede escapar y ninguna otra jugada resuelve el jaque.'
    return show(detail,
      '¿Qué jaque deja al rey sin escapatoria y no se puede bloquear ni neutralizar con una captura?',king)
  }
  if (end) return show(endings[end],
    end==='stalemate'?'¿Qué ocurre si el rival no está en jaque y no tiene ninguna jugada legal?':
      '¿Qué regla de tablas conviene comprobar en esta posición?',king)

  const result = tactic(x,show)
  if (result) return result
  if (m.promotion) {
    const alternatives = before.moves({square:m.from,verbose:true}).filter(v=>v.to===m.to && v.promotion!==m.promotion)
    const draw = alternatives.find(v=>new Chess(v.after).isStalemate())
    if (draw) return show('Coronar en '+names[draw.promotion]+' habría ahogado al rival. Con '+names[m.promotion]+' aún puede mover.',
      'Antes de coronar, ¿qué pieza dejaría al rey rival sin jugadas y sin jaque?',king)
    return show('El peón se convierte en '+names[m.promotion]+'. Ahora se mueve como esa pieza.',
      'Si un peón llega al otro extremo, ¿qué diferencia haría cada promoción?',king)
  }
  if (m.isEnPassant()) return show('La oportunidad de capturar al paso solo dura un turno.',
    '¿Qué peón rival acaba de avanzar dos casillas y podría capturarse al paso?',m.to[0]+m.from[1])
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    return show('El rey ha recorrido dos casillas sin pasar por ninguna casilla atacada.',
      '¿Qué jugada de rey también pone una torre en movimiento?')
  }
  if (m.captured) {
    const recapture = replies.find(s=>s.includes('x'+m.to))
    if (recapture) return show('El rival puede recapturar con '+sanEs(recapture)+'. Cuenta las piezas que salen del tablero en ese cambio.',
      'Si capturas, ¿qué pieza rival puede recapturar? ¿Qué material quedaría después?')
    const defended = before.isAttacked(m.to,them)
    const detail = defended ? 'Tras la captura' : upper(article(m.captured))+' de '+m.to+' estaba sin defensa y'
    return show(detail+' no hay recaptura legal en '+m.to+'.',
      '¿Qué captura puedes hacer sin que el rival pueda recapturar en la misma casilla?')
  }
  if (before.inCheck()) return show('El jaque queda resuelto. El rey de '+kingOf(b,us)+' ya no está bajo ataque.',
    '¿Puedes mover el rey, cubrir la línea del jaque o capturar al atacante?',kingOf(before,us))
  return quiet(x,show) || show('', 'Compara dos jugadas. ¿Qué jaques, capturas o amenazas tendría el rival tras cada una?')
}

export function guidedQuestion(fen,uci,options) {
  const x = position(fen,uci,options)
  return x ? explain(x).question : {text:'¿Qué jugadas legales tienes en esta posición?',squares:[]}
}

export function teachingNote(fen,uci,options) {
  const x = position(fen,uci,options)
  return x ? explain(x).note : ''
}
