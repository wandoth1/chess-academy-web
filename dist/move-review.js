// Evaluate the visible move from the position in which it was played.
import { Chess } from './vendor/chess.js'
import { automaticEnd, endings, key, lookup, names, sanEs, sides } from './game.js'
import { explainMove, structuredAnalysis } from './coach.js'
import { teachingNote } from './tutor.js'

import { language, tr } from './language.js'

const label = m => sanEs(m.san)
const squares = m => [m.from,m.to]
const piece = type => tr('qr'.includes(type)?'la ':'el ','the ')+names[type]
const other = color => color==='w' ? 'b' : 'w'
const result = (text,m) => ({text,squares:m ? squares(m) : [],suggested:m?.lan})

// Attack maps include pinned pieces. En passant is exceptional: the captured
// pawn isn't on the landing square. Only add that threat for an actual legal move.
export function attackedPieces(board,color) {
  const ep=board.turn()!==color && board.fen().split(' ')[3]!=='-'?
    board.moves({verbose:true,piece:'p'}).find(m=>m.isEnPassant()):null
  const victim=ep && ep.to[0]+ep.from[1]
  const targets=board.board().flat().filter(p=>p?.color===color).map(p=>({
    ...p,attackers:board.attackers(p.square,other(color)),covered:board.isAttacked(p.square,color)
  })).filter(p=>p.attackers.length || p.square===victim)
  const priority=p=>p.type==='k'?0:p.square===victim?1:p.covered?3:2
  targets.sort((a,b)=>priority(a)-priority(b))
  const squares=targets.map(p=>p.square)
  if(!targets.length) return {
    title:tr('Sin ataques directos','No direct attacks'),
    text:tr('Ninguna de tus piezas está bajo ataque directo. Al pensar en tu próxima jugada, comprueba qué casillas dejarías de cubrir.',
      'None of your pieces is under direct attack. When planning your next move, check which squares you would stop guarding.'),squares}
  const first=targets[0]
  const list=new Intl.ListFormat(language)
  const from=first.attackers.map(sq=>piece(board.get(sq).type)+tr(' de ',' on ')+sq)
  const source=list.format(from)
  const text=first.square===victim?
    tr('El peón rival de '+ep.from+' puede capturar al paso tu peón de '+victim+
      '. Al hacerlo, termina en '+ep.to+'. Esta opción solo existe en este turno.',
      'The opposing pawn on '+ep.from+' can take your pawn on '+victim+' en passant, landing on '+ep.to+'. This is only possible on this turn.'):
    first.type==='k'?tr('Tu rey está en jaque por ','Your king is in check from ')+source+'.':
    tr('Tu '+names[first.type]+' de '+first.square+' está bajo el ataque '+('de '+source).replace(/^de el /,'del ')+'. ',
      'Your '+names[first.type]+' on '+first.square+' is under attack from '+source+'. ')+
      (first.covered?tr('Otra pieza tuya cubre esa casilla.','Another of your pieces guards that square.'):
        tr('Ninguna otra pieza tuya cubre esa casilla.','None of your other pieces guards that square.'))
  return {title:targets.length===1?tr('Una pieza atacada','One piece under attack'):
      targets.length+tr(' piezas atacadas',' pieces under attack'),
    text:text+(targets.length>1?tr(' El rival también apunta a ',' Your opponent also targets ')+list.format(squares.slice(1))+'.':'')+
      (first.type==='k'||first.square===victim?'':tr(' Un ataque no garantiza que la captura sea legal.',
        'An attack alone does not guarantee a legal capture.')),squares}
}

export async function lastMoveReview(engine,state,signal) {
  const i=state.moves.length-1
  const frame=state.frames[i+1], move=state.moves[i]
  const result=await explainChoice(engine,{fen:state.frames[i].fen,move,historyKeys:state.keys.slice(0,i+1),
    signal,gameId:'review-'+state.positionId+'-'+i})
  // Legacy frames may have only a display label. Translating that again
  // would turn Spanish R (king) into T (rook).
  const number=state.frames[i].fen.split(' ')[5]
  const san=number+(frame.color==='w'?'.':'…')+(frame.san?sanEs(frame.san):frame.es)
  // The text describes a decision from the mover's point of view. The
  // highlighted move must be the one played, never a hypothetical alternative.
  return {title:san+' · '+tr('Desde el lado de las '+sides[frame.color],sides[frame.color]+'’s perspective'),text:result.text,squares:[move.slice(0,2),move.slice(2,4)]}
}

function claim(b,keys) {
  if (keys.filter(k=>k===keys.at(-1)).length>=3) return tr('triple repetición','threefold repetition')
  if (Number(b.fen().split(' ')[4])>=100) return tr('la regla de las 50 jugadas','the 50-move rule')
}

