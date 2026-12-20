import { Chess } from './vendor/chess.js'
import { standard, names, sides, sanEs, automaticEnd as terminal, endings } from './game.js'
import { tr } from './language.js'

// Use the rules engine for statements about the board. A variation illustrates
// one legal continuation, never proof that every response has the same outcome.
function play(board, uci) {
  if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
    throw Error(tr('Jugada UCI inválida.','Invalid UCI move.'))
  }
  const m = board.move({from:uci.slice(0,2), to:uci.slice(2,4), promotion:uci[4]})
  if (m.lan !== uci) throw Error(tr('Promoción inválida.','Invalid promotion.'))
  return m
}

function piece(kind) {
  return tr(kind === 'q' || kind === 'r' ? 'la ' : 'el ','the ') + names[kind]
}

export function explainMove(fen, uci, {reply=false}={}) {
  const b = new Chess(fen)
  const escaping = b.inCheck()
  const m = play(b, uci)
  let action
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    const short = m.isKingsideCastle()
    action = (short ? tr('Enroque corto','Kingside castling') : tr('Enroque largo','Queenside castling')) +
      tr('. El rey va a ','. The king goes to ') + m.to + tr(' y la torre a ',' and the rook to ') +
      (short ? 'f' : 'd') + m.to[1]
  } else {
    const subject = piece(m.piece)
    action = subject[0].toUpperCase()+subject.slice(1)+tr(' va de ',' moves from ')+m.from+tr(' a ',' to ')+m.to
    if (m.isEnPassant()) action += tr(' y captura al paso el peón de ',' and captures the pawn on ')+
      m.to[0]+m.from[1]+tr('',' en passant')
    else if (m.captured) action += tr(' y captura ',' and captures ')+piece(m.captured)
    if (m.promotion) action += tr(' y se convierte en ',' and promotes to a ')+names[m.promotion]
  }
  const end = terminal(b)
  if (end) return action+'. '+endings[end]
  const replies = b.moves({verbose:true})
  const can = reply ? tr('Puedes','You can') : tr('El rival puede','Your opponent can')
  const counterMate = replies.find(r=>r.san.endsWith('#'))
  if (counterMate) return action+'. '+can+tr(' dar mate con ',' checkmate with ')+sanEs(counterMate.san)+'.'
  if (b.inCheck()) {
    let detail = ''
    if (replies.length===1) detail = tr(' La única respuesta legal es ',' The only legal reply is ')+sanEs(replies[0].san)+'.'
    else if (replies.every(r=>r.piece==='k')) detail = reply ?
      tr(' Tienes que mover el rey.',' You must move your king.') :
      tr(' El rival tiene que mover el rey.',' Your opponent must move the king.')
    // The piece that cleared a line may not itself attack the king.
    const king=b.findPiece({type:'k',color:b.turn()})[0]
    const checkers=b.attackers(king,m.color)
    if(checkers.length===1 && checkers[0]===m.to)
      return action+tr(' y da jaque.',' and gives check.')+detail
    const checking=checkers.map(sq=>piece(b.get(sq).type)+tr(' de ',' on ')+sq).join(tr(' y ',' and '))
    return action+'. '+checking[0].toUpperCase()+checking.slice(1)+
      (checkers.length===1?tr(' da jaque.',' gives check.'):tr(' dan jaque doble.',' give double check.'))+detail
  }
  // Legal captures only. Being capturable does not imply a material loss.
  const capture = replies.find(r=>r.captured &&
    (r.isEnPassant() ? r.to[0]+r.from[1] : r.to) === m.to)
  const detail = capture ? ' '+can+tr(' capturar la pieza de ',' capture the piece on ')+m.to+
    tr(' con ',' with ')+sanEs(capture.san)+'.' : ''
  return action+(escaping ? tr(' y resuelve el jaque.',' and gets out of check.') : '.')+detail
}

