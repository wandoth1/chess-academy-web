// Isolated simulation of the per-game objects, separate from HTTP admission
// tests. No network target, account or load against someone else's service.
import {randomBytes,createHash} from 'node:crypto'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {alphabet} from './server/room-rules.mjs'
import {simulate} from './edge-local.mjs'

const count=Number(process.argv[2]??200)
if(!Number.isInteger(count)||count<1||count>250) throw Error('Usa de 1 a 250 partidas')
const output=fileURLToPath(new URL('./outputs/',import.meta.url))
await mkdir(output,{recursive:true})
const directory=await mkdtemp(join(output,'edge-load-'))
const mf=simulate({directory})
const games=[]
const digest=value=>createHash('sha256').update(value).digest('hex')
const began=performance.now()
const ms=()=>Math.round(performance.now()-began)
const sockets=[]
let frames=0
async function parallel(items,fn) {
  const remaining=items.values()
  await Promise.all(Array.from({length:6},async()=>{
    for(const item of remaining) await fn(item)
  }))
}
async function connect(stub,code,player) {
  const ws=(await stub.fetch('https://internal/',{headers:{Upgrade:'websocket'}})).webSocket
  const queue=[]
  let resume,closed
  sockets.push(ws)
  ws.addEventListener('close',e=>{closed=e.code;resume?.()})
  ws.addEventListener('message',e=>{
    frames++
    queue.push(JSON.parse(e.data))
    resume?.()
  })
  async function next() {
    if(!closed && !queue.length) await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('WebSocket timeout '+code+' at '+games.length+' rooms')),12000)
      resume=()=>{clearTimeout(timer);resume=null;resolve()}
    })
    if(!queue.length) throw Error('Socket closed '+closed+' at '+games.length+' rooms')
    return queue.shift()
  }
  ws.accept()
  ws.send(JSON.stringify({protocol:2,code,player:player.toString('hex'),revision:2}))
  const snapshot=await next()
  assert.equal(snapshot.room.code,code)
  return {next,send:frame=>ws.send(JSON.stringify(frame))}
}
try {
  const ns=await mf.getDurableObjectNamespace('GAMES')
  await parallel(Array.from({length:count},(_,i)=>i),async i=>{
    const code='AAAA'+alphabet[i>>5]+alphabet[i&31]
    const stub=ns.get(ns.idFromName(digest(code)))
    const seats=[randomBytes(32),randomBytes(32)]
    for(const [j,action] of ['create','join'].entries()) {
      const res=await stub.fetch('https://internal/',{method:'POST',
        body:JSON.stringify({code,action,player:digest(seats[j]),body:j?{}:{color:'w'}})})
      assert.equal(res.status,200)
      await res.json()
    }
    const a=await connect(stub,code,seats[0])
    const b=await connect(stub,code,seats[1])
    assert.equal((await a.next()).online,true)
    games.push({a,b,code})
  })
  console.log(count+' salas activas, '+sockets.length+' conexiones en '+ms()+' ms')
  const baseline=frames
  await delay(26000)
  assert.equal(frames,baseline,'Actividad inesperada en reposo')
  const start=ms()
  for(const [id,uci] of ['e2e4','e7e5','g1f3','b8c6'].entries()) {
    await parallel(games,async({a,b,code})=>{
      const actor=id%2?b:a
      const other=id%2?a:b
      actor.send({type:'action',id:id+1,action:'move',body:{revision:id+2,uci}})
      const result=await actor.next(),snapshot=await other.next()
      assert.equal(result.type,'result')
      assert.equal(snapshot.type,'room')
      assert.equal(result.room.code,code)
      assert.equal(result.room.revision,id+3)
      assert.equal(snapshot.room.code,code)
      assert.deepEqual(result.room.moves,snapshot.room.moves)
      assert.equal(snapshot.room.moves.at(-1),uci)
    })
  }
  console.log(JSON.stringify({games:games.length,sockets:sockets.length,idleFrames:0,
    moves:count*4,receivedFrames:frames-baseline,moveBatchMs:ms()-start}))
} finally {
  for(const ws of sockets) ws.close(1000)
  await mf.dispose()
  await rm(directory,{force:true,recursive:true,maxRetries:3})
}
