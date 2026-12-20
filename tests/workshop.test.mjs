import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {sanEs} from '../dist/game.js'
import {mountWorkshop} from '../dist/workshop.js'

// Exercise the real event handlers with a minimal DOM. No board model or
// tutorial answer is exposed through a test hook in the application.
class Element {
  dataset={}
  children=[]
  setAttribute(name,value) {this[name]=value}
  append(...items) {this.children.push(...items)}
  replaceChildren(...items) {this.children=items}
  focus() {document.activeElement=this}
  querySelector() {return this.children.find(c=>c.tabIndex===0)}
}
function open(t) {
  const saved=globalThis.document
  t.after(()=>{if(saved) globalThis.document=saved;else delete globalThis.document})
  globalThis.document={createElement:()=>new Element()}
  const elements=new Map()
  function get(name) {
    if(!elements.has(name)) elements.set(name,new Element())
    return elements.get(name)
  }
  const root={querySelector:get}
  mountWorkshop(root)
  const grid=get('.lab-board'),picker=get('select'),advance=get('.advance')
  const cell=sq=>grid.children.find(c=>c['aria-label'].startsWith(sq))
  const click=sq=>cell(sq).onclick({detail:1})
  assert.equal(grid.children.length,64)
  assert.equal(grid.children.filter(c=>c.tabIndex===0).length,1)
  assert.match(root.innerHTML,/Predice la respuesta · 1\/3/)
  assert.match(root.innerHTML,/Defiende el otro lado · 3\/3/)
  return {
    grid,cell,click,advance,picker,
    text:()=>get('.lab-line').textContent,
    choose(i){picker.value=String(i);picker.onchange()},
    reset:()=>get('.reset').onclick(),
    play(uci){click(uci.slice(0,2));click(uci.slice(2,4))},
    match(board) {
      for(const row of board.board()) for(const p of row) if(p) {
        const c=cell(p.square)
        assert.ok(c['aria-label'].includes(p.color==='w'?'de blancas':'de negras'))
        assert.ok(c.children.some(el=>el.src))
      }
      assert.equal(grid.children.filter(c=>c.children.some(el=>el.src)).length,board.board().flat().filter(Boolean).length)
    }
  }
}

test('Cada jaque admite una única defensa, sin destinos revelados al girar el tablero',t=>{
  const ui=open(t)
  const cases=[
    ['6k1/5pp1/8/8/8/8/5PPP/4R1K1 w - - 0 1','e1e8','g8h7',/solo queda h7/],
    ['4r1k1/5ppp/8/1B6/8/8/5PPP/6K1 b - - 0 1','e8e1','b5f1',/alfil tapa/],
    ['6qk/5ppp/8/6N1/8/8/6PP/6K1 w - - 0 1','g5f7','g8f7',/caballo por un peón/]
  ]
  for(const [i,[fen,check,reply,explanation]] of cases.entries()) {
    const b=new Chess(fen)
    ui.choose(i)
    ui.match(b)
    assert.deepEqual(b.moves({verbose:true}).filter(m=>m.san.endsWith('+')).map(m=>m.lan),[check])
    ui.advance.onclick()
    ui.advance.onclick()
    assert.ok(ui.text().includes(check.slice(0,2)+'–'+check.slice(2)))
    ui.play(check)
    b.move(check)
    ui.match(b)
    assert.deepEqual(b.moves({verbose:true}).map(m=>m.lan),[reply])
    assert.equal(ui.grid.children[0],ui.cell(b.turn()==='b'?'h1':'a8'))
    assert.match(ui.text(),/Tablero girado/)
    ui.click(reply.slice(0,2))
    assert.ok(ui.grid.children.every(c=>!c.className.includes('dest')&&!c['aria-label'].includes('destino')))
    ui.click('a1')
    assert.match(ui.text(),/no es legal/)
    ui.match(b)
    ui.play(reply)
    b.move(reply)
    ui.match(b)
    assert.match(ui.text(),explanation)
    assert.equal(ui.advance.textContent,'Siguiente reto')
    ui.advance.onclick()
    assert.equal(ui.picker.value,String(i+1))
  }
})

