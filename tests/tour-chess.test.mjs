import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {sanEs} from '../dist/game.js'
import {tr} from '../dist/language.js'
import {lessons} from '../dist/lessons.js'
import {pieceArt} from '../dist/piece-art.js'
import {mountDemo,recommend} from '../dist/tour-chess.js'

class Element {
  children=[]
  dataset={}
  append(...items) {
    for(const child of items) child.parent=this
    this.children.push(...items)
  }
  replaceChildren(...items) {this.children=[];this.append(...items)}
  remove() {this.parent.children=this.parent.children.filter(c=>c!==this)}
  setAttribute(name,value) {this[name]=value}
  focus() {document.activeElement=this}
}

function demo(t,page) {
  const saved=globalThis.document
  t.after(()=>{if(saved) globalThis.document=saved;else delete globalThis.document})
  globalThis.document={createElement:()=>new Element()}
  const root=new Element()
  const cleanup=mountDemo(root,page)
  const [board,notes]=root.children[0].children
  const [status,button]=notes.children
  assert.equal(status.role,'status')
  const square=sq=>board.children.find(el=>el['aria-label'].startsWith(sq))
  const click=(sq,detail=1)=>square(sq).onclick({detail})
  const matches=b=>{
    assert.equal(board.children.length,64)
    for(const cell of board.children) {
      const sq=cell['aria-label'].slice(0,2)
      const p=b.get(sq)
      const image=cell.children.find(c=>c.src)
      if(!p) assert.equal(image,undefined,sq)
      else assert.ok(image?.src===pieceArt[p.color+p.type.toUpperCase()],sq)
      assert.equal(cell.type,'button')
      assert.equal(cell.dataset.action,undefined)
      assert.equal(cell.dataset.tour,undefined)
    }
  }
  return {root,board,button,square,click,matches,cleanup,text:()=>status.textContent}
}

test('Recommendations follow lesson IDs and use titles from the supplied course',()=>{
  const course=lessons.slice().reverse()
  for(const [level,id,subject] of [
    ['new','primera-jugada',tr(/peón/,/pawn/)],
    ['rules','sin-defensa',tr(/capturar/,/capture/)],
    ['regular','doble',tr(/caballo/,/knight/)],
    ['advanced','doble-jaque',tr(/sacrificio/,/sacrifice/)]
  ]) {
    const start=recommend(level,course)
    const lesson=course.find(l=>l.id===id)
    assert.equal(start.id,id)
    assert.equal(start.title,lesson.title)
    assert.match(start.reason,subject)
    const game=new Chess(lesson.fen)
    for(const step of lesson.steps) {
      game.move(step.answer)
      if(step.reply) game.move(step.reply)
    }
    if(level==='advanced') {
      assert.equal(lesson.level,tr('Intermedio','Intermediate'))
      assert.match(start.reason,tr(/reto de cálculo de nivel intermedio/,/intermediate calculation challenge/))
      assert.match(start.reason,tr(/sacrificio de dama/,/queen sacrifice/))
      const [offer,accept]=game.history({verbose:true})
      assert.equal(offer.piece,'q')
      assert.equal(accept.to,offer.to)
      assert.equal(accept.captured,'q')
      assert.equal(game.isCheckmate(),true)
    }
  }
  assert.equal(recommend('unknown',course),null)
  assert.equal(recommend(null,course),null)
  assert.equal(recommend('regular',[]),null)
})

test('First move uses the starting position, keyboard arrows and an independent reset',t=>{
  const ui=demo(t,0)
  const game=new Chess()
  ui.matches(game)
  assert.match(ui.square('e2').className,/played/)
  assert.match(ui.square('e4').className,/dest/)
  assert.equal(ui.square('e2').tabIndex,0)
  ui.click('e4')
  ui.matches(game)
  ui.click('e2',0)
  assert.equal(document.activeElement,ui.square('e2'))
  assert.match(ui.square('e2').className,/chosen/)
  for(const sq of ['e3','e4']) {
    document.activeElement.onkeydown({key:'ArrowUp',preventDefault(){},stopPropagation(){}})
    assert.equal(document.activeElement,ui.square(sq))
    assert.equal(ui.board.children.filter(c=>c.tabIndex===0).length,1)
  }
  ui.click('e4',0)
  game.move('e4')
  ui.matches(game)
  assert.match(ui.text(),/e3.*e4/)
  assert.equal(document.activeElement,ui.button)
  ui.button.onclick()
  ui.matches(new Chess())
  ui.button.onclick()
  ui.matches(game)
  ui.cleanup()
  assert.equal(ui.root.children.length,0)
})

test('Opening shows a legal reply to 1.e4 and describes squares actually controlled by these pawns',t=>{
  const ui=demo(t,3)
  const game=new Chess()
  game.move('e4')
  ui.matches(game)
  assert.equal(ui.board.role,'img')
  assert.ok(ui.board.children.every(c=>c.disabled))
  assert.ok(game.attackers('d5','w').includes('e4'))
  ui.button.onclick()
  game.move('e5')
  assert.ok(game.attackers('d4','b').includes('e5'))
  ui.matches(game)
  assert.match(ui.text(),/e4.*d5.*e5.*d4/)
  ui.button.onclick()
  game.undo()
  ui.matches(game)
})

