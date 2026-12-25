import test from 'node:test'
import assert from 'node:assert/strict'
import {Engine} from '../dist/engine.js'
import {standard} from '../dist/game.js'

const tick=()=>new Promise(resolve=>setImmediate(resolve))

function setup(t) {
  const events=[],workers=[]
  const engine=new Engine()
  const original=Object.getOwnPropertyDescriptors(globalThis)
  t.after(()=>{
    engine.dispose()
    for(const key of ['Worker','document']) {
      if(original[key])Object.defineProperty(globalThis,key,original[key])
      else delete globalThis[key]
    }
  })
  globalThis.document=new EventTarget()
  document.addEventListener('stockfish-preparing',event=>events.push(event.detail))
  globalThis.Worker=class {
    commands=[]
    constructor() { workers.push(this) }
    postMessage(command) {
      this.commands.push(command)
      if(command==='isready')queueMicrotask(()=>this.reply('readyok'))
      if(command.startsWith('go '))queueMicrotask(()=>this.reply('bestmove e2e4'))
    }
    reply(data) { this.onmessage?.({data}) }
    terminate() {}
  }
  return {events,engine,workers}
}

test('Stockfish se prepara bajo demanda y solo hasta confirmar uciok',async t=>{
  const {events,engine,workers}=setup(t)
  await engine.search('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')
  assert.deepEqual(events,[])
  assert.equal(workers.length,0)
  const first=engine.search(standard)
  await tick()
  const worker=workers[0]
  assert.deepEqual(worker.commands,['uci'])
  worker.reply('id name Stockfish')
  assert.deepEqual(events,[true])
  worker.reply('uciok')
  assert.equal((await first).bestmove,'e2e4')
  assert.deepEqual(events,[true,false])
  assert.equal((await engine.search(standard)).bestmove,'e2e4')
  assert.equal(workers.length,1)
  assert.deepEqual(events,[true,false])
})

test('Un error de arranque y el cierre del motor retiran el aviso y permiten otro intento',async t=>{
  const {events,engine,workers}=setup(t)
  const failed=assert.rejects(engine.search(standard),/Stockfish/)
  await tick()
  workers[0].onerror()
  await failed
  assert.deepEqual(events,[true,false])
  const cancelled=assert.rejects(engine.search(standard),{name:'AbortError'})
  await tick()
  engine.dispose()
  await cancelled
  assert.deepEqual(events,[true,false,true,false])
  const retry=engine.search(standard)
  await tick()
  workers[2].reply('uciok')
  assert.equal((await retry).bestmove,'e2e4')
  assert.deepEqual(events,[true,false,true,false,true,false])
})