function branch(root,m) {
  const b = new Chess(m.after)
  const keys = [...root.keys,key(b)]
  const end = automaticEnd(b,keys)
  const draw = !end && claim(b,keys)
  const mate = !end && b.moves().find(san=>san.endsWith('#'))
  return {m,b,keys,end,draw,mate,pv:[m],score:null}
}

// Each line starts from the same position, including when evaluating the
// student's move. A line cannot continue past an automatic draw in this game.
async function search(root,searchmove) {
  const {engine,fen,keys,gameId,signal} = root
  signal?.throwIfAborted()
  if (!engine?.search) return null
  const nodes=90000
  try {
    const raw = await engine.search(fen,{gameId,signal,level:20,nodes,ms:500,searchmove})
    signal?.throwIfAborted()
    if (!raw?.bestmove || (searchmove && raw.bestmove!==searchmove)) return null
    const line=structuredAnalysis(fen,raw)
    const m=root.legal.find(m=>m.lan===line.bestmove)
    if (!m) return null
    const data=branch(root,m)
    const board=new Chess(fen), trail=keys.slice()
    const steps=[]
    let restricted=!!claim(board,trail)
    for (const code of line.pv) {
      const step=lookup(board,code)
      board.move(step)
      steps.push(step)
      trail.push(key(board))
      const end=automaticEnd(board,trail)
      if (end || claim(board,trail)) {
        restricted ||= end!=='checkmate'
        break
      }
    }
    data.pv=steps
    // A time-limited, shallow score is not a basis for judging the student.
    // A reported mate also needs a legal line ending in mate at the right ply.
    const s=raw.score?.pov!=null && raw.score.pov!==line.turn?null:line.score
    const enough=raw.nodes===undefined ? line.depth>=14 : Number.isSafeInteger(raw.nodes) &&
      raw.nodes>=nodes && line.depth>=10
    if (!restricted && !board.isCheckmate() && s?.type==='cp' && enough) data.score=s
    if (!restricted && s?.type==='mate' && line.depth>=12 && board.isCheckmate() &&
        steps.length === 2*Math.abs(s.value)-(s.value>0 ? 1 : 0)) data.score=s
    return data
  } catch (error) {
    signal?.throwIfAborted()
    if (error?.name==='AbortError') throw error
    return null
  }
}

function lineText(option) {
  return option.pv.length>1 ? tr(' Una línea posible es ',' One possible line is ')+option.pv.slice(0,4).map(label).join(' ')+'.' : ''
}

function claimText(color,draw) {
  return tr('Las '+sides[color]+' pueden reclamar tablas por ',sides[color]+' can claim a draw by ')+draw+'.'
}

function idea(root,option) {
  const {m,b,end,draw}=option
  if (end && end!=='checkmate') return endings[end]
  if (draw && !option.mate) return claimText(b.turn(),draw)
  return teachingNote(root.fen,m.lan,{historyKeys:root.keys}) || explainMove(root.fen,m.lan)
}

// This is an example of a legal response, not a claim that the sequence is forced.
function consequence(root,option) {
  const {m,pv,draw,end}=option
  const reply=pv[1]
  if (end || draw || !reply) return label(m)+'. '+idea(root,option)
  const start=tr('Tras '+label(m)+', el rival puede ','After '+label(m)+', the opponent can ')
  if (reply.captured) {
    const square=reply.isEnPassant()?reply.to[0]+reply.from[1]:reply.to
    const next=branch(option,reply)
    const text=start+tr('capturar '+piece(reply.captured)+' de '+square+' con ',
      'take '+piece(reply.captured)+' on '+square+' with ')+label(reply)+'.'
    if (next.end) return text+' '+endings[next.end]
    const take=next.b.moves({verbose:true}).find(r=>r.to===reply.to && r.captured)
    return text+(take ? tr(' Puedes recapturar con ',' You can take back with ')+label(take)+'.' :
      tr(' No hay recaptura legal en ',' There is no legal recapture on ')+reply.to+'.')
  }
  if (reply.san.endsWith('+')) {
    const next=branch(option,reply)
    const king=next.b.findPiece({color:m.color,type:'k'})[0]
    const checkers=next.b.attackers(king,reply.color)
    return start+tr('dar jaque con '+label(reply)+'. El ataque al rey de '+king+' viene de ',
      'give check with '+label(reply)+'. The attack on the king on '+king+' comes from ')+checkers.join(tr(' y ',' and '))+'.'
  }
  return label(m)+'. '+idea(root,option)
}