// SAN here is always international. Translate it only when writing Spanish prose.
export function structuredAnalysis(fen, result) {
  const b = new Chess(fen)
  const turn = b.turn()
  const end = terminal(b)
  if (end || !result?.bestmove) {
    return {turn, terminal:end, bestmove:null, bestSan:null, pv:[], pvSan:[], depth:0, score:null}
  }
  const {bestmove, score, depth} = result
  const pv = result.pv?.length ? result.pv.slice() : [bestmove]
  if (pv[0] !== bestmove) throw Error(tr('La variante no coincide con la recomendación.','The line does not match the recommendation.'))
  const pvSan = pv.map(move => play(b, move).san)
  // A truncated PV can end before a predicted mate. If it reaches the
  // announced ply, however, the legal moves must actually give checkmate.
  const matePly=score?.type==='mate' ? 2*Math.abs(score.value)-(score.value>0?1:0) : 0
  const consistent=score?.type!=='mate' || (pvSan.at(-1).endsWith('#') ?
    pvSan.length===matePly : pvSan.length<matePly && !terminal(b))
  const rated = Number.isSafeInteger(score?.value) && (score.pov==null || score.pov===turn) &&
    !score.bound && !score.lowerbound && !score.upperbound &&
    consistent && (score.type === 'cp' || (score.type === 'mate' && score.value !== 0))
  return {
    turn, terminal:null, bestmove, bestSan:pvSan[0], pv, pvSan,
    depth:Number.isSafeInteger(depth) && depth>0 ? depth : 0,
    score:rated ? {type:score.type, value:score.value, pov:turn} : null
  }
}

function scoreText(score, color) {
  if (!score) return tr('sin valoración','no evaluation')
  if (score.type === 'mate') {
    const side = score.value > 0 ? score.pov : (score.pov === 'w' ? 'b' : 'w')
    return tr('mate en ','mate in ')+Math.abs(score.value)+tr(' para las ',' for ')+sides[side]
  }
  const value = (score.pov === color ? 1 : -1) * score.value / 100
  return (value > 0 ? '+' : '') + value.toFixed(2).replace('.',tr(',','.'))
}

const lineText = r => r.pvSan.slice(0,5).map(sanEs).join(' ')

export function describeAnalysis(fen, result) {
  const r = structuredAnalysis(fen, result)
  if (r.terminal) return endings[r.terminal]
  if (!r.bestmove) return tr('No hay una variante disponible para esta posición.','No line is available for this position.')
  const rating = r.score ? tr(' El motor estima ',' The engine estimates ')+scoreText(r.score,'w')+
    (r.score.type==='cp' ? tr(' para las blancas.',' for White.') : '.') : ''
  return tr('Stockfish sugiere ','Stockfish suggests ')+sanEs(r.bestSan)+'. '+explainMove(fen,r.bestmove)+
    (r.pv.length>1 ? tr(' Una línea posible es ',' One possible line is ')+lineText(r)+'.' : '')+rating
}

// Both searches start at the very same root. Restricting the first move keeps
// UCI mate distances and the side used to score both choices comparable.
function evaluator(engine, root, {gameId,signal,deadline,retry=true}, ms) {
  const {fen, start=fen, history=[]} = root
  // Compare choices with the same node budget, keeping a time ceiling for
  // slow devices. Avoid favoring a choice merely because the CPU was free.
  const budget = time => {
    const nodes=time*200
    // Graded alternatives get the same 34k/66k nodes on slower devices.
    // Allow headroom at 100k nodes/s, including the final UCI iteration.
    if(deadline===undefined) return {ms:time,nodes}
    const remaining=Math.floor(deadline-performance.now())
    if(remaining<=0) throw Error(tr('Tiempo de comparación agotado.','Comparison timed out.'))
    return {ms:Math.min(Math.ceil(nodes/80),remaining),nodes}
  }
  return async function search(searchmove) {
    signal?.throwIfAborted()
    let limit = budget(ms)
    let result = await engine.search(start, {
      moves:history, level:20, ...limit, gameId, signal, searchmove
    })
    signal?.throwIfAborted()
    // At the time limit the final move can differ from the last scored PV.
    // Ask for that exact move once, never borrow another line's evaluation.
    if(retry && result?.bestmove && !result.score) {
      limit = budget(Math.max(ms,180))
      result=await engine.search(start,{
        moves:history,level:20,...limit,gameId,signal,searchmove:searchmove??result.bestmove
      })
      signal?.throwIfAborted()
    }
    const line = structuredAnalysis(fen,result)
    if (searchmove && line.bestmove && line.bestmove !== searchmove) throw Error(tr('El motor no analizó la jugada solicitada.','The engine did not analyse the requested move.'))
    // Stockfish may hit the wall clock well before its requested node count.
    // Other engine adapters can provide a completed depth without a node count.
    line.budgetComplete = result?.nodes === undefined ? line.depth>=12 :
      Number.isSafeInteger(result.nodes) && result.nodes>=limit.nodes
    return line
  }
}

