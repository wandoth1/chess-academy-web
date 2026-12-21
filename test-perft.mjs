// Compara dos generadores independientes sin red ni motores instalados.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Chess} from './dist/vendor/chess.js'
import {lessons} from './dist/lessons.js'

const puzzles=JSON.parse(readFileSync('./dist/puzzles.json'))
import vm from 'node:vm'
let listener=null
const api={importScripts(){},location:new URL("https://example.invalid/vendor/stockfish.js"),performance, TextDecoder,TextEncoder, console,WebAssembly,setTimeout,clearTimeout,onmessage:null,
postMessage(s){if(listener)listener(s)},fetch:async()=>new Response(readFileSync('./dist/vendor/stockfish.wasm'),{headers:{'Content-Type':'application/wasm'}})}
api.self=api
vm.runInNewContext(readFileSync('./dist/vendor/stockfish.js','utf8'),api)
const push=m=>api.onmessage({data:m})
const until=(cmd,end)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error(cmd)),30000)
  const lines=[]
  listener=line=>{
   lines.push(line)
   if(line.startsWith(end)){clearTimeout(timer);listener=null;resolve(lines)}
  }
  push(cmd)
})
await until('uci','uciok')
await until('isready','readyok')

const examples=[
 ["start",new Chess().fen(),4,197281],
 ["Kiwipete","r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",3,97862],
 ["3","8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",5,674624],
 ["4","r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",4,422333],
 ["5","rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",3,62379],
 ["6","r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10",3,89890],
 ["ep-pin","8/8/8/8/k2Pp2Q/8/8/3K4 b - d3 0 1",1,6],
 ["ep-diag","8/8/8/8/1k1Pp2B/8/8/4K3 b - d3 0 1",4],
 ["promo","n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1",4,182838],
 ["castle","r3k2r/1P4P1/8/8/8/8/1p4p1/R3K2R w KQkq - 0 1",3]]
for(const [id,fen,d,ref] of examples){
 const b=new Chess(fen)
 const nodes=b.perft(d)
 push('position fen '+fen)
 const lines=await until('go perft '+d,'Nodes searched')
 const engine=Number(lines.at(-1).match(/[0-9]+/)[0])
 assert.equal(nodes,engine,id)
 if(ref!==undefined) assert.equal(nodes,ref,id)
 console.log(id,'perft',d,nodes)
}

let n=0,total=0
async function verify(b) {
 const fen=b.fen()
 const expected=b.moves({verbose:true}).map(m=>m.lan).sort()
 push('position fen '+fen)
 const lines=await until('go perft 1','Nodes searched')
 const actual=lines.filter(x=>/^[a-h][1-8][a-h][1-8][qrbn]?:/.test(x)).map(x=>x.split(':')[0]).sort()
 if(actual.join()!==expected.join())throw Error('Diff '+fen+' '+JSON.stringify(lines.slice(0,4)))
 n++;total+=actual.length
}
for(const l of lessons) {
 const b=new Chess(l.fen)
 for(const s of l.steps) {
  await verify(b)
  b.move(s.answer)
  if(s.reply)b.move(s.reply)
 }
}
for(const p of puzzles) {
 const b=new Chess(p.fen)
 b.move(p.moves[0])
 for(let i=1;i<p.moves.length;i+=2){
    await verify(b)
    b.move(p.moves[i])
    if(p.moves[i+1])b.move(p.moves[i+1])
 }
}
const lessonTurns=lessons.reduce((sum,l)=>sum+l.steps.length,0)
assert.equal(lessonTurns,755)
assert.equal(n,lessonTurns+2394)
console.log(n,'turnos y',total,'jugadas legales coinciden con Stockfish.')
