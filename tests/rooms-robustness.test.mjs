import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {Chess} from '../dist/vendor/chess.js'
import {updateRoomGame} from '../dist/room-game.js'
import {openRooms,RequestError} from '../server/rooms.mjs'

const fail=(fn,status,message)=>assert.throws(fn,e=>e instanceof RequestError && e.status===status && e.message===message)
const limit=fn=>fail(fn,409,'room_limit')
const corrupt=fn=>fail(fn,500,'corrupt_room')

function setup(t) {
  const root=fileURLToPath(new URL('../outputs/',import.meta.url))
  mkdirSync(root,{recursive:true})
  const directory=mkdtempSync(join(root,'rooms-robustness-'))
  const rooms=openRooms(directory)
  const db=new DatabaseSync(join(directory,'rooms.sqlite'))
  t.after(()=>{
    db.close()
    rooms.close()
    rmSync(directory,{recursive:true,force:true})
  })
  const call=(...args)=>rooms.request(...args)
  const create=(owner='white',color='w')=>call(owner,'create',null,{color})
  const joinSeat=(row,guest='black')=>call(guest,'join',row.code,{})
  const start=()=>joinSeat(create())
  const move=(row,uci)=>call(row.moves.length%2?'black':'white','move',row.code,{revision:row.revision,uci})
  return {call,db,create,joinSeat,start,move,directory}
}

test('Malformed JSON, impossible play and corrupt metadata do not hide the other games',t=>{
  const {start,move,call,db}=setup(t)
  const live=move(start(),'e2e4')
  const finished=start()
  const pending=call('white','resign',finished.code,{revision:finished.revision})
  const broken=[start(),move(start(),'g1f3'),start(),start(),start()]
  db.prepare("UPDATE rooms SET moves='[' WHERE code=?").run(broken[0].code)
  db.prepare('UPDATE rooms SET moves=? WHERE code=?').run('["e2e5"]',broken[1].code)
  db.prepare("UPDATE rooms SET moves='{}' WHERE code=?").run(broken[2].code)
  db.prepare("UPDATE rooms SET result='1-0' WHERE code=?").run(broken[3].code)
  db.prepare('UPDATE rooms SET revision=9223372036854775807 WHERE code=?').run(broken[4].code)
  assert.deepEqual(call('white','list'),{rooms:[live],pending:[pending],skipped:5})
  assert.deepEqual(call('third','list'),{rooms:[]})
  for(const row of broken) {
    corrupt(()=>call('black','read',row.code))
    corrupt(()=>move(row,'e2e4'))
    fail(()=>call('third','read',row.code),403,'forbidden')
  }
  assert.deepEqual(call('white','read',live.code),live)
  assert.equal(move(live,'e7e5').revision,live.revision+1)
  db.prepare('UPDATE rooms SET moves=? WHERE code=?').run('["g1f3"]',broken[1].code)
  assert.deepEqual(call('white','read',broken[1].code),broken[1])
  assert.equal(call('white','list').skipped,4)
})

test('Each seat is limited to five invitations and twenty live games including invitations',t=>{
  const {create,call,joinSeat,db}=setup(t)
  const waiting=Array.from({length:5},(_,i)=>create('owner',i%2?'w':'b'))
  limit(()=>create('owner'))
  // Existing seats may be reopened, and a guest can still join a valid invite.
  assert.deepEqual(joinSeat(waiting[0],'owner'),waiting[0])
  for(let i=0;i<15;i++) joinSeat(create('host-'+i,i%2?'w':'b'),'owner')
  const extra=create('another')
  limit(()=>joinSeat(extra,'owner'))
  assert.deepEqual(call('another','read',extra.code),extra)
  const joined=joinSeat(waiting[0],'other')
  assert.equal(call('owner','list').rooms.length,20)
  limit(()=>create('owner'))
  call('other','resign',joined.code,{revision:joined.revision})
  assert.equal(joinSeat(extra,'owner').state,'active')
  limit(()=>create('owner'))
  call('owner','cancel',waiting[1].code,{revision:waiting[1].revision})
  assert.equal(create('owner').state,'waiting')
  // An expired row pending physical removal must no longer consume a slot.
  t.mock.method(Date,'now',()=>waiting.at(-1).updatedAt+86_400_001)
  assert.equal(create('owner').state,'waiting')
  assert.ok(db.prepare("SELECT count(*) AS n FROM rooms WHERE state='waiting'").get().n>=5)
})

test('A locked database returns busy quickly. Retrying once preserves turn, history and revision',t=>{
  const {db,start,move,call}=setup(t)
  const active=start()
  db.exec('BEGIN IMMEDIATE')
  try {
    const before=performance.now()
    fail(()=>move(active,'e2e4'),503,'busy')
    const delay=performance.now()-before
    t.diagnostic('SQLite busy response '+delay.toFixed(1)+' ms')
    assert.ok(delay<750,'A competing writer must not stall the server for two seconds')
    assert.deepEqual(call('black','read',active.code),active)
  } finally {db.exec('ROLLBACK')}
  const moved=move(active,'e2e4')
  assert.deepEqual(moved.moves,['e2e4'])
  assert.equal(moved.revision,active.revision+1)
  fail(()=>move(active,'d2d4'),409,'stale')
  assert.deepEqual(call('white','read',active.code),moved)
})

