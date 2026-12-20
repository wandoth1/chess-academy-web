import {Chess} from './vendor/chess.js'
import {sanEs} from './game.js'
import {drawMiniBoard} from './lab.js'
import {tr} from './language.js'

const starts={
  new:['primera-jugada',tr('Aprende a leer las casillas y a mover tu primer peón.',
    'Learn to read the squares and move your first pawn.')],
  rules:['sin-defensa',tr('Antes de capturar, comprueba si el rival puede tomar tu pieza.',
    'Before you capture, check whether your opponent can take back.')],
  regular:['doble',tr('Practica un ataque doble y calcula cómo sacar el caballo a salvo.',
    'Practise a fork and work out how to get your knight to safety.')],
  advanced:['doble-jaque',tr('En este reto de cálculo de nivel intermedio, encuentra el mate tras un sacrificio de dama.',
    'In this intermediate calculation challenge, work out the moves from the queen sacrifice to checkmate.')]
}

export function recommend(level,lessons) {
  if(!Object.hasOwn(starts,level)) return null
  const [id,reason]=starts[level]
  const lesson=lessons.find(l=>l.id===id)
  return lesson?{id,title:lesson.title,reason}:null
}

// The goal is to stop mate in one. Explain remaining threats separately so a
// successful attempt is never presented as a guarantee of safety.
function defence(move) {
  const replies=new Chess(move.after).moves({verbose:true})
  const mate=replies.find(r=>r.san.endsWith('#'))
  const san=sanEs(move.san)
  if(mate) return {ok:false,text:tr(
    'Tras '+san+', '+sanEs(mate.san)+' da mate. Prueba otra defensa.',
    'After '+san+', '+sanEs(mate.san)+' is checkmate. Try another defence.')}
  if(move.lan==='g7g6') return {ok:true,text:tr(
    'g6 cierra la diagonal hacia f7 y ataca a la dama blanca.',
    'g6 blocks the diagonal to f7 and attacks the white queen.')}
  const stopped={ok:true,text:tr(san+' evita el mate en una.',san+' stops mate in one.')}
  const check=replies.find(r=>r.lan==='h5f7' && r.san.endsWith('+'))
  if(!check) return stopped
  const escapes=new Chess(check.after).moves({verbose:true})
  const escape=escapes.find(r=>r.to===check.to)??escapes[0]
  const line=sanEs(check.san)+' '+sanEs(escape.san)
  const capture=replies.find(r=>r.captured==='q')
  if(capture && escapes.length===1) {
    const finish=new Chess(escape.after).moves().find(m=>m.endsWith('#'))
    if(finish) {
      const forced='4.'+line+' 5.'+sanEs(finish)
      const take='4.'+sanEs(capture.san)
      return {ok:true,text:stopped.text+tr(
        ' Las blancas pueden dar mate en dos ('+forced+') o ganar tu dama con '+take+'.',
        ' White can force mate in two ('+forced+') or win your queen with '+take+'.')}
    }
  }
  if(move.lan==='e8e7') return {ok:true,text:tr(
    'Con '+san+' pierdes el derecho a enrocar. Tras '+line+', tu rey queda expuesto en el centro.',
    san+' gives up castling rights. After '+line+', your king is exposed in the centre.')}
  const bishop=replies.find(r=>r.lan==='c4d5' && r.captured==='p')
  if(move.lan==='d7d5' && bishop) return {ok:true,text:tr(
    'd5 corta la diagonal del alfil ('+line+'). En vez del jaque, '+sanEs(bishop.san)+' vuelve a atacar f7 con dos piezas.',
    'd5 blocks the bishop’s diagonal ('+line+'). White can play '+sanEs(bishop.san)+' instead and attack f7 with two pieces again.')}
  if(escape.from===move.to && escape.to===check.to) return {ok:true,text:tr(
    san+' refuerza f7. Si la dama blanca captura allí, puedes tomarla ('+line+').',
    san+' adds a defender to f7. If White’s queen takes there, you can capture it ('+line+').')}
  return stopped
}

