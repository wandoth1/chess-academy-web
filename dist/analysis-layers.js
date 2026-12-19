import { Chess, SQUARES } from './vendor/chess.js'
import { automaticEnd, endings, key, lookup, names, sanEs, sides, traceLine } from './game.js'
import { structuredAnalysis } from './coach.js'
import { teachingNote } from './tutor.js'

const center=['d4','e4','d5','e5']
const king=b=>b.findPiece({type:'k',color:b.turn()})[0]
const article=type=>'qr'.includes(type)?'la ':'el '
const unit=type=>article(type)+names[type]
const at=(b,s,prep='')=>(prep+unit(b.get(s).type)).replace('de el ','del ').replace('a el ','al ')+' de '+s
const only=simple=>({simple,detail:'',score:null})
const unavailable=()=>only('No se pudo comprobar una jugada legal para esta posición.')

// chess.js presupone que los derechos especiales de la FEN son coherentes
// con sus piezas. No describir una torre o un peón inexistentes.
function validRights(b,fen) {
  // fen() ya simula la captura al paso. Primero hay que validar la FEN recibida.
  const [,,rights='-',ep='-',half='0']=fen.trim().split(/\s+/)
  const has=(s,color,type)=>b.get(s)?.color===color && b.get(s).type===type
  for(const [color,rank,short,long] of [['w','1','K','Q'],['b','8','k','q']]) {
    if((rights.includes(short)||rights.includes(long)) && !has('e'+rank,color,'k')) return false
    if(rights.includes(short) && !has('h'+rank,color,'r')) return false
    if(rights.includes(long) && !has('a'+rank,color,'r')) return false
  }
  if(ep==='-') return true
  const [color,to,from]=b.turn()==='w'?['b','5','7']:['w','4','2']
  return half==='0' && !b.get(ep) && has(ep[0]+to,color,'p') && !b.get(ep[0]+from)
}

// Aquí se explica un efecto visible, no la intención del motor. El control de
// una casilla no garantiza que después sea legal capturar la pieza que la ocupa.
function quiet(before,b,m) {
  const who=unit(m.piece)
  const controls=sq=>b.attackers(sq,m.color).includes(m.to)
  const central=center.filter(s=>s!==m.from && controls(s)).slice(0,2).join(' y ')
  const pieces=b.board().flat().filter(p=>p && p.square!==m.to)
  const friends=pieces.filter(p=>p.color===m.color)
  const targets=pieces.filter(p=>p.color===b.turn() && controls(p.square) &&
    !before.attackers(p.square,m.color).includes(m.from))
  const target=[...'qrbnp'].map(t=>targets.find(p=>p.type===t)).find(Boolean)
  const subject=who+' de '+m.from
  if(m.piece==='p' && center.includes(m.to)) {
    // Un peón que cruza la mitad del tablero ya apunta fuera del centro.
    const squares=central || SQUARES.filter(controls).join(' y ')
    return subject+' disputa el centro y controla '+squares+'.'
  }
  for(const p of friends) {
    const source=before.attackers(p.square,b.turn()).find(s=>!b.attackers(p.square,b.turn()).includes(s))
    if(source) return subject+' corta el ataque '+at(b,source,'de ')+' sobre '+p.square+'.'
  }
  if(target) return subject+' apunta '+at(b,target.square,'a ')+'.'
  if(central && m.piece==='p') return subject+' disputa el centro al controlar '+central+'.'
  if(central) return subject+(center.includes(m.to)?' ocupa el centro y controla ':' controla ')+central+'.'
  if(m.piece==='p' && before.attackers(m.from,m.color).includes(king(before)) && !b.isAttacked(m.from,b.turn()))
    return who+' deja libre '+m.from+', una posible salida para el rey de '+king(before)+'.'
  const supported=friends.find(p=>controls(p.square) && !before.attackers(p.square,m.color).includes(m.from))
  if(supported) return subject+' protege '+at(b,supported.square)+'.'
  const free=SQUARES.filter(s=>!b.get(s) && controls(s) && !before.attackers(s,m.color).includes(m.from))
  if(free.length) return subject+' pasa a controlar '+free.slice(0,2).join(' y ')+'.'
  return subject+' se mueve a '+m.to+'.'
}

function action(m) {
  if(m.isKingsideCastle() || m.isQueensideCastle()) {
    const short=m.isKingsideCastle()
    return 'el enroque '+(short?'corto':'largo')+' lleva al rey a '+m.to+' y a la torre a '+(short?'f':'d')+m.to[1]
  }
  const who=unit(m.piece)
  if(m.isEnPassant()) return who+' de '+m.from+' captura al paso el peón de '+m.to[0]+m.from[1]
  const take=m.captured?' captura '+unit(m.captured)+' de '+m.to:''
  if(m.promotion) return who+take+(take?' y':'')+' se convierte en '+names[m.promotion]
  return who+(take || ' pasa de '+m.from+' a '+m.to)
}

