import {test} from 'node:test'
import assert from 'node:assert/strict'
import {studySession} from '../dist/review-session.js'
import {createReviewBoard} from '../dist/review-board.js'

const game={code:'ABC234',state:'finished',reason:'agreement',result:'1/2-1/2',color:'w',
  revision:5,createdAt:100,updatedAt:125,moves:['e2e4','e7e5']}
const frame=(line=[],marks=[],arrows=[])=>({ply:2,arrows,marks,line})
const branch=frame(['g1f3','b8c6'],['e5'],['f3e5'])
const id='a'.repeat(32),other='b'.repeat(32)
const account='c'.repeat(64)

function store(t) {
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const rows=new Map()
  const storage={
    getItem:key=>rows.get(key)??null,
    setItem:(key,value)=>rows.set(key,value)
  }
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
  t.after(()=>prior?Object.defineProperty(globalThis,'localStorage',prior):delete globalThis.localStorage)
  return {rows,storage}
}

async function setup(t,{room=game,owner=account,valid=()=>true,engine,wait=true}={}) {
  const messages=[],refresh=[],loaded=Promise.withResolvers()
  let callbacks,closed=false,onChange
  const rooms={
    reviewValid:valid,reviewOwner:async()=>owner,
    review(options) {
      callbacks=options
      return {send(data){messages.push(data);options.onPending(true);return true},
        refresh(manual){refresh.push(manual)},close(){closed=true}}
    }
  }
  const session=studySession({room,rooms,engine,changed(){loaded.resolve();onChange?.()},version:()=>1})
  t.after(session.dispose)
  if(wait) await loaded.promise
  function confirm(next,version=1,sessionId=id,reset=false) {
    callbacks.onPending(false)
    callbacks.onFrame(next,{version,sessionId,reset})
    callbacks.onStatus(reset?'reset':'online')
  }
  return {...session,messages,refresh,confirm,status:s=>callbacks.onStatus(s),get closed(){return closed},
    nextChange:()=>new Promise(resolve=>{onChange=resolve})}
}

test('Undo restores each parent diagram exactly, including marks removed in a later visit',()=>{
  const board=createReviewBoard(game)
  const annotated=frame([],['e4'],['e4d5'])
  board.apply(annotated)
  board.change('move','g1f3')
  board.change('mark','f3')
  board.change('arrow','f3e5')
  const second=board.snapshot()
  board.change('move','b8c6')
  board.change('mark','a8')
  assert.deepEqual(board.change('undo'),second)
  board.change('clear')
  board.change('move','g8f6')
  assert.deepEqual(board.change('undo'),frame(['g1f3']))
  assert.deepEqual(board.propose('undo'),annotated)
  assert.deepEqual(board.snapshot(),frame(['g1f3']))
  assert.deepEqual(board.change('reset'),annotated)
  board.change('move','f1c4')
  assert.deepEqual(board.change('undo'),annotated)
  board.apply(frame(['g1f3']),{fresh:true})
  assert.deepEqual(board.change('undo'),frame())
})

test('Unconfirmed edits, older sessions, local favorites and private overlays cannot enter a shared undo',async t=>{
  const {rows}=store(t)
  const engine={async search(){return {bestmove:'g1f3',pv:['g1f3'],score:{type:'cp',value:22},depth:14}}}
  const s=await setup(t,{engine})
  s.dispatch('mark','h8')
  s.dispatch('arrow','h8h7')
  s.connect()
  const confirmed=frame([],['c5'],['d1h5'])
  s.confirm(confirmed)
  s.mark(['a3','h6'])
  await s.analyze([])
  assert.deepEqual(s.state().analysisMarks,['g1','f3'])
  s.dispatch('move','g1f3')
  assert.deepEqual(s.messages,[frame(['g1f3'])])
  assert.deepEqual(s.state().line,[])
  const saved=JSON.parse([...rows.values()][0])
  assert.deepEqual(saved[0].last.frame,confirmed)
  assert.equal(saved[0].previous,null)
  assert.doesNotMatch(JSON.stringify(saved),/Stockfish|analysis|ABC234|g1f3|h8h7|private/)
  s.confirm(frame(['g1f3']),2)
  assert.deepEqual(s.state().privateMarks,[])
  s.dispatch('undo')
  assert.deepEqual(s.messages[1],confirmed)
  s.confirm(frame(['g1f3']),1,other,true)
  s.dispatch('undo')
  assert.deepEqual(s.messages[2],frame())
  s.confirm(frame(),2,other)
  s.dispatch('undo')
  assert.equal(s.messages.length,3)
})

