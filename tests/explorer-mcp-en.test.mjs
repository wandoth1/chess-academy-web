import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

globalThis.location=new URL('https://academy.example/?lang=en')
const {registerTutor}=await import('../dist/mcp.js')
const {standard,traceLine}=await import('../dist/game.js')
const {lessons}=await import('../dist/lessons.js')
const {academy}=await import('../dist/academy.js')
const data=await import('../dist/explorer.js')
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))

test('English WebMCP reads the real catalogue in international SAN through navigator.modelContext',{timeout:8000},async t=>{
  const registry=new Map()
  const previous=Object.getOwnPropertyDescriptor(navigator,'modelContext')
  Object.defineProperty(navigator,'modelContext',{configurable:true,value:{
    registerTool(tool){registry.set(tool.name,tool)}
  }})
  const opened=Promise.withResolvers()
  const puzzle=puzzles.find(p=>p.theme==='Mate en 1')
  const fen=traceLine(puzzle,[puzzle.moves[0]]).b.fen()
  const view={tab:'openings',guessing:false,fen,startFen:fen,moves:[],ply:0}
  const io={loadExplorer:async()=>options=>{
    options.onPosition(view)
    opened.resolve(options)
    return {close:()=>options.onClose()}
  }}
  const app=academy({lessons,puzzles,initialMode:'play',render:()=>{},io})
  const stop=registerTutor(app.bridge)
  t.after(()=>{
    stop()
    app.dispose()
    if(previous) Object.defineProperty(navigator,'modelContext',previous)
    else delete navigator.modelContext
    delete globalThis.location
  })
  const tool=registry.get('chess_get_position')
  assert.match(tool.description,/historical games/)
  const read=tool.execute
  const start=await read({})
  const {version}=start
  assert.equal(start.fen,standard)
  const stats=await registry.get('chess_get_progress').execute({})
  const info=await read({version,explore:'position'})
  assert.equal(info.total,data.masterGames.length)
  assert.equal(info.moves.reduce((n,m)=>n+m.count,0),info.total)
  for(const m of info.moves) {
    assert.equal(m.white+m.draws+m.black,m.count)
    assert.ok(start.legalMoves.includes(m.uci))
    assert.equal(traceLine({fen:standard},[m.uci]).san[0],m.san)
  }
  assert.match(info.scope,/Local library only/)
  assert.ok(info.lessons.some(l=>l.title===lessons.find(x=>l.id===x.id)?.title))
  const query=await read({version,explore:'library',query:'Morphy 1858'})
  const ref=query.games.find(g=>g.id==='morphy-opera-1858')
  assert.match(ref.title,/Opera/)
  const {game}=await read({version,explore:'game',query:ref.id})
  assert.equal(game.san.at(-1),'Rd8#')
  assert.equal(game.san[2],'Nf3')
  for(const moment of game.moments) {
    assert.equal(moment.san,game.san[moment.ply])
    assert.equal(moment.uci,game.moves[moment.ply])
  }
  const result=await read({version,explore:'openings',query:'C60'})
  assert.deepEqual(result.openings[0].san,['e4','e5','Nf3','Nc6','Bb5'])
  assert.deepEqual(await read({}),start)
  assert.deepEqual(await registry.get('chess_get_progress').execute({}),stats)
  app.dispatch('explore','openings')
  const dialog=await opened.promise
  const visible=await read({})
  assert.notEqual(visible.version,version)
  assert.equal(visible.fen,fen)
  await assert.rejects(read({version,explore:'library'}),/out of date/)
  const related=await read({version:visible.version,explore:'position'})
  assert.deepEqual(related.puzzles.find(p=>p.id===puzzle.id),
    {id:puzzle.id,rating:puzzle.rating,theme:'Mate in 1',step:1})
  dialog.onPosition({...view,tab:'guess'})
  await assert.rejects(read({version:visible.version,explore:'game',query:ref.id}),/guess moves/)
  dialog.onClose()
  const restored=await read({})
  assert.notEqual(restored.version,version)
  assert.equal(restored.fen,start.fen)
  await assert.rejects(read({version:visible.version,explore:'position'}),/out of date/)
})
