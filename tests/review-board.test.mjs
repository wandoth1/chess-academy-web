import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {standard,key} from '../dist/game.js'
import {createReviewBoard,sameFrame,validateFrame} from '../dist/review-board.js'

function moves(san) {
  const b=new Chess()
  return san.split(' ').map(m=>b.move(m).lan)
}
const pastor=moves('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#')
const cycle=moves('Nf3 Nf6 Ng1 Ng8')
const repeat=n=>Array(n).fill(cycle).flat()
const final=(overrides={})=>({state:'finished',code:'ABC346',color:'w',revision:14,moves:pastor.slice(),
  result:'1-0',reason:'checkmate',createdAt:100,updatedAt:250,...overrides})
const quit=(moves,overrides={})=>final({moves,reason:'resign',...overrides})
const frame=(ply,line=[],arrows=[],marks=[])=>({ply,line,arrows,marks})

function storage(t,initial) {
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const store=new Map([['academy-profile','profile remains untouched']])
  let reads=0,writes=0
  const mock={
    getItem(k){reads++;return store.get(k)??initial??null},
    setItem(k,v){writes++;store.set(k,v)}
  }
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:mock})
  t.after(()=>{
    if(prior) Object.defineProperty(globalThis,'localStorage',prior)
    else delete globalThis.localStorage
  })
  return {store,mock,activity:()=>[reads,writes]}
}

test('Review requires a finished game with matching legal history, reason and outcome',t=>{
  const {activity}=storage(t)
  for(const changes of [
    {state:'active',reason:null,result:'*',moves:[]},{state:'cancelled',reason:null,result:'*',moves:[]},
    {state:'waiting',reason:null,result:'*',moves:[]},{result:'0-1'},{reason:'resign'},{color:'x'},
    {moves:pastor.concat('e8f7')},{moves:['e2e5']},{moves:pastor.slice(0,-1)},
    {reason:'claim',result:'1/2-1/2',moves:cycle}
  ]) assert.throws(()=>createReviewBoard(final(changes)))
  const room=Object.freeze(final({moves:Object.freeze(pastor.slice()),token:'secret',fen:standard,keys:['bad']}))
  const board=createReviewBoard(room)
  assert.equal(board.game.result,'1-0')
  assert.equal(board.game.room.token,undefined)
  const pgn=board.game.b.pgn()
  const p=board.position()
  assert.equal(p.terminal,'checkmate')
  assert.deepEqual(p.legal,[])
  assert.deepEqual(p.original,['e4','e5','Bc4','Nc6','Qh5','Nf6','Qxf7#'])
  assert.deepEqual(p.last,['h5','f7'])
  assert.equal(p.check,true)
  assert.equal(p.turn,'b')
  assert.deepEqual(board.snapshot(),frame(7))
  assert.throws(()=>board.change('move','e8f7'))
  for(let ply=0;ply<=pastor.length;ply++) {
    board.change('jump',ply)
    const b=new Chess()
    for(const san of p.original.slice(0,ply)) b.move(san)
    const view=board.position()
    assert.equal(view.fen,b.fen())
    assert.deepEqual(view.history,b.history())
    assert.deepEqual(view.historyKeys,board.game.keys.slice(0,ply+1))
    assert.equal(view.terminal,ply===pastor.length?'checkmate':null)
    assert.ok(!JSON.stringify(view).match(/ABC346|secret|token|createdAt|revision/))
  }
  assert.equal(board.game.b.pgn(),pgn)
  assert.deepEqual(activity(),[0,0])
})

test('Transport accepts only plain bounded UCI data and returns independent copies',()=>{
  const valid=frame(5,['g7g6'],['h5','d1'].map(from=>from+'f7'),['e4','f7'])
  const copy=validateFrame(valid,7)
  assert.deepEqual(copy,valid)
  copy.line.length=copy.arrows.length=copy.marks.length=0
  assert.deepEqual(validateFrame(valid,7),valid)
  const props=Object.defineProperty(frame(0),'comment',{value:'secret'})
  const viaGetter=Object.defineProperty(frame(0),'line',{enumerable:true,get(){assert.fail('never run getters')}})
  const hidden=frame(0,Object.assign([],{extra:42}))
  const forged=Object.assign(Object.create({hidden:'x'}),frame(0))
  const bad=[null,undefined,{},[],props,viaGetter,hidden,forged,{...valid,[Symbol('x')]:1},
    {...valid,text:'oops'}, {...valid,fen:standard}, {...valid,room:'extra'}, {ply:0,line:[],marks:[]},
    frame(-1),frame(1.1),frame('2'),frame(Infinity),frame(8),frame(1,Array(1)),
    frame(0,Array(25).fill('e2e4')),frame(1,'e2e4'),frame(2,['a1a1']),frame(0,['e2e4Q']),
    frame(0,['a7a8k']),frame(0,['e4']),frame(0,[42]),frame(0,['e2e4\n']),
    frame(0,[],['h8h8']),frame(0,[],['a1b2q']),frame(0,[],['a1b2','a1b2']),
    frame(0,[],[],['a1','a1']),frame(0,[],[],['e9']),frame(0,[],[],['a1 secret']),
    frame(0,[],[],['a1','b1','c1','d1','e1','f1','g1','h1','a2'])]
  for(const input of bad) assert.throws(()=>validateFrame(input,7))
  for(const limit of [-1,0.5,'7',NaN,Infinity,20_001]) assert.throws(()=>validateFrame(valid,limit))
  const illegal=frame(0,['e2e5'])
  assert.deepEqual(validateFrame(illegal,7),illegal)
  assert.throws(()=>createReviewBoard(final()).apply(illegal))
})

