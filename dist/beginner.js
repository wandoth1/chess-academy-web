import { Chess } from './vendor/chess.js'
import { automaticEnd, standard } from './game.js'
import { tr } from './language.js'

// Dos rivales locales sin motor ni estimación de Elo. Los valores sirven para
// elegir jugadas plausibles y nunca se muestran como evaluación de la posición.
const value = { p:1, n:3, b:3.2, r:5, q:9, k:0 }
const defaults = {
  1: { errorRate:0.42, delayMs:380, variation:0.8 },
  2: { errorRate:0.16, delayMs:520, variation:0.35 }
}

function checkAbort(signal) {
  if (signal?.aborted) throw new DOMException(tr('Turno cancelado.','Turn cancelled.'), 'AbortError')
}

function pause(ms, signal) {
  checkAbort(signal)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(timer)
      reject(new DOMException(tr('Turno cancelado.','Turn cancelled.'), 'AbortError'))
    }
    signal?.addEventListener('abort', cancel, { once:true })
  })
}

// Al principio, desarrollar piezas menores y peones centrales. En los finales
// el rey se acerca al centro y los peones reciben más peso según avanzan.
function plan(m, ending) {
  const rank = m.color==='w' ? Number(m.to[1]) : 9-Number(m.to[1])
  const home = m.color==='w' ? '1' : '8'
  let score = /^[de][45]$/.test(m.to) ? 0.45 : /^[c-f][3-6]$/.test(m.to) ? 0.22 : 0
  if (m.isKingsideCastle() || m.isQueensideCastle()) return 1.15
  if (m.piece==='p') {
    if (m.isBigPawn() && /[cde]/.test(m.to)) score += 0.38
    score += (ending ? 0.13 : 0.035) * (rank-2)
  }
  if (m.piece==='n' || m.piece==='b') {
    if (m.from[1]===home) score += 0.36
    if (m.to[1]===home) score -= 0.25
    if (m.piece==='n' && /[ah]/.test(m.to)) score -= 0.25
  }
  if (!ending && m.piece==='k') score -= 0.8
  if (!ending && (m.piece==='q' || m.piece==='r') && m.from[1]===home) score -= 0.24
  if (m.san.endsWith('+')) score += 0.33
  if (m.promotion==='q') score += 0.4
  return score
}

// El aficionado considera una respuesta rival. El balance de una recaptura
// es solo una aproximación y puede equivocarse ante clavadas y combinaciones.
function danger(after, replies, color) {
  let risk = 0
  for (const reply of replies) {
    if (reply.endsWith('#')) return 100
    let loss = reply.includes('=Q') ? 8 : 0
    const capture = reply.match(/x([a-h][1-8])/)
    if (capture) {
      const square = capture[1]
      loss += value[after.get(square)?.type || 'p'] // destino vacío al paso
      if (after.isAttacked(square, color)) {
        const attacker = /^[KQRBN]/.test(reply) ? reply[0].toLowerCase() : 'p'
        loss -= value[attacker]
      }
    }
    risk = Math.max(risk, loss)
  }
  return risk
}

function evaluate(m, level) {
  const after = new Chess(m.after)
  const replies = level===2 ? after.moves() : null
  if (after.isInsufficientMaterial() || (replies ? !replies.length : after.isStalemate())) return -0.5
  const gain = (value[m.captured] || 0) + (m.promotion ? value[m.promotion]-1 : 0)
  // El aprendiz solo se fija en los ataques a la pieza que acaba de mover.
  if (level===1) {
    return gain - (after.isAttacked(m.to, after.turn()) ? 0.32*value[m.promotion || m.piece] : 0)
  }
  return gain - danger(after, replies, m.color)
}

// Se toma una instantánea antes de ceder el control al navegador. No se toca
// el historial de la partida. rng, delayMs y errorRate admiten pruebas repetibles.
export async function beginnerMove(board, level, {
  signal, rng=Math.random, delayMs=defaults[level]?.delayMs, errorRate=defaults[level]?.errorRate
}={}) {
  checkAbort(signal)
  if (![1,2].includes(level) || !Number.isFinite(delayMs) || delayMs<0 ||
      !Number.isFinite(errorRate) || errorRate<0 || errorRate>1 || typeof rng!=='function') {
    throw new TypeError(tr('Parámetros del rival local inválidos.','Invalid local opponent settings.'))
  }
  const position = new Chess(board.fen())
  if (delayMs) await pause(delayMs, signal)
  checkAbort(signal)
  const legal = position.moves({verbose:true})
  if (!legal.length || position.isInsufficientMaterial()) return {bestmove:null}
  const mate = legal.find(m => m.san.endsWith('#'))
  if (mate || legal.length===1) return {bestmove:(mate || legal[0]).lan}

  const ending = position.board().flat().filter(p => p && p.type!=='p').length <= 6
  const overlook = rng() < errorRate
  const choices = []
  let start = performance.now()
  for (const m of legal) {
    const purpose = plan(m, ending) + rng()*defaults[level].variation
    choices.push({ move:m.lan, purpose, score:purpose+evaluate(m, level) })
    // Evita monopolizar la interfaz si hay muchas jugadas o el equipo es lento.
    if (performance.now()-start > 8) {
      await pause(0, signal)
      start = performance.now()
    }
  }
  checkAbort(signal)
  choices.sort((a,b) => b.score-a.score)
  if (!overlook) return {bestmove:choices[0].move}
  // En un descuido descarta su primera opción y sigue una idea atractiva
  // (por ejemplo, dar jaque) sin calcular su coste táctico.
  const others = choices.slice(1).sort((a,b) => b.purpose-a.purpose)
  return {bestmove:others[0].move}
}

// Level 8 mixes a careful amateur with Stockfish Starter. Level 9 uses
// Stockfish's own variation between Starter (skill 0) and Basic (skill 4).
export async function bridgeReply(engine, play, signal, {rng=Math.random,delayMs=420}={}) {
  checkAbort(signal)
  const {level,b,positionId}=play
  if (level!==8 && level!==9) throw new TypeError(tr('Rival inválido.','Invalid opponent.'))
  if (play.over || automaticEnd(b,play.keys)) return {bestmove:null}
  const fen=b.fen()
  const legal=b.moves({verbose:true})
  const mate=legal.find(m=>m.san.endsWith('#'))
  if (mate || legal.length===1) return {bestmove:(mate||legal[0]).lan}
  const reply=level===8 && rng()<0.55
    ? await beginnerMove(b,2,{signal,rng,delayMs,errorRate:0.04})
    : await engine.search(standard,{level:level===8?0:2,ms:level===8?120:180,
        signal,gameId:positionId,moves:play.moves.slice()})
  checkAbort(signal)
  if (play.over || play.positionId!==positionId || play.b.fen()!==fen)
    throw new DOMException(tr('La posición ha cambiado.','The position has changed.'),'AbortError')
  if (!legal.some(m=>m.lan===reply?.bestmove)) throw Error(tr('Respuesta ilegal del rival.','Illegal opponent move.'))
  return {bestmove:reply.bestmove}
}
