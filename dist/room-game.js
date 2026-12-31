import {createBoard,move,automaticEnd,adjudicate} from './game.js'
import {tr} from './language.js'
import {increment,initialTime,validSnapshot} from './clock.js'

const uci=/^[a-h][1-8][a-h][1-8][qrbn]?$/
const validMoves=moves=>Array.isArray(moves) && moves.length<=20_000
const validColor=color=>color==='w'||color==='b'
const invalid=()=>{throw Error(tr('Partida de sala no válida.','Invalid room game.'))}

// FIDE 5.1.2. Test the remaining side's material. Some minor pieces CAN
// mate with help from a blocking enemy piece, so don't use a point threshold.
// This covers material impossibility, not arbitrary fortresses.
export function resignationResult(b,resigning) {
  const pieces=b.board().flat().filter(p=>p && p.type!=='k')
  const remaining=pieces.filter(p=>p.color!==resigning)
  const win=resigning==='w'?'0-1':'1-0'
  if(!remaining.length) return '1/2-1/2'
  if(remaining.length===1 && remaining[0].type==='n' &&
    pieces.every(p=>p.color!==resigning || p.type==='q')) return '1/2-1/2'
  if(remaining.every(p=>p.type==='b') && !pieces.some(p=>p.type==='n'||p.type==='p')) {
    const squares=new Set(pieces.filter(p=>p.type==='b').map(p=>b.squareColor(p.square)))
    if(squares.size===1) return '1/2-1/2'
  }
  return win
}

// FIDE 6.9: a fallen flag loses unless the opponent cannot checkmate by any
// series of legal moves. Answer "cannot" only when proven: material, a wall
// of blocked pawns, or a short exhaustive search (forced captures). Anything
// larger is scored as a loss. Arbitrary fortresses are not solved.
export function timeoutResult(b,loser) {
  const winner=loser==='w'?'b':'w'
  return canCheckmate(new b.constructor(b.fen()),winner,{nodes:64})
    ?winner==='w'?'1-0':'0-1':'1/2-1/2'
}
function canCheckmate(b,winner,budget) {
  if(b.isCheckmate()) return b.turn()!==winner
  if(b.isStalemate() || resignationResult(b,winner==='w'?'b':'w')==='1/2-1/2' || deadWall(b)) return false
  // Only narrow trees (forced replies) can be exhausted within the budget.
  const moves=b.moves()
  if(moves.length>8 || budget.nodes--<=0) return true
  for(const move of moves) {
    b.move(move)
    const found=canCheckmate(b,winner,budget)
    b.undo()
    if(found) return true
  }
  return false
}
// Only kings and pawns, no pawn able to move or capture, and no king able to
// reach an undefended enemy pawn: no check can ever happen again.
function deadWall(b) {
  const pieces=b.board().flat().filter(Boolean)
  if(pieces.some(p=>p.type!=='k' && p.type!=='p')) return false
  // Includes en passant, which the squares below do not show.
  if(b.moves({verbose:true}).some(m=>m.captured)) return false
  const at=new Map(pieces.map(p=>[(p.square.charCodeAt(0)-97)+8*(Number(p.square[1])-1),p]))
  const attacked={w:new Set(),b:new Set()}
  for(const [square,p] of at) {
    if(p.type!=='p') continue
    const step=p.color==='w'?8:-8,file=square%8
    if(at.get(square+step)?.type!=='p') return false
    for(const side of [-1,1]) {
      if(file+side<0 || file+side>7) continue
      const target=square+step+side,other=at.get(target)
      if(other?.type==='p' && other.color!==p.color) return false
      attacked[p.color].add(target)
    }
  }
  for(const [start,king] of at) {
    if(king.type!=='k') continue
    const enemy=king.color==='w'?'b':'w',seen=new Set([start]),queue=[start]
    for(const square of queue) for(const df of [-1,0,1]) for(const dr of [-1,0,1]) {
      const file=square%8+df,rank=Math.floor(square/8)+dr,next=rank*8+file
      if(file<0 || file>7 || rank<0 || rank>7 || seen.has(next) || attacked[enemy].has(next)) continue
      const other=at.get(next)
      if(other?.type==='p') {
        if(other.color===enemy) return false
        continue
      }
      seen.add(next)
      queue.push(next)
    }
  }
  return true
}

// A public entry point always starts from standard chess. Only a previously
// verified local board with a matching history prefix can seed an update.
export function roomGame(input) {
  return replay(input)
}

// Never use a caller-provided move list or set of repetition keys as proof
// of the previous position. These snapshots are private and live with the board.
const verified=new WeakMap()

