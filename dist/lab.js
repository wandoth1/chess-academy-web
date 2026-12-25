import {Chess} from './vendor/chess.js'
import {sanEs,names,automaticEnd,key,endings} from './game.js'
import {tileAt} from './visuals.js'
import {pieceArt} from './piece-art.js'
import {tr} from './language.js'

// Share the visible board, square labels and orientation. Each activity
// decides what can be selected and how to handle a move.
export function drawMiniBoard(grid,b,{flipped,selected,last,destinations},bind) {
  grid.replaceChildren()
  const positions=b.board().flat()
  for(let i=0;i<64;i++){
    const {pos,sq}=tileAt(i,flipped)
    const piece=positions[pos]
    const own=piece?.color===b.turn()
    const check=own && piece.type==='k' && b.inCheck()
    const target=destinations.includes(sq)
    const cell=document.createElement('button')
    cell.type='button'
    const name=piece?tr(names[piece.type]+(piece.color==='w'?' de blancas':' de negras'),
      (piece.color==='w'?'White ':'Black ')+names[piece.type]):''
    cell.setAttribute('aria-label',sq+(piece?', '+name:'')+(check?tr(', en jaque',', in check'):'')+
      (target?tr(', destino',', target'):'')+(selected===sq?tr(', seleccionada',', selected'):''))
    cell.className=[(i+Math.floor(i/8))%2?'dark':'light',selected===sq&&'chosen',target&&'dest',
      last&&(last.to===sq||last.from===sq)&&'played',check&&'check'].filter(Boolean).join(' ')
    if(i%8===0) cell.dataset.rank=sq[1]
    if(i>=56) cell.dataset.file=sq[0]
    for(const field of ['rank','file']) if(cell.dataset[field]) {
      const label=document.createElement('span')
      label.className='coord '+field
      label.textContent=cell.dataset[field]
      cell.append(label)
    }
    if(piece) {
      const img=document.createElement('img')
      img.src=pieceArt[piece.color+piece.type.toUpperCase()]
      img.alt=''
      img.draggable=false
      cell.append(img)
    }
    bind(cell,sq,own,i)
    grid.append(cell)
  }
}

// A sandbox for variations. Its moves are never dispatched to the match.
export function laboratory(root,{fen,version,board,historyKeys,roomHelpBlocked},{evaluate,replay}) {
  const b=new Chess(replay?.fen??fen)
  const keys=replay?[key(b)]:historyKeys.slice()
  const {flipped}=board
  let selected=null
  root.innerHTML=`
    <p>${!replay&&roomHelpBlocked?tr('Puedes probar jugadas a mano. El motor está en pausa mientras juegas con un amigo.',
      'Try moves on your own. The engine is paused while you play a friend.'):
      !replay?tr('Prueba hasta 12 jugadas sin cambiar la partida.','Try up to 12 moves without changing your game.'):replay.line.length>1?
      tr('Recorre la jugada de tu partida, una posible respuesta y tu solución.','Step through your game move, a possible reply and your solution.'):
      tr('Compara la jugada de tu partida con tu solución.','Compare the move from your game with your solution.')}</p>
    <div class="lab-board" role="group" aria-label="${tr('Tablero de variantes','Variation board')}"></div>
    <p class="lab-line" role="status"></p>
    <form class="lab-choices"><label class="select"><select aria-label="${tr('Jugada legal','Legal move')}"></select></label>
    <button class="secondary" type="submit">${tr('Añadir','Add')}</button></form>
    <div class="lab-actions"><button class="secondary back">${replay?tr('Anterior','Previous'):tr('Deshacer','Undo')}</button>
    <button class="primary evaluate">${replay?tr('Siguiente','Next'):tr('Evaluar línea','Evaluate line')}</button></div>`
  const get=selector=>root.querySelector(selector)
  const grid=get('.lab-board'), select=get('select')
  let step=0
  const steps=replay?[{name:tr('Posición inicial','Starting position'),moves:[]},{name:tr('Tu partida','Your game'),moves:[replay.played]},
    ...replay.line.slice(1).map((_,i)=>({name:i?tr('Variante del motor','Engine line'):tr('Una respuesta posible','A possible reply'),moves:replay.line.slice(0,i+2)})),
    {name:tr('Tu solución desde la posición inicial','Your solution from the starting position'),moves:[replay.answer]}]:[]
  function navigate(delta) {
    step=Math.max(0,Math.min(steps.length-1,step+delta))
    b.load(replay.fen)
    keys.length=1
    for(const move of steps[step].moves) {b.move(move);keys.push(key(b))}
    draw()
  }
  function play(uci) {
    b.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
    keys.push(key(b))
    selected=null
    draw()
  }
  function draw() {
    const history=b.history()
    const end=automaticEnd(b,keys)
    const done=!!replay || history.length>=12 || !!end
    const legal=done?[]:b.moves({verbose:true})
    get('.lab-line').textContent=(replay?steps[step].name+' · ':'')+(history.map(sanEs).join(' ')||tr('Posición actual','Current position'))+
      (end?' · '+endings[end]:replay?'':done?tr(' · Fin de la línea',' · End of line'):
        b.turn()==='w'?tr(' · Mueven blancas',' · White to move'):tr(' · Mueven negras',' · Black to move'))
    const moves=selected?legal.filter(m=>m.from===selected):legal
    const last=history.length?b.history({verbose:true}).at(-1):null
    const destinations=selected?moves.map(m=>m.to):[]
    drawMiniBoard(grid,b,{flipped,selected,last,destinations},(cell,sq,own)=>{
      const targets=selected?moves.filter(m=>m.to===sq):[]
      cell.disabled=done||(!own&&!targets.length)
      cell.onclick=()=>{
        if(targets.length===1) return play(targets[0].lan)
        if(targets.length>1){
          select.replaceChildren(...targets.map(m=>new Option(sanEs(m.san),m.lan)))
          get('.lab-line').textContent=tr('Elige la promoción y pulsa Añadir.','Choose a promotion and press Add.')
          select.focus()
          return
        }
        selected=selected===sq?null:sq
        draw()
      }
    })
    get('.back').disabled=replay?step===0:!history.length
    get('.evaluate').disabled=replay?step===steps.length-1:!!roomHelpBlocked||!history.length
    get('.lab-choices').hidden=done
    select.replaceChildren(...moves.map(m=>new Option(sanEs(m.san)+' · '+m.from+'–'+m.to,m.lan)))
    get('[type="submit"]').disabled=!moves.length
  }
  get('form').onsubmit=e=>{
    e.preventDefault()
    e.stopPropagation()
    if(select.value) play(select.value)
  }
  get('.back').onclick=()=>{if(replay)return navigate(-1);if(b.undo())keys.pop();selected=null;draw()}
  get('.evaluate').onclick=()=>replay?navigate(1):!roomHelpBlocked&&evaluate({version,moves:b.history({verbose:true}).map(m=>m.lan)})
  draw()
}
