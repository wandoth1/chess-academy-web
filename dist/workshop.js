import {Chess} from './vendor/chess.js'
import {sanEs} from './game.js'
import {tr} from './language.js'
import {drawMiniBoard} from './lab.js'

// Each check has exactly one legal reply. The learner finds the reply
// without a destination marker or a list of legal moves giving it away.
const predict=[
  {fen:'6k1/5pp1/8/8/8/8/5PPP/4R1K1 w - - 0 1',
    attack:tr('Lleva la torre a la fila del rey negro.','Put the rook on the same rank as the black king.'),
    reply:tr('Busca una salida fuera de la octava fila.','Look for a way off the eighth rank.'),
    why:tr('La torre domina la octava fila. Los peones ocupan f7 y g7, así que solo queda h7.',
      'The rook controls the eighth rank. Pawns occupy f7 and g7, leaving only h7.')},
  {fen:'4r1k1/5ppp/8/1B6/8/8/5PPP/6K1 b - - 0 1',
    attack:tr('El rey blanco está encerrado detrás de sus peones. Busca un jaque de torre.',
      'The white king is trapped behind its pawns. Look for a rook check.'),
    reply:tr('¿Qué pieza puede interponerse entre la torre y el rey?',
      'Which piece can get between the rook and the king?'),
    why:tr('El alfil tapa la línea en f1. El rey no tenía salida y ninguna pieza podía capturar la torre.',
      'The bishop blocks on f1. The king had no escape square and no piece could capture the rook.')},
  {fen:'6qk/5ppp/8/6N1/8/8/6PP/6K1 w - - 0 1',
    attack:tr('Busca un salto de caballo que ataque h8.','Find a knight jump that attacks h8.'),
    reply:tr('Un jaque de caballo no se puede bloquear. ¿Puedes capturar el caballo?',
      'A knight check cannot be blocked. Can you capture the knight?'),
    why:tr('La dama captura el caballo. Las negras solo tenían una respuesta, pero las blancas han cambiado un caballo por un peón.',
      'The queen captures the knight. Black had only one reply, yet White gave up a knight for a pawn.')}
]

// Start AFTER the error, then return to this exact FEN, including castling
// rights. 'example' is only a hint, never a whitelist of accepted defences.
const defend=[
  {fen:'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
    title:tr('Mate del pastor','Scholar’s mate'),error:'g8f6',example:'g7g6',
    attack:tr('La dama de h5 y el alfil de c4 atacan el mismo peón.',
      'The queen on h5 and the bishop on c4 attack the same pawn.'),
    why:tr('El alfil de c4 protege a la dama en f7. El rey no puede capturarla.',
      'The bishop on c4 protects the queen on f7. The king cannot capture it.'),
    reply:tr('Puedes cortar la diagonal h5–f7 o añadir un defensor de f7.',
      'You can block the h5–f7 diagonal or add a defender to f7.')},
  {fen:'6k1/6pp/8/8/6n1/8/P4PPP/6RK w - - 0 1',
    title:tr('Mate de la coz','Smothered mate'),error:'a2a3',example:'g1f1',
    attack:tr('Busca un salto de caballo que dé jaque en h1.','Find a knight jump that checks the king on h1.'),
    why:tr('Las propias piezas blancas cierran las tres salidas del rey. Nadie puede capturar el caballo.',
      'White’s own pieces block all three escape squares. No one can capture the knight.'),
    reply:tr('Dale una salida al rey. Prueba a mover la torre.','Make room for the king. Try moving the rook.')},
  {fen:'6k1/p4ppp/8/8/8/8/P4PPP/4R1K1 b - - 0 1',
    title:tr('Mate del pasillo','Back-rank mate'),error:'a7a6',example:'h7h6',
    attack:tr('¿En qué fila puede dar jaque la torre?','On which rank can the rook give check?'),
    why:tr('La torre cubre la octava fila y los peones negros cierran la séptima.',
      'The rook covers the eighth rank and the black pawns block the seventh.'),
    reply:tr('Abre una casilla de escape moviendo un peón cercano al rey.',
      'Open an escape square by moving a pawn near the king.')}
]
const cards=[...predict,...defend]
const label=(i)=>i<predict.length?tr('Predice la respuesta','Predict the reply')+' · '+(i+1)+'/'+predict.length:
  tr('Defiende el otro lado','Defend the other side')+' · '+(i+1-predict.length)+'/'+defend.length

