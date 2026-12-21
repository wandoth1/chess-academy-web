import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {setImmediate as tick} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {Worker} from 'node:worker_threads'
import {openRooms,RequestError} from '../server/rooms.mjs'
import {updateRoomGame} from '../dist/room-game.js'

const day=86_400_000,hour=day/24
const white='seat-white',black='seat-black',other='third-party'
const fields=['code','color','state','revision','moves','result','reason','updatedAt','createdAt'].sort()
const asBlack=room=>({...room,color:'b'})
const asWhite=room=>({...room,color:'w'})
const fail=(fn,status,code)=>assert.throws(fn,e=>e instanceof RequestError && e.status===status && e.message===code)
const gone=fn=>fail(fn,404,'not_found')

function sandbox(t) {
  const output=fileURLToPath(new URL('../outputs/',import.meta.url))
  mkdirSync(output,{recursive:true})
  const directory=mkdtempSync(join(output,'rooms-retention-'))
  let now=Date.now(),store
  t.mock.method(Date,'now',()=>now)
  t.after(()=>{
    store?.close()
    rmSync(directory,{recursive:true,force:true})
  })
  const call=(...args)=>store.request(...args)
  const open=()=>{store?.close();store=openRooms(directory)}
  function sql(fn) {
    const db=new DatabaseSync(join(directory,'rooms.sqlite'))
    try {return fn(db)} finally {db.close()}
  }
  const create=()=>call(white,'create',null,{color:'w'})
  const start=()=>call(black,'join',create().code,{})
  const move=(room,uci)=>call(room.moves.length%2?black:white,'move',room.code,{revision:room.revision,uci})
  const resign=room=>call(white,'resign',room.code,{revision:room.revision})
  const ack=(seat,room)=>call(seat,'ack',room.code,{revision:room.revision})
  return {directory,sql,call,open,close:()=>store.close(),at:time=>{now=time},create,start,move,ack,resign}
}

test('A waiting code lasts 24 hours, a cancellation one hour, and neither can be revived',t=>{
  const {open,call,create,at}=sandbox(t)
  open()
  const invitation=create(),code=invitation.code
  at(invitation.updatedAt+day-1)
  assert.deepEqual(call(white,'join',code,{}),invitation)
  assert.deepEqual(call(white,'list'),{rooms:[invitation]})
  at(invitation.updatedAt+day)
  gone(()=>call(black,'join',code,{}))
  gone(()=>call(white,'read',code))
  gone(()=>call(white,'cancel',code,{revision:invitation.revision}))
  assert.deepEqual(call(white,'list'),{rooms:[]})
  const next=create()
  const cancelled=call(white,'cancel',next.code,{revision:next.revision})
  at(cancelled.updatedAt+hour-1)
  assert.deepEqual(call(white,'read',next.code),cancelled)
  assert.deepEqual(call(white,'list'),{rooms:[]})
  at(cancelled.updatedAt+hour)
  gone(()=>call(white,'read',next.code))
})

test('Joining starts a fresh 90 days. Only a valid move renews it, including after a lost response',t=>{
  const {open,call,create,move,at}=sandbox(t)
  open()
  const invitation=create(),code=invitation.code
  at(invitation.updatedAt+day-1)
  const joined=call(black,'join',code,{})
  at(joined.updatedAt+90*day-1)
  assert.deepEqual(call(black,'read',code),joined)
  const played=move(joined,'e2e4')
  open()
  fail(()=>move(joined,'d2d4'),409,'stale')
  at(played.updatedAt+60*day)
  assert.deepEqual(call(black,'list'),{rooms:[asBlack(played)]})
  at(played.updatedAt+90*day-1)
  assert.deepEqual(call(white,'join',code,{}),played)
  fail(()=>move(played,'e7e4'),422,'illegal')
  fail(()=>call(white,'claim',code,{revision:played.revision}),409,'turn')
  assert.deepEqual(call(white,'read',code),played)
  at(played.updatedAt+90*day)
  gone(()=>move(played,'e7e5'))
  gone(()=>call(black,'resign',code,{revision:played.revision}))
  gone(()=>call(white,'read',code))
  assert.deepEqual(call(black,'list'),{rooms:[]})
})