async function compare(engine, root, options, ms, answer) {
  const search = evaluator(engine,root,options,ms)
  const better = await search(answer)
  if (!better.bestmove) return null
  if (better.bestmove === root.played) return {better,actual:better}
  const actual = await search(root.played)
  if (!actual.bestmove) return null
  return {better,actual}
}

function evaluations(better,actual) {
  const color = better.turn
  if (!better.score || !actual.score) return tr('El motor no pudo puntuar ambas líneas.','The engine could not evaluate both lines.')
  const estimate = r => scoreText(r.score,color)+
    (r.score.type==='cp'?tr(' para las ',' for ')+sides[color]:'')+tr(' con ',' with ')+sanEs(r.bestSan)
  return tr('Stockfish estima ','Stockfish estimates ')+estimate(better)+tr(' y ',' and ')+estimate(actual)+'.'
}

// Discuss one concrete legal consequence per move, without implying a forced
// continuation or a net material loss from a single capture.
function consequence(fen,line,lead) {
  const b=new Chess(fen)
  const m=play(b,line.bestmove)
  const san=sanEs(m.san)
  const end=terminal(b)
  if(end) return lead+san+'. '+endings[end]
  const mate=b.moves().find(r=>r.endsWith('#'))
  const after=lead+san+'. '+tr('El rival puede ','Your opponent can ')
  if(mate) return after+tr('dar mate con ','checkmate with ')+sanEs(mate)+'.'
  const reply=line.pv[1] && play(b,line.pv[1])
  if(reply?.captured) {
    if(m.captured && reply.to===m.to) return lead+san+'. '+tr('Capturas ','You capture ')+piece(m.captured)+
      tr(' y el rival puede recapturar con ',' and your opponent can recapture with ')+sanEs(reply.san)+'.'
    const square=reply.isEnPassant()?reply.to[0]+reply.from[1]:reply.to
    return after+tr('capturar ','capture ')+piece(reply.captured)+tr(' de ',' on ')+square+
      tr(' con ',' with ')+sanEs(reply.san)+'.'
  }
  if(reply?.san.endsWith('+')) return after+tr('dar jaque con ','give check with ')+sanEs(reply.san)+'.'
  if(m.san.endsWith('+')) return lead+san+'. '+tr('Das jaque.','You give check.')
  if(m.captured) return lead+san+'. '+tr('Capturas ','You capture ')+piece(m.captured)+'.'
  if(reply) return after+tr('responder con ','reply with ')+sanEs(reply.san)+'.'
  return lead+san+'. '+explainMove(fen,line.bestmove)
}

function preference(a,b) {
  const x=a.score, y=b.score
  if(!x || !y || !a.budgetComplete || !b.budgetComplete)
    return tr('El cálculo no basta para decidir entre ambas.','This search is too limited to choose between them.')
  if(winsByMate(x) && winsByMate(y))
    return tr('El motor encuentra mate a tu favor con ambas.','The engine finds a mate for you with either move.')
  if(losesByMate(x) && losesByMate(y))
    return tr('El motor encuentra mate para el rival con ambas.','The engine finds a mate for your opponent with either move.')
  if(x.type==='cp' && y.type==='cp') {
    if(x.value>250 && y.value>250)
      return tr('El motor estima que mantienes ventaja con ambas.','The engine estimates that you keep an advantage with either move.')
    if(x.value< -250 && y.value< -250)
      return tr('El motor ve ventaja del rival en ambos casos.','The engine sees an advantage for your opponent in both cases.')
    if(Math.abs(x.value-y.value)<=50)
      return tr('El motor valora ambas jugadas de forma parecida.','The engine rates the two moves similarly.')
  }
  const pick=x.type==='mate' ? (x.value>0?a:b) : y.type==='mate' ? (y.value>0?b:a) : x.value>y.value?a:b
  return tr('En este cálculo, Stockfish prefiere ','In this search, Stockfish prefers ')+sanEs(pick.bestSan)+'.'
}