// Only a mate on the very next move fails this exercise. Even an ugly
// defence may meet that limited goal. Explain a concrete continuation.
function defence(move,mate) {
  const replies=new Chess(move.after).moves({verbose:true})
  const loss=replies.find(m=>m.san.endsWith('#'))
  if(loss) return {error:tr('Tras ','After ')+sanEs(move.san)+tr(' sigue ',' comes ')+sanEs(loss.san)+'.'}
  const check=replies.find(m=>m.lan===mate.lan)
  let why
  if(check) {
    const answers=new Chess(check.after).moves({verbose:true})
    const answer=answers.find(m=>m.to===check.to)??answers[0]
    why=tr('Si llega ','If ')+sanEs(check.san)+tr(', puedes jugar ',', you can play ')+sanEs(answer.san)+'.'
  } else if(move.lan==='g7g6' && mate.lan==='h5f7') {
    why=tr('El peón de g6 corta la diagonal h5–f7.','The pawn on g6 blocks the h5–f7 diagonal.')
  } else why=tr('La jugada de mate anterior ya no es legal.','The earlier mating move is no longer legal.')
  const exposed=move.piece==='q' && replies.find(m=>m.to===move.to && m.captured==='q')
  if(exposed) why+=tr(' Pero puedes perder la dama con ',' But the queen can be taken with ')+sanEs(exposed.san)+'.'
  return {why}
}

const arrows={ArrowUp:-8,ArrowDown:8,ArrowLeft:-1,ArrowRight:1}