test('A lost mating move is recovered intact after restart, with independent receipts for both seats',t=>{
  const {open,start,call,move,ack,at,sql}=sandbox(t)
  open()
  const before=['f2f3','e7e5','g2g4'].reduce(move,start())
  const mate=move(before,'d8h4')
  const {code,revision,updatedAt}=mate
  assert.equal(mate.reason,'checkmate')
  assert.equal(mate.result,'0-1')
  open()
  fail(()=>move(before,'d8h4'),409,'stale')
  fail(()=>ack(other,mate),403,'forbidden')
  fail(()=>ack(black,before),409,'stale')
  fail(()=>call(black,'ack',code,{revision,color:'w'}),400,'invalid')
  assert.deepEqual(call(other,'list'),{rooms:[]})
  for(const [seat,view] of [[white,asWhite(mate)],[black,mate]]) {
    const {pending}=call(seat,'list')
    assert.deepEqual(pending,[view])
    assert.deepEqual(Object.keys(pending[0]).sort(),fields)
    assert.ok(updateRoomGame(null,pending[0]).b.isCheckmate())
  }
  at(updatedAt+day)
  assert.deepEqual(ack(black,mate),mate)
  open()
  assert.deepEqual(call(black,'list'),{rooms:[]})
  at(updatedAt+60*day)
  assert.deepEqual(ack(black,mate),mate)
  assert.deepEqual(call(white,'list'),{rooms:[],pending:[asWhite(mate)]})
  assert.deepEqual(ack(white,mate),asWhite(mate))
  assert.deepEqual(call(white,'list'),{rooms:[]})
  open()
  at(updatedAt+61*day-1)
  assert.deepEqual(ack(white,mate),asWhite(mate))
  const row=sql(db=>db.prepare('SELECT * FROM rooms WHERE code=?').get(code))
  assert.equal(row.blackAckAt,updatedAt+day)
  assert.equal(row.whiteAckAt,updatedAt+60*day)
  assert.equal(row.expiresAt,updatedAt+61*day)
  assert.equal(row.revision,revision)
  assert.equal(row.updatedAt,updatedAt)
  at(updatedAt+61*day)
  gone(()=>call(black,'read',code))
  gone(()=>ack(white,mate))
})

test('Receipt deadlines for resignations respect a seven-day minimum and a 90-day cap',t=>{
  const {open,start,call,ack,at,resign}=sandbox(t)
  open()
  const early=resign(start()),late=resign(start()),once=resign(start()),none=resign(start())
  for(const room of [early,late,once,none]) {
    assert.equal(room.reason,'resign')
    assert.equal(room.result,'0-1')
    assert.deepEqual(room.moves,[])
  }
  const end=early.updatedAt
  at(end+1)
  for(const room of [early,late,once]) ack(black,room)
  ack(white,early)
  at(end+7*day-1)
  assert.deepEqual(call(white,'read',early.code),early)
  at(end+7*day)
  gone(()=>call(white,'read',early.code))
  at(end+90*day-1)
  ack(white,late)
  assert.deepEqual(call(black,'read',late.code),asBlack(late))
  assert.deepEqual(call(white,'list').pending.map(r=>r.code).sort(),[once.code,none.code].sort())
  assert.deepEqual(call(black,'list'),{rooms:[],pending:[asBlack(none)]})
  at(end+90*day)
  for(const room of [late,once,none]) gone(()=>ack(white,room))
  assert.deepEqual(call(white,'list'),{rooms:[]})
  assert.deepEqual(call(black,'list'),{rooms:[]})
})

test('Claimed draws remain pending beside live games, without introducing an extra move',t=>{
  const {open,start,call,move,ack}=sandbox(t)
  open()
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  const active=[...cycle,...cycle].reduce(move,start())
  fail(()=>ack(white,active),409,'state')
  const draw=call(white,'claim',active.code,{revision:active.revision})
  assert.equal(draw.result,'1/2-1/2')
  assert.equal(draw.reason,'claim')
  assert.deepEqual(draw.moves,active.moves)
  ack(white,draw)
  const live=start()
  open()
  assert.deepEqual(call(black,'list'),{rooms:[live],pending:[asBlack(draw)]})
  assert.deepEqual(call(white,'list'),{rooms:[asWhite(live)]})
  assert.equal(updateRoomGame(null,asBlack(draw)).reason,'claim')
})

