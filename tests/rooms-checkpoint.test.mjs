import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {Chess} from '../dist/vendor/chess.js'
import {roomGame,publicRoom,updateRoomGame} from '../dist/room-game.js'
import {openRooms} from '../server/rooms.mjs'
import {RequestError,alphabet,checkpoint,colorOf,day,expiry,normalizeCode,play,validate,view} from '../server/room-rules.mjs'

const fail=(fn,message='state')=>assert.throws(fn,e=>e instanceof RequestError && e.message===message)
const w='white-user',b='black-user'

function testStore(t) {
  const parent=fileURLToPath(new URL('../outputs/',import.meta.url))
  mkdirSync(parent,{recursive:true})
  const directory=mkdtempSync(join(parent,'rooms-position-'))
  let now=Date.now(),rooms
  t.mock.method(Date,'now',()=>now)
  const db=new DatabaseSync(join(directory,'rooms.sqlite'))
  t.after(()=>{
    rooms?.close()
    db.close()
    rmSync(directory,{recursive:true,force:true})
  })
  const open=()=>{rooms?.close();rooms=openRooms(directory);return rooms}
  const call=(...args)=>rooms.request(...args)
  const start=()=>{
    const waiting=call(w,'create',null,{color:'w'})
    return call(b,'join',waiting.code,{})
  }
  const action=(room,seat,name)=>call(seat,name,room.code,{revision:room.revision})
  const move=(room,uci)=>call(room.moves.length%2?b:w,'move',room.code,{revision:room.revision,uci})
  const read=(room,seat=w)=>call(seat,'read',room.code)
  return {open,call,db,start,action,move,read,at:stamp=>{now=stamp}}
}

test('Shared rules reject client-supplied state and expose no credentials or private bookkeeping',()=>{
  const game=roomGame({color:'w',moves:['e2e4','e7e5']})
  const room={code:'ABC346',white:w,black:b,revision:4,state:'active',updatedAt:555,
    moves:game.moves,result:'*',reason:null}
  const position=checkpoint(game)
  assert.equal(normalizeCode('abc 346'),room.code)
  assert.equal(colorOf(room,w),'w')
  assert.equal(colorOf(room,'x'),null)
  for(const name of ['offer','accept','decline','archive']) {
    validate(name,{revision:4})
    fail(()=>validate(name,{revision:4,now:0}),'invalid')
    fail(()=>validate(name,{revision:4,offer:'b'}),'invalid')
  }
  const snapshot=structuredClone(position)
  assert.equal(play(room,b,'offer',{revision:4},position),position)
  assert.equal(room.offer,'b')
  assert.equal(room.lastOfferPly,2)
  assert.equal(room.revision,4)
  assert.equal(room.updatedAt,555)
  const visible=view(room,w)
  assert.deepEqual(visible,publicRoom(visible))
  for(const field of ['white','black','checkpoint','lastOfferPly']) assert.ok(!(field in visible))
  fail(()=>view(room,'outsider'),'forbidden')
  play(room,w,'decline',{revision:4},position)
  assert.equal(view(room,b).offerDeclined,true)
  assert.deepEqual(position,snapshot)
  assert.deepEqual(game.moves,['e2e4','e7e5'])
  assert.equal(expiry({...room,state:'waiting'}),555+day)
  assert.equal(expiry({...room,state:'cancelled'}),555+day/24)
  assert.equal(expiry(room),555+90*day)
  const ended={...room,state:'finished',whiteAckAt:556}
  assert.equal(expiry(ended),555+90*day)
  assert.equal(expiry({...ended,blackAckAt:557}),555+7*day)
  assert.equal(expiry({...ended,blackAckAt:555+80*day}),555+81*day)
  assert.equal(expiry({...ended,blackAckAt:555+90*day-1}),555+90*day)
})