// This local board has no reference to a match, profile, engine or tutor.
export function mountWorkshop(root) {
  root.innerHTML=`
    <div class="lab-choices"><label class="select"><select aria-label="${tr('Reto y posición','Challenge and position')}">
      ${cards.map((_,i)=>`<option value="${i}">${label(i)}</option>`).join('')}
    </select></label></div>
    <div class="lab-board" role="group" aria-label="${tr('Tablero del reto. Usa las flechas y pulsa Intro para elegir origen y destino.',
      'Challenge board. Use the arrow keys and press Enter to choose the starting and target squares.')}"></div>
    <p class="lab-line" role="status" aria-atomic="true"></p>
    <div class="lab-actions"><button type="button" class="secondary reset">${tr('Reiniciar','Restart')}</button>
      <button type="button" class="primary advance"></button></div>`
  const get=selector=>root.querySelector(selector)
  const picker=get('select'),grid=get('.lab-board'),line=get('.lab-line'),action=get('.advance')
  let index,card,b,phase,last,first,mate,selected,flipped,cursor,tip,feedback,legal

  function start(i) {
    index=i
    picker.value=String(i)
    card=cards[i]
    b=new Chess(card.fen)
    first=mate=null
    const error=card.error?b.move(card.error):null
    show(error?'mate':'check',error)
  }
  function show(next,move,feedbackText='') {
    phase=next
    last=move
    selected=null
    tip=0
    feedback=feedbackText
    if(next!=='rewind' && next!=='done') flipped=b.turn()==='b'
    cursor=b.board().flat().find(p=>p?.type==='k' && p.color===(flipped?'b':'w')).square
    legal=next==='rewind'||next==='done'?[]:b.moves({verbose:true})
    draw()
  }
  function prompt() {
    const side=b.turn()==='w'?tr('Blancas','White'):tr('Negras','Black')
    if(phase==='check') return side+tr(' · Da un jaque que deje una única respuesta legal.',
      ' · Give a check that leaves just one legal reply.')
    if(phase==='reply') return sanEs(first.san)+' · '+side+tr(' · Tablero girado. Predice la única defensa sin marcas de destino.',
      ' · Board flipped. Predict the only defence without target markers.')
    if(phase==='mate') return card.title+' · '+side+tr(' · Tras ',' · After ')+sanEs(last.san)+tr(', da mate en una.',', give mate in one.')
    if(phase==='rewind') return sanEs(mate.san)+' · '+card.why
    if(phase==='defend') return side+tr(' · Antes del error. Evita cualquier mate en una.',
      ' · Before the mistake. Prevent every mate in one.')
    return feedback
  }
  function attempt(move) {
    if(!move) return tr('Esa jugada no es legal.','That move is illegal.')
    const san=sanEs(move.san)
    if(phase==='check') {
      const after=new Chess(move.after)
      if(!after.inCheck()) return san+tr(' no da jaque.',' does not give check.')
      const replies=after.moves()
      if(!replies.length) return san+tr(' es mate. Busca un jaque con una respuesta.',' is mate. Find a check with one reply.')
      if(replies.length>1) return san+tr(' permite ',' allows ')+replies.slice(0,2).map(sanEs).join(tr(' o ',' or '))+'.'
      first=b.move(move)
      show('reply',first)
    } else if(phase==='reply') {
      show('done',b.move(move),sanEs(first.san)+' '+san+' · '+card.why)
    } else if(phase==='mate') {
      if(!new Chess(move.after).isCheckmate()) return san+tr(' no es mate.',' is not mate.')
      mate=b.move(move)
      show('rewind',mate)
    } else if(phase==='defend') {
      const result=defence(move,mate)
      if(result.error) return result.error
      show('done',b.move(move),san+tr(' evita el mate inmediato. ',' prevents immediate mate. ')+result.why)
    }
  }
  function square(sq) {
    if(!legal.length) return
    cursor=sq
    if(b.get(sq)?.color===b.turn()) {
      selected=selected===sq?null:sq
      draw()
    } else if(selected) {
      const move=legal.find(m=>m.from===selected && m.to===sq)
      selected=null
      const error=attempt(move)
      if(error) {feedback=error;draw()}
    }
  }
  function draw() {
    line.textContent=prompt()+(phase!=='done' && feedback?' '+feedback:'')
    action.textContent=phase==='done'?tr('Siguiente reto','Next challenge'):
      phase==='rewind'?tr('Retrocede y defiende','Go back and defend'):
        tip?tr('Ver jugada','Show move'):tr('Pista','Hint')
    const destinations=phase==='reply'?[]:legal.filter(m=>m.from===selected).map(m=>m.to)
    drawMiniBoard(grid,b,{flipped,selected,last,destinations},(cell,sq,own,i)=>{
      cell.tabIndex=cursor===sq?0:-1
      if(!legal.length) cell.setAttribute('aria-disabled','true')
      cell.onclick=e=>{
        square(sq)
        if(e?.detail===0) {
          if(!legal.length) action.focus()
          else grid.querySelector('[tabindex="0"]').focus()
        }
      }
      cell.onkeydown=e=>{
        if(!Object.hasOwn(arrows,e.key)) return
        e.preventDefault()
        const j=i+arrows[e.key]
        if(j<0||j>=64||Math.abs(j%8-i%8)>1) return
        cell.tabIndex=-1
        grid.children[j].tabIndex=0
        grid.children[j].focus()
      }
    })
  }
  function hint() {
    tip=tip?0:1
    if(tip) feedback=phase==='check'||phase==='mate'?card.attack:card.reply
    else {
      const move=legal.find(m=>{
        if(phase==='reply') return true
        if(phase==='mate') return m.san.endsWith('#')
        if(phase==='defend') return m.lan===card.example && !defence(m,mate).error
        return m.san.endsWith('+') && new Chess(m.after).moves().length===1
      })
      if(move) feedback=tr('Prueba ','Try ')+sanEs(move.san)+' ('+move.from+'–'+move.to+').'
    }
    draw()
  }
  picker.onchange=()=>start(Number(picker.value))
  get('.reset').onclick=()=>start(index)
  action.onclick=()=>{
    if(phase==='done') return start((index+1)%cards.length)
    if(phase==='rewind') {
      b=new Chess(card.fen)
      return show('defend',null)
    }
    hint()
  }
  start(0)
}
