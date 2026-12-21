import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {boardView,key,standard} from '../dist/game.js'
import {animationFrames} from '../dist/visuals.js'
import {tr} from '../dist/language.js'
import {roomGame,updateRoomGame,resignationResult} from '../dist/room-game.js'

function line(san) {
  const b=new Chess()
  return san.trim().split(/\s+/).map(s=>b.move(s).lan)
}
const cycle=line('Nf3 Nf6 Ng1 Ng8')
const repeat=n=>Array(n).fill(cycle).flat()
const promotion=line('a4 h5 a5 h4 a6 h3 axb7 hxg2')
const invite=(overrides={})=>({code:'ABC346',state:'active',revision:2,color:'w',
  moves:[],result:'*',reason:null,updatedAt:123456,...overrides})

function checkPgn(game) {
  const pgn=game.b.pgn()
  assert.ok(pgn.includes('[Result "'+game.result+'"]'))
  assert.ok(pgn.endsWith(game.result))
  assert.doesNotMatch(pgn,/Stockfish|ABC346|private-token|private-name/)
  const parsed=new Chess()
  parsed.loadPgn(pgn,{strict:true})
  assert.equal(parsed.fen(),game.b.fen())
  assert.deepEqual(parsed.history({verbose:true}).map(m=>m.lan),game.moves)
}

test('Both players see the same game and PGN, with local turn, colour and check',()=>{
  const moves=Object.freeze(line('e4 d5 Bb5+'))
  const white=roomGame({color:'w',moves}),black=roomGame({color:'b',moves})
  assert.equal(white.flipped,false)
  assert.equal(black.flipped,true)
  assert.equal(white.status,tr('Jaque. Turno de tu rival','Check. Opponent to move'))
  assert.equal(black.status,tr('Jaque. Tu turno','Check. Your turn'))
  assert.equal(boardView(black,false).check,'e8')
  assert.equal(white.frames.at(-1).es,tr('Ab5+','Bb5+'))
  assert.equal(white.frames.at(-1).san,'Bb5+')
  assert.equal(white.result,'*')
  assert.equal(white.reason,null)
  assert.ok(!white.over && !white.claimable)
  assert.equal(white.keys.length,moves.length+1)
  assert.deepEqual(white.keys,white.frames.map(f=>key(new Chess(f.fen))))
  assert.equal(white.b.pgn(),black.b.pgn())
  assert.notEqual(white.moves,moves)
  checkPgn(white)
})

test('En passant, castling and every promotion preserve frames and standard PGN',()=>{
  const ep=roomGame({color:'b',moves:line('e4 a6 e5 d5 exd6')})
  assert.equal(ep.b.get('d5'),undefined)
  assert.equal(ep.b.get('d6').color,'w')
  assert.equal(ep.frames.at(-1).captured,'p')
  checkPgn(ep)
  const castle=roomGame({color:'w',moves:line('e4 e5 Nf3 Nc6 Bc4 Nf6 O-O Be7')})
  assert.equal(castle.b.get('g1').type,'k')
  assert.equal(castle.b.get('f1').type,'r')
  assert.equal(castle.frames[7].san,'O-O')
  checkPgn(castle)
  for(const [suffix,es] of [['q','D'],['r','T'],['b','A'],['n','C']]) {
    const game=roomGame({color:'w',moves:[...promotion,'b7a8'+suffix,'g2h1q']})
    assert.equal(game.b.get('a8').type,suffix)
    assert.equal(game.b.get('h1').type,'q')
    assert.equal(game.frames.at(-2).es,'bxa8='+tr(es,suffix.toUpperCase()))
    assert.equal(game.frames.at(-1).es,tr('gxh1=D','gxh1=Q'))
    checkPgn(game)
  }
  assert.throws(()=>roomGame({color:'w',moves:[...promotion,'b7a8']}))
})

test('The server infers mate for either colour, rejects a conflicting result and forbids play past the end',()=>{
  for(const [san,result] of [
    ['e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#','1-0'],
    ['f3 e5 g4 Qh4#','0-1']
  ]) {
    const moves=line(san)
    for(const color of ['w','b']) {
      const match=roomGame({color,moves})
      assert.ok(match.over && !match.claimable)
      assert.equal(match.reason,'checkmate')
      assert.equal(match.result,result)
      assert.match(match.status,tr(/Jaque mate/,/Checkmate/))
      assert.ok(match.frames.at(-1).es.endsWith('#'))
      checkPgn(match)
      const final=roomGame({color,moves,result,reason:'checkmate'})
      assert.equal(final.status,match.status)
      for(const reason of ['resign','claim','stalemate']) {
        assert.throws(()=>roomGame({color,moves,result,reason}))
      }
      assert.throws(()=>roomGame({color,moves,result:'1/2-1/2'}))
      assert.throws(()=>roomGame({color,moves:[...moves,'e1e2']}))
    }
  }
})

