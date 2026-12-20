import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// The language in the URL must work even when browser storage is disabled.
globalThis.location=new URL('https://academy.example/?lang=en')
Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('disabled')}})
const {academy}=await import('../dist/academy.js')
const {registerTutor}=await import('../dist/mcp.js')
const {trainerPanel}=await import('../dist/trainer-panel.js')
const {compareMoves}=await import('../dist/coach.js')
const {lessons}=await import('../dist/lessons.js')
const {rivals,newMatch}=await import('../dist/sessions.js')
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))

test('WebMCP presents English progress and the real coaching panel keeps the locale without storage',async t=>{
  const tools=new Map()
  globalThis.document={modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}}
  let state
  const app=academy({lessons,puzzles,render:s=>{state=s}})
  const close=registerTutor(app.bridge)
  t.after(()=>{close();delete globalThis.document})
  const stats=await tools.get('chess_get_progress')({})
  assert.ok(stats.themes.some(t=>t.theme==='Pin'))
  assert.ok(stats.themes.some(t=>t.theme==='Double attack'))
  const keys=new Set(puzzles.map(p=>p.theme))
  assert.equal(stats.themes.length,keys.size)
  assert.ok(stats.themes.every(t=>!keys.has(t.theme)))
  assert.ok(state.stats.themes.every(t=>keys.has(t.theme)))
  app.dispatch('newGame',{color:'w',level:8})
  app.dispatch('trainerOpen')
  const html=trainerPanel(state,{icon:()=>'',esc:String,uiButton:()=>'',linkButton:(k,label)=>label})
  assert.match(html,/Starting position.+You play White.+Your turn.+Analyse position/s)
  assert.match(html,/credits\.html\?lang=en/)
  assert.match((await tools.get('chess_get_position')({})).goal,/Practice game/)
  for(const id of [1,2,8,9]) {
    const game=newMatch({color:'b',level:id})
    assert.equal(game.status,rivals[id-1]+' to move')
    assert.equal(game.b.getHeaders().White,rivals[id-1])
  }
})

test('The move explanation and note agree about the source of a discovered check',async t=>{
  const fen='3k4/8/8/8/8/8/3B4/3R2K1 w - - 0 1'
  const tools=new Map()
  globalThis.document={modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}}
  const close=registerTutor({read:()=>({mode:'play',version:'1',color:'w',fen}),status(){}})
  t.after(()=>{close();delete globalThis.document})
  const result=await tools.get('chess_study_move')({version:'1',move:'d2e3'})
  assert.equal(result.san,'Be3+')
  assert.match(result.explanation,/bishop moves from d2 to e3\. The rook on d1 gives check/)
  assert.match(result.note,/rook on d1 gives check/)
})

test('Both comparison layers use international SAN and label the Black perspective',async()=>{
  const fen='r1b1k2r/pppp2pp/5P2/2b5/1qB5/8/PPPN1QPP/R1B2RK1 b kq - 0 11'
  const engine={async search(fen,{searchmove,nodes}) {
    const expected=searchmove==='c5f2'
    return {bestmove:searchmove,nodes,depth:16,score:{type:'cp',value:expected?128:-306},
      pv:expected?['c5f2','f1f2','g7f6']:['g7f6','f1e1','e8d8','e1e3']}
  }}
  const report=await compareMoves(engine,{fen,played:'g7f6',answer:'c5f2'})
  assert.match(report.simple,/You tried gxf6.+check with Re1\+.+The puzzle move is Bxf2\+.+queen/)
  assert.doesNotMatch(report.simple,/Kd8|Re3|[+−-]\d/)
  assert.match(report.detail,/Bxf2\+ Rxf2 gxf6.+gxf6 Re1\+ Kd8 Re3.+\+1\.28 for Black.+-3\.06 for Black/)
})