test('Reset keeps the previous confirmed diagram. Opening it alone cannot send it, and stale callbacks stay inactive',async t=>{
  store(t)
  const s=await setup(t)
  s.connect()
  s.confirm(branch,9)
  s.status('expired')
  assert.deepEqual(s.state().recovery,branch)
  s.dispatch('reconnect')
  assert.deepEqual(s.refresh,[true])
  s.confirm(frame(),0,other,true)
  assert.deepEqual(s.state().recovery,branch)
  assert.deepEqual(s.state().line,[])
  assert.deepEqual(s.messages,[])
  const suggestion=s.state().recovery
  suggestion.marks.push('a1')
  s.dispatch('restore',suggestion)
  assert.deepEqual(s.messages,[])
  s.dispatch('recover',s.state().recovery)
  assert.ok(s.closed)
  assert.equal(s.state().shared,false)
  assert.deepEqual(s.state().marks,branch.marks)
  assert.deepEqual(s.state().arrows,branch.arrows)
  s.confirm(frame(),3,other)
  assert.deepEqual(s.state().line,branch.line)
  assert.deepEqual(s.messages,[])
})

test('A fresh study detects an earlier session by ID, even at the same revision. Only express restore sends it',async t=>{
  store(t)
  const a=await setup(t)
  a.connect()
  a.confirm(branch,7)
  a.dispose()
  const next=await setup(t)
  assert.deepEqual(next.state().recovery,branch)
  next.connect()
  const received=frame(['f1c4'])
  next.confirm(received,7,other)
  assert.deepEqual(next.state().recovery,branch)
  assert.deepEqual(next.messages,[])
  next.dispatch('restore',next.state().recovery)
  assert.deepEqual(next.messages,[branch])
  assert.deepEqual(next.state().line,received.line)
  assert.equal(next.state().pending,true)
  next.confirm(branch,8,other)
  assert.equal(next.state().recovery,null)
  assert.deepEqual(next.state().line,branch.line)
  next.dispose()
  const third=await setup(t)
  third.connect()
  third.confirm(branch,8,other)
  assert.equal(third.state().recovery,null)
})

test('Identity, room creation date, color and expiration separate local copies without retaining a credential',async t=>{
  const {rows}=store(t)
  const time=Date.now()
  t.mock.method(Date,'now',()=>time)
  const a=await setup(t)
  a.connect()
  a.confirm(branch,5)
  a.dispose()
  assert.equal(rows.size,1)
  const record=JSON.stringify([...rows])
  assert.doesNotMatch(record,/ABC234|owner|player|credentials|token|analysis|history|profile/)
  assert.ok(!record.includes(account))
  for(const settings of [{room:{...game,color:'b'}},{room:{...game,createdAt:101}},
    {room:{...game,code:'DEF234'}},{owner:'1'.repeat(64)}]) {
    const s=await setup(t,settings)
    assert.equal(s.state().recovery,null)
  }
  let valid=true
  const b=await setup(t,{valid:()=>valid})
  assert.deepEqual(b.state().recovery,branch)
  b.connect()
  valid=false
  assert.equal(b.state().recovery,null)
  b.confirm(frame(['f1c4']),6)
  assert.equal(JSON.stringify([...rows]),record)
  t.mock.method(Date,'now',()=>time+7*86_400_000)
  const c=await setup(t)
  assert.equal(c.state().recovery,null)
})

test('An unavailable store still allows local recovery. Clearing the prompt is an explicit choice',async t=>{
  const {storage}=store(t)
  storage.setItem=()=>{throw Error('quota')}
  const s=await setup(t)
  s.connect()
  s.confirm(frame(),0,'empty')
  s.confirm(branch,1)
  assert.equal(s.state().recovery,null)
  s.confirm(frame(),0,'empty',true)
  assert.equal(s.state().storageWarning,true)
  assert.deepEqual(s.state().recovery,branch)
  s.dispatch('dismissRecovery',branch)
  assert.equal(s.state().recovery,null)
  assert.deepEqual(s.messages,[])
})

test('Storage is bounded, rejects illegal replacements and never republishes a rejected edit',async t=>{
  const {rows}=store(t)
  for(let n=0;n<27;n++) {
    const s=await setup(t,{room:{...game,createdAt:n}})
    s.connect()
    s.confirm(branch,1)
    s.dispose()
  }
  const [key,raw]=[...rows][0]
  const records=JSON.parse(raw)
  assert.equal(records.length,24)
  records[0].last.frame.line=['a1a8']
  rows.set(key,JSON.stringify(records))
  const s=await setup(t,{room:{...game,createdAt:26}})
  assert.equal(s.state().recovery,null)
  s.connect()
  s.confirm(branch,3)
  s.dispatch('mark','e6')
  const conflicting=frame(['d2d4'])
  s.confirm(conflicting,4)
  s.status('conflict')
  s.confirm(frame(),0,other,true)
  assert.deepEqual(s.state().recovery,conflicting)
  assert.equal(s.messages.length,1)
})