// Build the pre-retention schema only in a fresh test directory.
function legacy(db) {
  db.exec(`CREATE TABLE rooms(
    code TEXT PRIMARY KEY, white TEXT, black TEXT,
    state TEXT NOT NULL CHECK(state IN ('waiting','active','finished','cancelled')),
    revision INTEGER NOT NULL, moves TEXT NOT NULL, result TEXT NOT NULL,
    reason TEXT, updatedAt INTEGER NOT NULL,
    CHECK(white IS NOT NULL OR black IS NOT NULL), CHECK(white<>black)
  ) STRICT`)
  return db.prepare('INSERT INTO rooms VALUES(?,?,?,?,?,?,?,?,?)')
}

test('The original schema migrates without rewriting timestamps, seats, revisions or moves',t=>{
  const {open,sql,call,move,at,ack}=sandbox(t)
  const created=Date.now()-60*day
  sql(db=>{
    const seed=legacy(db)
    seed.run('ABC346',white,black,'active',3,'["e2e4"]','*',null,created)
    seed.run('DEF346',white,black,'finished',4,'["d2d4"]','1-0','resign',created)
    seed.run('XYZ346',null,black,'waiting',1,'[]','*',null,Date.now()-hour)
  })
  open()
  const live={code:'ABC346',color:'w',state:'active',revision:3,moves:['e2e4'],result:'*',reason:null,updatedAt:created}
  const final={...live,code:'DEF346',state:'finished',revision:4,moves:['d2d4'],result:'1-0',reason:'resign'}
  assert.deepEqual(call(white,'list'),{rooms:[live],pending:[final]})
  assert.equal(call(black,'list').rooms[0].code,'XYZ346')
  assert.deepEqual(call(black,'list').pending,[asBlack(final)])
  const next=move(live,'e7e5')
  assert.deepEqual(next.moves,['e2e4','e7e5'])
  ack(black,final)
  open()
  assert.deepEqual(call(black,'read',live.code),next)
  assert.equal(call(black,'list').pending,undefined)
  at(created+90*day)
  gone(()=>call(white,'read',final.code))
  assert.deepEqual(call(black,'list'),{rooms:[next]})
})

test('Migration from the original schema archives an already dormant game once, with no awarded result',t=>{
  const {open,sql,call,at}=sandbox(t)
  const now=Date.now()
  sql(db=>legacy(db).run('ABC346',white,black,'active',3,'["e2e4"]','*',null,now-91*day))
  open()
  const archived=call(white,'list').pending[0]
  assert.equal(archived.state,'finished')
  assert.equal(archived.reason,'inactive')
  assert.equal(archived.result,'*')
  assert.equal(archived.updatedAt,now)
  assert.equal(archived.revision,4)
  assert.deepEqual(archived.moves,['e2e4'])
  assert.equal(updateRoomGame(null,archived).over,true)
  at(now+day)
  open()
  assert.deepEqual(call(black,'list').pending,[asBlack(archived)])
  at(now+90*day)
  open()
  gone(()=>call(white,'read',archived.code))
})

test('Schema changes roll back together if the new index cannot be created',t=>{
  const {open,sql}=sandbox(t)
  sql(db=>{
    legacy(db).run('ABC346',white,null,'waiting',1,'[]','*',null,Date.now())
    db.exec('CREATE TABLE rooms_expiry(blocker INTEGER)')
  })
  assert.throws(open,/rooms_expiry/)
  sql(db=>{
    assert.equal(db.prepare('PRAGMA table_xinfo(rooms)').all().length,9)
    assert.equal(db.prepare('SELECT code FROM rooms').get().code,'ABC346')
  })
})