test('Branch, annotate, undo and reset leave the original moves and draw history alone',()=>{
  const board=createReviewBoard(final({color:'b'}))
  board.change('jump',5)
  board.change('move','g7g6')
  const p=board.position()
  assert.equal(p.turn,'w')
  assert.deepEqual(p.variation,['g6'])
  assert.deepEqual(p.history,['e4','e5','Bc4','Nc6','Qh5','g6'])
  assert.notEqual(p.fen,board.game.frames[6].fen)
  assert.deepEqual(p.last,['g7','g6'])
  assert.equal(p.historyKeys.at(-1),key(new Chess(p.fen)))
  for(const key of ['line','last','historyKeys','history','legal','original','variation']) p[key].length=0
  assert.deepEqual(board.position().variation,['g6'])
  board.change('arrow','g6h5')
  board.change('mark','h5')
  const current=board.snapshot()
  for(const input of [frame(8),frame(5,['g7g6','h5f7','e8f7']),frame(0,['e2e4','e7e5','a1a8']),
    frame(5,['g7g6'],['h5f7'],['i8']),frame(7,['e8f7'])]) {
    assert.throws(()=>board.apply(input))
    assert.deepEqual(board.snapshot(),current)
  }
  assert.throws(()=>board.change('jump','5'))
  assert.throws(()=>board.change('move','g6g5'))
  assert.throws(()=>board.change('resign'))
  assert.deepEqual(board.snapshot(),current)
  board.change('move','h5f3')
  assert.deepEqual(board.snapshot(),frame(5,['g7g6','h5f3']))
  assert.deepEqual(board.change('undo'),current)
  assert.deepEqual(board.change('reset'),frame(5))
  assert.deepEqual(board.change('undo'),frame(5))
  board.apply(current)
  current.line[0]='g8f6'
  assert.deepEqual(board.change('clear'),frame(5,['g7g6']))
  assert.deepEqual(board.game.moves,pastor)
  assert.equal(board.game.b.isCheckmate(),true)
})

test('A variation preserves en passant, both castling rights and four explicit promotions',()=>{
  const board=createReviewBoard(quit(moves('e4 a6 e5 d5')))
  assert.ok(board.position().legal.includes('e5d6'))
  board.change('move','e5d6')
  assert.equal(new Chess(board.position().fen).get('d5'),undefined)
  assert.deepEqual(board.position().variation,['exd6'])
  board.apply(frame(0,moves('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O')))
  assert.equal(board.position().variation.at(-1),'O-O')
  assert.equal(new Chess(board.position().fen).get('f8').type,'r')
  const promote=createReviewBoard(quit(moves('a4 h5 a5 h4 a6 h3 axb7 hxg2')))
  assert.throws(()=>promote.change('move','b7a8'))
  for(const piece of ['q','r','b','n']) {
    promote.apply(frame(8,['b7a8'+piece,'g2h1'+piece]))
    const b=new Chess(promote.position().fen)
    assert.equal(b.get('a8').type,piece)
    assert.equal(b.get('h1').type,piece)
    assert.ok(promote.position().variation.every(s=>s.includes('='+piece.toUpperCase())))
  }
})

test('The 24-ply line limit is not a draw. A draw claim is optional and fivefold repetition is automatic',()=>{
  const board=createReviewBoard(final())
  const long=moves('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7 Nbd2 Bb7 Bc2 Re8')
  board.apply(frame(0,long))
  assert.deepEqual(board.position().legal,[])
  assert.equal(board.position().terminal,null)
  assert.throws(()=>board.change('move','a2a3'))
  assert.equal(board.change('undo').line.length,23)
  assert.ok(board.position().legal.includes('f8e8'))
  const draw=createReviewBoard(final({moves:repeat(4),reason:'fivefold',result:'1/2-1/2'}))
  assert.equal(draw.position().terminal,'fivefold')
  draw.change('jump',8)
  assert.equal(draw.position().terminal,null)
  draw.apply(frame(8,repeat(2)))
  assert.equal(draw.position().terminal,'fivefold')
  assert.deepEqual(draw.position().legal,[])
  assert.throws(()=>draw.change('move','a2a3'))
  draw.change('undo')
  assert.equal(draw.position().terminal,null)
  draw.change('move','e7e6')
  assert.equal(draw.position().terminal,null)
  for(const [reason,result] of [['claim','1/2-1/2'],['agreement','1/2-1/2'],['inactive','*']]) {
    const conventional=createReviewBoard(final({moves:repeat(2),reason,result}))
    conventional.change('move','e2e4')
    assert.equal(conventional.game.result,result)
    assert.equal(conventional.position().terminal,null)
  }
})

