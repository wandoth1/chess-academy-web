import {Chess} from './vendor/chess.js'
import {sanEs,names,automaticEnd,key,endings} from './game.js'
import {tileAt} from './visuals.js'
import {pieceArt} from './piece-art.js'

// A sandbox for variations. Its moves are never dispatched to the match.
export function laboratory(root,{fen,version,board,historyKeys},{evaluate,replay}) {
  const b=new Chess(replay?.fen??fen)
  const keys=replay?[key(b)]:historyKeys.slice()
  const {flipped}=board
  let selected=null
  root.innerHTML=`
    <p>${!replay?'Prueba hasta 12 jugadas sin cambiar la partida.':replay.line.length>1?
      'Recorre la jugada de tu partida, una posible respuesta y tu solución.':'Compara la jugada de tu partida con tu solución.'}</p>
    <div class="lab-board" role="group" aria-label="Tablero de variantes"></div>
    <p class="lab-line" role="status"></p>
    <form class="lab-choices"><label class="select"><select aria-label="Jugada legal"></select></label>
    <button class="secondary" type="submit">Añadir</button></form>
    <div class="lab-actions"><button class="secondary back">${replay?'Anterior':'Deshacer'}</button>
    <button class="primary evaluate">${replay?'Siguiente':'Evaluar línea'}</button></div>`
  const get=selector=>root.querySelector(selector)
  const grid=get('.lab-board'), select=get('select')
  let step=0
  const steps=replay?[{name:'Posición inicial',moves:[]},{name:'Tu partida',moves:[replay.played]},
    ...replay.line.slice(1).map((_,i)=>({name:i?'Variante del motor':'Una respuesta posible',moves:replay.line.slice(0,i+2)})),
    {name:'Tu solución desde la posición inicial',moves:[replay.answer]}]:[]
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
    get('.lab-line').textContent=(replay?steps[step].name+' · ':'')+(history.map(sanEs).join(' ')||'Posición actual')+
      (end?' · '+endings[end]:replay?'':done?' · Fin de la línea':' · Mueven '+(b.turn()==='w'?'blancas':'negras'))
    const moves=selected?legal.filter(m=>m.from===selected):legal
    const last=history.length?b.history({verbose:true}).at(-1):null
    grid.replaceChildren()
    const positions=b.board().flat()
    for(let i=0;i<64;i++){
      const {pos,sq}=tileAt(i,flipped)
      const piece=positions[pos]
      const own=piece?.color===b.turn()
      const check=own && piece.type==='k' && b.inCheck()
      const targets=selected?moves.filter(m=>m.to===sq):[]
      const cell=document.createElement('button')
      cell.type='button'
      cell.setAttribute('aria-label',sq+(piece?', '+names[piece.type]+(piece.color==='w'?' de blancas':' de negras'):'')+
        (check?', en jaque':'')+(targets.length?', destino':''))
      cell.className=[(i+Math.floor(i/8))%2?'dark':'light',selected===sq&&'chosen',targets.length&&'dest',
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
    get('.back').disabled=replay?step===0:!history.length
    get('.evaluate').disabled=replay?step===steps.length-1:!history.length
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
  get('.evaluate').onclick=()=>replay?navigate(1):evaluate({version,moves:b.history({verbose:true}).map(m=>m.lan)})
  draw()
}
