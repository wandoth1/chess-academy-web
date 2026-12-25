import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('A live game pauses assistance in English until My games confirms it has expired',async t=>{
  globalThis.location=new URL('https://academy.example/?lang=en')
  const {academy}=await import('../dist/academy.js')
  const {lessons}=await import('../dist/lessons.js')
  const {roomSession}=await import('../dist/rooms.js')
  const {registerTutor}=await import('../dist/mcp.js')
  const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
  const game={state:'active',code:'ABC234',revision:2,createdAt:Date.now(),updatedAt:Date.now(),
    moves:[],reason:null,result:'*',color:'w'}
  let state,expired=false
  const registry=new Map()
  globalThis.document={modelContext:{registerTool:tool=>registry.set(tool.name,tool.execute)}}
  const app=academy({lessons,puzzles,initialMode:'play',render:next=>{state=next},
    createRooms:changed=>roomSession(async path=>{
      if(!path) return {rooms:[game]}
      if(expired) throw Object.assign(Error(),{code:'not_found'})
      return game
    },changed)})
  const stop=registerTutor(app.bridge)
  t.after(()=>{stop();app.dispose();delete globalThis.location;delete globalThis.document})
  await app.dispatch('roomsOpen')
  await app.dispatch('roomsResume',game.code)
  app.dispatch('mode','progress')
  assert.equal(state.roomHelpBlocked,true)
  assert.match(state.roomHelpNotice,/My games.*finish.*resign/)
  const read=registry.get('chess_get_position')
  await assert.rejects(read({}),/game with a friend.*paused/)
  expired=true
  await app.dispatch('roomHelp')
  await app.dispatch('roomsResume',game.code)
  app.dispatch('roomsClose')
  assert.equal(state.roomHelpBlocked,false)
  assert.equal((await read({})).mode,'play')
})