function copyBoard(previous) {
  const board=createBoard()
  const saved=previous && verified.get(previous.b)
  if(!saved || typeof structuredClone!=='function' || saved.moves.length!==previous.moves.length ||
     !saved.moves.every((m,i)=>previous.moves[i]===m)) return board
  // Keep the entire chess.js history, not just its FEN, for PGN and repetition.
  // The bundled Chess class stores cloneable data on the instance. Retain the
  // new instance's prototype without depending on any particular field names.
  try {
    const data=structuredClone(previous.b)
    if(Object.keys(data).length!==Object.keys(previous.b).length) return board
    Object.assign(board.b,data)
    if(board.b.fen()!==saved.frames.at(-1).fen) return createBoard()
    board.moves=saved.moves.slice()
    board.frames=saved.frames.map(f=>({...f}))
    board.keys=saved.keys.slice()
    board.last=saved.last.slice()
    return board
  } catch {
    return createBoard()
  }
}

function replay({moves=[],color,reason=null,result='*',createdAt,clock},previous) {
  if(!validMoves(moves) || !validColor(color) || !['*','1-0','0-1','1/2-1/2'].includes(result)) invalid()
  const game={...copyBoard(previous),color,flipped:color==='b',claimed:reason==='claim'}
  const {b,keys}=game
  b.setHeader('Event','Chess Academy')
  if(createdAt!==undefined) {
    if(!Number.isSafeInteger(createdAt)||createdAt<0||createdAt>253402300799999) invalid()
    b.setHeader('Date',new Date(createdAt).toISOString().slice(0,10).replaceAll('-','.'))
  }
  b.setHeader('White',tr('Blancas','White'))
  b.setHeader('Black',tr('Negras','Black'))
  if(clock) b.setHeader('TimeControl',initialTime(clock.control)/1000+'+'+increment(clock.control)/1000)

  // Avoid rescanning the entire history at every ply of a long game.
  const counts=new Map()
  for(const key of keys) counts.set(key,(counts.get(key)??0)+1)
  let end=null
  for(let i=game.moves.length;i<moves.length;i++) {
    const code=moves[i]
    if(end || typeof code!=='string' || !uci.test(code)) invalid()
    move(game,code)
    const key=keys.at(-1)
    const count=(counts.get(key)??0)+1
    counts.set(key,count)
    end=automaticEnd(b,count>=5?keys:[])
  }
  if(reason!==null && (end?reason!==end:!['claim','resign','agreement','inactive','timeout'].includes(reason))) invalid()

  // claimable is local to the player to move. A recorded claim must be valid
  // on this position, but both players need to be able to replay it.
  let outcome=adjudicate(game,game.claimed)
  if(game.claimed && !outcome) invalid()
  if(reason==='agreement' || reason==='inactive') {
    const agreed=reason==='agreement'
    if(agreed ? moves.length<2 || result!=='1/2-1/2' : result!=='*') invalid()
    outcome=result
    game.over=true
    game.claimable=false
    game.status=agreed?tr('Tablas por acuerdo.','Draw by agreement.'):
      clock && moves.length<2?tr('Partida cerrada sin resultado: faltó una primera jugada a tiempo.',
        'Game closed with no result: a first move was not made in time.'):
      tr('Partida archivada por inactividad, sin resultado.','Game archived due to inactivity, with no result.')
    b.setHeader('Result',outcome)
  } else if(reason==='resign') {
    if(!['w','b'].some(side=>resignationResult(b,side)===result)) invalid()
    outcome=result
    game.over=true
    game.claimable=false
    game.status=result==='1/2-1/2'
      ?resignationResult(b,'w')===result
        ?tr('Tablas por abandono. Las negras no pueden dar mate.','Draw on resignation. Black cannot checkmate.')
        :tr('Tablas por abandono. Las blancas no pueden dar mate.','Draw on resignation. White cannot checkmate.')
      :result==='1-0'
      ?tr('Las negras abandonan. Ganan las blancas.','Black resigns. White wins.')
      :tr('Las blancas abandonan. Ganan las negras.','White resigns. Black wins.')
    b.setHeader('Result',outcome)
  } else if(reason==='timeout') {
    // The server decided who flagged. Accept only a result it could reach.
    const loser=b.turn(),winner=loser==='w'?'b':'w'
    if(moves.length<2 || result!=='1/2-1/2' && result!==(winner==='w'?'1-0':'0-1')) invalid()
    outcome=result
    game.over=true
    game.claimable=false
    game.status=result==='1/2-1/2'
      ?loser==='w'
        ?tr('Tablas: se agotó el tiempo de las blancas y las negras no pueden dar mate.','Draw: White ran out of time and Black cannot checkmate.')
        :tr('Tablas: se agotó el tiempo de las negras y las blancas no pueden dar mate.','Draw: Black ran out of time and White cannot checkmate.')
      :loser==='w'
        ?tr('Las blancas se quedan sin tiempo. Ganan las negras.','White ran out of time. Black wins.')
        :tr('Las negras se quedan sin tiempo. Ganan las blancas.','Black ran out of time. White wins.')
    b.setHeader('Result',outcome)
  } else if(!game.over) {
    game.resignResult=resignationResult(b,color)
    game.status=(b.inCheck()?tr('Jaque. ','Check. '):'')+
      (b.turn()===color?tr('Tu turno','Your turn'):tr('Turno de tu rival','Opponent to move'))
  }
  if(result!=='*' && result!==outcome) invalid()
  game.result=outcome??'*'
  game.reason=end??reason
  if(game.over) {
    b.setHeader('Termination',reason==='inactive'?'unterminated':reason==='timeout'?'time forfeit':'normal')
    b.setHeader('EndReason',game.reason)
  }
  return game
}

