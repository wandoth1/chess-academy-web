import { Chess } from './vendor/chess.js'
import { endings, names, sanEs, sides, traceLine } from './game.js'
import { structuredAnalysis } from './coach.js'
import { inspectMove } from './tutor.js'
import { tr } from './language.js'

const king=b=>b.findPiece({type:'k',color:b.turn()})[0]
const unit=type=>tr('qr'.includes(type)?'la ':'el ','the ')+names[type]
const at=(b,s)=>unit(b.get(s).type)+tr(' de ',' on ')+s
const only=simple=>({simple,detail:'',score:null})
const unavailable=()=>only(tr('No se pudo comprobar una jugada legal para esta posición.',
  'A legal move could not be verified for this position.'))

function action(m) {
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    const short=m.isKingsideCastle()
    return tr('el enroque '+(short?'corto':'largo')+' lleva al rey a '+m.to+' y a la torre a ',
      'castling '+(short?'kingside':'queenside')+' puts the king on '+m.to+' and the rook on ')+(short?'f':'d')+m.to[1]
  }
  const who=unit(m.piece)
  if (m.isEnPassant()) return who+tr(' de '+m.from+' captura al paso el peón de '+m.to[0]+m.from[1],
    ' on '+m.from+' takes the pawn on '+m.to[0]+m.from[1]+' en passant')
  const take=m.captured?tr(' captura ',' takes ')+unit(m.captured)+tr(' de ',' on ')+m.to:''
  if (m.promotion) return who+take+(take?tr(' y',' and'):'')+tr(' se convierte en ',' promotes to a ')+names[m.promotion]
  return who+(take || tr(' pasa de '+m.from+' a ',' moves from '+m.from+' to ')+m.to)
}

function explain(x) {
  const {before,b,m,end,replies,mate,note,tactic,effect}=x
  const lead=tr('Con ','With ')+sanEs(m.san)+', '
  const special=m.promotion || m.isKingsideCastle() || m.isQueensideCastle() || m.isEnPassant()
  if (end==='checkmate') {
    if (special) return lead+action(m)+tr('. Es jaque mate. El rival no tiene respuesta legal.',
      '. It is checkmate. The opponent has no legal reply.')
    return lead+tr('las '+sides[m.color]+' dan jaque mate. ',sides[m.color]+' delivers checkmate. ')+note
  }
  if (end) return lead+action(m)+'. '+(end==='stalemate'?
    tr('Son tablas por ahogado. El rival no está en jaque y no tiene jugadas legales.',
      'It is a draw by stalemate. The opponent has no legal move and is not in check.'):endings[end])
  if (mate) return lead+action(m)+tr(', pero el rival puede dar mate en la siguiente jugada.',
    ', but the opponent can checkmate on the next move.')

  // El nombre va acompañado del mecanismo verificado. Por sí sola una
  // clavada, una horquilla o una descubierta no prueban ganancia de material.
  if (tactic) return (special || m.captured ? lead+action(m)+'. ' : sanEs(m.san)+'. ')+note
  const loose=m.captured && !m.isEnPassant() && !before.isAttacked(m.to,b.turn()) &&
    !replies.some(r=>r.to===m.to && r.captured)
  if (b.inCheck()) {
    const checker=b.attackers(king(b),m.color)[0]
    if (checker!==m.to || special) return lead+action(m)+tr(' y ',' and ')+at(b,checker)+tr(' da jaque.',' gives check.')
    if (m.captured) return lead+action(m)+(loose?tr(', que estaba sin defensa,',', which was undefended,'):'')+
      tr(' y da jaque.',' and gives check.')
    const other=b.board().flat().find(p=>p?.color===b.turn() && 'qrbn'.includes(p.type) &&
      b.attackers(p.square,m.color).includes(m.to))
    if (other) return lead+unit(m.piece)+tr(' da jaque y apunta '+('a '+at(b,other.square)).replace(/^a el /,'al ')+'.',
      ' gives check and targets '+at(b,other.square)+'.')
    const response=replies.length===1 ? tr('El rival solo tiene una respuesta legal.','There is only one legal reply.') :
      replies.every(r=>r.piece==='k') ? tr('El rival tiene que mover el rey.','The opposing king has to move.') :
      tr('El rival tiene '+replies.length+' respuestas legales.','The opponent has '+replies.length+' legal replies.')
    return lead+unit(m.piece)+tr(' da jaque al rey de ',' checks the king on ')+king(b)+'. '+response
  }
  if (before.inCheck()) {
    const from=before.attackers(king(before),b.turn())[0]
    if (m.piece!=='k' && !m.captured && !m.promotion)
      return lead+unit(m.piece)+tr(' se interpone entre '+at(before,from)+' y el rey de ',
        ' steps between '+at(before,from)+' and the king on ')+king(before)+'.'
    return lead+action(m)+tr(' y resuelve el jaque.',' and gets out of check.')
  }
  if (m.isEnPassant()) return lead+action(m)+tr('. Solo puede hacerlo en este turno.','. This is only possible on this turn.')
  if (m.promotion) {
    const draw=before.moves({square:m.from,verbose:true}).find(r=>r.to===m.to && r.promotion!==m.promotion &&
      new Chess(r.after).isStalemate())
    return lead+action(m)+'.'+(draw?tr(' Elegir '+names[draw.promotion]+' dejaría al rival sin jugadas y sin jaque.',
      ' Choosing a '+names[draw.promotion]+' instead would cause stalemate.'):'')
  }
  if (special) return lead+action(m)+'.'
  if (m.captured) {
    if (m.piece==='k') return lead+action(m)+tr(' sin entrar en jaque.',' without moving into check.')
    const take=replies.some(r=>r.to===m.to && r.captured)
    const that='qr'.includes(m.piece)?'esa ':'ese '
    return lead+action(m)+(loose?tr(', que estaba sin defensa',', which was undefended'):'')+
      tr('. El rival '+(take?'puede':'no puede')+' capturar '+that+names[m.piece]+' de inmediato.',
      '. The opponent '+(take?'can':'cannot')+' take that '+names[m.piece]+' immediately.')
  }
  return lead+(effect || action(m)+'.')
}