test('A favorite stays local to this game and color. Annotation order is immaterial',t=>{
  const {store,mock}=storage(t,'not JSON')
  const white=createReviewBoard(final({secret:'absent'}))
  assert.deepEqual(white.favorites(),[])
  const first=frame(5,['g7g6'],['h5f7','c4f7'],['f7','h5'])
  white.apply(first)
  assert.equal(white.toggleFavorite(),true)
  const again=createReviewBoard(final())
  const saved=again.favorites()
  assert.deepEqual(saved,[first])
  saved[0].marks.length=0
  assert.deepEqual(again.favorites(),[first])
  assert.deepEqual(createReviewBoard(final({color:'b'})).favorites(),[])
  assert.deepEqual(createReviewBoard(final({createdAt:101})).favorites(),[])
  const reversed=frame(5,['g7g6'],first.arrows.slice().reverse(),first.marks.slice().reverse())
  assert.ok(sameFrame(first,reversed))
  again.apply(reversed)
  assert.equal(again.toggleFavorite(),false)
  assert.deepEqual(white.favorites(),[])
  assert.equal(store.get('academy-profile'),'profile remains untouched')
  for(let i=0;i<8;i++) {white.change('jump',i);assert.equal(white.toggleFavorite(),true)}
  white.change('mark','e5')
  assert.throws(()=>white.toggleFavorite())
  assert.equal(white.favorites().length,8)
  assert.doesNotMatch(JSON.stringify([...store]),/secret|absent|Qxf7|h5f7|history|Stockfish/)
  mock.setItem=()=>{throw Error('quota')}
  white.change('clear')
  assert.throws(()=>white.toggleFavorite())
  assert.equal(white.favorites().length,8)
})

test('A branch reaching 75 moves stops without waiting for a claim, even with mobile pieces',()=>{
  const b=new Chess(),seen=new Set([key(b)]),line=[]
  while(line.length<150) {
    const m=b.moves({verbose:true}).find(m=>m.piece==='n' && !m.captured && !m.san.endsWith('+') &&
      !seen.has(m.after.split(' ').slice(0,4).join(' ')))
    assert.ok(m)
    line.push(b.move(m).lan)
    seen.add(key(b))
  }
  const board=createReviewBoard(quit(line.slice(0,-1)))
  assert.equal(board.position().terminal,null)
  board.change('move',line.at(-1))
  assert.equal(board.position().terminal,'seventyFiveMoves')
  assert.deepEqual(board.position().legal,[])
  const extra=b.moves({verbose:true})[0].lan
  assert.throws(()=>board.change('move',extra))
  board.change('undo')
  assert.ok(board.position().legal.includes(line.at(-1)))
})

test('The eighth mark and arrow are allowed and a ninth is rejected without changing the frame',()=>{
  const board=createReviewBoard(final())
  for(const file of 'abcdefgh') {
    board.change('mark',file+'2')
    board.change('arrow',file+'2'+file+'4')
  }
  const full=board.snapshot()
  assert.equal(full.marks.length,8)
  assert.equal(full.arrows.length,8)
  assert.throws(()=>board.change('mark','d4'))
  assert.throws(()=>board.change('arrow','f7f5'))
  assert.deepEqual(board.snapshot(),full)
  assert.equal(board.change('arrow','a2a4').arrows.length,7)
  assert.equal(board.change('mark','b2').marks.length,7)
  assert.deepEqual(board.change('clear'),frame(7))
})

test('Local favorites have a global cap and filter damaged records when reopened',t=>{
  const {store}=storage(t)
  for(let i=0;i<65;i++) createReviewBoard(quit([],{createdAt:i})).toggleFavorite()
  assert.deepEqual(createReviewBoard(quit([],{createdAt:0})).favorites(),[])
  const latest=createReviewBoard(quit([],{createdAt:64}))
  assert.deepEqual(latest.favorites(),[frame(0)])
  const id=[...store.keys()].find(k=>k!=='academy-profile')
  const rows=JSON.parse(store.get(id))
  assert.equal(rows.length,64)
  rows.splice(1,1,{...rows[0],frame:frame(0,['e2e5'])})
  store.set(id,JSON.stringify(rows))
  assert.deepEqual(latest.favorites(),[frame(0)])
})