test('Stalemate and insufficient material are automatic, including when legal moves remain',()=>{
  const stale=line('e3 a5 Qh5 Ra6 Qxa5 h5 Qxc7 Rah6 h4 f6 Qxd7+ Kf7 Qxb7 Qd3 Qxb8 Qh7 Qxc8 Kg6 Qe6')
  const kings=line(`b4 h6 f3 Nf6 b5 Ng4 fxg4 g6 c4 c6 bxc6 Nxc6 g3 a6 Nf3 e5 Nxe5 Nxe5
    d4 Nxg4 Bxh6 Nxh6 Nc3 d5 Nxd5 Qxd5 cxd5 Rh7 Rb1 f6 Rxb7 Rxb7 g4 Nxg4
    Qb1 Nxh2 Qxg6+ Kd7 Rxh2 Bb4+ Kd1 Bd2 Kxd2 Rab8 Qxf6 Rc7 Qxa6 Bxa6 Rh4
    Bxe2 Bxe2 Rb3 axb3 Ra7 Rh5 Rb7 Bf1 Rxb3 d6 Kxd6 Kc2 Ke7 Kxb3 Kd6 Rd5+ Kxd5 Kb2 Kxd4`)
  for(const [moves,reason] of [[stale,'stalemate'],[kings,'insufficientMaterial']]) {
    const game=roomGame({color:'w',moves})
    assert.equal(game.reason,reason)
    assert.ok(game.over && !game.claimable)
    assert.equal(game.result,'1/2-1/2')
    checkPgn(game)
    if(reason==='insufficientMaterial') {
      const next=game.b.moves({verbose:true})[0]
      assert.throws(()=>roomGame({color:'b',moves:[...moves,next.lan]}))
    }
  }
})

test('Only the current player can request a draw, both players can replay it and fivefold is automatic',()=>{
  const white=repeat(2)
  const black=white.concat(cycle[0])
  for(const [moves,turn] of [[white,'w'],[black,'b']]) {
    for(const color of ['w','b']) {
      const game=roomGame({color,moves})
      assert.equal(game.claimable,color===turn)
      assert.ok(!game.over)
      const draw=roomGame({color,moves,reason:'claim'})
      assert.equal(draw.result,'1/2-1/2')
      assert.equal(draw.reason,'claim')
      assert.ok(draw.claimed && draw.over && !draw.claimable)
      assert.match(draw.status,tr(/triple repetición/,/threefold repetition/))
      checkPgn(draw)
    }
  }
  assert.throws(()=>roomGame({color:'w',moves:cycle,reason:'claim'}))
  assert.throws(()=>roomGame({color:'w',moves:white,reason:'claim',result:'0-1'}))
  const automatic=roomGame({color:'w',moves:repeat(4)})
  assert.equal(automatic.reason,'fivefold')
  assert.ok(automatic.over && !automatic.claimable)
  assert.equal(automatic.result,'1/2-1/2')
  assert.throws(()=>roomGame({color:'w',moves:[...repeat(4),cycle[0]]}))
  assert.throws(()=>roomGame({color:'w',moves:repeat(4),reason:'claim'}))
})

test('A repeated piece layout with different castling or en passant rights is a different position',()=>{
  for(const [opening,loop] of [['h4 h5','Rh3 Rh6 Rh1 Rh8'],['e4 a6 e5 d5','Nf3 Nf6 Ng1 Ng8']]) {
    const colour={color:'w'}
    const twice=line([opening,loop,loop].join(' '))
    const game=roomGame({...colour,moves:twice})
    const initial=game.keys.at(-9)
    assert.equal(initial.split(' ')[0],game.keys.at(-1).split(' ')[0])
    assert.notEqual(initial,game.keys.at(-1))
    assert.ok(!game.claimable)
    assert.throws(()=>roomGame({...colour,moves:twice,reason:'claim'}))
    assert.ok(roomGame({...colour,moves:line([opening,loop,loop,loop].join(' '))}).claimable)
  }
})

test('An opponent receives a valid claim as a finished game without an extra move',()=>{
  const moves=repeat(2)
  const data=invite({moves,color:'b',revision:10})
  const before=updateRoomGame(null,data)
  assert.ok(!before.over && !before.claimable)
  const final=updateRoomGame(before,{...data,revision:11,state:'finished',reason:'claim',result:'1/2-1/2'})
  assert.ok(final.over && final.claimed)
  assert.equal(final.positionId,before.positionId)
  assert.equal(final.frames.length,before.frames.length)
  checkPgn(final)
})

