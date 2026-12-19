import { Chess } from './vendor/chess.js'
import { automaticEnd, endings, key, names, sanEs, sides } from './game.js'

const opposite = color => color==='w'?'b':'w'
const king = (b,color) => b.findPiece({type:'k',color})[0]
const cap = s => s[0].toUpperCase()+s.slice(1)
const validSquare = s => typeof s==='string' && /^[a-h][1-8]$/.test(s)
const joiner = new Intl.ListFormat('es')
const list = array => joiner.format(array)
const unique = array => [...new Set(array)]
const article = type => 'qr'.includes(type)?'la ':'el '
const piece = (b,sq) => article(b.get(sq).type)+names[b.get(sq).type]+' de '+sq
const pieces = (b,arr) => list(arr.map(sq=>piece(b,sq)))
const capturesAt = m => m.isEnPassant()?m.to[0]+m.from[1]:m.to
const notation = m => sanEs(m.san)

function answer(text,squares=[],focus) {
  const highlights=unique([focus,...squares].filter(validSquare)).slice(0,8)
  return {text,squares:highlights,...(focus?{focus}:{})}
}

function moveList(moves) {
  const shown = moves.slice(0,5).map(notation)
  return moves.length>5 ? shown.join(', ')+' y '+(moves.length-5)+' más' : list(shown)
}

function after(x,m) {
  const board=new Chess(m.after)
  const ended=automaticEnd(board,[...x.keys,key(board)])
  return {board,ended}
}

// Nunca se cambia el turno para simular una captura. Para saber quién
// recapturaría hay que jugar la captura real y volver a generar las legales.
function recaptures(x,m) {
  const {board,ended}=after(x,m)
  return ended ? [] : board.moves({verbose:true}).filter(r=>r.captured && capturesAt(r)===m.to)
}

function material({b,end}) {
  const values={p:1,n:3,b:3,r:5,q:9,k:0}
  const total={w:0,b:0}
  for (const p of b.board().flat()) if (p) total[p.color]+=values[p.type]
  const diff=total.w-total.b
  const score=diff===0?'Ambos bandos suman '+total.w+' puntos de material.':
    'Las '+sides[diff>0?'w':'b']+' tienen '+Math.abs(diff)+' punto'+(Math.abs(diff)===1?'':'s')+
    ' más de material ('+Math.max(total.w,total.b)+' frente a '+Math.min(total.w,total.b)+').'
  return answer(score+' Cuento 1 por peón, 3 por caballo o alfil, 5 por torre y 9 por dama. '+
    (end?end:'¿Hay un jaque que cambie la situación pese a esa cuenta?'))
}

function castling(x,q) {
  const {b,turn,moves,end}=x
  if (end) return answer(end)
  const rank=turn==='w'?'1':'8'
  const marks=['e'+rank]
  function wing(short) {
    const label=short?'corto':'largo'
    const rook=(short?'h':'a')+rank
    const right=b.getCastlingRights(turn)[short?'k':'q']
    if (!right || b.get(rook)?.type!=='r' || b.get(rook).color!==turn || king(b,turn)!=='e'+rank)
      return 'No hay derecho de enroque '+label+'.'
    const castle=moves.find(m=>short?m.isKingsideCastle():m.isQueensideCastle())
    if (castle) {
      marks.push(rook,castle.to)
      return 'El enroque '+label+' es legal ('+notation(castle)+').'
    }
    const blocked=[...(short?'fg':'bcd')].map(f=>f+rank).filter(s=>b.get(s))
    if (blocked.length) {
      marks.push(...blocked)
      return 'El camino del enroque '+label+' está ocupado en '+list(blocked)+'.'
    }
    const hit=[...(short?'fg':'dc')].map(f=>f+rank).find(s=>b.isAttacked(s,opposite(turn)))
    if (!hit) return 'El enroque '+label+' no figura entre las jugadas legales.'
    const attackers=b.attackers(hit,opposite(turn))
    marks.push(hit,...attackers)
    return 'El enroque '+label+' llevaría al rey por '+hit+', bajo ataque de '+pieces(b,attackers)+'.'
  }
  if (b.inCheck()) return answer('El rey de '+king(b,turn)+' está en jaque. No se puede enrocar en jaque. '+
    '¿Cómo puedes resolverlo?',b.attackers(king(b,turn),opposite(turn)),king(b,turn))
  const plans=/\bcorto\b/.test(q)?[true]:/\blargo\b/.test(q)?[false]:[true,false]
  return answer('Mueven las '+sides[turn]+'. '+plans.map(wing).join(' '),marks)
}