function comparison(chosen,best) {
  const a=chosen.score, b=best.score, side=sides[chosen.m.color], enemy=sides[other(chosen.m.color)]
  if (!a || !b) return tr('El cálculo no basta para decidir entre ambas.','The search is too limited to choose between these moves.')
  if (a.type==='mate' && a.value>0) return b.type==='mate' && b.value>0 ?
    tr('Stockfish encuentra mate a favor de las '+side+' con ambas jugadas.','Stockfish finds mate for '+side+' with both moves.') :
    tr('Stockfish encuentra mate a favor de las '+side+' con ','Stockfish finds mate for '+side+' with ')+label(chosen.m)+'.'
  if (a.type==='mate' && a.value<0 && b.type==='mate' && b.value<0) {
    return tr('El motor encuentra mate para las '+enemy+' en ambas líneas. Con '+label(chosen.m)+' calcula mate en '+
      (-a.value)+' y con '+label(best.m)+', en '+(-b.value)+'.',
      'The engine finds mate for '+enemy+' in both lines. It sees mate in '+(-a.value)+' after '+label(chosen.m)+
      ' and in '+(-b.value)+' after '+label(best.m)+'.')
  }
  if (a.type==='mate') return tr('Stockfish calcula un mate en contra tras ',
    'Stockfish finds mate for '+enemy+' after ')+label(chosen.m)+'.'
  if (a.value>250) return tr('Stockfish aún estima ventaja para las '+side+' con ',
    'Stockfish still sees an advantage for '+side+' after ')+label(chosen.m)+'.'
  if (b.type==='mate') return b.value>0 ? tr('Stockfish encuentra mate con ','Stockfish finds mate with ')+label(best.m)+'.' : ''
  // Una ventaja de centipeones, por grande que sea, no certifica un mate.
  if (a.value<=-250 && b.value<=-250) return tr('Stockfish estima una clara ventaja para las '+enemy+' en ambas líneas.',
    'Stockfish sees a clear advantage for '+enemy+' in both lines.')
  if (Math.abs(b.value-a.value)<=50) return tr('El motor valora las dos jugadas de forma parecida.',
    'The engine rates the two moves about the same.')
  if (b.value-a.value>=100) return tr('En este cálculo, Stockfish valora mejor ',
    'In this search, Stockfish prefers ')+label(best.m)+'.'
  return tr('Una búsqueda breve no permite descartar ','A brief search cannot rule out ')+label(chosen.m)+'.'
}

async function safeChoice(root,first) {
  if (first && !first.mate) return first
  let started=performance.now()
  for (const m of root.legal) {
    if (performance.now()-started>8) {
      await new Promise(resolve=>setTimeout(resolve,0))
      root.signal?.throwIfAborted()
      started=performance.now()
    }
    const option=branch(root,m)
    if (!option.mate) return option
  }
  return null
}

function defense(root,chosen,safe) {
  const attack=chosen.b.moves({verbose:true}).find(r=>r.san===chosen.mate)
  const problem=tr('Tras '+label(chosen.m)+', el rival tiene mate en una con ',
    'After '+label(chosen.m)+', the opponent has mate in one with ')+label(attack)+'.'
  if (!safe) return result(problem+tr(' Todas las jugadas legales permiten un mate inmediato.',
    ' Every legal move allows immediate mate.'),attack)
  const response=!safe.end && lookup(safe.b,attack.lan)
  let why=idea(root,safe)
  if (!safe.end && response) {
    const after=branch(safe,response)
    if (!after.end && after.b.inCheck()) {
      const replies=after.b.moves({verbose:true})
      const escape=replies.find(r=>r.to===response.to && r.captured)??replies[0]
      const how=escape.piece==='k' ? tr('mover el rey','move the king') :
        escape.captured ? tr('responder','respond') : tr('bloquear el jaque','block the check')
      why=tr('Si sigue '+label(response)+', puedes '+how+' con ',
        'If the opponent plays '+label(response)+', you can '+how+' with ')+label(escape)+'.'
    } else if (!after.end) why=tr('Ahora '+label(response)+' ni siquiera da jaque.',
      'Now '+label(response)+' does not even give check.')
  }
  return result(problem+'\n\n'+label(safe.m)+tr(' evita el mate inmediato. ',' avoids immediate mate. ')+why+lineText(safe),safe.m)
}

function alternative(root,actual,best) {
  const reply=actual.pv[1]
  if (reply?.san.endsWith('+') && best.b.inCheck() && !best.end && !lookup(best.b,reply.lan)) {
    return tr('Con '+label(best.m)+' das jaque primero. '+label(reply)+' ya no es una respuesta legal.',
      'With '+label(best.m)+' you give check first. '+label(reply)+' is no longer a legal reply.')
  }
  return tr('Otra opción es ','Another option is ')+label(best.m)+'. '+idea(root,best)
}

