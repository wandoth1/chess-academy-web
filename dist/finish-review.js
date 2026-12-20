import {tr} from './language.js'
import { Chess } from './vendor/chess.js'
import { automaticEnd, key, lookup, names, sanEs, sides } from './game.js'

const san=m=>sanEs(m.san)
const king=b=>b.findPiece({type:'k',color:b.turn()})[0]
const piece=(b,s)=>tr('qr'.includes(b.get(s).type)?'la ':'el ','the ')+names[b.get(s).type]+tr(' de ',' on ')+s
const actor=(m,color)=>m.color===color?tr('Jugaste ','You played '):tr('Tu rival jugó ','Your opponent played ')

// Reconstruye las jugadas y su notación. Las etiquetas guardadas no demuestran
// quién movió, qué posición había antes del mate ni cuántas veces se repitió.
function replay({moves,frames,historyKeys,fen}) {
  if(!Array.isArray(moves) || !moves.length || !Array.isArray(frames) || frames.length!==moves.length+1 ||
      !Array.isArray(historyKeys) || historyKeys.length!==frames.length) return
  const b=new Chess(frames[0].fen)
  const other=b.findPiece({type:'k',color:b.turn()==='w'?'b':'w'})[0]
  if(b.isAttacked(other,b.turn())) return
  const keys=[],recent=[]
  for(let i=0;i<frames.length;i++) {
    keys.push(key(b))
    if(b.fen()!==frames[i].fen || historyKeys[i]!==keys[i]) return
    const end=automaticEnd(b,keys)
    if(i===moves.length) return b.fen()===fen?{b,keys,recent,end}:null
    if(end) return
    const uci=moves[i]
    const m=b.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
    if(m.lan!==uci) return
    if(i>=moves.length-3) recent.push(m)
  }
}

function draw({b,keys,recent,end},color) {
  const m=recent.at(-1), last=actor(m,color)+san(m)+'. '
  if(end==='stalemate') return {title:tr('Tablas por ahogado','Draw by stalemate'),text:last+tr('El rey de ','The king on ')+king(b)+
    tr(' no está en jaque y las ',' is not in check and ')+sides[b.turn()]+tr(' no tienen ninguna jugada legal.',' has no legal moves.'),squares:[king(b)]}
  if(end==='insufficientMaterial') return {title:tr('Tablas por material insuficiente','Draw by insufficient material'),
    text:last+tr('Con las piezas que quedan, ningún bando puede dar mate.','With the remaining pieces, neither side can give checkmate.'),squares:[m.to]}
  const count=keys.filter(k=>k===keys.at(-1)).length
  if(end==='fivefold' || (!end && count>=3)) return {title:end?tr('Tablas por quíntuple repetición','Draw by fivefold repetition'):tr('Tablas por triple repetición','Draw by threefold repetition'),
    text:last+tr('La misma posición apareció ','The same position occurred ')+count+tr(' veces con el mismo turno y las mismas posibilidades de juego.',' times with the same side to move and the same possible moves.'),squares:[m.to]}
  const half=Number(b.fen().split(' ')[4])
  if(end==='seventyFiveMoves' || half>=100) return {title:tr('Tablas por la regla de las ','Draw under the ')+(end?75:50)+tr(' jugadas','-move rule'),
    text:last+tr('Cada bando completó al menos ','Both sides made at least ')+(end?75:50)+tr(' jugadas sin capturas ni movimientos de peón.',' moves without a capture or pawn move.'),squares:[m.to]}
  return null
}

function matePattern(b,m) {
  const k=king(b), attackers=b.attackers(k,m.color)
  const checker=attackers[0]
  const contact=b.attackers(checker,b.turn()).includes(k)
  const support=contact?b.attackers(checker,m.color):[]
  const bishop=support.find(s=>b.get(s).type==='b')
  const pastor=attackers.length===1 && m.piece==='q' && m.captured==='p' && checker===m.to && bishop &&
    ((checker==='f7' && k==='e8') || (checker==='f2' && k==='e1'))
  const squares=[...new Set([k,...attackers,pastor?bishop:support[0]].filter(Boolean))]
  if(pastor) return {title:tr('Mate del pastor','Scholar’s mate'),squares,pastor:true,
    reason:tr('El alfil de ','The bishop on ')+bishop+tr(' protege a la dama en ',' protects the queen on ')+checker+tr('. El rey de ','. The king on ')+k+tr(' no puede tomarla ni escapar.',' cannot take the queen or escape.')}
  if(attackers.length>1) return {title:tr('Mate con jaque doble','Double-check mate'),squares:[k,...attackers],
    reason:tr('Dan jaque a la vez ','Two pieces give check at once, ')+attackers.map(s=>piece(b,s)).join(tr(' y ',' and '))+tr('. El rey de ','. The king on ')+k+tr(' no tiene salida.',' has no escape.')}
  const hit=tr('El rey de ','The king on ')+k+tr(' está en jaque por ',' is in check from ')+piece(b,checker)+'. '
  if(support.length) return {title:tr('Jaque mate','Checkmate'),squares,
    reason:hit+tr('No tiene salida y ','It has no escape and ')+piece(b,support[0])+tr(' impide que capture en ',' prevents it from capturing on ')+checker+'.'}
  const detail=b.get(checker).type==='n'?tr('El jaque de caballo no se puede tapar y no hay captura ni salida legal.','A knight check cannot be blocked. There is no legal capture or escape.'):
    tr('No hay captura, bloqueo ni salida legal.','There is no legal capture, block or escape.')
  return {title:tr('Jaque mate','Checkmate'),squares,reason:hit+detail}
}

