import { Chess } from './vendor/chess.js'
import { standard, names, sides, sanEs, automaticEnd as terminal, endings } from './game.js'

// Use the rules engine for statements about the board. A variation illustrates
// one legal continuation, never proof that every response has the same outcome.
function play(board, uci) {
  if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
    throw Error('Jugada UCI inválida.')
  }
  const m = board.move({from:uci.slice(0,2), to:uci.slice(2,4), promotion:uci[4]})
  if (m.lan !== uci) throw Error('Promoción inválida.')
  return m
}

function piece(kind) {
  return (kind === 'q' || kind === 'r' ? 'la ' : 'el ') + names[kind]
}

export function explainMove(fen, uci, {reply=false}={}) {
  const b = new Chess(fen)
  const escaping = b.inCheck()
  const m = play(b, uci)
  let action
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    const short = m.isKingsideCastle()
    action = 'Enroque ' + (short ? 'corto' : 'largo') + '. El rey va a ' + m.to +
      ' y la torre a ' + (short ? 'f' : 'd') + m.to[1]
  } else {
    const subject = piece(m.piece)
    action = subject[0].toUpperCase()+subject.slice(1)+' va de '+m.from+' a '+m.to
    if (m.isEnPassant()) action += ' y captura al paso el peón de '+m.to[0]+m.from[1]
    else if (m.captured) action += ' y captura '+piece(m.captured)
    if (m.promotion) action += ' y se convierte en '+names[m.promotion]
  }
  const end = terminal(b)
  if (end) return action+'. '+endings[end]
  const replies = b.moves({verbose:true})
  const can = reply ? 'Puedes' : 'El rival puede'
  const counterMate = replies.find(r=>r.san.endsWith('#'))
  if (counterMate) return action+'. '+can+' dar mate con '+sanEs(counterMate.san)+'.'
  if (b.inCheck()) {
    let detail = ''
    if (replies.length===1) detail = ' La única respuesta legal es '+sanEs(replies[0].san)+'.'
    else if (replies.every(r=>r.piece==='k')) detail = (reply?' Tienes':' El rival tiene')+' que mover el rey.'
    return action+' y da jaque.'+detail
  }
  // Legal captures only. Being capturable does not imply a material loss.
  const capture = replies.find(r=>r.captured &&
    (r.isEnPassant() ? r.to[0]+r.from[1] : r.to) === m.to)
  const detail = capture ? ' '+can+' capturar la pieza de '+m.to+' con '+sanEs(capture.san)+'.' : ''
  return action+(escaping ? ' y resuelve el jaque.' : '.')+detail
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
  if (pv[0] !== bestmove) throw Error('La variante no coincide con la recomendación.')
  const pvSan = pv.map(move => play(b, move).san)
  const rated = Number.isSafeInteger(score?.value) && !score.bound && !score.lowerbound && !score.upperbound &&
    (score.type === 'cp' || (score.type === 'mate' && score.value !== 0))
  return {
    turn, terminal:null, bestmove, bestSan:pvSan[0], pv, pvSan,
    depth:Number.isSafeInteger(depth) && depth>0 ? depth : 0,
    score:rated ? {type:score.type, value:score.value, pov:turn} : null
  }
}

function scoreText(score, color) {
  if (!score) return 'sin valoración'
  if (score.type === 'mate') {
    const side = score.value > 0 ? score.pov : (score.pov === 'w' ? 'b' : 'w')
    return 'mate en '+Math.abs(score.value)+' para las '+sides[side]
  }
  const value = (score.pov === color ? 1 : -1) * score.value / 100
  return (value > 0 ? '+' : '') + value.toFixed(2).replace('.',',')
}

const lineText = r => r.pvSan.slice(0,5).map(sanEs).join(' ')

export function describeAnalysis(fen, result) {
  const r = structuredAnalysis(fen, result)
  if (r.terminal) return endings[r.terminal]
  if (!r.bestmove) return 'No hay una variante disponible para esta posición.'
  const rating = r.score ? ' El motor estima '+scoreText(r.score,'w')+
    (r.score.type==='cp' ? ' para las blancas.' : '.') : ''
  return 'Stockfish sugiere '+sanEs(r.bestSan)+'. '+explainMove(fen,r.bestmove)+
    (r.pv.length>1 ? ' Una línea posible es '+lineText(r)+'.' : '')+rating
}