test('A pending owner lookup cannot erase the last session or write under a new seat',async t=>{
  const {rows}=store(t)
  const first=await setup(t)
  first.connect()
  first.confirm(branch,6)
  first.dispose()
  const before=JSON.stringify([...rows])
  const pending=Promise.withResolvers()
  const user=await setup(t,{owner:pending.promise,wait:false})
  user.connect()
  user.confirm(frame(),0,other)
  assert.equal(user.state().recovery,null)
  const loaded=user.nextChange()
  pending.resolve(account)
  await loaded
  assert.deepEqual(user.state().recovery,branch)
  assert.deepEqual(user.messages,[])
  assert.notEqual(JSON.stringify([...rows]),before)
  const confirmed=JSON.stringify([...rows])
  const slow=Promise.withResolvers()
  const closed=await setup(t,{owner:slow.promise,wait:false})
  closed.connect()
  closed.confirm(frame(['f1c4']),1,other)
  closed.dispose()
  slow.resolve(account)
  await slow.promise
  const later=await setup(t)
  assert.equal(JSON.stringify([...rows]),confirmed)
  assert.deepEqual(later.state().recovery,branch)
})

test('A stale dismissal from one tab cannot erase a newer confirmed copy in another tab',async t=>{
  store(t)
  const live=await setup(t)
  live.connect()
  live.confirm(branch,3)
  const previous=await setup(t)
  const old=previous.state().recovery
  assert.deepEqual(old,branch)
  const confirmed=frame(['d2d4'],['e5'])
  live.confirm(confirmed,4)
  previous.dispatch('dismissRecovery',old)
  const next=await setup(t)
  assert.deepEqual(next.state().recovery,confirmed)
})

for(const synced of [true,false]) test('A second tab persists a new session after '+(synced?'the same confirmation':'missing a confirmation'),async t=>{
  store(t)
  const a=await setup(t),b=await setup(t)
  a.connect()
  b.connect()
  a.confirm(frame(['g1f3']),1)
  b.confirm(frame(['g1f3']),1)
  a.confirm(branch,2)
  if(synced) b.confirm(branch,2)
  a.dispose()
  b.confirm(frame(),0,other,true)
  assert.deepEqual(b.state().recovery,branch)
  const final=frame(['d2d4'],['f6'])
  b.confirm(frame(['d2d4']),1,other)
  b.confirm(final,2,other)
  b.dispose()
  const c=await setup(t)
  assert.deepEqual(c.state().recovery,final)
  c.connect()
  c.confirm(final,2,other)
  assert.deepEqual(c.state().recovery,branch)
  assert.deepEqual(c.messages,[])
})

test('A paused tab keeps the most recent displaced diagram and honours another tab’s dismissal',async t=>{
  store(t)
  const a=await setup(t),b=await setup(t)
  a.connect()
  b.connect()
  a.confirm(frame(['g1f3']),1)
  b.confirm(frame(['g1f3']),1)
  a.confirm(branch,2)
  a.confirm(frame(),0,'empty',true)
  const start=frame(['d2d4'])
  a.confirm(start,1,other)
  b.confirm(start,1,other,true)
  assert.deepEqual(b.state().recovery,branch)
  const marked=frame(['d2d4'],['c5'])
  b.confirm(marked,2,other)
  const c=await setup(t)
  c.connect()
  c.confirm(marked,2,other)
  assert.deepEqual(c.state().recovery,branch)
  c.dispatch('dismissRecovery',branch)
  const latest=frame(['d2d4'],['f6'])
  b.confirm(latest,3,other)
  assert.equal(b.state().recovery,null)
  const d=await setup(t)
  assert.deepEqual(d.state().recovery,latest)
  d.connect()
  d.confirm(latest,3,other)
  assert.equal(d.state().recovery,null)
})

test('A late D1 empty response cannot displace or block a new session in a second tab',async t=>{
  store(t)
  const a=await setup(t),b=await setup(t)
  a.connect()
  b.connect()
  a.confirm(frame(),0,'empty')
  const first=frame([],['e4']),second=frame([],['f6'])
  a.confirm(first,1)
  b.confirm(frame(),0,'empty')
  b.confirm(first,1)
  a.confirm(second,2)
  b.confirm(second,2)
  const c=await setup(t)
  assert.deepEqual(c.state().recovery,second)
  c.connect()
  c.confirm(second,2)
  assert.equal(c.state().recovery,null)
})

test('A stale confirmation from an old channel cannot overwrite the latest drawing',async t=>{
  store(t)
  const a=await setup(t),b=await setup(t)
  a.connect()
  b.connect()
  a.confirm(branch,3)
  b.confirm(branch,3)
  const newest=frame([],['e4'])
  a.confirm(newest,1,other,true)
  b.confirm(frame([],['d5']),4)
  const c=await setup(t)
  assert.deepEqual(c.state().recovery,newest)
})
