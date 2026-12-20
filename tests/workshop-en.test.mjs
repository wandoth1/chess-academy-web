import {test} from 'node:test'
import assert from 'node:assert/strict'

// Each test file has its own language at module initialisation.
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=> 'en'}})
const {mountWorkshop}=await import('../dist/workshop.js')
const {laboratory}=await import('../dist/lab.js')
const {registerTutor}=await import('../dist/mcp.js')
const {standard}=await import('../dist/game.js')

class Element {
  dataset={}
  children=[]
  setAttribute(name,value){this[name]=value}
  append(node){this.children.push(node)}
  replaceChildren(...children){this.children=children}
}
function page(t) {
  t.after(()=>{delete globalThis.document;delete globalThis.Option})
  const elements=new Map()
  globalThis.document={createElement:()=>new Element()}
  globalThis.Option=class {constructor(text,value){this.text=text;this.value=value}}
  return {querySelector(s){
    if(!elements.has(s)) elements.set(s,new Element())
    return elements.get(s)
  }}
}

test('English workshop instructions, accessible square labels and international SAN',t=>{
  const root=page(t)
  mountWorkshop(root)
  const get=root.querySelector
  const cell=sq=>get('.lab-board').children.find(c=>c['aria-label'].startsWith(sq))
  assert.match(root.innerHTML,/Predict the reply/)
  assert.match(root.innerHTML,/Defend the other side/)
  get('select').value='3'
  get('select').onchange()
  assert.match(get('.lab-line').textContent,/Scholar’s mate · White · After Nf6/)
  assert.equal(cell('h5')['aria-label'],'h5, White queen')
  cell('h5').onclick()
  assert.equal(cell('f7')['aria-label'],'f7, Black pawn, target')
  cell('f7').onclick()
  assert.match(get('.lab-line').textContent,/Qxf7#/)
  get('.advance').onclick()
  assert.match(get('.lab-line').textContent,/Black · Before the mistake/)
  cell('g8').onclick()
  cell('h6').onclick()
  assert.match(get('.lab-line').textContent,/Nh6 prevents immediate mate. If Qxf7\+, you can play Nxf7/)
})

test('English laboratory keeps the submitted UCI moves and shows SAN',t=>{
  const root=page(t)
  let answer
  const state={fen:standard,version:'v2',board:{flipped:false},historyKeys:[standard.split(' ').slice(0,4).join(' ')]}
  laboratory(root,state,{evaluate:value=>answer=value})
  const get=root.querySelector
  assert.match(root.innerHTML,/Try up to 12 moves/)
  assert.match(get('.lab-line').textContent,/White to move/)
  get('select').value='g1f3'
  get('form').onsubmit({preventDefault(){},stopPropagation(){}})
  assert.equal(get('.lab-line').textContent,'Nf3 · Black to move')
  get('.evaluate').onclick()
  assert.deepEqual(answer,{version:'v2',moves:['g1f3']})
  laboratory(root,state,{replay:{fen:standard,line:['e2e4','e7e5'],played:'e2e4',answer:'g1f3'}})
  for(const label of ['Your game','A possible reply','Your solution from the starting position']) {
    get('.evaluate').onclick()
    assert.ok(get('.lab-line').textContent.startsWith(label))
  }
})

test('All nine English WebMCP tools preserve schemas and checks on unfinished activities',async t=>{
  page(t)
  const tools=new Map()
  document.modelContext={registerTool(tool){tools.set(tool.name,tool)}}
  const state={fen:standard,mode:'puzzles',version:'v1',canMove:true,complete:false}
  const stop=registerTutor({read:()=>state,status(){}})
  t.after(stop)
  assert.equal(tools.size,9)
  for(const tool of tools.values()) {
    assert.match(tool.description,/^(Read|Check|Study|Highlight|Ask|Show) /)
    if(tool.inputSchema.properties.version)
      assert.equal(tool.inputSchema.properties.version.description,'Exact version returned by chess_get_position.')
    assert.equal(tool.inputSchema.additionalProperties,false)
  }
  const tryLine=tools.get('chess_try_line')
  await assert.rejects(tryLine.execute({version:'v0',moves:['g1f3']}),/out of date/)
  await assert.rejects(tryLine.execute({version:'v1',moves:['g1f3']}),/Finish the activity/)
  await assert.rejects(tryLine.execute({version:'v1',moves:['Nf3']}),/Invalid parameters/)
  state.complete=true
  const result=await tryLine.execute({version:'v1',moves:['g1f3']})
  assert.deepEqual(result.san,['Nf3'])
  assert.equal(state.fen,standard)
})