// Both searches start at the very same root. Restricting the first move keeps
// UCI mate distances and the side used to score both choices comparable.
function evaluator(engine, root, {gameId,signal}, ms) {
  const {fen, start=fen, history=[]} = root
  // Compare choices with the same node budget, keeping a time ceiling for
  // slow devices. Avoid favoring a choice merely because the CPU was free.
  const budget = time => ({ms:time,nodes:time*200})
  return async function search(searchmove) {
    signal?.throwIfAborted()
    let limit = budget(ms)
    let result = await engine.search(start, {
      moves:history, level:20, ...limit, gameId, signal, searchmove
    })
    signal?.throwIfAborted()
    // At the time limit the final move can differ from the last scored PV.
    // Ask for that exact move once, never borrow another line's evaluation.
    if(result.bestmove && !result.score) {
      limit = budget(Math.max(ms,180))
      result=await engine.search(start,{
        moves:history,level:20,...limit,gameId,signal,searchmove:searchmove??result.bestmove
      })
      signal?.throwIfAborted()
    }
    const line = structuredAnalysis(fen,result)
    if (searchmove && line.bestmove !== searchmove) throw Error('El motor no analizó la jugada solicitada.')
    // Stockfish may hit the wall clock well before its requested node count.
    // Other engine adapters can provide a completed depth without a node count.
    line.budgetComplete = result.nodes === undefined ? line.depth>=12 :
      Number.isSafeInteger(result.nodes) && result.nodes>=limit.nodes
    return line
  }
}

async function compare(engine, root, options, ms, answer) {
  const search = evaluator(engine,root,options,ms)
  const better = await search(answer)
  if (!better.bestmove || better.bestmove === root.played) return null
  const actual = await search(root.played)
  return {better,actual}
}

function evaluations(better,actual) {
  const color = better.turn
  if (!better.score || !actual.score) return 'El motor no pudo puntuar ambas líneas.'
  const estimate = r => scoreText(r.score,color)+
    (r.score.type==='cp'?' para las '+sides[color]:'')+' con '+sanEs(r.bestSan)
  return 'Stockfish estima '+estimate(better)+' y '+estimate(actual)+'.'
}

export async function compareMoves(engine, {fen,played,answer,original,personal=false,gameId,signal}) {
  signal?.throwIfAborted()
  if (personal) played = original ?? played
  if (answer === played) throw Error('Elige dos jugadas distintas.')
  for (const move of [played,answer]) play(new Chess(fen),move)
  const pair = await compare(engine,{fen,played},{gameId,signal},350,answer)
  if (!pair) throw Error('No hay una comparación disponible.')
  const {better,actual} = pair
  const explanation = (personal
    ? 'En la partida jugaste '+sanEs(actual.bestSan)+'. '+
      (actual.pv.length>1 ? 'Una línea posible era '+lineText(actual)+'. ' : '')+
      'Con la solución del reto, el motor propone '+lineText(better)+'. '
    : 'Con la jugada del ejercicio, una línea posible es '+lineText(better)+
      '. Con tu alternativa, el motor propone '+lineText(actual)+'. ')+evaluations(better,actual)
  return {explanation}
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
  explanation:'No hay una comparación suficientemente clara para puntuar este intento.'
})