function verifyExplanation(move,after,text) {
  assert.doesNotMatch(text,/mejor|única|best|only|clavada|clava |\bpin(?:s|ned)?\b/i)
  if(move.san==='g6') {
    assert.deepEqual(after.get('g6'),{type:'p',color:'b'})
    assert.deepEqual(after.get('h5'),{type:'q',color:'w'})
    assert.ok(after.attackers('h5','b').includes('g6'))
    assert.deepEqual(after.attackers('f7','w'),['c4'])
    assert.ok(!after.moves({verbose:true}).some(r=>r.lan==='h5f7'))
    assert.match(text,tr(/g6 cierra la diagonal hacia f7 y ataca a la dama blanca/,
      /g6 blocks the diagonal to f7 and attacks the white queen/))
    return
  }
  const check=new Chess(move.after)
  assert.equal(check.move('Qxf7+').san,'Qxf7+')
  if(move.san==='Qg5'||move.san==='Qh4') {
    // Taking the queen and forcing checkmate are alternatives, not one line.
    const capture=after.move('Qx'+move.to)
    assert.equal(capture.captured,'q')
    assert.ok(!after.moves({verbose:true}).some(r=>r.to===move.to))
    assert.deepEqual(check.moves(),['Kd8'])
    check.move('Kd8')
    assert.equal(check.move('Qxf8#').san,'Qxf8#')
    assert.equal(check.isCheckmate(),true)
    assert.match(text,tr(/evita el mate en una.*mate en dos/,/stops mate in one.*mate in two/))
    assert.ok(text.includes(tr('4.Dxf7+ Rd8 5.Dxf8#','4.Qxf7+ Kd8 5.Qxf8#')))
    assert.ok(text.includes(tr('o ganar tu dama con 4.','or win your queen with 4.')+sanEs(capture.san)))
  } else if(move.san==='Ke7') {
    assert.deepEqual(new Chess(move.before).getCastlingRights('b'),{k:true,q:true})
    assert.deepEqual(after.getCastlingRights('b'),{k:false,q:false})
    assert.deepEqual(check.moves(),['Kd6'])
    assert.match(text,tr(/Re7 pierdes el derecho a enrocar.*Dxf7\+ Rd6.*rey.*centro/,
      /Ke7 gives up castling rights.*Qxf7\+ Kd6.*king.*centre/))
  } else if(move.san==='d5') {
    assert.deepEqual(after.attackers('f7','w'),['h5'])
    assert.deepEqual(check.moves(),['Kxf7'])
    assert.equal(after.move('Bxd5').captured,'p')
    assert.deepEqual(after.attackers('f7','w').sort(),['d5','h5'])
    assert.match(text,tr(/diagonal del alfil.*Dxf7\+ Rxf7.*En vez del jaque, Axd5.*f7 con dos piezas/,
      /bishop’s diagonal.*Qxf7\+ Kxf7.*Bxd5 instead.*f7 with two pieces/))
  } else {
    assert.ok(after.attackers('f7','b').includes(move.to))
    const recapture=check.moves({verbose:true}).find(r=>r.from===move.to&&r.to==='f7')
    assert.equal(recapture.captured,'q')
    assert.match(text,tr(/refuerza f7/,/adds a defender to f7/))
    assert.ok(text.includes(sanEs('Qxf7+')+' '+sanEs(recapture.san)))
  }
}

test('Scholar’s mate includes every legal defence, verified against every legal reply',t=>{
  const ui=demo(t,4)
  const game=new Chess()
  for(const san of ['e4','e5','Bc4','Nc6','Qh5']) game.move(san)
  assert.equal(game.fen(),'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3')
  assert.deepEqual(game.attackers('f7','w').sort(),['c4','h5'])
  ui.matches(game)
  assert.equal(ui.board.children[0],ui.square('h1'))
  ui.click('f7')
  assert.match(ui.text(),tr(/no puede moverse/,/cannot move/))
  ui.click('g7')
  ui.click('g4')
  assert.match(ui.text(),tr(/no es legal/,/illegal/))
  ui.matches(game)
  ui.button.onclick()
  assert.match(ui.text(),/h5.*f7/)
  const legal=game.moves({verbose:true})
  const accepted=[]
  assert.equal(legal.length,28)
  for(const move of legal) {
    ui.click(move.from)
    assert.match(ui.square(move.to).className,/dest/)
    ui.click(move.to)
    const after=new Chess(move.after)
    const replies=after.moves({verbose:true})
    const mates=replies.filter(r=>new Chess(r.after).isCheckmate())
    assert.ok(ui.text().includes(sanEs(move.san)),move.san)
    if(mates.length) {
      ui.matches(game)
      assert.ok(mates.some(m=>ui.text().includes(sanEs(m.san))))
      assert.equal(ui.board.role,'group')
    } else {
      accepted.push(move.san)
      ui.matches(after)
      assert.equal(ui.board.role,'img')
      verifyExplanation(move,after,ui.text())
      ui.button.onclick()
      ui.matches(game)
    }
  }
  assert.deepEqual(accepted.sort(),['Qe7','Qf6','Qg5','Qh4','Ke7','Nh6','d5','g6'].sort())
})

test('A later page gets a fresh board and is not removed by stale cleanup',t=>{
  const ui=demo(t,4)
  ui.click('g8')
  ui.click('f6')
  assert.match(ui.text(),tr(/Cf6.*Dxf7#/,/Nf6.*Qxf7#/))
  mountDemo(ui.root,0)
  ui.cleanup()
  assert.ok(ui.root.children[0].children[1].children[0].textContent.includes('e2'))
  mountDemo(ui.root,2)
  assert.equal(ui.root.children.length,0)
})