test('Only the waiting seat may offer after both players moved; declines survive restarts until a move',t=>{
  const {open,start,action,move,read,at}=testStore(t)
  open()
  const empty=start()
  fail(()=>action(empty,b,'offer'))
  const first=move(empty,'e2e4')
  fail(()=>action(first,w,'offer'))
  const base=move(first,'e7e5')
  fail(()=>action(base,w,'offer'),'turn')
  fail(()=>action(base,w,'accept'))
  at(base.updatedAt+day)
  const offered=action(base,b,'offer')
  assert.equal(offered.revision,base.revision+1)
  assert.equal(offered.updatedAt,base.updatedAt)
  assert.equal(offered.offer,'b')
  assert.equal(read(base).offer,'b')
  fail(()=>action(offered,b,'offer'))
  fail(()=>action(offered,b,'accept'))
  fail(()=>action(offered,b,'decline'))
  fail(()=>action(base,w,'accept'),'stale')
  fail(()=>move(offered,'b2b5'),'illegal')
  open()
  assert.deepEqual(read(base,b),offered)
  const rejected=action(offered,w,'decline')
  assert.equal(rejected.offerDeclined,true)
  assert.ok(!('offer' in rejected))
  assert.equal(rejected.updatedAt,base.updatedAt)
  open()
  fail(()=>action(rejected,b,'offer'))
  assert.deepEqual(read(base),rejected)
  const next=move(rejected,'g1f3')
  assert.ok(!('offerDeclined' in next))
  const second=action(next,w,'offer')
  assert.equal(second.offer,'w')
  const declinedByMove=move(second,'b8c6')
  assert.ok(!('offer' in declinedByMove) && !('offerDeclined' in declinedByMove))
  assert.deepEqual(declinedByMove.moves,['e2e4','e7e5','g1f3','b8c6'])
  fail(()=>action(second,b,'accept'),'stale')
})

test('Agreement is final for both seats and takes no ply even if the last response was lost',t=>{
  const {open,start,move,action,read,call}=testStore(t)
  open()
  const base=['d2d4','d7d5','g1f3'].reduce(move,start())
  const offer=action(base,w,'offer')
  const end=action(offer,b,'accept')
  assert.equal(end.state,'finished')
  assert.equal(end.reason,'agreement')
  assert.equal(end.result,'1/2-1/2')
  assert.deepEqual(end.moves,base.moves)
  assert.ok(!('offer' in end))
  open()
  for(const seat of [w,b]) {
    const current=read(end,seat)
    assert.deepEqual(call(seat,'list'),{rooms:[],pending:[current]})
    assert.ok(updateRoomGame(null,current).over)
  }
  fail(()=>action(offer,b,'accept'),'stale')
  fail(()=>move(end,'c7c5'))
})

test('Only the waiting player may archive exactly seven days after the last move or join, without a win',t=>{
  const {open,start,move,action,read,at}=testStore(t)
  open()
  const empty=start()
  at(empty.updatedAt+7*day)
  fail(()=>action(empty,w,'archive'),'turn')
  const closed=action(empty,b,'archive')
  assert.equal(closed.reason,'inactive')
  assert.equal(closed.result,'*')
  const game=['e2e4','e7e5','g1f3'].reduce(move,start())
  at(game.updatedAt+7*day-1)
  const offer=action(game,w,'offer')
  const rejected=action(offer,b,'decline')
  fail(()=>action(rejected,w,'archive'))
  at(game.updatedAt+7*day)
  fail(()=>action(rejected,b,'archive'),'turn')
  const end=action(rejected,w,'archive')
  assert.equal(end.result,'*')
  assert.equal(end.state,'finished')
  assert.deepEqual(end.moves,game.moves)
  assert.ok(!('offerDeclined' in end))
  fail(()=>action(end,b,'resign'))
  open()
  assert.equal(read(end,b).reason,'inactive')
  const renewed=['d2d4','d7d5'].reduce(move,start())
  at(renewed.updatedAt+7*day-1)
  const played=move(renewed,'g1f3')
  at(renewed.updatedAt+7*day)
  fail(()=>action(renewed,b,'archive'),'stale')
  fail(()=>action(played,w,'archive'))
})

test('Corrupt derived data is repaired from legal history. An illegal history is isolated, not overwritten',t=>{
  const {open,db,start,move,read,call}=testStore(t)
  const handle=open()
  const initialVersion=handle.externalVersion()
  const room=['g1f3','g8f6','f3g1','f6g8'].reduce(move,start())
  assert.equal(handle.externalVersion(),initialVersion)
  const stored=()=>db.prepare('SELECT * FROM rooms WHERE code=?').get(room.code)
  const original=stored()
  assert.equal(JSON.parse(original.checkpoint).keys.length,5)
  db.prepare('UPDATE rooms SET checkpoint=? WHERE code=?').run('{"fen":"bad","keys":[]}',room.code)
  assert.notEqual(handle.externalVersion(),initialVersion)
  assert.deepEqual(read(room,b),room)
  assert.deepEqual(stored(),original)
  const stale=JSON.parse(original.checkpoint)
  stale.keys.fill(stale.keys.at(-1))
  db.prepare('UPDATE rooms SET checkpoint=? WHERE code=?').run(JSON.stringify(stale),room.code)
  open()
  assert.deepEqual(call(b,'list'),{rooms:[room]})
  assert.deepEqual(stored(),original)
  db.prepare("UPDATE rooms SET moves='[\"a1a8\"]' WHERE code=?").run(room.code)
  fail(()=>read(room),'corrupt_room')
  assert.deepEqual(call(w,'list'),{rooms:[],skipped:1})
  assert.equal(stored().moves,'["a1a8"]')
  assert.equal(stored().checkpoint,original.checkpoint)
  const waiting=Array.from({length:5},()=>call(w,'create',null,{color:'w'}))
  db.prepare("UPDATE rooms SET moves='[' WHERE code=?").run(waiting[0].code)
  assert.equal(call(w,'create',null,{color:'w'}).state,'waiting')
  fail(()=>call(w,'create',null,{color:'w'}),'room_limit')
})

