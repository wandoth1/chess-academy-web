import {Chess} from './vendor/chess.js'
import {sanEs,names,automaticEnd,key,endings} from './game.js'
import {tileAt} from './visuals.js'

// A sandbox for variations. Its moves are never dispatched to the match.
export function laboratory(root,{fen,version,board,historyKeys},{evaluate}) {
  const b=new Chess(fen)
  const keys=historyKeys.slice()
  const {flipped}=board
  let selected=null
  root.innerHTML=`
    <p>Prueba hasta 12 jugadas sin cambiar la posición de tu tablero.</p>
    <div class="lab-board" role="group" aria-label="Tablero de variantes"></div>
    <p class="lab-line" role="status"></p>
    <form class="lab-choices"><label class="select"><select aria-label="Jugada legal"></select></label>
    <button class="secondary" type="submit">Añadir</button></form>
    <div class="lab-actions"><button class="secondary back">Deshacer</button>
    <button class="primary evaluate">Evaluar línea</button></div>`
  const get=selector=>root.querySelector(selector)
  const grid=get('.lab-board'), select=get('select')
  function play(uci) {
    b.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
    keys.push(key(b))
    selected=null
    draw()
  }
  function draw() {
    const history=b.history()
    const end=automaticEnd(b,keys)
    const done=history.length>=12 || end
    const legal=done?[]:b.moves({verbose:true})
    get('.lab-line').textContent=(history.map(sanEs).join(' ')||'Posición actual')+
      (end?' · '+endings[end]:done?' · Fin de la línea':' · Mueven '+(b.turn()==='w'?'blancas':'negras'))
    const moves=selected?legal.filter(m=>m.from===selected):legal
    const last=history.length?b.history({verbose:true}).at(-1):null
    grid.replaceChildren()
    const positions=b.board().flat()
    for(let i=0;i<64;i++){
      const {pos,sq}=tileAt(i,flipped)
      const piece=positions[pos]
      const own=piece?.color===b.turn()
      const targets=selected?moves.filter(m=>m.to===sq):[]
      const cell=document.createElement('button')
      cell.type='button'
      cell.setAttribute('aria-label',sq+(piece?', '+names[piece.type]+(piece.color==='w'?' de blancas':' de negras'):'')+
        (targets.length?', destino':''))
      cell.className=[(i+Math.floor(i/8))%2?'dark':'light',selected===sq&&'chosen',targets.length&&'dest',
        last&&(last.to===sq||last.from===sq)&&'played'].filter(Boolean).join(' ')
      if(piece) {
        const img=document.createElement('img')
        img.src='./pieces/'+piece.color+piece.type.toUpperCase()+'.svg'
        img.alt=''
        img.draggable=false
        cell.append(img)
      }
      cell.disabled=done||(!own&&!targets.length)
      cell.onclick=()=>{
        if(targets.length===1) return play(targets[0].lan)
        if(targets.length>1){
          select.replaceChildren(...targets.map(m=>new Option(sanEs(m.san),m.lan)))
          get('.lab-line').textContent='Elige la promoción y pulsa Añadir.'
          select.focus()
          return
        }
        selected=selected===sq?null:sq
        draw()
      }
      grid.append(cell)
    }
    get('.back').disabled=!history.length
    get('.evaluate').disabled=!history.length
    get('.lab-choices').hidden=done
    select.replaceChildren(...moves.map(m=>new Option(sanEs(m.san)+' · '+m.from+'–'+m.to,m.lan)))
    get('[type="submit"]').disabled=!moves.length
  }
  get('form').onsubmit=e=>{
    e.preventDefault()
    e.stopPropagation()
    if(select.value) play(select.value)
  }
  get('.back').onclick=()=>{if(b.undo())keys.pop();selected=null;draw()}
  get('.evaluate').onclick=()=>evaluate({version,moves:b.history({verbose:true}).map(m=>m.lan)})
  draw()
}