export function mountDemo(root,page) {
  root.replaceChildren()
  if(![0,3,4].includes(page)) return ()=>{}
  const opening=page===3,defend=page===4
  const box=document.createElement('div')
  const board=document.createElement('div')
  const notes=document.createElement('div')
  const message=document.createElement('p')
  const action=document.createElement('button')
  box.className='tour-chess'
  board.className='lab-board'
  notes.className='tour-chess-notes'
  message.setAttribute('role','status')
  message.setAttribute('aria-atomic','true')
  action.type='button'
  action.className='plain'
  notes.append(message,action)
  box.append(board,notes)
  root.append(box)

  let game,selected,last,done
  function reset() {
    game=new Chess()
    last=null
    if(opening||defend) last=game.move('e4')
    if(defend) for(const san of ['e5','Bc4','Nc6','Qh5']) last=game.move(san)
    done=false
    selected=null
    message.textContent=defend?tr(
      'Dama y alfil apuntan a f7. Con negras, evita el mate en una.',
      'Queen and bishop target f7. Play Black and stop mate in one.'):
      opening?tr('Las blancas han jugado 1.e4. ¿Por qué responder con e5?',
        'White played 1.e4. Why reply with e5?'):
      tr('Pulsa el peón de e2 y luego la casilla e4.','Select the pawn on e2, then the square e4.')
    action.textContent=defend?tr('Pista','Hint'):opening?tr('Explicar 1…e5','Explain 1…e5'):tr('Ver jugada','Show the move')
    draw(defend?'f7':'e2')
  }

  function finish(move,text) {
    last=game.move(move)
    done=true
    selected=null
    message.textContent=text
    action.textContent=defend?tr('Probar otra defensa','Try another defence'):tr('Repetir','Reset')
    draw()
  }

  function firstMove() {
    finish('e4',tr('1.e4. El peón pudo avanzar dos casillas al salir porque e3 y e4 estaban vacías.',
      '1.e4. The pawn could move two squares on its first move because e3 and e4 were empty.'))
  }

  action.onclick=()=>{
    if(done) reset()
    else if(opening) finish('e5',tr(
      'El peón de e4 controla d5. Con 1…e5, las negras disputan el centro y su peón controla d4.',
      'The pawn on e4 controls d5. With 1…e5, Black contests the centre and the pawn controls d4.'))
    else if(defend) message.textContent=tr(
      '¿Qué peón puede cortar el paso de la dama de h5 a f7?',
      'Which pawn can block the queen’s path from h5 to f7?')
    else firstMove()
  }

  function choose(sq,own) {
    if(!defend) {
      if(selected && sq==='e4') return firstMove()
      if(sq==='e2') selected=sq
      message.textContent=selected?tr('Ahora pulsa e4, dos casillas hacia delante.',
        'Now select e4, two squares forward.'):tr('Empieza por el peón de e2.','Start with the pawn on e2.')
    } else if(own && !game.moves({square:sq}).length) {
      selected=null
      message.textContent=tr('La pieza de '+sq+' no puede moverse. Elige otra.',
        'The piece on '+sq+' cannot move. Choose another.')
    } else if(own) {
      selected=sq
      message.textContent=tr('Elige un destino para la pieza de '+sq+'.','Choose a destination for the piece on '+sq+'.')
    } else {
      const move=selected && game.moves({square:selected,verbose:true}).find(m=>m.to===sq)
      if(move) {
        const result=defence(move)
        if(result.ok) return finish(move,result.text)
        message.textContent=result.text
        selected=null
      } else message.textContent=selected?tr('Esa jugada no es legal. Busca una casilla marcada.',
        'That move is illegal. Try a marked square.'):tr('Elige una pieza negra.','Choose a black piece.')
    }
    draw(sq)
  }

  function draw(cursor) {
    const fixed=done||opening
    const destinations=fixed?[]:!defend?['e4']:selected?game.moves({square:selected,verbose:true}).map(m=>m.to):[]
    board.setAttribute('role',fixed?'img':'group')
    board.setAttribute('aria-label',fixed?message.textContent:tr(
      'Tablero. Usa las flechas y pulsa Intro para elegir una casilla.',
      'Board. Use the arrow keys and press Enter to select a square.'))
    const highlight=last??{from:'e2'}
    drawMiniBoard(board,game,{flipped:defend,selected,last:highlight,destinations},(cell,sq,own,i)=>{
      cell.tabIndex=!fixed && sq===cursor?0:-1
      if(fixed) {cell.disabled=true;return}
      cell.onclick=e=>{
        choose(sq,own)
        if(e.detail===0) (done?action:board.children[i]).focus()
      }
      cell.onkeydown=e=>{
        const offset={ArrowLeft:i%8?-1:0,ArrowRight:i%8<7?1:0,ArrowUp:-8,ArrowDown:8}[e.key]
        if(offset===undefined) return
        e.preventDefault()
        e.stopPropagation()
        const next=board.children[i+offset]
        if(!next) return
        cell.tabIndex=-1
        next.tabIndex=0
        next.focus()
      }
    })
  }
  reset()
  return ()=>box.remove()
}