// Keep only the public fields needed by the controller. In particular a
// response containing an extra credential must not become part of this board.
export function publicRoom(room) {
  const {code,color,state,revision,moves,result,reason,updatedAt,createdAt,offer,offerDeclined,clock}=room??{}
  if(typeof code!=='string'||!code || !validColor(color) || !validMoves(moves) ||
     !['waiting','active','finished','cancelled'].includes(state) ||
     !Number.isSafeInteger(revision)||revision<0 || !Number.isSafeInteger(updatedAt)||updatedAt<0 ||
     ((state==='waiting'||state==='cancelled') && moves.length) ||
     (state==='finished' ? !reason || (result==='*')!==(reason==='inactive') : reason!==null||result!=='*')) invalid()
  if(createdAt!==undefined && (!Number.isSafeInteger(createdAt)||createdAt<0||createdAt>253402300799999)) invalid()
  if(offer!==undefined || offerDeclined!==undefined) {
    const previousColor=moves.length%2?'w':'b'
    if(state!=='active' || moves.length<2 ||
        (offer!==undefined ? offer!==previousColor || offerDeclined!==undefined : offerDeclined!==true)) invalid()
  }
  if(clock!==undefined && (!validSnapshot(clock) || clock.running!==null && state!=='active')) invalid()
  const {control,w,b,running,wait,opening}=clock??{}
  return {code,color,state,revision,moves:moves.slice(),result,reason,updatedAt,
    ...(clock===undefined?{}:{clock:{control,w,b,running,wait,...(opening===undefined?{}:{opening})}}),
    ...(createdAt===undefined?{}:{createdAt}),...(offer?{offer}:{}),...(offerDeclined?{offerDeclined:true}:{})}
}

export function updateRoomGame(previous,input) {
  const room=publicRoom(input)
  const prior=previous?.room
  const continuing=prior?.code===room.code && prior.color===room.color && prior.createdAt===room.createdAt
  if(continuing) {
    if(room.revision<prior.revision) return previous
    // An authoritative history can grow, but cannot undo or replace a ply.
    if(!previous.moves.every((m,i)=>room.moves[i]===m)) invalid()
    if(room.moves.length===previous.moves.length && room.state===prior.state &&
       room.reason===prior.reason && room.result===prior.result) {
      if(room.revision===prior.revision) {
        if(room.offer!==prior.offer || room.offerDeclined!==prior.offerDeclined) invalid()
        if(room.updatedAt===prior.updatedAt) return previous
      }
      return {...previous,room}
    }
    if(room.revision===prior.revision || previous.over || room.state==='waiting' ||
       (prior.state==='active' && room.state==='cancelled')) invalid()
  }

  const next=replay(room,continuing?previous:null)
  if(next.result!==room.result || next.reason!==room.reason) invalid()
  next.room=room
  if(continuing) {
    // The animation layer needs one stable ID across consecutive positions.
    next.positionId=previous.positionId
    next.flipped=previous.flipped
  }
  if(room.state==='waiting') next.status=tr('Esperando al otro jugador.','Waiting for the other player.')
  if(room.state==='cancelled') {
    next.over=true
    next.status=tr('Sala cancelada.','Room cancelled.')
  }
  if(!next.over) verified.set(next.b,{moves:next.moves.slice(),frames:next.frames.map(f=>({...f})),
    keys:next.keys.slice(),last:next.last.slice()})
  return next
}
