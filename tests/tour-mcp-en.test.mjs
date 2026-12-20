import {test} from 'node:test'
import assert from 'node:assert/strict'

test('A dynamically inserted tour blocks WebMCP in English even without an observer',async t=>{
  globalThis.location=new URL('https://academy.example/?lang=en')
  const {registerTutor}=await import('../dist/mcp.js')
  let open=false
  const tools=new Map()
  globalThis.document={
    querySelector:selector=>selector==='dialog#tour[open]'&&open?{open:true}:null,
    modelContext:{registerTool(tool){tools.set(tool.name,tool.execute)}}
  }
  const close=registerTutor({read:()=>({version:'v',mode:'progress'}),status(){}})
  t.after(()=>{close();delete globalThis.document;delete globalThis.location})
  const position=tools.get('chess_get_position')
  open=true
  await assert.rejects(position({}),/tour interrupts external assistance/)
  open=false
  assert.equal((await position({})).mode,'progress')
})