test('The stored checkpoint survives a rollback and never trusts a changed history at the same revision',t=>{
  const {db,call,start,move,directory}=setup(t)
  const game=start()
  db.exec("CREATE TRIGGER refused BEFORE UPDATE OF moves ON rooms BEGIN SELECT RAISE(ABORT,'write refused'); END")
  assert.throws(()=>move(game,'e2e4'),/write refused/)
  assert.deepEqual(call('black','read',game.code),game)
  db.exec('DROP TRIGGER refused')
  const one=move(game,'e2e4')
  one.moves[0]='a1a8'
  assert.deepEqual(call('black','read',one.code).moves,['e2e4'])
  db.prepare('UPDATE rooms SET moves=? WHERE code=?').run('["d2d4"]',one.code)
  const two=move(one,'g8f6')
  assert.deepEqual(two.moves,['d2d4','g8f6'])
  fail(()=>move(two,'e4e5'),422,'illegal')
  const other=openRooms(directory)
  try {
    const three=other.request('white','move',one.code,{revision:two.revision,uci:'d4d5'})
    assert.deepEqual(move(three,'f6d5').moves,['d2d4','g8f6','d4d5','f6d5'])
  } finally {other.close()}
})

test('Creation time survives joins, play and restart. Versioned migrations keep legacy dates unknown',t=>{
  const {db,create,joinSeat,move,directory}=setup(t)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,2)
  const invite=create()
  assert.equal(invite.createdAt,invite.updatedAt)
  const played=move(joinSeat(invite),'e2e4')
  assert.equal(played.createdAt,invite.createdAt)
  assert.ok(played.updatedAt>played.createdAt)
  const reopened=openRooms(directory)
  try {
    assert.equal(reopened.request('white','read',played.code).createdAt,invite.createdAt)
    db.prepare('UPDATE rooms SET createdAt=NULL WHERE code=?').run(played.code)
    const legacy=reopened.request('white','read',played.code)
    assert.ok(!Object.hasOwn(legacy,'createdAt'))
    assert.deepEqual(legacy.moves,played.moves)
  } finally {reopened.close()}
})

test('A checkpoint retains en passant rights and distinguishes repetition after those rights expire',t=>{
  const {start,move,call}=setup(t)
  const opening=['e2e4','a7a6','e4e5','d7d5']
  const ep=move(opening.reduce(move,start()),'e5d6')
  assert.equal(updateRoomGame(null,ep).b.get('d5'),undefined)
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  const twice=[...opening,...cycle,...cycle].reduce(move,start())
  fail(()=>call('white','claim',twice.code,{revision:twice.revision}),422,'illegal')
  const three=cycle.reduce(move,twice)
  const draw=call('white','claim',three.code,{revision:three.revision})
  assert.equal(draw.result,'1/2-1/2')
  assert.equal(draw.reason,'claim')
})

function longLine() {
  const b=new Chess()
  const seen=new Set([b.fen().split(' ')[0]])
  const moves=[]
  // Alternate knights without repeating positions, resetting the halfmove
  // clock twice with pawn moves. This is a legal game, not a synthetic FEN.
  while(moves.length<300) {
    const kind=[110,210].includes(moves.length)?'p':'n'
    const next=b.moves({verbose:true}).find(m=>m.piece===kind && !m.captured &&
      !m.san.endsWith('+') && !seen.has(m.after.split(' ')[0]))
    assert.ok(next)
    moves.push(b.move(next).lan)
    seen.add(next.after.split(' ')[0])
  }
  return {moves,fen:b.fen()}
}

test('300 accepted plies execute exactly 300 moves, and illegal attempts never replay the history',t=>{
  const {start,move,call}=setup(t)
  const line=longLine()
  let game=start()
  // Count actual chess work independently of CPU scheduling and disk latency.
  const original=Chess.prototype.move
  let calls=0
  const spy=t.mock.method(Chess.prototype,'move',function(...args){
    calls++
    return original.apply(this,args)
  })
  const elapsed=[],work=[]
  const exec=DatabaseSync.prototype.exec
  let entered
  const clock=t.mock.method(DatabaseSync.prototype,'exec',function(sql){
    if(sql==='COMMIT') work.push(performance.now()-entered)
    const result=exec.call(this,sql)
    if(sql==='BEGIN IMMEDIATE') entered=performance.now()
    return result
  })
  for(const uci of line.moves) {
    const before=performance.now()
    game=move(game,uci)
    elapsed.push(performance.now()-before)
    assert.equal(game.state,'active')
    assert.equal(calls,game.moves.length)
  }
  clock.mock.restore()
  assert.equal(work.length,300)
  const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(2)
  for(const [label,sample] of [['full request',elapsed],['inside transaction before commit',work]]) {
    t.diagnostic(label+' ms, plies 10 / 300: '+sample[9].toFixed(2)+' / '+sample[299].toFixed(2)+
      ', median first / last 30: '+median(sample.slice(0,30))+' / '+median(sample.slice(-30)))
  }
  for(let i=0;i<5;i++) fail(()=>move(game,'a1a1'),422,'illegal')
  assert.deepEqual(call('black','list'),{rooms:[game]})
  assert.equal(calls,300)
  spy.mock.restore()
  assert.deepEqual(game.moves,line.moves)
  assert.equal(updateRoomGame(null,game).b.fen(),line.fen)
})