// El ejemplo nace justo antes de la penúltima jugada. Hay que descartar
// TODOS los mates inmediatos, incluso si ya no funciona el remate de la partida.
function defense(played,finish,history,pastor) {
  const b=new Chess(played.before)
  const legal=b.moves({verbose:true})
  const side=sides[played.color]
  if(legal.length===1) return tr('Era la única jugada legal de las ','It was the only legal move for ')+side+'.'
  const preferred=played.color==='b'?(pastor?'d8e7':'e7e5'):(pastor?'d1e2':'e2e4')
  const rank=m=>m.san.endsWith('#')?0:m.lan===preferred?1:2
  for(const alt of legal.sort((a,b)=>rank(a)-rank(b))) {
    if(alt.lan===played.lan) continue
    const next=new Chess(alt.after)
    const keys=[...history,key(next)]
    const end=automaticEnd(next,keys)
    const start=tr('En su lugar, ','Instead, ')+san(alt)
    if(end==='checkmate') return start+tr(' daba mate para las ',' would have given checkmate for ')+side+'.'
    if(end) return start+tr(' terminaba en tablas.',' would have drawn the game.')
    if(next.moves().some(s=>s.endsWith('#'))) continue
    const repeat=lookup(next,finish.lan)
    if(repeat?.san.endsWith('+')) {
      const after=new Chess(repeat.after)
      if(!automaticEnd(after,[...keys,key(after)])) {
        const replies=after.moves({verbose:true})
        const take=replies.find(r=>r.to===repeat.to && r.captured)
        const reply=take??replies[0]
        const capture=take?.captured==='q'?tr(' y capturar la dama',' and captured the queen'):''
        const detail=take?.from===alt.to && next.attackers(finish.to,alt.color).includes(alt.to)?
          tr(' defendía ',' would have defended ')+finish.to:tr(' evitaba el mate inmediato',' would have stopped the immediate mate')
        return start+detail+tr('. Ante ','. After ')+san(repeat)+tr(', las ',', ')+side+tr(' podían responder con ',' could have replied with ')+san(reply)+capture+'.'
      }
    }
    return start+tr(' evitaba el mate en la jugada siguiente.',' would have prevented mate on the next move.')
  }
  return tr('En ese turno, todas las jugadas legales de las '+side+' permitían mate en una.',
    'Every legal move for '+side+' allowed mate in one on that turn.')
}

function mate({b,keys,recent},color) {
  const finish=recent.at(-1), played=recent.at(-2), setup=recent.at(-3)
  const {title,reason,squares,pastor}=matePattern(b,finish)
  const parts=[(finish.color===color?tr('Diste mate con ','You gave checkmate with '):tr('Tu rival dio mate con ','Your opponent gave checkmate with '))+san(finish)+'.',reason]
  if(played) {
    const before=new Chess(finish.before)
    const from=setup?tr('Tras ','After ')+san(setup)+', ':''
    const who=actor(played,color)
    const attack=pastor && before.attackers(finish.from,played.color).includes(played.to)
    const action=attack?(played.color===color?tr('Atacaste','You attacked'):tr('Tu rival atacó','Your opponent attacked'))+tr(' la dama con ',' the queen with '):who
    parts.push(from+(from?action[0].toLowerCase()+action.slice(1):action)+san(played)+'.')
    parts.push(defense(played,finish,keys.slice(0,-2),pastor))
  }
  return {title,text:parts.join(' '),squares}
}

export function finishReview(c) {
  if(c?.mode!=='play' || c.over!==true || c.preview || c.browsing || c.locked || !['w','b'].includes(c.color)) return null
  try {
    const result=replay(c)
    if(!result) return null
    return result.end==='checkmate'?mate(result,c.color):draw(result,c.color)
  } catch {
    return null
  }
}
