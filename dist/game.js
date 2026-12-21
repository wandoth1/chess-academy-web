import { Chess } from './vendor/chess.js'
import {language,tr} from './language.js'
export const standard = new Chess().fen()
export const sides = tr({w:'blancas',b:'negras'},{w:'White',b:'Black'})
export const names = tr({p:'peón',q:'dama',r:'torre',k:'rey',b:'alfil',n:'caballo'},
  {p:'pawn',q:'queen',r:'rook',k:'king',b:'bishop',n:'knight'})
const letters = {K:'R',Q:'D',R:'T',B:'A',N:'C'}

// Traduce una jugada SAN para la vista, incluidas las promociones. El historial
// original de chess.js conserva las letras internacionales para PGN y WebMCP.
export function sanEs(san,locale=language) {
  // Array.map(sanEs) passes an index as its second argument.
  return (typeof locale==='string'?locale:language)==='en'?san:san.replace(/[KQRBN]/g, piece => letters[piece])
}
export const key = b => b.fen().split(' ').slice(0,4).join(' ')
export const endings=tr({
  checkmate:'Jaque mate.',
  stalemate:'Tablas por ahogado.',
  insufficientMaterial:'Tablas por material insuficiente.',
  fivefold:'Tablas por quíntuple repetición.',
  seventyFiveMoves:'Tablas por la regla de las 75 jugadas.'
},{
  checkmate:'Checkmate.',
  stalemate:'Draw by stalemate.',
  insufficientMaterial:'Draw by insufficient material.',
  fivefold:'Draw by fivefold repetition.',
  seventyFiveMoves:'Draw under the 75-move rule.'
})
export function automaticEnd(b,keys=[]) {
  if(b.isCheckmate()) return 'checkmate'
  if(b.isStalemate()) return 'stalemate'
  if(b.isInsufficientMaterial()) return 'insufficientMaterial'
  if(keys.length>=5 && keys.filter(k=>k===keys.at(-1)).length>=5) return 'fivefold'
  if(Number(b.fen().split(' ')[4])>=150) return 'seventyFiveMoves'
  return null
}
// FEN alone cannot say how often the current position has already occurred.
export function traceLine({fen,historyKeys,over},moves,visit) {
  const b=new Chess(fen)
  const keys=historyKeys?.slice()??[key(b)]
  const san=[]
  let end=automaticEnd(b,keys)
  if(visit && !end) visit(b,keys)
  for(const uci of moves) {
    const m=!over && !end && lookup(b,uci)
    if(!m) throw Error(tr('Jugada ilegal en el paso ','Illegal move at step ')+(san.length+1)+'.')
    san.push(b.move(m).san)
    keys.push(key(b))
    end=automaticEnd(b,keys)
    if(visit && !end) visit(b,keys)
  }
  return {b,san,end,keys}
}
let positionId=0