test('A 50-move claim is optional, a 75-move draw is automatic',()=>{
  const b=new Chess()
  const seen=new Set([key(b)])
  const moves=[]
  // Reach both thresholds from the standard setup without any repeated positions.
  while(moves.length<150) {
    const m=b.moves({verbose:true}).find(m=>m.piece==='n' && !m.captured && !m.san.endsWith('+') &&
      !seen.has(m.after.split(' ').slice(0,4).join(' ')))
    moves.push(b.move(m).lan)
    seen.add(key(b))
  }
  assert.equal(seen.size,151)
  const position=(n,reason=null)=>roomGame({moves:moves.slice(0,n),color:n%2?'b':'w',reason})
  assert.equal(position(99).claimable,false)
  assert.throws(()=>position(99,'claim'))
  assert.equal(position(100).claimable,true)
  assert.equal(position(100,'claim').result,'1/2-1/2')
  assert.match(position(101,'claim').status,tr(/50 jugadas/,/50-move/))
  assert.equal(position(149).over,false)
  assert.equal(position(150).reason,'seventyFiveMoves')
  assert.throws(()=>position(150,'claim'))
})

test('Check mating material on resignation without treating every minor piece alike',()=>{
  const result=rank=>resignationResult(new Chess('7k/8/8/8/8/8/'+rank+'/K7 w - - 0 1'),'w')
  assert.equal(result('3Q1n2'),'1/2-1/2')
  assert.equal(result('3P1n2'),'0-1')
  assert.equal(result('3R1b2'),'1/2-1/2')
  assert.equal(result('3N1b2'),'0-1')
  assert.equal(result('3R1r2'),'0-1')
})

