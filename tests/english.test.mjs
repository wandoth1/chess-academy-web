import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// Each node:test file has its own global scope. Set the preference before loading the app.
let stored='en'
globalThis.localStorage={getItem:k=>k==='academy-language'?stored:null,setItem:(key,v)=>{stored=v}}
const {language,saveLanguage,themeLabel}=await import('../dist/language.js')
const {sanEs,names,describeLine,createBoard,move,adjudicate}=await import('../dist/game.js')
const {finishReview}=await import('../dist/finish-review.js')
const {academy}=await import('../dist/academy.js')
const {lessons}=await import('../dist/lessons.js')
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))

test('WebMCP and the board agree on mate in two after the final move',()=>{
  const item=puzzles.find(p=>p.id==='igbMD')
  const app=academy({lessons,puzzles:[item],render:()=>{}})
  app.dispatch('mode','puzzles')
  assert.equal(app.bridge.read().goal,'Mate in 2')
  for(const i of [1,3]) {
    app.dispatch('square',item.moves[i].slice(0,2))
    app.dispatch('square',item.moves[i].slice(2,4))
    assert.equal(app.bridge.read().goal,i===1?'Mate in 1':'Mate in 2')
  }
  assert.equal(app.bridge.read().complete,true)
})

test('English switches labels and SAN without changing saved keys, moves or PGN',()=>{
  assert.equal(language,'en')
  assert.equal(saveLanguage('EN?'),false)
  assert.equal(stored,'en')
  assert.equal(saveLanguage('en'),true)
  for(const p of puzzles) assert.notEqual(themeLabel(p.theme),p.theme)
  assert.deepEqual(['Rxg6','c8=Q','Nxe2+'].map(sanEs),['Rxg6','c8=Q','Nxe2+'])
  assert.equal(names.b,'bishop')
  const s=createBoard()
  const e={pv:['b1c3'],score:{type:'cp',value:42}}
  assert.match(describeLine(s.b,e),/suggests Nc3.+White \+0\.42/)
  assert.match(describeLine(s.b,e,{locale:'es'}),/sugiere Cc3.+blancas \+0,42/)
  for(const uci of ['e2e4','e7e5','f1c4','b8c6','d1h5','g8f6','h5f7']) move(s,uci)
  assert.equal(adjudicate(s),'1-0')
  assert.equal(s.status,'Checkmate. White wins.')
  assert.match(s.b.pgn(),/Qxf7#/)
  const report=finishReview({...s,mode:'play',color:'w',fen:s.b.fen(),historyKeys:s.keys})
  assert.match(report.title,/Scholar/)
  assert.match(report.text,/bishop on c4 protects the queen on f7/)
  assert.doesNotMatch(report.text,/blancas|negras|rival|[áéíóúñ]/)
})
test('Coach shows an exact refutation in English and retains the original board',()=>{
  let ui
  const app=academy({lessons,puzzles,render:s=>{ui=s}})
  app.dispatch('lesson',lessons.findIndex(l=>l.id==='defensa-pastor'))
  const fen=ui.fen
  app.dispatch('square','g8')
  app.dispatch('square','f6')
  assert.match(ui.notice.text,/Nf6.*Qxf7#/)
  assert.deepEqual(ui.board.marks,['h5','f7'])
  assert.equal(ui.fen,fen)
})