export async function compareMoves(engine, {fen,played,answer,original,personal=false,gameId,signal}) {
  signal?.throwIfAborted()
  if (personal) played = original ?? played
  if (answer === played) throw Error(tr('Elige dos jugadas distintas.','Choose two different moves.'))
  for (const move of [played,answer]) play(new Chess(fen),move)
  const pair = await compare(engine,{fen,played},{gameId,signal},350,answer)
  if (!pair) throw Error(tr('No hay una comparación disponible.','No comparison is available.'))
  const {better,actual} = pair
  const explanation = (personal
    ? tr('En la partida jugaste ','In the game you played ')+sanEs(actual.bestSan)+'. '+
      (actual.pv.length>1 ? tr('Una línea posible era ','One possible line was ')+lineText(actual)+'. ' : '')+
      tr('Con la solución del reto, el motor propone ','With the challenge solution, the engine suggests ')+lineText(better)+'. '
    : tr('Con la jugada del ejercicio, una línea posible es ','One possible line with the exercise move is ')+lineText(better)+
      tr('. Con tu alternativa, el motor propone ','. With your alternative, the engine suggests ')+lineText(actual)+'. ')+evaluations(better,actual)
  const tried=consequence(fen,actual,personal?tr('En la partida jugaste ','In the game you played '):tr('Probaste ','You tried '))
  const suggested=consequence(fen,better,personal?tr('En el reto puedes jugar ','In the challenge you can play '):
    tr('La jugada del ejercicio es ','The puzzle move is '))
  const mate=actual.bestSan.endsWith('#') || better.bestSan.endsWith('#')
  const simple=tried+' '+suggested+(mate?'':' '+preference(actual,better))
  return {simple,detail:explanation,explanation}
}

function facts(fen,uci) {
  const b = new Chess(fen)
  const m = play(b,uci)
  const end = terminal(b)
  const reply = !end && b.moves().find(san=>san.endsWith('#'))
  return {san:sanEs(m.san), mate:end==='checkmate', reply:reply && sanEs(reply)}
}

const winsByMate = s => s.type==='mate' && s.value>0
const losesByMate = s => s.type==='mate' && s.value<0
const uncertain = () => ({
  verdict:'unclear',
  explanation:tr('No hay una comparación suficientemente clara para puntuar este intento.',
    'The comparison is not clear enough to score this attempt.')
})

// Scores are always from the student's side of the same root. Use two searches
// and leave a neutral interval to avoid grading small, unstable differences.
async function classify(engine, {fen,played,answer,original,gameId,signal}, ms,deadline) {
  const search = evaluator(engine,{fen},{gameId,signal,deadline},ms)
  const rated = async move => {
    const r = await search(move)
    // A forced mate can end a search early. A shallow centipawn estimate
    // cannot establish equivalence, even if the two quick scores agree.
    const mate = r.score?.type==='mate' && r.depth>=14 && r.pvSan.at(-1)?.endsWith('#') &&
      r.pv.length===2*Math.abs(r.score.value)-(r.score.value>0?1:0)
    return r.depth>=8 && (r.budgetComplete || mate) ? r.score : null
  }
  const candidate = await rated(played)
  if (!candidate) return 'unclear'
  if (winsByMate(candidate) && played!==original) return 'mate'
  const target = await rated(answer)
  if (!target || losesByMate(target)) return 'unclear'
  if (losesByMate(candidate)) return 'worse'
  // Don't infer that a positive centipawn evaluation excludes a longer mate.
  if (winsByMate(target) && candidate.value>0) return 'unclear'
  const drop = winsByMate(target) ? Infinity : target.value - candidate.value
  if (original && played!==original) {
    const prior = await rated(original)
    if (!prior || winsByMate(prior)) return 'unclear'
    // A real improvement may still fall short of the reference. Don't penalize
    // it for failing a different objective from the one stated in the exercise.
    const improves = losesByMate(prior) || candidate.value-prior.value>=50
    if (improves) return drop<=50 ? 'equivalent' : 'unclear'
    if (drop<=50) return 'unclear'
  }
  if (drop>=100 && candidate.value<=250) return 'worse'
  return drop<=50 && played!==original ? 'equivalent' : 'unclear'
}