// La puntuación UCI se refiere al bando que mueve en la raíz. Una línea
// truncada puede ilustrar un cálculo de mate, pero no demostrarlo.
function evaluation(r,end,losesNext) {
  const s=r.score
  if (!s) return ''
  const plies=r.pv.length
  if (s.type==='mate') {
    const distance=2*Math.abs(s.value)-(s.value>0?1:0)
    if (end==='checkmate'?distance!==plies:end || distance<=plies) return ''
    if (losesNext!==(s.value===-1)) return ''
    const winner=s.value>0?r.turn:(r.turn==='w'?'b':'w')
    return tr('Stockfish calcula mate en '+Math.abs(s.value)+' para las ',
      'Stockfish sees mate in '+Math.abs(s.value)+' for ')+sides[winner]+'.'
  }
  if (losesNext || end==='checkmate' || (end && s.value!==0)) return ''
  const score=s.value*(r.turn==='w'?1:-1)/100
  return tr('Stockfish estima ','Stockfish estimates ')+(score>0?'+':'')+score.toFixed(2).replace('.',tr(',','.'))+
    tr(' para las blancas.',' for White.')
}

function evidence(fen,result,historyKeys,losesNext) {
  try {
    if (!Array.isArray(result.pv) || !result.pv.length) return null
    const r=structuredAnalysis(fen,result)
    const {end}=traceLine({fen,historyKeys},r.pv)
    const rating=result.score?.pov!=null && result.score.pov!==r.turn?'':evaluation(r,end,losesNext)
    const line=r.pvSan.length>1?tr('Una continuación posible es ','One possible continuation is ')+
      r.pvSan.slice(0,6).map(s=>sanEs(s)).join(' ')+'.':''
    const score=rating?{type:r.score.type,value:r.score.value}:null
    return {rating,line,score,end}
  } catch {
    // Un bestmove legal se puede explicar aunque su variante no sea fiable.
    return null
  }
}

export function analysisLayers(fen,result,{historyKeys}={}) {
  try {
    const x=inspectMove(fen,result?.bestmove,{historyKeys})
    if (!x) return unavailable()
    if (x.terminal) return only(endings[x.terminal])
    const data=evidence(fen,result,x.trail.slice(0,-1),!!x.mate)
    let simple=explain(x)
    // Solo si hemos llegado legalmente al mate y coinciden bando y distancia.
    // Una sola línea no prueba que todas las defensas lleven al mismo final.
    if (!x.end && !x.mate && data?.end==='checkmate' && data.score?.type==='mate') {
      const winning=data.score.value>0
      simple+=tr(' En la línea calculada, las '+sides[winning?x.us:x.them]+' dan mate.',
        ' In the calculated line, '+sides[winning?x.us:x.them]+' delivers mate.')
    }
    const extra=x.extra || x.mate?x.note:''
    return {simple,detail:[data?.rating,data?.line,extra].filter(Boolean).join(' '),score:data?.score??null}
  } catch {
    return unavailable()
  }
}
