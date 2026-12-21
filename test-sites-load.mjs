// End-to-end local load, never accepts a remote URL. The two sockets can
// land on unrelated isolates, so a watch must find the other player's move
// via the database, independent of in-memory presence.
import {previewSites} from './sites-local.mjs'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {WebSocket} from 'ws'

const games=Number(process.argv[2]??50)
if(!Number.isInteger(games)||games<1||games>55) throw Error('Usa de 1 a 55 partidas por red')
const reviews=Math.min(10,games)
const {url:{origin},mf,db,directory,artifacts}=await previewSites()
const sockets=[],rooms=[]
let http=0,frames=0
async function parallel(values,callback) {
  const iterator=values.values()
  await Promise.all(Array.from({length:5},async()=>{for(const value of iterator) await callback(value)}))
}
async function request(secret,route,body) {
  http++
  const response=await fetch(origin+'/api/rooms'+route,{method:'POST',headers:{
    Origin:origin,'Content-Type':'application/json','X-Player':secret},body:JSON.stringify(body)})
  assert.equal(response.status,200)
  return response.json()
}
async function connect(player,code,result) {
  const socket=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/'+(result?'review':'events'),{origin})
  sockets.push(socket)
  await once(socket,'open')
  async function send(frame) {
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),15000)
    try {
      const receive=once(socket,'message',{signal:controller.signal})
      socket.send(JSON.stringify(frame))
      frames++
      const [raw]=await receive
      return JSON.parse(raw.toString())
    } finally {clearTimeout(timeout)}
  }
  if(result) {
    const first=await send({code,player,revision:result.revision,createdAt:result.createdAt,protocol:1})
    assert.equal(first.type,'review')
    assert.equal(first.version,0)
    return send
  }
  const first=await send({code,player,revision:0,protocol:2})
  assert.equal(first.room.state,'active')
  return send
}
try {
  const start=Date.now()
  await parallel(Array.from({length:games}),async()=>{
    const [white,black]=[randomBytes(32).toString('hex'),randomBytes(32).toString('hex')]
    const {code}=await request(white,'',{color:'w'})
    await request(black,'/'+code+'/join',{})
    rooms.push({code,white,black})
  })
  const lobbyMs=Date.now()-start
  await parallel(rooms,async room=>{
    room.w=await connect(room.white,room.code)
    room.b=await connect(room.black,room.code)
  })
  const begins=Date.now()
  for(const [i,uci] of ['e2e4','e7e5','g1f3','b8c6'].entries()) {
    await parallel(rooms,async({w,b,code})=>{
      const [actor,other]=i%2?[b,w]:[w,b]
      const {room}=await actor({type:'action',id:i+1,action:'move',body:{revision:2+i,uci}})
      const next=await other({type:'watch'})
      assert.equal(next.room.code,code)
      assert.equal(next.room.revision,3+i)
      assert.deepEqual(next.room.moves,room.moves)
      assert.equal(next.room.moves.at(-1),uci)
    })
  }
  const batchMs=Date.now()-begins
  const persisted=await db.prepare("SELECT count(*) AS n FROM chess_rooms WHERE revision=6 AND state='active'").first()
  assert.equal(persisted.n,games)
  const totals=await db.prepare('SELECT sum(created) AS made,sum(started) AS begun FROM chess_daily').first()
  assert.deepEqual(totals,{made:games,begun:games})
  assert.equal(http,2*games)
  // Both players enter the study of their own game and alternate edits.
  // No think time or simulated polling. Scheduler tests cover idle time.
  const started=Date.now()
  await parallel(rooms.slice(0,reviews),async({w,b,code,white,black})=>{
    const {room}=await w({type:'action',id:10,action:'resign',body:{revision:6}})
    assert.equal(room.result,'0-1')
    assert.equal((await b({type:'watch'})).room.state,'finished')
    const pair=await Promise.all([connect(white,code,room),connect(black,code,room)])
    for(let i=0;i<30;i++) {
      const frame={ply:4,line:[],marks:i%2?[]:['d4'],arrows:[]}
      const ack=await pair[i%2]({type:'edit',frame,version:i})
      assert.equal(ack.type,'ack')
      assert.equal(ack.version,i+1)
      const reply=await pair[1-i%2]('w')
      assert.deepEqual(reply,{...ack,type:'review'})
      assert.deepEqual(reply.frame,frame)
    }
    assert.equal(await pair[0]('w'),'u')
  })
  const saved=await db.prepare(`SELECT count(*) AS n FROM chess_review r JOIN chess_rooms g ON g.code=r.code
    WHERE r.version=30 AND g.revision=7 AND g.state='finished'`).first()
  assert.equal(saved.n,reviews)
  console.log({rooms:rooms.length,connections:sockets.length,admissions:http,moves:games*4,clientFrames:frames,
    persisted:persisted.n,lobbyMs,batchMs,reviews,edits:reviews*30,studyMs:Date.now()-started})
} finally {
  for(const socket of sockets) socket.close()
  await mf.dispose()
  for(const folder of [directory,artifacts.directory]) await rm(folder,{recursive:true,maxRetries:4,force:true})
}
