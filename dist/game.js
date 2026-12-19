import { Chess } from './vendor/chess.js'
export const standard = new Chess().fen()
export const sides = {w:'blancas',b:'negras'}
export const names = {p:'peón',q:'dama',r:'torre',k:'rey',b:'alfil',n:'caballo'}
const key = b => b.fen().split(' ').slice(0,4).join(' ')
let positionId=0

export function createBoard(fen=standard) {
  const b = new Chess(fen)
  return {b, positionId:++positionId, flipped:b.turn()==='b',hints:0,hint:null,complete:false,step:0,
    moves:[],keys:[key(b)],last:[],failed:false,analysis:null,over:false,claimable:false,
    status:'', selected:null, marks:[], promotion:null}
}
export function lookup(b,uci) {
  return b.moves({square:uci.slice(0,2),verbose:true}).find(m=>m.lan===uci)
}
export function move(state,uci) {
  const m = lookup(state.b,uci)
  if (!m) throw Error('Jugada ilegal')
  state.b.move(m)
  state.moves.push(uci)
  state.keys.push(key(state.b))
  state.last = [m.from,m.to]
  state.selected = state.promotion = state.hint = state.analysis = null
  state.marks = []
  state.hints = 0
  return m
}
export function undo(state) {
  if (state.over || !state.moves.length || (state.color==='b' && state.moves.length===1)) return
  do {
    state.b.undo()
    state.moves.pop()
    state.keys.pop()
  } while (state.b.turn()!==state.color && state.moves.length)
  state.marks = []
  state.selected = state.promotion = state.analysis = null
  state.last = state.moves.length ? state.moves.at(-1).match(/../g).slice(0,2) : []
  state.failed = false
  adjudicate(state)
}
export function adjudicate(state,claim=false) {
  const {b,keys} = state
  const reps = keys.filter(k=>k===keys.at(-1)).length
  const half = Number(b.fen().split(' ')[4])
  let result = '1/2-1/2', message
  if (b.isCheckmate()) {
    result = b.turn()==='w' ? '0-1':'1-0'
    message = 'Jaque mate. Ganan las '+(b.turn()==='w'?'negras':'blancas')+'.'
  } else if (b.isStalemate()) message = 'Tablas por ahogado.'
  else if (b.isInsufficientMaterial()) message = 'Tablas por material insuficiente.'
  else if (reps>=5) message = 'Tablas por quíntuple repetición.'
  else if (half>=150) message = 'Tablas por la regla de las 75 jugadas.'
  else if (claim && reps>=3) message = 'Tablas reclamadas por triple repetición.'
  else if (claim && half>=100) message = 'Tablas reclamadas por la regla de las 50 jugadas.'
  state.claimable = !message && (reps>=3 || half>=100) && b.turn()===state.color
  state.over = Boolean(message)
  state.status = message || (b.inCheck()?'Jaque. ':'') + (b.turn()===state.color?'Tu turno':'Turno de Stockfish')
  state.b.setHeader('Result',message?result:'*')
  return message ? result : null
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
  const targets = selected ? [...new Set(b.moves({square:selected,verbose:true}).map(m=>m.to))] : []
  return {pieces,selected,flipped,last,marks,promotion:!!promotion,check,targets,turn:b.turn(),locked,
    positionId:state.positionId,key:state.keys.at(-1),keys:state.keys.slice(-3),
    ply:state.moves.length,recent:state.moves.slice(-2)}
}
export function describeLine(b,result) {
  const board = new Chess(b.fen())
  const line = result.pv.slice(0,5).map(uci=>{
    const m=lookup(board,uci)
    if (!m) throw Error('Variante inválida')
    return board.move(m).san
  })
  if (!line.length) throw Error('Sin variante')
  const s = result.score
  let evaluation = ''
  if (s && s.type==='cp') {
    const v = (b.turn()==='w'?1:-1)*s.value/100
    evaluation = ' Evaluación para blancas '+(v>0?'+':'')+v.toFixed(2).replace('.',',')+'.'
  } else if (s && s.type==='mate' && s.value!==0) {
    const good = s.value>0 ? b.turn() : (b.turn()==='w'?'b':'w')
    evaluation = ' El motor anuncia mate en '+Math.abs(s.value)+' para las '+sides[good]+'.'
  }
  return 'Stockfish sugiere '+line.join(' ')+'.'+evaluation
}