test('New PGNs carry the creation date and termination but never the code, an alias or the player credential',()=>{
  const createdAt=Date.UTC(2026,1,7,23,59)
  const room=invite({moves:line('f3 e5 g4 Qh4#'),state:'finished',result:'0-1',reason:'checkmate',
    createdAt,updatedAt:createdAt+120000,alias:'private-name',player:'private-token'})
  const game=updateRoomGame(null,room)
  assert.equal(game.room.createdAt,createdAt)
  assert.match(game.b.pgn(),/\[Date "2026\.02\.07"\]/)
  assert.match(game.b.pgn(),/\[Termination "normal"\]/)
  assert.match(game.b.pgn(),/\[EndReason "checkmate"\]/)
  checkPgn(game)
  const old=updateRoomGame(null,{...room,createdAt:undefined})
  assert.doesNotMatch(old.b.pgn(),/\[Date "[0-9]/)
  assert.throws(()=>updateRoomGame(null,{...room,createdAt:NaN}))
})

test('A resignation result is independent of whose turn it is',()=>{
  for(const color of ['w','b']) for(const result of ['1-0','0-1']) {
    const game=roomGame({moves:['e2e4'],color,result,reason:'resign'})
    assert.equal(game.result,result)
    assert.ok(game.over && !game.claimable)
    assert.match(game.status,result==='1-0'?tr(/Ganan las blancas/,/White wins/):tr(/Ganan las negras/,/Black wins/))
    checkPgn(game)
  }
  for(const result of [undefined,null,'*','1/2-1/2','1']) {
    assert.throws(()=>roomGame({color:'b',reason:'resign',result}))
  }
})

test('Invalid fields, illegal moves, SAN instead of UCI and fabricated outcomes fail closed',()=>{
  for(const bad of [{color:'x'},{moves:'e2e4'},{moves:null},{moves:Array(20_001)},
    {moves:['e2e5']},{moves:['e2e4q']},{moves:['e4']},{moves:[null]},{moves:['e2e4','d2d4']},
    {reason:'checkmate'},{reason:'timeout'},{result:'1-0'},{result:null}]) {
    assert.throws(()=>roomGame({color:'w',moves:[],...bad}))
  }
})

test('Polling preserves the board and orientation, history advances animate and stale updates cannot rewind',()=>{
  const waiting=updateRoomGame(null,invite({revision:1,state:'waiting'}))
  assert.equal(waiting.b.fen(),standard)
  assert.match(waiting.status,tr(/Esperando/,/Waiting/))
  const active=updateRoomGame(waiting,invite({token:'private-token',name:'private-name'}))
  assert.equal(active.positionId,waiting.positionId)
  assert.ok(!('token' in active.room) && !('name' in active.room))
  assert.equal(active.status,tr('Tu turno','Your turn'))
  active.flipped=true
  active.selected='e2'
  assert.equal(updateRoomGame(active,invite()),active)
  const polled=updateRoomGame(active,invite({updatedAt:123457}))
  assert.equal(polled.selected,'e2')
  assert.equal(polled.b,active.b)
  const incoming=invite({moves:['e2e4','c7c5'],revision:4})
  const next=updateRoomGame(polled,incoming)
  assert.equal(next.positionId,active.positionId)
  assert.equal(next.flipped,true)
  assert.equal(next.selected,null)
  assert.equal(animationCount(active,next),2)
  assert.deepEqual(next.last,['c7','c5'])
  assert.deepEqual(active.moves,[])
  assert.equal(updateRoomGame(next,invite()),next)
  incoming.moves[0]='d2d4'
  assert.equal(next.moves[0],'e2e4')
  assert.equal(next.room.moves[0],'e2e4')
  assert.throws(()=>updateRoomGame(next,{...incoming,revision:5}))
  const changed=updateRoomGame(next,invite({code:'NEW678'}))
  assert.notEqual(changed.positionId,next.positionId)
  assert.equal(changed.flipped,false)
  checkPgn(next)
})

function animationCount(before,after) {
  return animationFrames(boardView(before,true),boardView(after,false)).length
}

test('A pending promotion stays on polls and clears on a move or resignation without changing the prior snapshot',()=>{
  const prior=updateRoomGame(null,invite({moves:promotion,revision:12}))
  prior.selected='b7'
  prior.promotion='b7a8'
  const same=updateRoomGame(prior,invite({moves:promotion.slice(),revision:12}))
  assert.equal(same.promotion,'b7a8')
  const played=updateRoomGame(prior,invite({revision:13,moves:[...promotion,'b7a8n']}))
  assert.equal(animationCount(prior,played),1)
  const resigned=updateRoomGame(prior,invite({revision:13,moves:promotion,state:'finished',reason:'resign',result:'1-0'}))
  for(const game of [played,resigned]) {
    assert.equal(game.promotion,null)
    assert.equal(game.selected,null)
    assert.equal(game.positionId,prior.positionId)
  }
  assert.equal(prior.promotion,'b7a8')
  assert.equal(prior.b.get('b7').type,'p')
  assert.equal(prior.result,'*')
  assert.equal(resigned.over,true)
  checkPgn(resigned)
})

test('Room lifecycle cannot override the chess result or resurrect a finished invitation',()=>{
  const waiting=updateRoomGame(null,invite({state:'waiting',revision:0}))
  const cancelled=updateRoomGame(waiting,invite({state:'cancelled',revision:1}))
  assert.ok(cancelled.over)
  assert.throws(()=>updateRoomGame(cancelled,invite()))
  const moves=line('f3 e5 g4 Qh4#')
  const final=invite({moves,state:'finished',result:'0-1',reason:'checkmate'})
  assert.equal(updateRoomGame(null,final).over,true)
  assert.throws(()=>updateRoomGame(null,invite({moves})))
  assert.throws(()=>updateRoomGame(null,invite({state:'waiting',moves:['e2e4']})))
  assert.throws(()=>updateRoomGame(null,invite({state:'finished'})))
  assert.throws(()=>updateRoomGame(null,{...final,result:'1-0'}))
  assert.throws(()=>updateRoomGame(null,{...final,revision:1.5}))
})

test('Offer revisions preserve selection and history, but invalid or repeated offers cannot rewrite a snapshot',()=>{
  const base=invite({moves:line('e4 e5'),revision:4})
  const board=updateRoomGame(null,base)
  board.selected='g1'
  const offered=updateRoomGame(board,{...base,revision:5,offer:'b'})
  assert.equal(offered.room.offer,'b')
  assert.equal(offered.b,board.b)
  assert.equal(offered.selected,'g1')
  const declined=updateRoomGame(offered,{...base,revision:6,offerDeclined:true})
  assert.equal(declined.room.offerDeclined,true)
  assert.ok(!declined.room.offer)
  assert.equal(declined.b,board.b)
  assert.throws(()=>updateRoomGame(declined,{...base,revision:6,offer:'b'}))
  for(const bad of [{offer:'w'},{offer:'z'},{offer:'b',offerDeclined:true},{moves:[],offerDeclined:true},
    {state:'finished',offer:'b',reason:'inactive'}]) {
    assert.throws(()=>updateRoomGame(null,{...base,...bad}))
  }
})

test('Accepted draws and inactivity have distinct results, localized status and round-trippable PGNs',()=>{
  const moves=line('e4 e5 Nf3 Nc6')
  for(const color of ['w','b']) for(const reason of ['inactive','agreement']) {
    const archived=reason==='inactive'
    const result=archived?'*':'1/2-1/2'
    const before=updateRoomGame(null,invite({moves,color,revision:6}))
    const final=invite({moves,color,state:'finished',reason,result,revision:7})
    const after=updateRoomGame(before,final)
    assert.ok(after.over && !after.claimable)
    assert.equal(after.status,archived
      ?tr('Partida archivada por inactividad, sin resultado.','Game archived due to inactivity, with no result.')
      :tr('Tablas por acuerdo.','Draw by agreement.'))
    assert.equal(after.result,result)
    assert.equal(after.b.getHeaders().Termination,archived?'unterminated':'normal')
    assert.equal(after.b.getHeaders().EndReason,reason)
    assert.equal(before.b.getHeaders().Result,'*')
    assert.equal(before.b.getHeaders().EndReason,undefined)
    checkPgn(after)
    assert.throws(()=>updateRoomGame(null,{...final,result:'1-0'}))
    assert.throws(()=>updateRoomGame(null,{...final,result:archived?'1/2-1/2':'*'}))
    assert.throws(()=>updateRoomGame(null,{...final,moves:line('f3 e5 g4 Qh4#')}))
  }
  assert.throws(()=>roomGame({moves:['e2e4'],color:'w',reason:'agreement',result:'1/2-1/2'}))
})

test('Incremental client snapshots match full replay for castling, en passant, promotion and repeated positions',()=>{
  const samples=[
    line('e4 e5 Nf3 Nc6 Bc4 Nf6 O-O Be7'),
    line('e4 a6 e5 d5 exd6'),
    [...promotion,'b7a8n','g2h1q'],
    repeat(4),
    line('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#')
  ]
  for(const moves of samples) {
    let board=updateRoomGame(null,invite())
    for(let i=1;i<=moves.length;i++) {
      const prefix=moves.slice(0,i)
      const reference=roomGame({moves:prefix,color:'w'})
      const input=invite({moves:prefix,revision:2+i,state:reference.over?'finished':'active',
        reason:reference.reason,result:reference.result})
      const prior=board.b.pgn()
      const next=updateRoomGame(board,input)
      assert.equal(board.b.pgn(),prior)
      assert.equal(next.b.pgn(),reference.b.pgn())
      assert.equal(next.b.fen(),reference.b.fen())
      assert.equal(next.b.isThreefoldRepetition(),reference.b.isThreefoldRepetition())
      assert.deepEqual(next.b.history(),reference.b.history())
      for(const field of ['last','frames','keys','moves','result','reason','claimable','status'])
        assert.deepEqual(next[field],reference[field])
      board=next
    }
  }
})

test('A 100-ply client update plays only the delta and falls back safely without a compatible clone',t=>{
  const b=new Chess(),seen=new Set([key(b)]),moves=[]
  while(moves.length<101) {
    const m=b.moves({verbose:true}).find(m=>m.piece==='n' && !m.captured && !m.san.endsWith('+') &&
      !seen.has(m.after.split(' ').slice(0,4).join(' ')))
    moves.push(b.move(m).lan)
    seen.add(key(b))
  }
  const base=updateRoomGame(null,invite({revision:102,moves:moves.slice(0,100)}))
  const incoming=invite({revision:103,moves})
  const original=Chess.prototype.move
  let calls=0
  const spy=t.mock.method(Chess.prototype,'move',function(...args){
    calls++
    return original.apply(this,args)
  })
  const incremental=updateRoomGame(base,incoming)
  assert.equal(calls,1)
  spy.mock.restore()
  const benchmark=previous=>{
    const values=[]
    for(let i=0;i<7;i++) {
      const start=performance.now()
      const next=updateRoomGame(previous,incoming)
      values.push(performance.now()-start)
      assert.equal(next.b.pgn(),incremental.b.pgn())
    }
    return values.sort((a,b)=>a-b)[3].toFixed(2)
  }
  t.diagnostic('Median ms at ply 101, incremental / full replay: '+benchmark(base)+' / '+benchmark(null))
  base.keys.fill(key(b))
  const verified=updateRoomGame(base,incoming)
  assert.deepEqual(verified.keys,incremental.keys)
  assert.equal(verified.claimable,incremental.claimable)
  t.mock.method(globalThis,'structuredClone',()=>{throw Error('unavailable')})
  const fallback=updateRoomGame(base,incoming)
  assert.equal(fallback.b.pgn(),incremental.b.pgn())
  assert.deepEqual(fallback.keys,incremental.keys)
})