function checkAnswer(x,askMoves=false) {
  const {b,turn,end,moves}=x
  const k=king(b,turn)
  const attackers=b.attackers(k,opposite(turn))
  if (b.isCheckmate()) {
    const checker=attackers[0]
    const support=b.attackers(checker,opposite(turn))
    const contact=b.attackers(checker,turn).includes(k)
    const detail=contact && support.length ? ' '+cap(pieces(b,support))+
      (support.length===1?' protege ':' protegen ')+checker+', así que el rey no puede capturar allí.' : ''
    return answer('Jaque mate. '+cap(pieces(b,attackers))+(attackers.length===1?' da':' dan')+
      ' jaque al rey de '+k+'.'+detail+' No hay respuesta legal. Ganan las '+sides[opposite(turn)]+'.',
      [...attackers,...(contact?support:[])],k)
  }
  if (end) return answer(end)
  if (askMoves) {
    const checks=moves.filter(m=>/[+#]$/.test(m.san))
    if (!checks.length) return answer('Las '+sides[turn]+' no tienen ningún jaque legal en este turno. ¿Qué capturas puedes comparar?')
    return answer('Las '+sides[turn]+' pueden dar jaque con '+moveList(checks)+'. '+
      (checks.some(m=>m.san.endsWith('#'))?'El signo # indica mate.':'¿Qué respuesta tendría el rival?'),
      checks.flatMap(m=>[m.from,m.to]))
  }
  if (!attackers.length) return answer('Ningún rey está en jaque. Mueven las '+sides[turn]+'.',[],k)
  const exits=moves.length===1?'La única respuesta legal es '+notation(moves[0])+'.':
    'Puedes responder con '+moveList(moves)+'.'
  return answer('Jaque al rey de '+k+' por '+pieces(b,attackers)+'. '+exits,attackers,k)
}

function captures(x,from) {
  const {b,end,turn,moves}=x
  if (end) return answer(end)
  const all=moves.filter(m=>m.captured && (!from || m.from===from))
  if (!all.length) return answer(from?'Desde '+from+' no hay capturas legales para las '+sides[turn]+'.':
    'Las '+sides[turn]+' no tienen capturas legales en este turno. ¿Qué piezas podrías desarrollar?',[],from)
  const first=all.find(m=>m.san.endsWith('#')) || all.find(m=>m.isEnPassant()) || all[0]
  const dst=capturesAt(first)
  const detail=first.isEnPassant()?'Al paso, '+notation(first)+' retira el peón de '+dst+'.':
    notation(first)+' captura '+piece(b,dst)+'.'
  const rest=unique(all.map(capturesAt)).filter(s=>s!==dst)
  const more=rest.slice(0,3).map(s=>piece(b,s)+' ('+notation(all.find(m=>capturesAt(m)===s))+')')
  const example=more.length?' También se puede capturar '+list(more)+(rest.length>3?', entre otras piezas.':'.'):''
  const replies=recaptures(x,first)
  const hint=first.san.endsWith('#')?' Es mate.':replies.length?' Una recaptura legal es '+notation(replies[0])+'.':
    ' No hay recaptura legal en '+first.to+'.'
  return answer('Mueven las '+sides[turn]+'. '+detail+hint+example,[first.from,first.to,...rest],dst)
}

// Un ataque a una pieza propia no significa que el rival pueda tomarla
// ahora. Separamos el mapa de control del turno y de las jugadas legales.
function danger(x,unguarded=false) {
  const {b,end,turn,moves,color}=x
  if (end) return answer(end)
  const foe=opposite(color)
  if (turn===color && b.inCheck() && !unguarded) return checkAnswer(x)
  const own=b.board().flat().filter(p=>p?.color===color && p.type!=='k')
  const loose=own.filter(p=>!b.isAttacked(p.square,color)).map(p=>p.square)
  if (unguarded) {
    if (!own.length) return answer('A las '+sides[color]+' solo les queda el rey.')
    if (!loose.length) return answer('Sin contar al rey, todas las piezas de las '+sides[color]+' tienen apoyo de otra pieza.')
    const exposed=loose.filter(s=>b.isAttacked(s,foe))
    return answer('Ninguna otra pieza de las '+sides[color]+' cubre '+list(loose)+'. '+
      (exposed.length?'El rival apunta a '+list(exposed)+'. ':'')+'¿Cuáles necesitan protección de verdad?',
      [...exposed,...loose],exposed[0] || loose[0])
  }
  if (turn===foe) {
    const mate=moves.find(m=>m.san.endsWith('#'))
    if (mate) return answer('Las '+sides[foe]+' tienen mate en una con '+notation(mate)+'.',[mate.from,mate.to],king(b,color))
    return captures(x)
  }
  const pastor=scholar(x,true,false)
  if (pastor && b.get(pastor.focus)?.color===color) return pastor
  const targets=own.filter(p=>b.isAttacked(p.square,foe)).map(p=>p.square)
  const first=targets.find(s=>loose.includes(s)) || targets[0]
  if (!first) {
    // Un ejemplo comprobado puede revelar una amenaza sin piezas atacadas.
    // Si la muestra no da mate, solo hablamos del control de las casillas.
    const example=mateExample(x,moves.slice(0,6))
    return example || answer('Ahora ninguna pieza de las '+sides[color]+' está bajo ataque directo. ¿Qué jaques podría preparar el rival?')
  }
  const attackers=b.attackers(first,foe)
  const support=loose.includes(first)?' Ninguna otra pieza de las '+sides[color]+' cubre '+first+'.':''
  const where=targets.length===1?'la casilla ':'las casillas '
  return answer('Las '+sides[foe]+' apuntan a '+where+list(targets)+'.'+support+' Mueven las '+sides[turn]+
    '. ¿Qué harías con '+piece(b,first)+'?', [...attackers,...targets],first)
}

// Eliminar una pieza en una copia permite demostrar la línea de clavada.
// No significa que toda jugada de esa pieza sea ilegal.
function pin(b,sq) {
  const p=b.get(sq)
  if (!p || p.type==='k') return
  const k=king(b,p.color), rival=opposite(p.color)
  const copy=new Chess(b.fen())
  copy.remove(sq)
  const slider=copy.attackers(k,rival).find(s=>!b.attackers(k,rival).includes(s))
  if (slider) return {slider,k,
    text:'Hay una clavada. '+cap(piece(b,sq))+' no puede salir de la línea entre '+piece(b,slider)+' y su rey de '+k+'.'}
}

function pieceMoves(x,sq,q) {
  const {b,turn,end,moves}=x
  const p=b.get(sq)
  if (!p) return answer('La casilla '+sq+' está vacía.',[],sq)
  const pinned=pin(b,sq)
  const possible=moves.filter(m=>m.from===sq)
  const unit=cap(piece(b,sq))
  const extra=pinned?[pinned.slider,pinned.k]:[]
  if (end) return answer(end,[],sq)
  if (/\bclavad/.test(q)) {
    const detail=pinned?.text || 'No hay una clavada contra el rey en '+sq+'.'
    return answer(detail+(p.color===turn && possible.length?' Una jugada legal es '+notation(possible[0])+'.':''),extra,sq)
  }
  if (/\b(atac|amenaz|apunt|control)/.test(q)) {
    const targets=b.board().flat().filter(t=>t?.color===opposite(p.color) && b.attackers(t.square,p.color).includes(sq))
    const text=targets.length?unit+' apunta a '+list(targets.map(t=>t.square))+'.':unit+' no apunta directamente a ninguna pieza rival.'
    const takes=possible.filter(m=>m.captured)
    const detail=p.color!==turn?' Mueven las '+sides[turn]+'.':takes.length?' Capturas legales desde '+sq+' con '+moveList(takes)+'.':
      ' No hay capturas legales desde '+sq+'.'
    return answer(text+detail+(pinned?' '+pinned.text:''),[...targets.map(t=>t.square),...extra],sq)
  }
  if (p.color!==turn) return answer('Ahora juegan las '+sides[turn]+'. '+unit+' pertenece a las '+sides[p.color]+'.',[],sq)
  if (/\b(captur|comer|toma)/.test(q)) return captures(x,sq)
  const status=possible.length?unit+' puede jugar '+moveList(possible)+'.':unit+' no tiene jugadas legales ahora.'
  const detail=pinned?.text || (b.inCheck()?'Toda respuesta debe resolver el jaque.':'')
  return answer([status,detail].filter(Boolean).join(' '),[...extra,...possible.map(m=>m.to)],sq)
}

function squareAnswer(x,sq,weak) {
  const {b,turn,end,moves}=x
  const p=b.get(sq)
  const legal=end?[]:moves.filter(m=>m.captured && (capturesAt(m)===sq || m.to===sq))
  const ep=legal.find(m=>m.isEnPassant())
  if (!p) {
    const w=b.attackers(sq,'w'), black=b.attackers(sq,'b')
    const control=[]
    if (w.length) control.push('Por las blancas la '+(w.length===1?'controla ':'controlan ')+pieces(b,w)+'.')
    if (black.length) control.push('Por las negras la '+(black.length===1?'controla ':'controlan ')+pieces(b,black)+'.')
    if (!control.length) control.push('Ninguna pieza controla esa casilla ahora.')
    if (ep) control.push(notation(ep)+' captura al paso el peón de '+capturesAt(ep)+'.')
    return answer('La casilla '+sq+' está vacía. '+control.join(' '),[...w,...black,...(ep?[capturesAt(ep)]:[])],sq)
  }
  const own=b.attackers(sq,p.color)
  const enemy=b.attackers(sq,opposite(p.color))
  const marks=p.type==='k'?[...enemy]:[...own,...enemy]
  const color=p.color==='w'?'blanc':'negr'
  const unit=article(p.type)+names[p.type]+' '+color+('qr'.includes(p.type)?'a':'o')
  const lines=['En '+sq+' está '+unit+'.']
  if (p.type!=='k') {
    if (weak && own.length===1 && b.get(own[0]).type==='k') {
      lines[0]='En '+sq+', '+unit+' depende solo del rey de '+own[0]+'.'
      lines.push('El rey no puede tomar una pieza rival protegida.')
    }
    else if (own.length===1) lines.push('Solo '+piece(b,own[0])+' cubre '+sq+'.')
    else if (own.length) lines.push(cap(pieces(b,own))+' cubren '+sq+'.')
    else lines.push('Ninguna otra pieza de las '+sides[p.color]+' cubre '+sq+'.')
  }
  if (enemy.length) lines.push(cap(pieces(b,enemy))+(enemy.length===1?' apunta':' apuntan')+' a '+sq+'.')
  else if (!ep) lines.push('Ninguna pieza rival apunta a esa casilla.')
  if (end) lines.push(end)
  else if (ep) {
    marks.push(ep.from,ep.to)
    lines.push('Hay una captura al paso. Con '+notation(ep)+' el peón de '+sq+' sale del tablero.')
  } else if (p.type==='k') {
    if (enemy.length) lines.push('Está en jaque.')
  } else if (legal.length) {
    const take=legal.find(m=>m.san.endsWith('#')) || legal[0]
    const {board,ended}=after(x,take)
    const replies=recaptures(x,take)
    const cause=own.map(s=>pin(board,s)).find(v=>v)
    if (take.san.endsWith('#')) {
      const protectors=board.attackers(sq,turn)
      lines.push(notation(take)+' es mate.')
      if (protectors.length) lines.push(cap(pieces(board,protectors))+
        (protectors.length===1?' protege':' protegen')+' la pieza que llega a '+sq+'.')
    } else if (ended) lines.push('Tras '+notation(take)+' la partida termina. '+endings[ended])
    else if (replies.length) lines.push('Tras '+notation(take)+' se puede recapturar con '+moveList(replies)+'.')
    else {
      lines.push('Tras '+notation(take)+' no hay recaptura legal en '+sq+'.')
      if (cause) { lines.push(cause.text); marks.push(cause.slider,cause.k) }
    }
  } else if (enemy.length && p.color!==turn) {
    lines.push('Las '+sides[turn]+' no tienen una captura legal en '+sq+'.')
    const cause=enemy.map(s=>pin(b,s)).find(v=>v)
    if (cause) { lines.push(cause.text); marks.push(cause.slider,cause.k) }
  } else if (enemy.length) lines.push('Mueven las '+sides[turn]+'. ¿Cómo responderías a esa presión?')
  else if (own.length===1 && b.get(own[0]).type==='k') {
    lines.push('¿Qué pasaría si dos piezas rivales atacaran '+sq+' a la vez?')
  }
  return answer(lines.join(' '),marks,sq)
}

// Solo citamos una secuencia legal y evitamos suponer que un ejemplo
// constituye una amenaza inevitable.
function mateExample(x,moves) {
  for (const move of moves) {
    const {board,ended}=after(x,move)
    if (ended) continue
    const mate=board.moves().find(s=>s.endsWith('#'))
    if (mate) {
      const response=board.move(mate)
      return answer('Te toca jugar. Si eliges '+notation(move)+', el rival puede dar mate con '+
        sanEs(mate)+'. ¿Cómo evitarías esa respuesta?',[move.from,move.to,response.from,response.to],king(x.b,x.color))
    }
  }
}

function mating(x,against=false) {
  const {b,turn,moves,end,color}=x
  if (end) return checkAnswer(x)
  if (against && color===turn) return mateExample(x,moves) ||
    answer('Te toca jugar. Tras revisar tus jugadas legales no encuentro ninguna que permita mate inmediato. Eso solo cubre la siguiente respuesta.')
  const mates=moves.filter(m=>m.san.endsWith('#'))
  if (!mates.length) return answer('Las '+sides[turn]+' no tienen mate en una. ¿Qué jaques vale la pena calcular?',[],king(b,opposite(turn)))
  const target=king(b,opposite(turn))
  return answer('Las '+sides[turn]+' pueden dar mate ahora con '+moveList(mates)+'. ¿Qué impide que el rey de '+target+' escape?',
    mates.flatMap(m=>[m.from,m.to]),target)
}
// El tablero puede demostrar el patrón, pero por sí solo no demuestra el
// orden de la apertura. Una línea histórica solo se presenta como ejemplo.
const example='Por ejemplo, tras 1.e4 e5 2.Ac4 Cc6 3.Dh5, la jugada 3...g6 corta el ataque de la dama sobre f7.'
function scholar(x,defend,explicit) {
  const {b,turn,end,moves}=x
  for (const [target,k] of [['f7','e8'],['f2','e1']]) {
    const own=target==='f7'?'b':'w', foe=opposite(own)
    if (king(b,own)!==k) continue
    const a=b.attackers(target,foe)
    const bishop=a.find(s=>b.get(s).type==='b')
    if (!bishop) continue
    const occupant=b.get(target)
    if (b.isCheckmate() && turn===own && occupant?.type==='q' && occupant.color===foe) {
      const ending='Es el patrón del mate del pastor. La dama de '+target+' da jaque al rey de '+k+
        '. El alfil de '+bishop+' protege la dama. El rey no puede tomarla y no hay escape.'
      return answer(ending+(defend && own==='b'?' Había que prevenirlo antes. '+example:''),[bishop,k],target)
    }
    const queen=a.find(s=>b.get(s).type==='q')
    if (!queen || occupant?.type!=='p' || occupant.color!==own || end) continue
    const marks=[queen,bishop,k]
    const pressure='La dama de '+queen+' y el alfil de '+bishop+' apuntan a '+target+'.'
    const mate=m=>m.from===queen && m.to===target && m.san.endsWith('#')
    if (turn===foe) {
      const win=moves.find(mate)
      if (win) return answer(pressure+' Mueven las '+sides[turn]+' y '+notation(win)+' da mate. El alfil protege la dama en '+target+
        ' y el rey no tiene salida.'+(defend && own==='b'?' '+example:''),marks,target)
      return answer(pressure+' Aquí no hay mate inmediato con la dama en '+target+'.',marks,target)
    }
    // Solo cita una defensa si evita todo mate en una.
    const options=own==='b'?['g7g6','g8f6','d8e7','d8f6','d7d5']:['g2g3','g1f3','d1e2','d1f3','d2d4']
    for (const uci of options) {
      const response=moves.find(m=>m.lan===uci)
      if (!response) continue
      const {board,ended}=after(x,response)
      if (ended || board.moves().some(s=>s.endsWith('#'))) continue
      const line=board.attackers(target,foe).includes(queen)?
        '¿Qué piezas cubren entonces '+target+'?':'¿Qué línea de ataque se corta?'
      return answer(pressure+' Tras '+notation(response)+' de las '+sides[turn]+', el rival no tiene mate en una. '+line,
        [...marks,response.from,response.to],target)
    }
    return answer(pressure+' Mueven las '+sides[turn]+'. ¿Puedes cubrir ese punto o cortar una de las líneas de ataque?',marks,target)
  }
  if (!explicit) return null
  if (b.isCheckmate()) return answer('El jaque mate del tablero no coincide con el patrón típico del pastor. '+
    'En ese patrón la dama da mate en f7 o f2 con apoyo de un alfil. '+checkAnswer(x).text)
  return {topic:'pastor',text:'El mate del pastor típico combina dama y alfil contra f7. '+example+
    ' Si las negras juegan 3...Cf6, sigue 4.Dxf7#. ¿Qué pieza protege la dama en f7?',
    suggestions:['¿Cuál la protege?', '¿Por qué falla Cf6?', '¿Cómo se defiende?']}
}

function advice(x) {
  const {b,turn,end,moves}=x
  if (end || b.inCheck()) return checkAnswer(x)
  if (moves.some(m=>m.san.endsWith('#'))) return mating(x)
  const take=moves.find(m=>m.captured && !recaptures(x,m).length)
  if (take) return answer('Hay una captura sin recaptura inmediata en '+take.to+'. ¿Qué podría hacer el rival en otra parte del tablero?',
    [take.from,capturesAt(take)],take.to)
  const castle=moves.find(m=>m.isKingsideCastle() || m.isQueensideCastle())
  if (castle) return answer('Las '+sides[turn]+' pueden enrocar ('+notation(castle)+'). ¿Dónde estaría más protegido el rey?',
    [castle.from,castle.to])
  const minor=moves.find(m=>'nb'.includes(m.piece) && m.from[1]===(turn==='w'?'1':'8') &&
    ['c3','f3','c6','f6','c4','f4','c5','f5'].includes(m.to))
  if (minor) return answer('Una opción legal es '+notation(minor)+'. ¿Qué casillas del centro controlaría '+piece(b,minor.from)+' desde allí?',
    [minor.from,minor.to])
  return answer('Mueven las '+sides[turn]+'. Antes de elegir, compara los jaques y las capturas. ¿Qué responderías si llevaras el otro color?')
}

const code={rey:'k',dama:'q',reina:'q',torre:'r',caballo:'n',alfil:'b',peon:'p'}

export function boardAnswer(question,context={}) {
  if (!context?.fen || typeof question!=='string') return null
  const q=question.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[^a-z0-9]+/g,' ').trim()
  if (!q || /\b(stockfish|motor|mejor jugada|ultima jugada|variante|analiza|evalua|que jugue)\b/.test(q)) return null
  const squares=q.match(/\b[a-h][1-8]\b/g) || []
  if (squares.length>1 || validSquare(q) || /\b([a-h][1-8][a-h][1-8][qrbn]?|[a-h][09]|[i-z]\d)\b/.test(q)) return null
  let b
  try { b=new Chess(context.fen) } catch { return null }
  const turn=b.turn()
  if (b.isAttacked(king(b,opposite(turn)),turn)) return null
  const color=['w','b'].includes(context.color)?context.color:turn
  const keys=Array.isArray(context.historyKeys)?context.historyKeys:[key(b)]
  const reason=automaticEnd(b,keys)
  const end=reason ? endings[reason] : context.over?'La partida ya terminó.':''
  const moves=end?[]:b.moves({verbose:true})
  const x={b,turn,color,moves,end,keys}
  const defend=/\b(defend|defien|defens|proteg|protej|evit|fren|imped|parar|preven|libr)/.test(q)
  if (/\bpastor\b/.test(q)) return scholar(x,defend,true)
  if (end && /\b(mover|muevo|jugar|ahogado|ahogada|tablas|termino|finalizo)\b/.test(q)) {
    if (reason==='stalemate') return answer(end+' El rey de '+king(b,turn)+' no está en jaque, pero las '+
      sides[turn]+' no tienen ninguna jugada legal.',[],king(b,turn))
    return checkAnswer(x)
  }
  if (/\b(enroc|enroqu)/.test(q)) return castling(x,q)
  if (/\bal paso\b/.test(q) && !squares.length) {
    const ep=moves.find(m=>m.isEnPassant())
    return ep ? squareAnswer(x,capturesAt(ep)) : answer(end || 'Las '+sides[turn]+' no tienen una captura al paso legal en este turno.')
  }
  if (/\b(material|ventaja de piezas|puntos de las piezas)\b/.test(q)) return material(x)
  if (b.isCheckmate() && /\b(mate|jaque|rey|captur|comer|perdi|ganaron|gano|escapar)/.test(q)) return checkAnswer(x)
  if (/\bmate\b/.test(q)) {
    if (/\bmate en (dos|tres|cuatro|[2-9]|\d{2,})\b/.test(q)) return null
    return mating(x,/\b(me |evito|evitar|rival|amenaza|peligro|pueden darme|puede darme)/.test(q))
  }
  if (/\bjaques?\b/.test(q)) {
    if (!end && turn===color && /\b(me puede|darme|rival|contrario|oponente)\b/.test(q) && !b.inCheck()) {
      return answer('Mueven las '+sides[turn]+'. Propón una jugada para comprobar qué jaques tendría el rival después.')
    }
    return checkAnswer(x,/\b(jaques|dar|doy|tengo|hacer|puedo dar)\b/.test(q))
  }

  const ref=validSquare(context.focus)?context.focus:null
  const selected=validSquare(context.selected)?context.selected:null
  if (defend && (ref==='f7' || ref==='f2') && /\b(como|que hago)\b/.test(q) && !squares.length) {
    const special=scholar(x,true,false)
    if (special?.focus===ref) return special
  }
  const asksControl=/\b(defiend|defend|prote|cub|control|debil|vulnerable|atac|amenaz|apunt|peligr|captur|comer|tomar|segur|colgad|clavad|esta pieza|casilla)/.test(q)
  const follow=/^(y |por que |quien |que (hay|pasa) |como |esta |es |que tal )/.test(q)
  const source=/\b(que (ataca|amenaza|controla|puede capturar)|a quien (ataca|amenaza)|movimientos|puede mover|puedo mover|adonde|a donde|clavad|(capturar|comer) con|desde )/.test(q) &&
    !/\b(mi rival|el rival|mi oponente|las blancas|las negras|el adversario)\b/.test(q)
  const subject=q.match(/\b(mi|mis|el|la|este|esta|su) (rey|dama|reina|torre|caballo|alfil|peon)\b/)
  const refers=/\b(esta pieza|este peon|seleccionad|marcad|aqui|desde|ese |esa |lo |la defien|la atac|lo atac|puede ir|puedo moverla)/.test(q)
  const direct=squares[0]
  let sq=direct
  if (!sq && subject && (asksControl || source)) {
    const type=code[subject[2]]
    const taking=/\b(comer|capturar|tomar) (el|la)\b/.test(q)
    const who=/\bnegr[oa]\b/.test(q)?'b':/\bblanc[oa]\b/.test(q)?'w':
      subject[1]==='su' || taking ? opposite(color):color
    const choices=b.findPiece({color:who,type})
    if (choices.includes(selected)) sq=selected
    else if (choices.length===1) sq=choices[0]
    else if (choices.length>1) return answer('¿A qué pieza te refieres? Indica la casilla de origen, '+choices.join(' o ')+'.',choices)
  }
  if (!sq && (refers || source || /\b(es debil|es vulnerable|esta defendid|esta protegid|esta en peligro|esta atacad|es segur|quien (defien|atac|prote))/.test(q))) {
    const deictic=/\b(esta pieza|este peon|seleccionad|marcad|aqui|desde)/.test(q)
    sq=deictic && selected ? selected : ref || selected
  }
  if (sq && (asksControl || source || follow || refers)) {
    if (defend && (sq==='f7' || sq==='f2') && /\b(como|que hago)\b/.test(q)) {
      const special=scholar(x,true,false)
      if (special?.focus===sq) return special
    }
    return source && (!direct || subject || /\b(desde|clavad)/.test(q)) ? pieceMoves(x,sq,q) :
      squareAnswer(x,sq,/debil|vulnerable|fragil/.test(q))
  }
  if (/\b(sin (defensa|proteger|defender)|indefens|colgad|suelt)/.test(q)) return danger(x,true)
  if (/\b(amenaz|peligr|atacad|me pueden (capturar|comer)|puede (capturar|comer) mi rival|me ataca)/.test(q)) return danger(x)
  if (/\b(capturas?|capturar|comer|tomar)\b/.test(q)) return captures(x)
  if (/\b(consejo|consejos|por donde empiezo|en que me fijo|que debo mirar|que deberia mirar|donde empiezo|que hago ahora)\b/.test(q)) return advice(x)
  return null
}