// Scores are always from the student's side of the same root. Use two searches
// and leave a neutral interval to avoid grading small, unstable differences.
async function classify(engine, {fen,played,answer,original,gameId,signal}, ms) {
  const search = evaluator(engine,{fen},{gameId,signal},ms)
  const rated = async move => {
    const r = await search(move)
    // A forced mate can end a search early. A shallow centipawn estimate
    // cannot establish equivalence, even if the two quick scores agree.
    const mate = r.score?.type==='mate' && r.depth>=14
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
  if (attempt.mate) return {verdict:'equivalent',explanation:'Jaque mate con '+attempt.san+'.'}
  if (played===answer) return {verdict:'equivalent',explanation:'Has encontrado la jugada de referencia.'}
  if (original && target.mate) {
    return {verdict:'worse',explanation:attempt.san+' no cumple el objetivo de dar mate en 1.'}
  }
  if (attempt.reply && !target.reply) {
    return {verdict:'worse',explanation:'Tras '+attempt.san+' el rival puede dar mate con '+attempt.reply+'.'}
  }
  if (target.reply) return uncertain()
  try {
    const first = await classify(engine,options,170)
    signal?.throwIfAborted()
    if (first==='unclear') return uncertain()
    const second = await classify(engine,options,330)
    signal?.throwIfAborted()
    if (first!==second) return uncertain()
    if (second==='mate') return {verdict:'equivalent',
      explanation:'Stockfish encuentra mate a tu favor con '+attempt.san+' en ambos cálculos.'}
    if (second==='equivalent') return {verdict:second,
      explanation:'Stockfish valora '+attempt.san+' cerca de la jugada de referencia o por encima en ambos cálculos.'}
    return {verdict:'worse',
      explanation:'En dos búsquedas, Stockfish valora '+attempt.san+' claramente por debajo de la jugada de referencia.'}
  } catch (error) {
    signal?.throwIfAborted()
    if (error?.name==='AbortError') throw error
    return uncertain()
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
    explanation:'Jugaste '+sanEs(original.san)+'. El objetivo de este reto es dar mate en 1. '+
      'Una jugada que lo consigue es '+sanEs(solution.san)+'.'}
}

async function decisions(fen,moves,color,signal) {
  const b = new Chess(fen)
  const candidates = [], mates = []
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
    // Avoid training on a draw claim that cannot be recovered from a FEN.
    const half = Number(position.split(' ')[4])
    if (m.color===color && seen.has(key)) twice.add(key)
    if (m.color === color && !seen.has(key) && half<100 && !m.san.endsWith('#')) {
      seen.add(key)
      const root = {fen:position,played:m.lan,ply:i+1,start,history:moves.slice(from,i)}
      const mate = missedMate(root)
      if (mate) mates.push(mate)
      else if (half<99 && !b.isThreefoldRepetition()) {
        // The opponent may claim by announcing a reply that reaches a
        // position for the third time, even if it wasn't actually played.
        const replies = twice.size ? b.moves({verbose:true}) : null
        if (!replies?.some(m=>twice.has(positionKey(m.after)))) {
          root.urgent = replies ? replies.some(m=>m.san.endsWith('#')) : b.moves().some(san=>san.endsWith('#'))
          candidates.push(root)
        }
      }
    }
    if (m.piece==='p' || m.captured) {
      seen.clear()
      twice.clear()
      start = b.fen()
      from = i+1
    }
  }
  const limit = 18
  if (mates.length>=3) return {mates:mates.slice(0,3),roots:[]}
  if (candidates.length<=limit) return {mates,roots:candidates}
  const urgent = candidates.filter(r=>r.urgent).slice(0,limit)
  const rest = candidates.filter(r=>!r.urgent)
  const n = limit-urgent.length
  const sample = Array.from({length:n},(_,i)=>rest[Math.round(i*(rest.length-1)/Math.max(1,n-1))])
  return {mates,roots:[...urgent,...sample]}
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
  let explanation = 'Jugaste '+sanEs(actual.bestSan)+'. '
  if (actual.pv.length>1) {
    const b = new Chess(fen)
    play(b,played)
    explanation += 'El rival podía responder con '+sanEs(actual.pvSan[1])+'. '+
      explainMove(b.fen(),actual.pv[1],{reply:true})+' '
  }
  explanation += 'Stockfish valora mejor '+sanEs(better.bestSan)+'. '+explainMove(fen,better.bestmove)+' '
  if (better.pv.length>1) explanation += 'Una continuación posible es '+lineText(better)+'. '
  explanation += evaluations(better,actual)
  return {kind:'improvement',fen,played,ply,answer:better.bestmove,line:better.pv,
    punishment:actual.pv.slice(0,4),explanation}
}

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
  if (saved && priority(root,saved,'reopen')) return challenge(root,saved)
  const pair = await compare(engine,root,options,350)
  if (!pair || !priority(root,pair)) return null
  if (saved && impact(saved,50) && !impact({better:pair.better,actual:saved.better},51)) {
    return challenge(root,saved)
  }
  return challenge(root,pair)
}

export async function reviewGame(engine, {moves,color,gameId,signal,onProgress,fen=standard}) {
  signal?.throwIfAborted()
  if (!Array.isArray(moves) || !['w','b'].includes(color)) throw Error('Partida inválida.')
  const {roots,mates} = await decisions(fen,moves.slice(),color,signal)
  const ranked = []
  const options = {gameId:gameId ?? fen,signal}
  const total = roots.length + mates.length
  onProgress?.(mates.length,total)
  for (const [i,root] of roots.entries()) {
    const pair = await compare(engine,root,options,90)
    const loss = pair && priority(root,pair,'screen')
    if (loss) ranked.push({loss,root})
    if (i+1 < roots.length) onProgress?.(mates.length+i+1,total)
  }
  // Require a second, longer search to support each recommendation.
  const challenges = mates
  for (const {root} of ranked.sort((a,b)=>b.loss-a.loss).slice(0,3-mates.length)) {
    const pair = await compare(engine,root,options,350)
    if (pair && priority(root,pair)) challenges.push(challenge(root,pair))
  }
  signal?.throwIfAborted()
  onProgress?.(total,total)
  return challenges
}