export async function assessMove(engine, options) {
  const {fen,played,answer,original,signal} = options
  signal?.throwIfAborted()
  const attempt = facts(fen,played)
  const target = facts(fen,answer)
  if (original) play(new Chess(fen),original)
  if (attempt.mate) return {verdict:'equivalent',explanation:tr('Jaque mate con ','Checkmate with ')+attempt.san+'.'}
  if (played===answer) return {verdict:'equivalent',explanation:tr('Has encontrado la jugada de referencia.','You found the reference move.')}
  if (original && target.mate) {
    return {verdict:'worse',explanation:attempt.san+tr(' no cumple el objetivo de dar mate en 1.',' misses the goal of checkmate in one.')}
  }
  if (attempt.reply && !target.reply) {
    return {verdict:'worse',explanation:tr('Tras ','After ')+attempt.san+
      tr(' el rival puede dar mate con ',', your opponent can checkmate with ')+attempt.reply+'.'}
  }
  if (target.reply) return uncertain()
  const stop=new AbortController()
  const cancel=()=>stop.abort()
  const deadline=performance.now()+4000
  const timer=setTimeout(cancel,4000)
  signal?.addEventListener('abort',cancel,{once:true})
  const timed={...options,signal:stop.signal}
  try {
    const first = await classify(engine,timed,170,deadline)
    signal?.throwIfAborted()
    if (first==='unclear'||stop.signal.aborted||performance.now()>=deadline) return uncertain()
    const second = await classify(engine,timed,330,deadline)
    signal?.throwIfAborted()
    if (first!==second||stop.signal.aborted||performance.now()>=deadline) return uncertain()
    if (second==='mate') return {verdict:'equivalent',
      explanation:tr('Stockfish encuentra mate a tu favor con ','Stockfish finds a mate for you with ')+attempt.san+
        tr(' en ambos cálculos.',' in both searches.')}
    if (second==='equivalent') return {verdict:second,
      explanation:tr('Stockfish valora ','Stockfish rates ')+attempt.san+
        tr(' cerca de la jugada de referencia o por encima en ambos cálculos.',' close to the reference move or better in both searches.')}
    return {verdict:'worse',
      explanation:tr('En dos búsquedas, Stockfish valora ','In two searches, Stockfish rates ')+attempt.san+
        tr(' claramente por debajo de la jugada de referencia.',' clearly below the reference move.')}
  } catch (error) {
    signal?.throwIfAborted()
    if (stop.signal.aborted) return uncertain()
    if (error?.name==='AbortError') throw error
    return uncertain()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort',cancel)
  }
}

// Mate in one is a separate, exact goal. A different move may still be winning.
function missedMate({fen,played,ply,answer}) {
  const b = new Chess(fen)
  if (!b.moves().some(san=>san.endsWith('#'))) return null
  const original = play(b,played)
  if (original.san.endsWith('#')) return null
  b.undo()
  const options = b.moves({verbose:true}).filter(m=>m.san.endsWith('#'))
  const solution = options.find(m=>m.lan===answer) ?? options[0]
  return {kind:'mateInOne',fen,played,ply,answer:solution.lan,line:[solution.lan],punishment:[played],
    explanation:tr('Jugaste ','You played ')+sanEs(original.san)+
      tr('. El objetivo de este reto es dar mate en 1. Una jugada que lo consigue es ',
         '. The goal of this challenge is checkmate in one. One move that achieves it is ')+sanEs(solution.san)+'.'}
}

