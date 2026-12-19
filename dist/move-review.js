// Evaluate the visible move from the position in which it was played.
import { Chess } from './vendor/chess.js'
import { automaticEnd, endings, key, lookup, names, sanEs, sides } from './game.js'
import { explainMove, structuredAnalysis } from './coach.js'
import { teachingNote } from './tutor.js'

const label = m => sanEs(m.san)
const squares = m => [m.from,m.to]
const piece = type => (type==='r' || type==='q' ? 'la ' : 'el ')+names[type]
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
  if(!targets.length) return {title:'Sin ataques directos',text:'Ninguna de tus piezas está bajo ataque directo. Al pensar en tu próxima jugada, comprueba qué casillas dejarías de cubrir.',squares}
  const first=targets[0]
  const from=first.attackers.map(sq=>piece(board.get(sq).type)+' de '+sq)
  const source=new Intl.ListFormat('es').format(from)
  const text=first.square===victim?'El peón rival de '+ep.from+' puede capturar al paso tu peón de '+victim+
    '. Al hacerlo, termina en '+ep.to+'. Esta opción solo existe en este turno.':
    first.type==='k'?'Tu rey está en jaque por '+source+'.':
    'Tu '+names[first.type]+' de '+first.square+' está bajo el ataque '+('de '+source).replace(/^de el /,'del ')+'. '+
      (first.covered?'Otra pieza tuya cubre esa casilla.':'Ninguna otra pieza tuya cubre esa casilla.')
  return {title:targets.length===1?'Una pieza atacada':targets.length+' piezas atacadas',
    text:text+(targets.length>1?' El rival también apunta a '+new Intl.ListFormat('es').format(squares.slice(1))+'.':'')+
      (first.type==='k'||first.square===victim?'':' Un ataque no garantiza que la captura sea legal.'),squares}
}

export async function lastMoveReview(engine,state,signal) {
  const i=state.moves.length-1
  const frame=state.frames[i+1], move=state.moves[i]
  const result=await explainChoice(engine,{fen:state.frames[i].fen,move,historyKeys:state.keys.slice(0,i+1),
    signal,gameId:'review-'+state.positionId+'-'+i})
  const san=(Math.floor(i/2)+1)+(frame.color==='w'?'.':'…')+frame.es
  // The text describes a decision from the mover's point of view. The
  // highlighted move must be the one played, never a hypothetical alternative.
  return {title:san+' · Desde el lado de las '+sides[frame.color],text:result.text,squares:[move.slice(0,2),move.slice(2,4)]}
}

function claim(b,keys) {
  if (keys.filter(k=>k===keys.at(-1)).length>=3) return 'triple repetición'
  if (Number(b.fen().split(' ')[4])>=100) return 'la regla de las 50 jugadas'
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
    const s=line.score
    const enough=raw.nodes===undefined ? line.depth>=14 : Number.isSafeInteger(raw.nodes) &&
      raw.nodes>=nodes && line.depth>=10
    if (!restricted && s?.type==='cp' && enough) data.score=s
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
  return option.pv.length>1 ? ' Una línea posible es '+option.pv.slice(0,4).map(label).join(' ')+'.' : ''
}

function idea(root,option) {
  const {m,b,end,draw}=option
  if (end && end!=='checkmate') return endings[end]
  if (draw && !option.mate) return 'Las '+sides[b.turn()]+' pueden reclamar tablas por '+draw+'.'
  const note=teachingNote(root.fen,m.lan,{historyKeys:root.keys})
  if (note) return note
  const central=['d4','e4','d5','e5'].filter(s=>b.attackers(s,m.color).includes(m.to))
  if (central.length) return 'Desde '+m.to+', '+piece(m.piece)+' apunta a '+central.join(' y ')+'.'
  if (m.piece==='p') {
    const targets=['a','b','c','d','e','f','g','h'].map(file=>file+(Number(m.to[1])+(m.color==='w'?1:-1)))
      .filter(s=>b.attackers(s,m.color).includes(m.to))
    if (targets.length) return 'Desde '+m.to+', el peón apunta a '+targets.join(' y ')+'.'
  }
  return explainMove(root.fen,m.lan)
}