test('Indexed cleanup yields between batches, runs daily, and leaves no timer after close',async t=>{
  const {open,close,sql,at}=sandbox(t)
  let timer,prune,cleared=false
  const schedule=globalThis.setInterval,cancel=globalThis.clearInterval
  t.mock.method(globalThis,'setInterval',(fn,ms)=>{
    assert.equal(ms,day)
    prune=fn
    timer=schedule(fn,ms)
    return timer
  })
  t.mock.method(globalThis,'clearInterval',handle=>{
    if(handle===timer) cleared=true
    cancel(handle)
  })
  const count=()=>sql(db=>db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n)
  sql(db=>{
    const insert=legacy(db)
    db.exec('BEGIN')
    for(let i=0;i<515;i++) insert.run('old'+i,white,null,'waiting',1,'[]','*',null,Date.now()-day)
    insert.run('ABC346',white,null,'waiting',1,'[]','*',null,Date.now())
    db.exec('COMMIT')
  })
  open()
  assert.equal(timer.hasRef(),false)
  assert.equal(count(),516-16)
  for(let i=0;i<Math.floor(515/16);i++) await tick()
  assert.equal(count(),1)
  const query=sql(db=>db.prepare('EXPLAIN QUERY PLAN SELECT rowid FROM rooms WHERE expiresAt<=? ORDER BY expiresAt LIMIT 16').all(Date.now()))
  assert.ok(query.some(row=>row.detail.includes('rooms_expiry')))
  at(Date.now()+day)
  prune()
  assert.equal(count(),0)
  close()
  assert.ok(cleared)
})

// Separate worker threads own separate SQLite connections, as two local
// servers would. Release both only after the two connections are ready.
async function race(directory,requests) {
  const source=`
    import {workerData,parentPort} from 'node:worker_threads'
    import {openRooms} from '${new URL('../server/rooms.mjs',import.meta.url).href}'
    const rooms=openRooms(workerData.directory)
    parentPort.postMessage('ready')
    parentPort.once('message',()=>{
      try {parentPort.postMessage(rooms.request(...workerData.request))}
      catch(error) {parentPort.postMessage({error:error.message,status:error.status})}
      finally {rooms.close()}
    })
  `
  const workers=requests.map(request=>new Worker(new URL('data:text/javascript,'+encodeURIComponent(source)),{workerData:{directory,request}}))
  const exits=workers.map(w=>once(w,'exit'))
  await Promise.all(workers.map(w=>once(w,'message')))
  const results=workers.map(w=>once(w,'message'))
  workers.forEach(w=>w.postMessage('go'))
  const values=(await Promise.all(results)).flat()
  await Promise.all(exits)
  // A slow durable commit can outlast the other writer's short lock budget.
  // Only retry the losing request, once, against its original revision.
  const busy=values.findIndex(v=>v.status===503 && v.error==='busy')
  if(busy>=0) {
    assert.ok(values.some(v=>v.code),'one writer must commit on the first attempt')
    const retry=openRooms(directory)
    try {values[busy]=retry.request(...requests[busy])}
    catch(error) {values[busy]={error:error.message,status:error.status}}
    finally {retry.close()}
  }
  return values
}

test('Concurrent move and resignation cannot overwrite one another, and concurrent receipts both survive',async t=>{
  const {open,start,call,directory,resign,sql}=sandbox(t)
  open()
  const {code,revision}=start()
  const replies=await race(directory,[
    [white,'move',code,{revision,uci:'e2e4'}],
    [black,'resign',code,{revision}]
  ])
  const accepted=replies.find(r=>r.code)
  assert.deepEqual(replies.find(r=>r.error),{error:'stale',status:409})
  assert.equal(accepted.revision,revision+1)
  const current=call(white,'read',code)
  assert.deepEqual(current,asWhite(accepted))
  const final=current.state==='active'?resign(current):current
  const receipts=await race(directory,[white,black].map(id=>[id,'ack',code,{revision:final.revision}]))
  assert.deepEqual(receipts,[final,asBlack(final)])
  open()
  assert.deepEqual(call(white,'list'),{rooms:[]})
  assert.deepEqual(call(black,'list'),{rooms:[]})
  assert.deepEqual(call(white,'read',code),final)
  const row=sql(db=>db.prepare('SELECT whiteAckAt,blackAckAt FROM rooms WHERE code=?').get(code))
  assert.ok(row.whiteAckAt && row.blackAckAt)
})