function explain(before,b,m,end,replies,historyKeys) {
  const lead='Con '+sanEs(m.san)+', '
  const special=m.promotion || m.isKingsideCastle() || m.isQueensideCastle() || m.isEnPassant()
  if(end==='checkmate') {
    if(special) return lead+action(m)+'. Es jaque mate. El rival no tiene respuesta legal.'
    return lead+'las '+sides[m.color]+' dan jaque mate. '+teachingNote(before.fen(),m.lan,{historyKeys})
  }
  if(end) return lead+action(m)+'. '+(end==='stalemate'?
    'Son tablas por ahogado. El rival no está en jaque y no tiene jugadas legales.':endings[end])
  if(replies.some(r=>r.san.endsWith('#')))
    return lead+action(m)+', pero el rival puede dar mate en la siguiente jugada.'
  if(b.inCheck()) {
    const checkers=b.attackers(king(b),m.color)
    if(checkers.length>1) return lead+(special?action(m)+' y ':'')+'dan jaque a la vez '+checkers.map(s=>at(b,s)).join(' y ')+'.'
    const checker=checkers[0]
    if(checker!==m.to || special) return lead+action(m)+' y '+at(b,checker)+' da jaque.'
    if(m.captured) return lead+action(m)+' y da jaque.'
    const target=b.board().flat().find(p=>p?.color===b.turn() && 'qrbn'.includes(p.type) &&
      b.attackers(p.square,m.color).includes(m.to))
    if(target) return lead+unit(m.piece)+' da jaque y apunta '+at(b,target.square,'a ')+'.'
    const response=replies.length===1?'El rival solo tiene una respuesta legal.':
      replies.every(r=>r.piece==='k')?'El rival tiene que mover el rey.':'El rival tiene '+replies.length+' respuestas legales.'
    return lead+unit(m.piece)+' da jaque al rey de '+king(b)+'. '+response
  }
  if(before.inCheck()) {
    const from=before.attackers(king(before),b.turn())[0]
    if(m.piece!=='k' && !m.captured && !m.promotion)
      return lead+unit(m.piece)+' se interpone entre '+at(before,from)+' y el rey de '+king(before)+'.'
    return lead+action(m)+' y resuelve el jaque.'
  }
  if(m.isEnPassant()) return lead+action(m)+'. Solo puede hacerlo en este turno.'
  if(m.promotion) {
    const draw=before.moves({square:m.from,verbose:true}).find(r=>r.to===m.to && r.promotion!==m.promotion &&
      new Chess(r.after).isStalemate())
    return lead+action(m)+'.'+(draw?' Elegir '+names[draw.promotion]+' dejaría al rival sin jugadas y sin jaque.':'')
  }
  if(special) return lead+action(m)+'.'
  if(m.captured) {
    if(m.piece==='k') return lead+action(m)+' sin entrar en jaque.'
    const take=replies.some(r=>r.to===m.to && r.captured)
    const that=article(m.piece)==='el '?'ese ':'esa '
    return lead+action(m)+'. El rival '+(take?'puede':'no puede')+' capturar '+that+names[m.piece]+' de inmediato.'
  }
  return lead+quiet(before,b,m)
}

// La puntuación UCI se refiere al bando que mueve en la raíz. Una línea
// truncada puede ilustrar un cálculo de mate, pero no demostrarlo.
function evaluation(r,end,losesNext) {
  const s=r.score
  if(!s) return ''
  const plies=r.pv.length
  if(s.type==='mate') {
    const distance=2*Math.abs(s.value)-(s.value>0?1:0)
    if(end==='checkmate'?distance!==plies:end || distance<=plies) return ''
    if(losesNext!==(s.value===-1)) return ''
    const winner=s.value>0?r.turn:(r.turn==='w'?'b':'w')
    return 'Stockfish calcula mate en '+Math.abs(s.value)+' para las '+sides[winner]+'.'
  }
  if(losesNext || end==='checkmate' || (end && s.value!==0)) return ''
  const score=s.value*(r.turn==='w'?1:-1)/100
  return 'Stockfish estima '+(score>0?'+':'')+score.toFixed(2).replace('.',',')+' para las blancas.'
}

function evidence(fen,result,historyKeys,losesNext) {
  try {
    if(!Array.isArray(result.pv) || !result.pv.length) return null
    const r=structuredAnalysis(fen,result)
    // Además de las jugadas, comprueba los finales automáticos de la línea.
    const {end}=traceLine({fen,historyKeys},r.pv)
    const rating=result.score?.pov!=null && result.score.pov!==r.turn?'':evaluation(r,end,losesNext)
    const line=r.pvSan.length>1?'Una continuación posible es '+r.pvSan.slice(0,6).map(sanEs).join(' ')+'.':''
    const score=rating?{type:r.score.type,value:r.score.value}:null
    return {rating,line,score}
  } catch {
    // Un bestmove legal se puede explicar aunque su variante no sea fiable.
    return null
  }
}

export function analysisLayers(fen,result,{historyKeys}={}) {
  try {
    if(typeof fen!=='string') return unavailable()
    const before=new Chess(fen)
    if(!validRights(before,fen)) return unavailable()
    const opponent=before.turn()==='w'?'b':'w'
    if(before.isAttacked(before.findPiece({type:'k',color:opponent})[0],before.turn())) return unavailable()
    const keys=historyKeys==null || historyKeys.length===0?[key(before)]:historyKeys
    if(!Array.isArray(keys) || keys.at(-1)!==key(before)) return unavailable()
    const terminal=automaticEnd(before,keys)
    if(terminal) return only(endings[terminal])
    if(typeof result?.bestmove!=='string') return unavailable()
    const m=lookup(before,result.bestmove)
    if(!m) return unavailable()
    const b=new Chess(m.after)
    const end=automaticEnd(b,[...keys,key(b)])
    const replies=end?[]:b.moves({verbose:true})
    const simple=explain(before,b,m,end,replies,keys)
    const note=end?'':teachingNote(fen,m.lan,{historyKeys:keys})
    const extra=/^(Horquilla|Ataque doble|Jaque doble|Clavada|Enfilada|Jaque a la descubierta|Ataque a la descubierta|El rival puede (dar mate|recapturar)|Si el rival da jaque|La única defensa)/.test(note)?note:''
    const data=evidence(fen,result,keys,replies.some(r=>r.san.endsWith('#')))
    return {simple,detail:[data?.rating,data?.line,extra].filter(Boolean).join(' '),score:data?.score??null}
  } catch {
    return unavailable()
  }
}