test('Las flechas recorren el tablero sin saltar de fila y se conserva el foco tras una jugada',t=>{
  const ui=open(t)
  const press=(cell,key)=>cell.onkeydown({key,preventDefault(){}})
  ui.cell('a1').focus()
  press(ui.cell('a1'),'ArrowLeft')
  assert.equal(document.activeElement,ui.cell('a1'))
  ui.cell('e1').onclick({detail:0})
  assert.equal(document.activeElement,ui.cell('e1'))
  press(document.activeElement,'ArrowUp')
  assert.equal(document.activeElement,ui.cell('e2'))
  document.activeElement.onclick({detail:0})
  assert.match(ui.text(),/no da jaque/)
  ui.play('e1e8')
  ui.cell('g8').onclick({detail:0})
  press(document.activeElement,'ArrowLeft')
  press(document.activeElement,'ArrowUp')
  assert.equal(document.activeElement,ui.cell('h7'))
  document.activeElement.onclick({detail:0})
  assert.equal(document.activeElement,ui.advance)
  ui.reset()
  assert.equal(ui.grid.children[0],ui.cell('a8'))
  assert.match(ui.text(),/Da un jaque/)
})

const scholar=new Chess()
for(const m of ['e4','e5','Bc4','Nc6','Qh5']) scholar.move(m)
const positions=[
  [scholar.fen(),'g8f6','h5f7',8],
  ['6k1/6pp/8/8/6n1/8/P4PPP/6RK w - - 0 1','a2a3','g4f2',9],
  ['6k1/p4ppp/8/8/8/8/P4PPP/4R1K1 b - - 0 1','a7a6','e1e8',7]
]
for(const [i,[fen,error,mate,count]] of positions.entries()) {
  test('Tras '+error+' y '+mate+' se aceptan las '+count+' defensas que evitan todo mate inmediato',t=>{
    const ui=open(t)
    const b=new Chess(fen)
    const after=new Chess(fen)
    after.move(error)
    assert.deepEqual(after.moves({verbose:true}).filter(m=>m.san.endsWith('#')).map(m=>m.lan),[mate])
    let accepted=0
    for(const move of b.moves({verbose:true})) {
      ui.choose(3+i)
      ui.match(after)
      ui.play(mate)
      assert.match(ui.text(),/#/)
      assert.equal(ui.advance.textContent,'Retrocede y defiende')
      ui.advance.onclick()
      ui.match(b)
      assert.equal(ui.grid.children[0],ui.cell(b.turn()==='b'?'h1':'a8'))
      ui.play(move.lan)
      const position=new Chess(move.after)
      const threats=position.moves({verbose:true}).filter(reply=>new Chess(reply.after).isCheckmate())
      if(threats.length) {
        ui.match(b)
        assert.ok(threats.some(m=>ui.text().includes(sanEs(m.san))))
        assert.equal(ui.advance.textContent,'Pista')
      } else {
        accepted++
        ui.match(position)
        assert.match(ui.text(),/evita el mate inmediato/)
        assert.equal(ui.advance.textContent,'Siguiente reto')
        const previous=position.moves({verbose:true}).find(m=>m.lan===mate)
        if(previous) {
          const replies=new Chess(previous.after).moves().map(sanEs)
          assert.ok(replies.some(san=>ui.text().includes('puedes jugar '+san+'.')))
        } else assert.match(ui.text(),/g6 corta la diagonal/)
        if(['d8g5','d8h4'].includes(move.lan)) assert.match(ui.text(),/perder la dama/)
      }
    }
    assert.equal(accepted,count)
  })
}

test('La selección y las pistas solo afectan al taller activo. El ejemplo de defensa cumple el objetivo',t=>{
  const first=open(t),second=open(t)
  first.choose(3)
  first.play('h5g5')
  assert.match(first.text(),/no es mate/)
  first.play('h5f7')
  first.advance.onclick()
  first.advance.onclick()
  first.advance.onclick()
  assert.match(first.text(),/g7–g6/)
  first.play('g7g6')
  assert.match(first.text(),/evita el mate inmediato/)
  assert.match(second.text(),/Da un jaque/)
  assert.equal(second.picker.value,'0')
})
