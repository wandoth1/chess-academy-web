import { Chess } from './vendor/chess.js'
import { automaticEnd, endings, key, lookup, names, sanEs } from './game.js'
import { tr } from './language.js'

const kingOf = (b, color) => b.findPiece({color,type:'k'})[0]
const article = type => tr('qr'.includes(type)?'la ':'el ','the ') + names[type]
const at = (b, square) => article(b.get(square).type)+tr(' de ',' on ')+square
const upper = text => text[0].toUpperCase()+text.slice(1)
const central = ['e4','d4','e5','d5']
const victim = m => m.isEnPassant()?m.to[0]+m.from[1]:m.to

// chess.js presupone que los derechos especiales de la FEN son coherentes
// con sus piezas. No describir una torre o un peón inexistentes.
function validRights(b,fen) {
  // fen() ya simula la captura al paso. Primero hay que validar la FEN recibida.
  const [,,rights='-',ep='-',half='0']=fen.trim().split(/\s+/)
  const has=(s,color,type)=>b.get(s)?.color===color && b.get(s).type===type
  for(const [color,rank,short,long] of [['w','1','K','Q'],['b','8','k','q']]) {
    if((rights.includes(short)||rights.includes(long)) && !has('e'+rank,color,'k')) return false
    if(rights.includes(short) && !has('h'+rank,color,'r')) return false
    if(rights.includes(long) && !has('a'+rank,color,'r')) return false
  }
  if(ep==='-') return true
  const [color,to,from]=b.turn()==='w'?['b','5','7']:['w','4','2']
  return half==='0' && !b.get(ep) && has(ep[0]+to,color,'p') && !b.get(ep[0]+from)
}