// A short exchange actually played in the game helps rank otherwise similar
// candidates. It cannot create a challenge without an engine comparison.
const values={p:1,n:3,b:3,r:5,q:9}
const gain=m=>(values[m.captured]??0)+(m.promotion?values[m.promotion]-1:0)

async function decisions(fen,moves,color,signal) {
  const b = new Chess(fen)
  const roots = []
  const firstPly=2*Number(b.fen().split(' ')[5])-(b.turn()==='w'?1:0)
  const seen = new Set(), twice = new Set()
  const positionKey = fen => fen.split(' ').slice(0,4).join(' ')
  // Keep the reversible tail for repetition detection without replaying the
  // opening for each search after an irreversible move.
  let start = fen, from = 0, lastYield = performance.now()
  for (let i=0; i<moves.length; i++) {
    if (performance.now()-lastYield>=8) {
      await new Promise(done=>setTimeout(done,0))
      lastYield = performance.now()
    }
    signal?.throwIfAborted()
    const position = b.fen()
    const key = positionKey(position)
    const m = play(b,moves[i])
    const previous=roots.at(-1)
    if(previous) {
      previous.material+=m.color===color ? -gain(m) : gain(m)
      if(m.color!==color && m.san.endsWith('#')) previous.mated=true
    }
    if(m.color===color) {
      const root={fen:position,played:m.lan,ply:firstPly+i,start,history:moves.slice(from,i),material:-gain(m)}
      roots.push(root)
      // Draw claims and repeated positions cannot be reconstructed from a
      // training card alone. Account for these decisions without grading.
      const half = Number(position.split(' ')[4])
      if(seen.has(key)) twice.add(key)
      root.checkmate=m.san.endsWith('#')
      root.skip=seen.has(key) || half>=100 || root.checkmate
      seen.add(key)
      if(!root.skip) root.mate=missedMate(root)
      if(!root.skip && !root.mate) {
        // The opponent may claim by announcing a reply that reaches a
        // position for the third time, even if it wasn't actually played.
        root.skip=half>=99 || b.isThreefoldRepetition() ||
          (twice.size>0 && b.moves({verbose:true}).some(m=>twice.has(positionKey(m.after))))
      }
    }
    if (m.piece==='p' || m.captured) {
      seen.clear()
      twice.clear()
      start = b.fen()
      from = i+1
    }
  }
  return roots
}

// A conservative filter for practice suggestions, not a game adjudication.
function impact({better,actual}, minimum=100) {
  const value = s => s.type === 'mate' ? Math.sign(s.value)*2000 : s.value
  if (!better.score || !actual.score) return 0
  const a = value(better.score), b = value(actual.score)
  if (a < -250 || b > 250 || a-b < minimum) return 0
  return a-b
}

// Keep favorable positions out of the ordinary error filter. A separate,
// low-priority lesson requires both a large evaluation gap and a concrete
// capture of the moved rook or queen, with no immediate material recovery.
function priority(root,pair,phase='confirm') {
  const initial = phase==='screen'
  const ordinary = impact(pair,initial?75:100)
  if (ordinary) return ordinary
  const {better,actual} = pair
  if (actual.score?.type!=='cp' || better.score?.type!=='cp' || actual.score.value<=250 ||
      !actual.budgetComplete || !better.budgetComplete || actual.pv.length<2) return 0
  const minimum = initial ? 200 : phase==='reopen' ? 250 : 300
  if (better.score.value-actual.score.value < minimum) return 0
  const b = new Chess(root.fen)
  const m = play(b,actual.pv[0])
  if (m.captured || !['r','q'].includes(m.piece)) return 0
  const capture = play(b,actual.pv[1])
  if (capture.to!==m.to || capture.captured!==m.piece) return 0
  const recovery = b.moves({verbose:true}).some(v=>
    v.promotion || v.san.endsWith('#') || (v.captured && (v.to===m.to || ['r','q'].includes(v.captured))))
  return recovery ? 0 : 1
}

