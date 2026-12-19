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

export function explainMove(fen, uci) {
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
    if (!m.captured && ['d4','e4','d5','e5'].includes(m.to)) action += ', en el centro'
  }
  const end = terminal(b)
  if (end) return action+'. '+endings[end]
  const replies = b.moves({verbose:true})
  const counterMate = replies.find(r=>r.san.endsWith('#'))
  if (counterMate) return action+'. El rival puede dar mate con '+sanEs(counterMate.san)+'.'
  if (b.inCheck()) {
    let detail = ''
    if (replies.length===1) detail = ' La única respuesta legal es '+sanEs(replies[0].san)+'.'
    else if (replies.every(r=>r.piece==='k')) detail = ' El rival tiene que mover el rey.'
    return action+' y da jaque.'+detail
  }
  // Legal captures only. Being capturable does not imply a material loss.
  const capture = replies.find(r=>r.captured &&
    (r.isEnPassant() ? r.to[0]+r.from[1] : r.to) === m.to)
  const detail = capture ? ' El rival puede capturar la pieza de '+m.to+' con '+sanEs(capture.san)+'.' : ''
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
  const rated = Number.isSafeInteger(score?.value) &&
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
async function compare(engine, root, {gameId,signal}, ms, answer) {
  const {fen, played, start=fen, history=[]} = root
  async function search(searchmove) {
    signal?.throwIfAborted()
    let result = await engine.search(start, {
      moves:history, level:20, ms, gameId, signal, searchmove
    })
    signal?.throwIfAborted()
    // At the time limit the final move can differ from the last scored PV.
    // Ask for that exact move once, never borrow another line's evaluation.
    if(result.bestmove && !result.score) {
      result=await engine.search(start,{
        moves:history,level:20,ms:Math.max(ms,180),gameId,signal,searchmove:searchmove??result.bestmove
      })
      signal?.throwIfAborted()
    }
    const line = structuredAnalysis(fen,result)
    if (searchmove && line.bestmove !== searchmove) throw Error('El motor no analizó la jugada solicitada.')
    return line
  }
  const better = await search(answer)
  if (!better.bestmove || better.bestmove === played) return null
  const actual = await search(played)
  return {better,actual}
}

function evaluations(better,actual) {
  const color = better.turn
  if (!better.score || !actual.score) return 'El motor no pudo puntuar ambas líneas.'
  const estimate = r => scoreText(r.score,color)+
    (r.score.type==='cp'?' para las '+sides[color]:'')+' con '+sanEs(r.bestSan)
  return 'Stockfish estima '+estimate(better)+' y '+estimate(actual)+'.'
}

export async function compareMoves(engine, {fen,played,answer,gameId,signal}) {
  signal?.throwIfAborted()
  if (answer === played) throw Error('Elige dos jugadas distintas.')
  for (const move of [played,answer]) play(new Chess(fen),move)
  const pair = await compare(engine,{fen,played},{gameId,signal},350,answer)
  if (!pair) throw Error('No hay una comparación disponible.')
  const {better,actual} = pair
  const explanation = 'Con la jugada del ejercicio, una línea posible es '+lineText(better)+'. '+
    'Con tu alternativa, el motor propone '+lineText(actual)+'. '+evaluations(better,actual)
  return {explanation}
}

async function decisions(fen,moves,color,signal) {
  const b = new Chess(fen)
  const candidates = []
  const seen = new Set()
  // Keep the reversible tail for repetition detection without replaying the
  // opening for each search after an irreversible move.
  let start = fen, from = 0
  for (let i=0; i<moves.length; i++) {
    if (i && i%32 === 0) await new Promise(done=>setTimeout(done,0))
    signal?.throwIfAborted()
    const position = b.fen()
    const key = position.split(' ').slice(0,4).join(' ')
    const m = play(b,moves[i])
    // Avoid training on a draw claim that cannot be recovered from a FEN.
    if (m.color === color && !seen.has(key) && Number(position.split(' ')[4]) < 99 &&
        !m.san.endsWith('#') && !b.isThreefoldRepetition()) {
      seen.add(key)
      candidates.push({fen:position,played:m.lan,ply:i+1,start,history:moves.slice(from,i)})
    }
    if (m.piece==='p' || m.captured) {
      start = b.fen()
      from = i+1
    }
  }
  const limit = 18
  if (candidates.length <= limit) return candidates
  return Array.from({length:limit},(_,i)=>candidates[Math.round(i*(candidates.length-1)/(limit-1))])
}

// A conservative filter for practice suggestions, not a game adjudication.
function impact({better,actual}) {
  const value = s => s.type === 'mate' ? Math.sign(s.value)*2000 : s.value
  if (!better.score || !actual.score) return 0
  const a = value(better.score), b = value(actual.score)
  if (a < -250 || b > 250 || a-b < 150) return 0
  return a-b
}

function challenge(root, {better,actual}) {
  const {fen,played,ply} = root
  let explanation = 'Jugaste '+sanEs(actual.bestSan)+'. '
  if (actual.pv.length>1) {
    const b = new Chess(fen)
    play(b,played)
    explanation += 'El rival podía responder con '+sanEs(actual.pvSan[1])+'. '+
      explainMove(b.fen(),actual.pv[1])+' '
  }
  explanation += 'Stockfish prefiere '+sanEs(better.bestSan)+'. '+explainMove(fen,better.bestmove)+' '
  if (better.pv.length>1) explanation += 'Una continuación posible es '+lineText(better)+'. '
  explanation += evaluations(better,actual)
  return {fen,played,ply,answer:better.bestmove,line:better.pv,explanation}
}

// A backup carries legal moves, not a trusted engine assessment. Reanalyse
// the position before offering any recommendation as a personal exercise.
export async function verifyChallenge(engine,{fen,played,ply},{gameId,signal}) {
  const root={fen,played,ply}
  const pair=await compare(engine,root,{gameId,signal},350)
  return pair && impact(pair) ? challenge(root,pair) : null
}

export async function reviewGame(engine, {moves,color,gameId,signal,onProgress,fen=standard}) {
  signal?.throwIfAborted()
  if (!Array.isArray(moves) || !['w','b'].includes(color)) throw Error('Partida inválida.')
  const roots = await decisions(fen,moves.slice(),color,signal)
  const ranked = []
  const options = {gameId:gameId ?? fen,signal}
  onProgress?.(0,roots.length)
  for (const [i,root] of roots.entries()) {
    const pair = await compare(engine,root,options,90)
    const loss = pair && impact(pair)
    if (loss) ranked.push({loss,root})
    if (i+1 < roots.length) onProgress?.(i+1,roots.length)
  }
  // Require a second, longer search to support each recommendation.
  const challenges = []
  for (const {root} of ranked.sort((a,b)=>b.loss-a.loss).slice(0,3)) {
    const pair = await compare(engine,root,options,260)
    if (pair && impact(pair)) challenges.push(challenge(root,pair))
  }
  signal?.throwIfAborted()
  onProgress?.(roots.length,roots.length)
  return challenges
}
