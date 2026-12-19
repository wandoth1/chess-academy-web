import {Chess} from './vendor/chess.js'
import {createBoard, move, adjudicate} from './game.js'

export const rivals = ['Aprendiz','Aficionado','Stockfish · Inicial','Stockfish · Básico',
  'Stockfish · Intermedio','Stockfish · Avanzado','Stockfish · Experto']

export function newMatch({color,level,moves=[],helped=false,claimed=false}) {
  if (!['w','b'].includes(color) || !Number.isInteger(level) || !rivals[level-1] ||
      !Array.isArray(moves) || moves.length>1200 || typeof helped!=='boolean' || typeof claimed!=='boolean')
    throw Error('Partida no válida')
  const s={...createBoard(),color,level,flipped:color==='b',helped,claimed}
  s.b.setHeader('Event','Chess Academy Web')
  const opponent=level<=2?rivals[level-1]:'Stockfish 18'
  s.b.setHeader('White',color==='w'?'Estudiante':opponent)
  s.b.setHeader('Black',color==='b'?'Estudiante':opponent)
  for(const uci of moves) {
    if(typeof uci!=='string' || !legalCode.test(uci) || s.over) throw Error('Historial no válido')
    move(s,uci)
    adjudicate(s)
  }
  if(claimed && !s.claimable) throw Error('Reclamación inválida')
  adjudicate(s,claimed)
  return s
}
const legalCode=/^[a-h][1-8][a-h][1-8][qrbn]?$/
export function snapshot({color,level,moves,helped,claimed}) {
  return {color,level,moves:moves.slice(),helped,claimed}
}

// Imported notes are never taken as instruction or shown as a chess explanation.
// Rebuild the legal variation and its notation locally from the position.
export function checkChallenge(item) {
  const {fen,answer,played,line,ply}=item
  if(typeof fen!=='string' || fen.length>110 || !Number.isInteger(ply) || ply<1 || ply>1200 ||
    !Array.isArray(line) || line.length<1 || line.length>16 || line[0]!==answer ||
    played===answer || ![played,...line].every(m=>typeof m==='string' && legalCode.test(m))) throw Error('Reto inválido')
  const b=new Chess(fen)
  // chess.js validates the format but relies on the caller for the pieces
  // implied by special rights. Check them before generating any legal moves.
  const [,turn,rights,ep,half,full]=fen.split(' ')
  const has=(sq,color,type)=>b.get(sq)?.color===color && b.get(sq)?.type===type
  for(const [code,color,rank] of [['K','w','1'],['Q','w','1'],['k','b','8'],['q','b','8']]) {
    if(rights?.includes(code) && (!has('e'+rank,color,'k') ||
      !has(('Kk'.includes(code)?'h':'a')+rank,color,'r'))) throw Error('Enroque imposible')
  }
  if(ep && ep!=='-') {
    const [color,rank,from]=turn==='w'?['b','5','7']:['w','4','2']
    if(!has(ep[0]+rank,color,'p') || b.get(ep) || b.get(ep[0]+from) || half!=='0')
      throw Error('Captura al paso imposible')
  }
  if(2*Number(full)-(turn==='w'?1:0)!==ply || b.fen()!==fen) throw Error('Turno incoherente')
  const pieces=b.board().flat().filter(Boolean)
  for(const color of ['w','b']) {
    const side=pieces.filter(p=>p.color===color)
    const count=type=>side.filter(p=>p.type===type).length
    // Both original bishops were on opposite square colours. Extra pieces
    // of each kind must be accounted for by missing pawns.
    const bishops=squareColor=>side.filter(p=>p.type==='b' && b.squareColor(p.square)===squareColor).length
    const promotions=Math.max(0,count('q')-1)+Math.max(0,count('r')-2)+Math.max(0,count('n')-2)+
      Math.max(0,bishops('light')-1)+Math.max(0,bishops('dark')-1)
    if(side.length>16 || count('p')+promotions>8) throw Error('Material imposible')
  }
  const kings=pieces.filter(p=>p.type==='k')
  const other=kings.find(p=>p.color!==b.turn())
  if (kings.length!==2 || !other || b.isAttacked(other.square,b.turn()) || b.isGameOver()) throw Error('Posición inválida')
  const apply=m=>{
    const v=b.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]})
    if(v.lan!==m) throw Error('Jugada inválida')
  }
  apply(played)
  const lost=b.moves().some(san=>san.endsWith('#'))
  b.undo()
  apply(answer)
  if(!lost && b.moves().some(san=>san.endsWith('#'))) throw Error('La propuesta permite mate inmediato')
  line.slice(1).forEach(apply)
  return {fen,answer,played,line:line.slice(),ply,kind:item.kind==='mateInOne'?'mateInOne':'improvement'}
}
export function addChallenges(profile,items) {
  const added=items.map(checkChallenge)
  const next=profile.challenges.slice()
  for (const item of added) {
    const old=next.findIndex(c=>c.fen===item.fen)
    const previous=old<0?null:next.splice(old,1)[0]
    // The exercise is the position. A different principal variation on a
    // later search must not reset its due date or replace a board in use.
    if(previous) {
      Object.assign(previous,item)
      next.unshift(previous)
    } else next.unshift({...item,stage:0,due:0,solved:false})
  }
  profile.challenges=next.slice(0,30)
  return added.length
}
