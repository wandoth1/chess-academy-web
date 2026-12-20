import {test} from 'node:test'
import assert from 'node:assert/strict'

test('English daily plan, opponents, game history, ratings and session messages',async t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=> 'en'}})
  t.after(()=>{
    if(old) Object.defineProperty(globalThis,'localStorage',old)
    else delete globalThis.localStorage
  })
  const {dailyPlan,previousPosition,evaluation}=await import('../dist/training.js')
  const {newMatch,rivals,checkChallenge}=await import('../dist/sessions.js')
  const tasks=dailyPlan({lessons:[],challenges:[{ply:18}]},[{id:'test'}])
  assert.deepEqual(tasks.map(t=>t.title),['Review a position from your game','Learn an idea','Solve two puzzles',
    'Play three turns against an opponent'])
  assert.deepEqual(tasks.map(t=>t.detail),['Move 9 from your game',undefined,'0 of 2','0 of 3'])
  assert.deepEqual(rivals.slice(7),['Club amateur','Stockfish · Developing'])
  for(const level of [8,9]) {
    const play=newMatch({level,color:'b',moves:['g1f3','d7d5']})
    assert.equal(play.status,rivals[level-1]+' to move')
    assert.equal(play.b.getHeaders().White,rivals[level-1])
    assert.equal(play.b.getHeaders().Black,'Student')
    assert.equal(previousPosition(play,0).status,'Starting position')
    assert.equal(previousPosition(play,1).status,'After 1. Nf3')
  }
  assert.equal(evaluation('b',{value:105,type:'cp'}).label,'-1.05 for White')
  assert.equal(evaluation('w',{value:-3,type:'mate'}).label,'Mate in 3 for Black')
  assert.throws(()=>newMatch({color:'b',level:0}),/Invalid game/)
  assert.throws(()=>checkChallenge({}),/Invalid challenge/)
})