// Siempre se simula el intento sobre su posición original y con el historial
// real. La FEN por sí sola no acredita una quíntuple repetición.
function position(fen, uci, {historyKeys}={}) {
  if (typeof fen!=='string') return
  let before
  try {before=new Chess(fen)} catch {return}
  if (!validRights(before,fen)) return
  const keys=historyKeys==null || (Array.isArray(historyKeys)&& !historyKeys.length)?[key(before)]:historyKeys
  if (!Array.isArray(keys) || keys.at(-1)!==key(before)) return
  const us=before.turn(), them=us==='w'?'b':'w'
  const king=kingOf(before,them)
  if (before.isAttacked(king,us)) return
  const terminal=automaticEnd(before,keys)
  if (terminal) return {terminal}
  if (typeof uci!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return
  const m=lookup(before,uci)
  if (!m) return
  const b=new Chess(m.after)
  const trail=[...keys,key(b)]
  const end=automaticEnd(b,trail)
  const replies=end?[]:b.moves({verbose:true})
  const mate=replies.find(r=>r.san.endsWith('#'))
  return {before,b,m,us,them,king,trail,end,replies,mate}
}

const warning = mate => tr('El rival puede dar mate en una jugada con ','Your opponent can give checkmate in one with ')+sanEs(mate.san)+'.'

export function threatAfter(fen,uci,options) {
  const x = position(fen,uci,options)
  return x?.mate ? warning(x.mate) : null
}

// Only called after the legal move generator has rejected this destination.
// Explain the first rule that prevents the move, without showing the answer.
export function illegalDestination(b,from,to) {
  const {color,type}=b.get(from), target=b.get(to)
  if(target?.color===color) return tr('Ya tienes una pieza en '+to+'.','You already have a piece on '+to+'.')
  const dx=to.charCodeAt(0)-from.charCodeAt(0),dy=Number(to[1])-Number(from[1])
  const file=Math.abs(dx),rank=Math.abs(dy),distance=Math.max(file,rank)
  const straight=!file||!rank,diagonal=file===rank
  const blocked=sq=>tr('La pieza de '+sq+' bloquea el camino.','The piece on '+sq+' blocks the way.')
  if(type==='n' && file*rank!==2)
    return tr('El caballo salta en L, dos casillas en una dirección y una hacia un lado.',
      'A knight moves in an L, two squares in one direction and one to the side.')
  if(type==='p') {
    const advance=color==='w'?dy:-dy
    if(advance<=0 || file>1 || (file && advance!==1))
      return tr('El peón avanza de frente y captura una casilla en diagonal hacia delante.',
        'A pawn advances straight ahead and captures one square diagonally forward.')
    if(file && !target && b.fen({forceEnpassantSquare:true}).split(' ')[3]!==to)
      return tr('El peón va en diagonal para capturar. Aquí no hay captura en '+to+'.',
        'Pawns move diagonally to capture. There is no capture on '+to+'.')
    if(!file && target) return tr('El peón no puede capturar de frente.','A pawn cannot capture straight ahead.')
    if(advance>2 || (advance===2 && from[1]!== (color==='w'?'2':'7')))
      return tr('El peón avanza una casilla. Solo en su primer movimiento puede avanzar dos.',
        'A pawn moves one square forward. Only its first move can be two squares.')
  }
  if(type==='k' && distance>1) {
    if((from==='e1'||from==='e8') && !rank && file===2)
      return tr('Aquí no puedes enrocar. Revisa los derechos de enroque, el camino y las casillas atacadas.',
        'You cannot castle here. Check castling rights, the path and the attacked squares.')
    return tr('Salvo al enrocar, el rey se mueve una sola casilla.','Except when castling, the king moves one square.')
  }
  if(type==='r' && !straight) return tr('La torre se mueve en línea recta por filas o columnas.',
    'A rook moves along a rank or file.')
  if(type==='b' && !diagonal) return tr('El alfil solo se mueve en diagonal.','A bishop only moves diagonally.')
  if(type==='q' && !straight && !diagonal) return tr('La dama se mueve por filas, columnas o diagonales.',
    'A queen moves along ranks, files or diagonals.')
  if(type!=='n') {
    for(let i=1;i<distance;i++) {
      const sq=String.fromCharCode(from.charCodeAt(0)+i*Math.sign(dx))+(Number(from[1])+i*Math.sign(dy))
      if(b.get(sq)) return blocked(sq)
    }
  }
  return tr('Tu rey quedaría en jaque.','Your king would be in check.')
}

// A legal alternative can be good chess and still be outside this guided line.
export function lessonRetry(id,m,answer) {
  const after=new Chess(m.after)
  if(after.isStalemate())
    return tr('Serían tablas por ahogado. El rival no está en jaque y no tiene ninguna jugada legal.',
      'That would be stalemate. Your opponent is not in check and has no legal moves.')
  if(after.isInsufficientMaterial())
    return tr('Serían tablas por material insuficiente. Con las piezas que quedan nadie puede dar mate.',
      'That would be a draw by insufficient material. Neither side can mate with the remaining pieces.')
  if(id==='caballo' && m.piece==='n') {
    const queen=after.get('d5')
    if(queen?.type==='q' && queen.color!==m.color && !after.attackers('d5',m.color).includes(m.to))
      return tr('Desde '+m.to+' el caballo no ataca a la dama de d5.',
        'From '+m.to+' the knight does not attack the queen on d5.')
  }
  if(id==='primera-jugada' && answer.lan==='e2e4')
    return tr('En este paso practicamos el avance de dos casillas del peón de e2.',
      'This step practises moving the e2 pawn two squares.')
  if(id==='primera-captura' && !m.captured)
    return tr('Aquí el objetivo es capturar en diagonal con el peón de e4.',
      'Here the goal is a diagonal capture with the e4 pawn.')
  if(answer.san.endsWith('#') && !m.san.endsWith('#'))
    return tr('Esta jugada no da mate. Busca una que termine la partida.','This move is not checkmate. Look for one that ends the game.')
  if(id==='intercambios' && m.captured) {
    if(m.piece!==answer.piece)
      return tr('En este paso la captura se hace con '+article(answer.piece)+'.',
        'In this step, capture with '+article(answer.piece)+'.')
    if(m.piece==='b' && m.captured==='b')
      return tr('Los dos alfiles valen unos 3 puntos cada uno. Busca una pieza de mayor valor.',
        'The two bishops are worth about 3 points each. Look for a more valuable piece.')
    if(m.piece==='n' && m.captured==='p')
      return tr('El peón vale 1 punto y el caballo unos 3. Busca una pieza de valor similar al caballo.',
        'A pawn is worth 1 point and a knight about 3. Look for a piece of similar value to the knight.')
  }
  if(id==='sin-defensa' && m.captured==='n') {
    const reply=after.moves({verbose:true}).find(r=>r.to===m.to && r.captured)
    if(reply) return tr('Ese caballo tiene defensa. El rival podría recapturar con ',
      'That knight is defended. Your opponent could recapture with ')+sanEs(reply.san)+'.'
  }
  if(id!=='intercambios' && answer.san.endsWith('+') && !after.inCheck())
    return tr('Esta jugada no da jaque. Prueba una que ataque al rey rival.',
      'This move does not give check. Try one that attacks the opposing king.')
  if(answer.isKingsideCastle() || answer.isQueensideCastle())
    return tr('Practica el enroque del lado indicado. Mueve el rey dos casillas hacia la torre.',
      'Practise castling on the indicated side. Move the king two squares towards the rook.')
  if(answer.isEnPassant() && !m.isEnPassant())
    return tr('Esta vez se trata de capturar al paso. El peón rival acaba de avanzar dos casillas.',
      'This time the goal is an en passant capture. The opposing pawn just advanced two squares.')
  if(answer.promotion && !m.promotion)
    return tr('Esta jugada no corona un peón. Intenta llegar a la última fila.',
      'This move does not promote a pawn. Try reaching the last rank.')
  if(answer.captured && !m.captured)
    return tr('Esta jugada no captura nada. Busca la captura que pide el paso.',
      'This move makes no capture. Look for the capture in the goal.')
  if(answer.captured && answer.captured!==m.captured)
    return tr('Has capturado '+article(m.captured)+'. Prueba una captura distinta.',
      'You captured '+article(m.captured)+'. Try a different capture.')
  if(answer.piece!==m.piece)
    return tr('Has movido '+article(m.piece)+'. Prueba con '+article(answer.piece)+'.',
      'You moved '+article(m.piece)+'. Try using '+article(answer.piece)+'.')
  if(answer.isBigPawn() && !m.isBigPawn())
    return tr('Has avanzado una casilla. Prueba con un avance de dos casillas.',
      'You advanced one square. Try a two-square advance.')
  return null
}

// Solo se muestra una respuesta legal del rival al intento. No recibimos
// ninguna solución ni buscamos cuál debería ser la jugada del alumno.
export function wrongAttempt(fen,uci,options) {
  const x=position(fen,uci,options)
  if (!x?.replies?.length) return null
  const {before,b,m,replies,mate,them}=x
  const prefix=tr('Tras ','After ')+sanEs(m.san)+', '
  const show=(r,text)=>({text:prefix+text,marks:[r.from,r.to]})
  if (mate) return show(mate,warning(mate).replace(/^./,s=>s.toLowerCase()))
  const check=b.inCheck()
  const capture=replies.find(r=>r.captured && victim(r)===m.to)
    ??(check ? replies.find(r=>r.captured) : replies.find(r=>r.captured &&
      'qrbn'.includes(r.captured) && !before.attackers(r.to,them).includes(r.from)))
  if (capture) {
    const target=at(b,victim(capture)), move=sanEs(capture.san)
    return show(capture,tr(
      'el rival puede capturar '+(capture.isEnPassant()?'al paso ':'')+target+' con '+move+'.',
      'your opponent can take '+target+(capture.isEnPassant()?' en passant':'')+' with '+move+'.'))
  }
  if (!check) return null
  const r=replies.find(r=>r.piece!=='k')??replies[0]
  if (r.piece==='k') return show(r,tr('el rey rival puede escapar a ','the opposing king can escape to ')+r.to+' ('+sanEs(r.san)+').')
  return show(r,tr('el rival puede bloquear el jaque con ','your opponent can block the check with ')+sanEs(r.san)+'.')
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

// Una captura prometida tras un jaque debe ser legal en todas las ramas,
// incluidas las defensas que dan un jaque de vuelta o acaban la partida.
function canAlwaysTake(x,from,target) {
  if (!x.b.inCheck() || !x.replies.length || x.replies.length>8) return false
  return x.replies.every(r=>{
    const next=new Chess(r.after)
    if (r.from===target || automaticEnd(next,[...x.trail,key(next)])) return false
    return next.get(target)?.color===x.them && !!lookup(next,from+target)
  })
}

function tactic(x,show) {
  const {before,b,m,us,them,king,replies}=x
  const checkers=b.attackers(king,us)
  const moved=b.get(m.to)
  // El indicador lo determina el tablero, nunca el texto de una traducción.
  const motif=(...args)=>({...show(...args),tactic:true})
  if (checkers.length===2 && replies.every(r=>r.piece==='k')) {
    const [a,c]=checkers.map(s=>at(b,s))
    return motif(tr('Jaque doble. '+upper(a)+' y '+c+' dan jaque a la vez. El rival tiene que mover el rey.',
      'Double check. '+upper(a)+' and '+c+' both give check. The king has to move.'),
      tr('¿Cómo podrías dar jaque con dos piezas a la vez?','How could you give check with two pieces at once?'),king)
  }
  if (m.captured && !m.isEnPassant()) {
    for (const defender of b.attackers(m.to,them)) {
      const p=pin(b,king,defender)
      if (p?.shield!==defender || p.line.includes(m.to) ||
          replies.some(r=>r.from===defender && r.to===m.to)) continue
      return motif(tr('Clavada absoluta. Si '+at(b,defender)+' capturara en '+m.to+
        ', dejaría a su rey en jaque por '+at(b,p.attacker)+'.',
        'Absolute pin. If '+at(b,defender)+' took on '+m.to+', '+at(b,p.attacker)+' would give check.'),
        tr('¿Qué defensor no puede apartarse de la línea que protege a su rey?',
          'Which defender has to stay in line with its king?'),king,defender,p.attacker)
    }
  }
  if ('brq'.includes(moved.type) && !checkers.length) {
    const p=pin(b,king,m.to)
    if (p?.attacker===m.to) {
      return motif(tr('Clavada absoluta. '+upper(at(b,p.shield))+' no puede salir de la línea entre '+m.to+
        ' y su rey de '+king+'.','Absolute pin. '+upper(at(b,p.shield))+' cannot move off the line between '+m.to+
        ' and its king on '+king+'.'),
        tr('¿Puedes alinear una pieza de largo alcance con el rey y una pieza rival interpuesta?',
          'Can you line up a long-range piece with the king and a defender in between?'),p.shield,king)
    }
  }

  const targets=b.board().flat().filter(p=>p?.color===them && 'qrbn'.includes(p.type))
    .sort((a,b)=>'qrbn'.indexOf(a.type)-'qrbn'.indexOf(b.type))
  const ours=kingOf(b,us)
  // Una descubierta debe haber abierto un rayo real al vaciar el origen.
  for (const target of [king,...targets.map(t=>t.square)]) {
    for (const source of b.attackers(target,us)) {
      if (source===m.to || !'brq'.includes(b.get(source).type) ||
          before.get(source)?.type!==b.get(source).type) continue
      const path=ray(source,target)
      if (!path.slice(0,path.indexOf(target)).includes(m.from)) continue
      if (target!==king && pin(b,ours,source)?.shield===source) continue
      const type=target===king?tr('Jaque a la descubierta. ','Discovered check. '):tr('Ataque a la descubierta. ','Discovered attack. ')
      const effect=target===king?tr(' da jaque.',' gives check.'):tr(' ataca '+('a '+at(b,target)).replace(/^a el /,'al ')+'.',' attacks '+at(b,target)+'.')
      return motif(type+tr('Al quedar libre '+m.from+', ','With '+m.from+' clear, ')+at(b,source)+effect,
        tr('¿Qué pieza puedes apartar para despejar el camino a otra de tu color?',
          'Which piece could move out of the way to open a line for another piece?'),source,target)
    }
  }
  if (checkers.includes(m.to) && 'brq'.includes(moved.type)) {
    const beyond=ray(m.to,king)
    const target=beyond.slice(beyond.indexOf(king)+1).find(s=>b.get(s))
    if (targets.some(p=>p.square===target) && canAlwaysTake(x,m.to,target)) {
      return motif(tr('Enfilada. Tras cualquier respuesta al jaque, '+at(b,m.to)+' puede capturar '+at(b,target)+'.',
        'Skewer. After any reply to the check, '+at(b,m.to)+' can take '+at(b,target)+'.'),
        tr('¿Qué pieza está detrás del rey si das jaque a lo largo de la misma línea?',
          'If you give check along a line, which piece is behind the king?'),king,target)
    }
  }

  const attacked=targets.filter(t=>b.attackers(t.square,us).includes(m.to))
  if (checkers.includes(m.to)) {
    const other=attacked.find(t=>canAlwaysTake(x,m.to,t.square))
    if (other) {
      const name=moved.type==='n'?tr('Horquilla. ','Fork. '):tr('Ataque doble. ','Double attack. ')
      return motif(name+upper(at(b,m.to))+tr(' da jaque y puede capturar '+at(b,other.square)+' tras cualquier defensa.',
        ' gives check and can take '+at(b,other.square)+' after any reply.'),
        tr('¿Puedes dar jaque y atacar otra pieza rival con la misma jugada?',
          'Can you give check and attack another piece with the same move?'),king,other.square)
    }
  } else if (attacked.length>=2 && 'np'.includes(moved.type) &&
      !b.isAttacked(m.to,them) && pin(b,ours,m.to)?.shield!==m.to) {
    const [a,c]=attacked
    return motif(tr('Horquilla. '+upper(at(b,m.to))+' ataca a la vez '+at(b,a.square)+' y '+at(b,c.square)+'.',
      'Fork. '+upper(at(b,m.to))+' attacks both '+at(b,a.square)+' and '+at(b,c.square)+'.'),
      tr('¿Qué dos piezas rivales puedes atacar a la vez con una sola pieza?',
        'Which two opposing pieces could one piece attack at the same time?'),a.square,c.square)
  }
  if (checkers.length) {
    let detail=tr('Compara las '+replies.length+' respuestas legales al jaque.','Compare the '+replies.length+' legal replies to the check.')
    if (replies.length===1) {
      const answer=replies[0]
      detail=(answer.piece==='k'?tr('El rey solo puede ir a ','The king can only move to '):
        answer.captured?tr('La única defensa es capturar en ','The only defense is to capture on '):
        tr('El rival solo puede bloquear el jaque en ','The only defense is to block the check on '))+answer.to+'.'
    }
    return {...show(detail,tr('¿Qué jaques puedes dar y qué respuestas tendría el rival?',
      'Which checks could you give, and how could your opponent respond?'),king),extra:replies.length===1}
  }
}

// Se informa de cambios comprobables en el tablero. Una casilla atacada
// geométricamente no demuestra que la captura sea legal.
function quiet(x,show) {
  const {before,b,m,us,them,replies,trail}=x
  const king=kingOf(b,us)
  const subject=at(before,m.from)
  // Only movement describes the origin. New blocks, attacks and defences describe the destination.
  const placed=at(b,m.to)
  const pieces=b.board().flat().filter(p=>p && p.square!==m.to)
  const friends=pieces.filter(p=>p.color===us && p.type!=='k')
  const controls=sq=>b.attackers(sq,us).includes(m.to) && !before.attackers(sq,us).includes(m.from)
  const pinned=pin(b,king,m.to)?.shield===m.to
  const targets=pieces.filter(p=>p.color===them && controls(p.square))
  const target=[...'qrbnp'].map(t=>targets.find(p=>p.type===t)).find(Boolean)
  const source=before.attackers(m.from,them)[0]
  const retreat=source && !b.isAttacked(m.to,them) && !replies.some(r=>r.isEnPassant() && victim(r)===m.to)
  const center=central.filter(s=>s!==m.from && controls(s)).slice(0,2).sort().join(tr(' y ',' and '))
  const opening=pieces.filter(p=>'qbrn'.includes(p.type)).length>=6
  const lesson=(text,question,...marks)=>({...show(upper(text),question,...marks),effect:text})

  if (retreat && m.piece!=='p') {
    const attacker=at(before,source)
    return lesson(tr(subject+' se aparta del ataque '+('de '+attacker).replace(/^de el /,'del ')+'.',
      subject+' moves out of the attack from '+attacker+'.'),
      tr('¿Qué pieza está bajo ataque y adónde puedes retirarla?',
        'Which piece is under attack, and where could it retreat?'),source)
  }

  for (const p of friends) {
    const from=before.attackers(p.square,them).find(s=>!b.attackers(p.square,them).includes(s))
    if (from) {
      const attacker=at(b,from)
      return lesson(tr(placed+' corta el ataque '+('de '+attacker).replace(/^de el /,'del ')+' sobre '+p.square+'.',
        placed+' blocks the attack from '+attacker+' on '+p.square+'.'),
        tr('¿Cómo podrías interrumpir la línea de ataque '+('de '+attacker).replace(/^de el /,'del ')+'?',
          'How could you block the attack from '+attacker+'?'),from,p.square)
    }
  }

  if (!pinned && target && target.type!=='p') {
    const other=at(b,target.square)
    const advance=m.piece==='p'
    return lesson(tr((advance?subject:placed)+(advance?' avanza y ataca ':' ataca ')+('a '+other).replace(/^a el /,'al ')+'.',
      (advance?subject:placed)+(advance?' advances and attacks ':' attacks ')+other+'.'),
      tr('¿Cómo podrías atacar '+('a '+other).replace(/^a el /,'al ')+'?', 'How could you attack '+other+'?'),target.square)
  }

  if (m.piece==='p' && b.attackers(m.from,us).includes(king)) {
    for (const check of replies.filter(r=>r.san.endsWith('+'))) {
      const next=new Chess(check.after)
      if (automaticEnd(next,[...trail,key(next)])) continue
      const escape=lookup(next,king+m.from)
      if (escape) {
        const note=tr('Si el rival da jaque con '+sanEs(check.san)+', puedes responder '+sanEs(escape.san)+
          '. La casilla '+m.from+' acaba de quedar libre.',
          'If your opponent plays '+sanEs(check.san)+', you can answer with '+sanEs(escape.san)+'. The move has just cleared '+m.from+'.')
        return {...show(note,tr('¿Qué salida puedes abrir para tu rey si el rival da jaque?',
          'How could you make an escape square for your king in case of check?'),king),extra:true,
          effect:tr(subject+' deja libre '+m.from+' como posible salida para el rey.',
            subject+' frees '+m.from+' as a possible escape square for the king.')}
      }
    }
  }
  if (!pinned) {
    const supported=friends.find(p=>controls(p.square) && b.isAttacked(p.square,them))
    if (supported) {
      return lesson(tr(placed+' protege '+at(b,supported.square)+', que está bajo ataque.',
        placed+' defends '+at(b,supported.square)+', which is under attack.'),
        tr('¿Qué pieza bajo ataque necesita apoyo?', 'Which piece under attack could use some support?'),supported.square)
    }
  }

  if (!pinned && target && !(opening && m.piece==='p' && center)) {
    const other=at(b,target.square)
    return lesson(tr(placed+' ataca '+('a '+other).replace(/^a el /,'al ')+'.',placed+' attacks '+other+'.'),
      tr('¿Cómo podrías atacar '+('a '+other).replace(/^a el /,'al ')+'?', 'How could you attack '+other+'?'),target.square)
  }
  if (retreat) {
    return lesson(tr(subject+' se aparta del ataque desde '+source+'.', subject+' moves out of the attack from '+source+'.'),
      tr('¿Qué peón está bajo ataque?', 'Which pawn is under attack?'),source)
  }
  if (!opening) return
  const question=tr('¿Qué pieza puedes usar para controlar el centro?', 'Which piece could help you control the center?')
  if (center) {
    const effect=tr(subject+' va a '+m.to+(m.piece==='p'?', disputa el centro y controla ':' y controla ')+center+'.',
      subject+' moves to '+m.to+(m.piece==='p'?' and challenges for the center by controlling ':' and controls ')+center+'.')
    const note=central.includes(m.to)?tr('Ocupa '+m.to+', una de las cuatro casillas centrales.',
      'It occupies '+m.to+', one of the four central squares.'):upper(effect)
    return {...show(note,question),effect}
  }
  if (central.includes(m.to)) return lesson(tr(placed+' ocupa el centro.',placed+' takes a central square.'),question)
}

function explain(x) {
  const {before,b,m,us,them,king,end,mate,replies}=x
  const show=(note,text,...squares)=>({
    note,question:{text,squares:squares.filter(s=>s!==m.from && s!==m.to)}
  })
  if (mate) return show(warning(mate),tr('¿Qué jaque decisivo podría dar el rival después de esa idea?',
    'What decisive check could your opponent give after that move?'),kingOf(before,us))
  if (end==='checkmate') {
    const checker=b.attackers(king,us)[0]
    const support=b.attackers(checker,us)[0]
    const adjacent=b.attackers(checker,them).includes(king)
    const detail=support && adjacent ?
      upper(at(b,support))+tr(' protege '+checker+'. El rey rival no puede capturar allí.',
        ' guards '+checker+'. The opposing king cannot capture there.') :
      tr('El rey no puede escapar y ninguna otra jugada resuelve el jaque.',
        'The king cannot escape and no other move gets it out of check.')
    return show(detail,tr('¿Qué jaque deja al rey sin escapatoria y no se puede bloquear ni neutralizar con una captura?',
      'Which check leaves the king no escape and cannot be blocked or stopped by a capture?'),king)
  }
  if (end) return show(endings[end],end==='stalemate'?
    tr('¿Qué ocurre si el rival no está en jaque y no tiene ninguna jugada legal?',
      'What happens if your opponent has no legal move and is not in check?'):
    tr('¿Qué regla de tablas conviene comprobar en esta posición?', 'Which draw rule should you check here?'),king)

  const result=tactic(x,show)
  if (result) return result
  if (m.promotion) {
    const alternatives=before.moves({square:m.from,verbose:true}).filter(v=>v.to===m.to && v.promotion!==m.promotion)
    const draw=alternatives.find(v=>new Chess(v.after).isStalemate())
    if (draw) return show(tr('Coronar en '+names[draw.promotion]+' habría ahogado al rival. Con '+names[m.promotion]+' aún puede mover.',
      'Promoting to a '+names[draw.promotion]+' would have caused stalemate. After promotion to a '+names[m.promotion]+', your opponent still has a move.'),
      tr('Antes de coronar, ¿qué pieza dejaría al rey rival sin jugadas y sin jaque?', 'Which promotion would cause stalemate?'),king)
    return show(tr('El peón se convierte en '+names[m.promotion]+'. Ahora se mueve como esa pieza.',
      'The pawn becomes a '+names[m.promotion]+' and now moves like one.'),
      tr('Si un peón llega al otro extremo, ¿qué diferencia haría cada promoción?',
        'When a pawn reaches the last rank, how would each promotion change the position?'),king)
  }
  if (m.isEnPassant()) return show(tr('La oportunidad de capturar al paso solo dura un turno.',
    'The chance to capture en passant lasts just one turn.'),
    tr('¿Qué peón rival acaba de avanzar dos casillas y podría capturarse al paso?',
      'Which enemy pawn just advanced two squares and could be taken en passant?'),victim(m))
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    return show(tr('El rey ha recorrido dos casillas sin pasar por ninguna casilla atacada.',
      'The king moved two squares without crossing an attacked square.'),
      tr('¿Qué jugada de rey también pone una torre en movimiento?', 'Which king move also moves a rook?'))
  }
  if (m.captured) {
    const recapture=replies.find(r=>r.captured && r.to===m.to)
    if (recapture) return {...show(tr('El rival puede recapturar con '+sanEs(recapture.san)+'. Cuenta las piezas que salen del tablero en ese cambio.',
      'Your opponent can take back with '+sanEs(recapture.san)+'. Count the pieces that come off the board in this exchange.'),
      tr('Si capturas, ¿qué pieza rival puede recapturar? ¿Qué material quedaría después?',
        'If you capture, which piece can take back? What material would be left?')),extra:true}
    const defended=before.isAttacked(m.to,them)
    const detail=defended?tr('Tras la captura','After the capture,'):
      upper(at(before,m.to))+tr(' estaba sin defensa y',' was undefended and')
    return show(detail+tr(' no hay recaptura legal en ',' there is no legal recapture on ')+m.to+'.',
      tr('¿Qué captura puedes hacer sin que el rival pueda recapturar en la misma casilla?',
        'Which capture leaves your opponent unable to take back on the same square?'))
  }
  if (before.inCheck()) return show(tr('El jaque queda resuelto. El rey de '+kingOf(b,us)+' ya no está bajo ataque.',
    'The king on '+kingOf(b,us)+' is out of check.'),
    tr('¿Puedes mover el rey, cubrir la línea del jaque o capturar al atacante?',
      'Could you move the king, block the check or take the attacker?'),kingOf(before,us))
  return quiet(x,show) || show('',tr('Compara dos jugadas. ¿Qué jaques, capturas o amenazas tendría el rival tras cada una?',
    'Compare two moves. What checks, captures or threats could your opponent play after each one?'))
}

// Compartimos las jugadas ya comprobadas para que ambas capas expliquen la
// misma posición y no necesiten volver a generar todas las respuestas.
export function inspectMove(fen,uci,options) {
  const x=position(fen,uci,options)
  return x?.m?{...x,...explain(x)}:x
}

export function guidedQuestion(fen,uci,options) {
  return inspectMove(fen,uci,options)?.question ??
    {text:tr('¿Qué jugadas legales tienes en esta posición?', 'What legal moves do you have in this position?'),squares:[]}
}

export function teachingNote(fen,uci,options) {
  return inspectMove(fen,uci,options)?.note ?? ''
}