// This is an example of a legal response, not a claim that the sequence is forced.
function consequence(root,option) {
  const {m,pv,draw,end}=option
  const reply=pv[1]
  if (end || draw || !reply) return label(m)+'. '+idea(root,option)
  const start='Tras '+label(m)+', el rival puede '
  if (reply.captured) {
    const square=reply.isEnPassant()?reply.to[0]+reply.from[1]:reply.to
    const next=branch(option,reply)
    let text=start+'capturar '+piece(reply.captured)+' de '+square+' con '+label(reply)+'.'
    if (next.end) return text+' '+endings[next.end]
    const take=next.b.moves({verbose:true}).find(r=>r.to===reply.to && r.captured)
    return text+(take ? ' Puedes recapturar con '+label(take)+'.' :
      ' No hay recaptura legal en '+reply.to+'.')
  }
  if (reply.san.endsWith('+')) {
    const next=branch(option,reply)
    const king=next.b.findPiece({color:m.color,type:'k'})[0]
    const checkers=next.b.attackers(king,reply.color)
    return start+'dar jaque con '+label(reply)+'. El ataque al rey de '+king+
      ' viene de '+checkers.join(' y ')+'.'
  }
  return label(m)+'. '+idea(root,option)
}

function comparison(chosen,best) {
  const a=chosen.score, b=best.score, side=sides[chosen.m.color]
  if (!a || !b) return 'El cálculo no basta para decidir entre ambas.'
  if (a.type==='mate' && a.value>0) return b.type==='mate' && b.value>0 ?
    'Stockfish encuentra mate a favor de las '+side+' con ambas jugadas.' :
    'Stockfish encuentra mate a favor de las '+side+' con '+label(chosen.m)+'.'
  if (a.type==='mate' && a.value<0 && b.type==='mate' && b.value<0)
    return 'El motor encuentra mate para las '+sides[other(chosen.m.color)]+' en ambas líneas.'
  if (a.type==='mate') return 'Stockfish calcula un mate en contra tras '+label(chosen.m)+'.'
  if (a.value>250) return 'Stockfish aún estima ventaja para las '+side+' con '+label(chosen.m)+'.'
  if (b.type==='mate') return b.value>0 ? 'Stockfish encuentra mate con '+label(best.m)+'.' : ''
  if (Math.abs(b.value-a.value)<=50) return 'El motor valora las dos jugadas de forma parecida.'
  if (b.value-a.value>=100) return 'En este cálculo, Stockfish valora mejor '+label(best.m)+'.'
  return 'Una búsqueda breve no permite descartar '+label(chosen.m)+'.'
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
  const problem='Tras '+label(chosen.m)+', el rival tiene mate en una con '+label(attack)+'.'
  if (!safe) return result(problem+' Todas las jugadas legales permiten un mate inmediato.',attack)
  const response=!safe.end && lookup(safe.b,attack.lan)
  let why=idea(root,safe)
  if (!safe.end && response) {
    const after=branch(safe,response)
    if (!after.end && after.b.inCheck()) {
      const replies=after.b.moves({verbose:true})
      const escape=replies.find(r=>r.to===response.to && r.captured)??replies[0]
      const how=escape.piece==='k' ? 'mover el rey' : escape.captured ? 'responder' : 'bloquear el jaque'
      why='Si sigue '+label(response)+', puedes '+how+' con '+label(escape)+'.'
    } else if (!after.end) why='Ahora '+label(response)+' ni siquiera da jaque.'
  }
  return result(problem+'\n\n'+label(safe.m)+' evita el mate inmediato. '+why+lineText(safe),safe.m)
}

function alternative(root,actual,best) {
  const reply=actual.pv[1]
  if (reply?.san.endsWith('+') && best.b.inCheck() && !best.end && !lookup(best.b,reply.lan)) {
    return 'Con '+label(best.m)+' das jaque primero. '+label(reply)+' ya no es una respuesta legal.'
  }
  return 'Otra opción es '+label(best.m)+'. '+idea(root,best)
}