function legalHistory() {
  const b=new Chess()
  const seen=new Set([b.fen().split(' ')[0]])
  const moves=[]
  while(moves.length<100) {
    const next=b.moves({verbose:true}).find(m=>m.piece==='n' && !m.captured &&
      !m.san.endsWith('+') && !seen.has(m.after.split(' ')[0]))
    assert.ok(next)
    moves.push(b.move(next).lan)
    seen.add(next.after.split(' ')[0])
  }
  return {moves,fen:b.fen()}
}

test('102 games with 100 plies survive v1 migration and restart without replaying on reads or the next move',t=>{
  const {open,db,call}=testStore(t)
  const {moves,fen}=legalHistory()
  const history=JSON.stringify(moves)
  const now=Date.now()
  db.exec(`PRAGMA user_version=1;
    CREATE TABLE rooms(code TEXT PRIMARY KEY, white TEXT, black TEXT, state TEXT NOT NULL,
      revision INTEGER NOT NULL, moves TEXT NOT NULL, result TEXT NOT NULL, reason TEXT,
      updatedAt INTEGER NOT NULL, createdAt INTEGER, whiteAckAt INTEGER, blackAckAt INTEGER) STRICT;
    BEGIN`)
  const insert=db.prepare(`INSERT INTO rooms(code,white,black,state,revision,moves,result,updatedAt,createdAt)
    VALUES(?,?,?,'active',102,?,'*',?,?)`)
  const codes=[]
  for(let i=0;i<102;i++) {
    const code='TEST'+alphabet[Math.floor(i/alphabet.length)]+alphabet[i%alphabet.length]
    codes.push(code)
    insert.run(code,'seat-'+i%6,'opponent-'+i,history,now,now-day)
  }
  db.exec('COMMIT')
  open()
  const lists=()=>Array.from({length:6},(_,n)=>call('seat-'+n,'list').rooms).flat()
  const began=performance.now()
  const migrated=lists()
  assert.equal(migrated.length,102)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,2)
  assert.equal(db.prepare('SELECT count(*) AS n FROM rooms WHERE checkpointHash IS NOT NULL').get().n,102)
  assert.equal(JSON.parse(db.prepare('SELECT checkpoint FROM rooms LIMIT 1').get().checkpoint).fen,fen)
  t.diagnostic('v1 first validation and persistence, 10,200 plies: '+(performance.now()-began).toFixed(1)+' ms')
  const original=Chess.prototype.move
  let calls=0
  t.mock.method(Chess.prototype,'move',function(...args){
    calls++
    return original.apply(this,args)
  })
  open()
  const before=performance.now()
  assert.deepEqual(lists(),migrated)
  for(let i=0;i<codes.length;i++) {
    const current=call('seat-'+i%6,'read',codes[i])
    assert.equal(current.createdAt,now-day)
    assert.equal(current.updatedAt,now)
    assert.deepEqual(current.moves,moves)
  }
  t.diagnostic('post-restart lists and 102 reads: '+(performance.now()-before).toFixed(1)+' ms')
  assert.equal(calls,0)
  const next=new Chess(fen).moves({verbose:true})[0]
  const reply=call('seat-0','move',codes[0],{revision:102,uci:next.lan})
  assert.deepEqual(reply.moves,[...moves,next.lan])
  assert.equal(calls,1)
  const claim=call('seat-1','claim',codes[1],{revision:102})
  assert.equal(claim.reason,'claim')
  assert.equal(claim.result,'1/2-1/2')
  assert.equal(calls,1)
})
