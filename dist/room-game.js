import {createBoard,move,automaticEnd,adjudicate} from './game.js'
import {tr} from './language.js'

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

function replay({moves=[],color,reason=null,result='*',createdAt},previous) {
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
  if(reason!==null && (end?reason!==end:!['claim','resign','agreement','inactive'].includes(reason))) invalid()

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
  } else if(!game.over) {
    game.resignResult=resignationResult(b,color)
    game.status=(b.inCheck()?tr('Jaque. ','Check. '):'')+
      (b.turn()===color?tr('Tu turno','Your turn'):tr('Turno de tu rival','Opponent to move'))
  }
  if(result!=='*' && result!==outcome) invalid()
  game.result=outcome??'*'
  game.reason=end??reason
  if(game.over) {
    b.setHeader('Termination',reason==='inactive'?'unterminated':'normal')
    b.setHeader('EndReason',game.reason)
  }
  return game
}

// Keep only the public fields needed by the controller. In particular a
// response containing an extra credential must not become part of this board.
export function publicRoom(room) {
  const {code,color,state,revision,moves,result,reason,updatedAt,createdAt,offer,offerDeclined}=room??{}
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
  return {code,color,state,revision,moves:moves.slice(),result,reason,updatedAt,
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