export function createBoard(fen=standard) {
  const b = new Chess(fen)
  return {b, positionId:++positionId, flipped:b.turn()==='b',hints:0,hint:null,complete:false,step:0,
    moves:[],frames:[{fen:b.fen()}],keys:[key(b)],last:[],failed:false,analysis:null,analysisDetail:null,over:false,claimable:false,
    status:'', selected:null, marks:[], promotion:null}
}
export function lookup(b,uci) {
  return b.moves({square:uci.slice(0,2),verbose:true}).find(m=>m.lan===uci)
}
export function move(state,uci) {
  const m = lookup(state.b,uci)
  if (!m) throw Error(tr('Jugada ilegal','Illegal move'))
  state.b.move(m)
  state.moves.push(uci)
  state.frames.push({fen:state.b.fen(),san:m.san,es:sanEs(m.san),captured:m.captured,color:m.color})
  state.evaluation=null
  state.keys.push(key(state.b))
  state.last = [m.from,m.to]
  state.selected = state.promotion = state.hint = state.analysis = state.analysisDetail = null
  state.marks = []
  state.hints = 0
  return m
}
export function undo(state) {
  if (state.over || !state.moves.length || (state.color==='b' && state.moves.length===1)) return
  do {
    state.b.undo()
    state.moves.pop()
    state.frames.pop()
    state.keys.pop()
  } while (state.b.turn()!==state.color && state.moves.length)
  state.marks = []
  state.selected = state.promotion = state.analysis = state.analysisDetail = null
  state.last = state.moves.length ? state.moves.at(-1).match(/../g).slice(0,2) : []
  state.failed = false
  state.evaluation=null
  adjudicate(state)
}
export function adjudicate(state,claim=false) {
  const {b,keys} = state
  const reps = keys.filter(k=>k===keys.at(-1)).length
  const half = Number(b.fen().split(' ')[4])
  let result = '1/2-1/2', message
  const terminal=automaticEnd(b,keys)
  if (terminal==='checkmate') {
    result = b.turn()==='w' ? '0-1':'1-0'
    message = tr('Jaque mate. Ganan las '+(b.turn()==='w'?'negras':'blancas')+'.',
      'Checkmate. '+(b.turn()==='w'?'Black':'White')+' wins.')
  } else if (terminal) message=endings[terminal]
  else if (claim && reps>=3) message = tr('Tablas reclamadas por triple repetición.','Draw claimed by threefold repetition.')
  else if (claim && half>=100) message = tr('Tablas reclamadas por la regla de las 50 jugadas.','Draw claimed under the 50-move rule.')
  state.claimable = !message && (reps>=3 || half>=100) && b.turn()===state.color
  state.over = Boolean(message)
  if(state.over) {
    state.analysis=state.analysisDetail=state.evaluation=state.selected=state.promotion=null
    state.marks=[]
  }
  const opponent = state.level===1?tr('Aprendiz','Beginner'):state.level===2?tr('Aficionado','Amateur'):
    state.level===8?tr('Aficionado avanzado','Club amateur'):state.level===9?tr('Stockfish · En desarrollo','Stockfish · Developing'):'Stockfish'
  state.status = message || (b.inCheck()?tr('Jaque. ','Check. '):'') +
    (b.turn()===state.color?tr('Tu turno','Your turn'):tr('Turno de '+opponent,opponent+' to move'))
  state.b.setHeader('Result',message?result:'*')
  return message ? result : null
}
function destinations(b,from) {
  return [...new Set(b.moves({square:from,verbose:true}).map(m=>m.to))]
}
// A grab is only a preview. Do not select a square or alter the live game.
export function dragTargets(board,from) {
  if(board.locked || board.pieces[from]?.[0]!==board.turn) return []
  if(board.selected===from) return board.targets
  return destinations(new Chess(board.key+' 0 1'),from)
}
export function boardView(state,locked) {
  const {b, selected, flipped, last, marks, promotion} = state
  let check = null
  const pieces = {}
  for (const p of b.board().flat()) {
    if (!p) continue
    pieces[p.square]=p.color+p.type.toUpperCase()
    if (p.type==='k' && p.color===b.turn() && b.inCheck()) check=p.square
  }
  const targets = selected ? destinations(b,selected) : []
  return {pieces,selected,flipped,last,marks,promotion:!!promotion,check,targets,turn:b.turn(),locked,
    positionId:state.positionId,key:state.keys.at(-1),keys:state.keys.slice(-3),
    ply:state.moves.length,recent:state.moves.slice(-2)}
}
export function describeLine(b,result,{locale=language}={}) {
  const say=(es,en)=>locale==='en'?en:es
  const board = new Chess(b.fen())
  const line = result.pv.slice(0,5).map(uci=>{
    const m=lookup(board,uci)
    if (!m) throw Error(say('Variante inválida','Invalid line'))
    const san = board.move(m).san
    return sanEs(san,locale)
  })
  if (!line.length) throw Error(say('Sin variante','No line'))
  const s = result.score
  let evaluation = ''
  if (s && s.type==='cp') {
    const v = (b.turn()==='w'?1:-1)*s.value/100
    evaluation = say(' Evaluación para blancas ',' Evaluation for White ')+(v>0?'+':'')+v.toFixed(2).replace('.',say(',','.'))+'.'
  } else if (s && s.type==='mate' && s.value!==0) {
    const good = s.value>0 ? b.turn() : (b.turn()==='w'?'b':'w')
    evaluation = say(' El motor anuncia mate en '+Math.abs(s.value)+' para las '+(good==='w'?'blancas':'negras'),
      ' The engine reports mate in '+Math.abs(s.value)+' for '+(good==='w'?'White':'Black'))+'.'
  }
  return say('Stockfish sugiere ','Stockfish suggests ')+line.join(' ')+'.'+evaluation
}