export async function explainChoice(engine,{fen,move=null,historyKeys,gameId,signal}) {
  signal?.throwIfAborted()
  const b=new Chess(fen)
  const keys=historyKeys?.length ? historyKeys.slice() : [key(b)]
  if (keys.at(-1)!==key(b)) throw Error('El historial no corresponde a esta posición.')
  const end=automaticEnd(b,keys)
  if (end) return result(endings[end]+(end==='checkmate'?' Ganan las '+sides[other(b.turn())]+'.':''))
  const legal=b.moves({verbose:true})
  const root={engine,fen,keys,gameId,signal,legal}
  const m=legal.find(m=>m.lan===move)
  if (move!==null && !m) throw Error('Jugada ilegal en esta posición.')
  const chosen=m && branch(root,m)
  const mate=chosen?.end==='checkmate' ? m : legal.find(m=>m.san.endsWith('#'))
  if (mate) {
    const option=branch(root,mate)
    const context=!chosen || chosen.m===mate ? '' :
      (chosen.end ? 'Tras '+label(m)+', '+endings[chosen.end].toLowerCase() :
        chosen.mate ? 'Tras '+label(m)+', el rival puede dar mate con '+sanEs(chosen.mate)+'.' :
        label(m)+' deja pasar un mate en una.')+' '
    return result(context+label(mate)+' es jaque mate. '+idea(root,option),mate)
  }
  if (chosen?.end) {
    const reason=chosen.end==='stalemate' ? ' El rival no está en jaque y no tiene jugadas legales.' : ''
    return result(label(m)+'. '+endings[chosen.end]+reason,m)
  }
  const advice=await consult(root,chosen,b)
  signal?.throwIfAborted()
  const draw=claim(b,keys)
  if (draw) advice.text='Antes de mover, las '+sides[b.turn()]+' pueden reclamar tablas por '+draw+'. '+advice.text
  return advice
}

async function consult(root,chosen,b) {
  const {legal,signal}=root
  const m=chosen?.m
  if (legal.length===1) {
    const only=chosen??branch(root,legal[0])
    return result(label(only.m)+' es la única jugada legal. '+idea(root,only),only.m)
  }
  const best=await search(root)
  signal?.throwIfAborted()
  if (chosen?.mate || best?.mate) {
    const safe=await safeChoice(root,best)
    signal?.throwIfAborted()
    if (chosen?.mate) return defense(root,chosen,safe)
    if (!safe) return result('Todas las jugadas legales permiten al rival dar mate en una.',null)
    const option=chosen??safe
    return result(label(option.m)+' evita el mate inmediato. '+idea(root,option),option.m)
  }
  if (!best) {
    if (!chosen) return result('Stockfish no pudo calcular una recomendación. '+
      (b.inCheck() ? 'Estás en jaque. Busca una defensa legal.' :
        'Antes de elegir una jugada, comprueba los jaques y las capturas del rival.'))
    return result('No se pudo contrastar con Stockfish. '+label(m)+'. '+idea(root,chosen),m)
  }
  if (!chosen || best.m===m) {
    const lead=chosen ? label(m)+' coincide con la propuesta de Stockfish.' : 'Stockfish propone '+label(best.m)+'.'
    const mate=best.score?.type==='mate' ? ' El motor calcula mate en '+Math.abs(best.score.value)+
      ' para las '+sides[best.score.value>0 ? b.turn() : other(b.turn())]+'.' : ''
    return result(lead+' '+idea(root,best)+mate+lineText(best),best.m)
  }
  const actual=await search(root,m.lan)??chosen
  signal?.throwIfAborted()
  const a=consequence(root,actual)+lineText(actual)
  const suggestion=alternative(root,actual,best)+lineText(best)
  return result(a+'\n\n'+suggestion+' '+comparison(actual,best),best.m)
}