export async function explainChoice(engine,{fen,move=null,historyKeys,gameId,signal}) {
  signal?.throwIfAborted()
  const b=new Chess(fen)
  const keys=historyKeys?.length ? historyKeys.slice() : [key(b)]
  if (keys.at(-1)!==key(b)) throw Error(tr('El historial no corresponde a esta posición.',
    'The move history does not match this position.'))
  const end=automaticEnd(b,keys)
  if (end) {
    const winner=sides[other(b.turn())]
    return result(endings[end]+(end==='checkmate'?tr(' Ganan las '+winner+'.',' '+winner+' wins.'):''))
  }
  const legal=b.moves({verbose:true})
  const root={engine,fen,keys,gameId,signal,legal}
  const m=legal.find(m=>m.lan===move)
  if (move!==null && !m) throw Error(tr('Jugada ilegal en esta posición.','Illegal move in this position.'))
  const chosen=m && branch(root,m)
  const mate=chosen?.end==='checkmate' ? m : legal.find(m=>m.san.endsWith('#'))
  if (mate) {
    const option=branch(root,mate)
    const context=!chosen || chosen.m===mate ? '' :
      (chosen.end ? tr('Tras ','After ')+label(m)+', '+endings[chosen.end].toLowerCase() :
        chosen.mate ? tr('Tras '+label(m)+', el rival puede dar mate con ',
          'After '+label(m)+', the opponent can checkmate with ')+sanEs(chosen.mate)+'.' :
        label(m)+tr(' deja pasar un mate en una.',' misses a mate in one.'))+' '
    return result(context+label(mate)+tr(' es jaque mate. ',' is checkmate. ')+idea(root,option),mate)
  }
  if (chosen?.end) {
    const reason=chosen.end==='stalemate'?tr(' El rival no está en jaque y no tiene jugadas legales.',
      ' The opponent is not in check and has no legal moves.'):''
    return result(label(m)+'. '+endings[chosen.end]+reason,m)
  }
  const advice=await consult(root,chosen,b)
  signal?.throwIfAborted()
  const draw=claim(b,keys)
  if (draw) advice.text=tr('Antes de mover, las '+sides[b.turn()]+' pueden reclamar tablas por ',
    'Before moving, '+sides[b.turn()]+' can claim a draw by ')+draw+'. '+advice.text
  return advice
}

async function consult(root,chosen,b) {
  const {legal,signal}=root
  const m=chosen?.m
  if (legal.length===1) {
    const only=chosen??branch(root,legal[0])
    return result(label(only.m)+tr(' es la única jugada legal. ',' is the only legal move. ')+idea(root,only),only.m)
  }
  const best=await search(root)
  signal?.throwIfAborted()
  if (chosen?.mate || best?.mate) {
    const safe=await safeChoice(root,best)
    signal?.throwIfAborted()
    if (chosen?.mate) return defense(root,chosen,safe)
    if (!safe) return result(tr('Todas las jugadas legales permiten al rival dar mate en una.',
      'Every legal move allows the opponent to give mate in one.'),null)
    const option=chosen??safe
    return result(label(option.m)+tr(' evita el mate inmediato. ',' avoids immediate mate. ')+idea(root,option),option.m)
  }
  if (!best) {
    if (!chosen) return result(tr('Stockfish no pudo calcular una recomendación. ','Stockfish could not find a recommendation. ')+
      (b.inCheck() ? tr('Estás en jaque. Busca una defensa legal.','You are in check. Look for a legal defence.') :
        tr('Antes de elegir una jugada, comprueba los jaques y las capturas del rival.',
          'Before choosing a move, check what checks and captures your opponent could play.')))
    return result(tr('No se pudo contrastar con Stockfish. ','Could not compare this move with Stockfish. ')+label(m)+'. '+idea(root,chosen),m)
  }
  if (!chosen || best.m===m) {
    const lead=chosen ? label(m)+tr(' coincide con la propuesta de Stockfish.',' matches the Stockfish suggestion.') :
      tr('Stockfish propone ','Stockfish suggests ')+label(best.m)+'.'
    const mate=best.score?.type==='mate' ? tr(' El motor calcula mate en '+Math.abs(best.score.value)+' para las ',
      ' The engine sees mate in '+Math.abs(best.score.value)+' for ')+sides[best.score.value>0 ? b.turn() : other(b.turn())]+'.' : ''
    return result(lead+' '+idea(root,best)+mate+lineText(best),best.m)
  }
  const actual=await search(root,m.lan)??chosen
  signal?.throwIfAborted()
  const a=consequence(root,actual)+lineText(actual)
  const suggestion=alternative(root,actual,best)+lineText(best)
  return result(a+'\n\n'+suggestion+' '+comparison(actual,best),best.m)
}