function challenge(root, {better,actual}) {
  const {fen,played,ply} = root
  let explanation = tr('Jugaste ','You played ')+sanEs(actual.bestSan)+'. '
  if (actual.pv.length>1) {
    const b = new Chess(fen)
    play(b,played)
    explanation += tr('El rival podía responder con ','Your opponent could respond with ')+sanEs(actual.pvSan[1])+'. '+
      explainMove(b.fen(),actual.pv[1],{reply:true})+' '
  }
  explanation += tr('Stockfish valora mejor ','Stockfish prefers ')+sanEs(better.bestSan)+'. '+explainMove(fen,better.bestmove)+' '
  if (better.pv.length>1) explanation += tr('Una continuación posible es ','One possible continuation is ')+lineText(better)+'. '
  explanation += evaluations(better,actual)
  return {kind:'improvement',fen,played,ply,answer:better.bestmove,line:better.pv,
    punishment:actual.pv.slice(0,4),explanation}
}

const rated=line=>line?.score && line.depth>=8
const usable=pair=>rated(pair?.better) && rated(pair.actual)

// A backup carries legal moves, not a trusted engine assessment. Reanalyse
// the position before offering any recommendation as a personal exercise.
export async function verifyChallenge(engine,{fen,played,answer,ply},{gameId,signal}={}) {
  signal?.throwIfAborted()
  const root = {fen,played,answer,ply}
  const mate = missedMate(root)
  if (mate) return mate
  if (facts(fen,played).mate) return null
  const options = {gameId,signal}
  // Give the saved move a fair comparison first. The unconstrained best move
  // can change between searches without invalidating the lesson or review.
  const saved = answer && answer!==played && await compare(engine,root,options,350,answer)
  if (usable(saved) && priority(root,saved,'reopen')) return challenge(root,saved)
  const pair = await compare(engine,root,options,350)
  if (!usable(pair) || !priority(root,pair)) return null
  if (usable(saved) && impact(saved,50) && !impact({better:pair.better,actual:saved.better},51)) {
    return challenge(root,saved)
  }
  return challenge(root,pair)
}

export async function reviewGame(engine, {moves,color,gameId,signal,onProgress,fen=standard}) {
  signal?.throwIfAborted()
  if (!Array.isArray(moves) || !['w','b'].includes(color)) throw Error(tr('Partida inválida.','Invalid game.'))
  const history=moves.slice()
  const total=Math.floor((history.length+Number(new Chess(fen).turn()===color))/2)
  let reported=-1,unclear=0
  function progress(done) {
    signal?.throwIfAborted()
    if(done>reported) {
      reported=done
      onProgress?.(done,total,unclear)
      signal?.throwIfAborted()
    }
  }
  progress(0)
  const roots = await decisions(fen,history,color,signal)
  const ranked = []
  const options = {gameId:gameId ?? fen,signal}
  let lastYield=performance.now()
  for (const [i,root] of roots.entries()) {
    if(performance.now()-lastYield>=8) {
      await new Promise(done=>setTimeout(done,0))
      lastYield=performance.now()
    }
    signal?.throwIfAborted()
    if(root.skip) {
      if(!root.checkmate) unclear++
    } else {
      const pair=!root.mate && await compare(engine,root,{...options,retry:false},90)
      if(!root.mate && !usable(pair)) unclear++
      const loss=root.mate ? 200 : usable(pair) && priority(root,pair,'screen')
      if(loss) {
        const weight=root.mated?4000:loss===1?1:loss+Math.max(0,root.material)*10
        ranked.push({weight,root})
        ranked.sort((a,b)=>b.weight-a.weight)
        if(ranked.length>3) ranked.pop()
      }
    }
    // Reserve the shortlisted decisions until they are actually confirmed.
    progress(i+1-ranked.length)
  }
  const challenges=[]
  for (const [i,{root}] of ranked.entries()) {
    if(root.mate) challenges.push(root.mate)
    else {
      const pair = await compare(engine,root,options,350)
      if(!usable(pair)) unclear++
      else if(priority(root,pair)) challenges.push(challenge(root,pair))
    }
    progress(total-ranked.length+i+1)
  }
  signal?.throwIfAborted()
  return challenges
}
