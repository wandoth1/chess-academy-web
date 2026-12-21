import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'
import {edgeLimits} from '../edge-local.mjs'
import {newCode} from '../server/rooms.mjs'
import {Chess} from '../dist/vendor/chess.js'

// Inject only the platform base class. Exercise the real router, seat index,
// room logic, code generators and chess engine without sockets or real data.
const base='export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env}}'
const hooks=registerHooks({resolve(name,context,next) {
  return name==='cloudflare:workers'
    ?{url:'data:text/javascript,'+encodeURIComponent(base),shortCircuit:true}
    :next(name,context)
}})
const {default:worker,PlayerIndex,ChessRoom,randomCode}=await import('../server/edge-worker.mjs')
hooks.deregister()

const secret=n=>n.toString(16).padStart(64,'0')
const hash=value=>createHash('sha256').update(value).digest('hex')
const player=n=>hash(Buffer.from(secret(n),'hex'))

function fixture() {
  const calls=[],writes=[],reads=[],quotas={}
  const env={LOCAL_ONLY:'1'}
  for(const [name,limit] of Object.entries(edgeLimits)) {
    const counters=quotas[name]=new Map()
    env[name]={limit({key}){
      const count=(counters.get(key)??0)+1
      counters.set(key,count)
      return {success:count<=limit}
    }}
  }
  function binding(Actor,name) {
    const objects=new Map()
    return {objects,idFromName:id=>id,get(id) {
      if(!objects.has(id)) {
        const kv=new Map(),sockets=[]
        let alarm=null
        const storage={
          kv:{
            get(key){reads.push(key);return structuredClone(kv.get(key))},
            put(key,row){writes.push(key);kv.set(key,structuredClone(row))}
          },
          getAlarm(){return alarm},
          setAlarm(time){writes.push('alarm');alarm=time},
          deleteAlarm(){writes.push('deleteAlarm');alarm=null},
          deleteAll(){writes.push('deleteAll');kv.clear()}
        }
        const ctx={storage,blockConcurrencyWhile:fn=>fn(),getWebSockets:()=>sockets}
        const actor=new Actor(ctx,env)
        objects.set(id,{actor,sockets,storage,kv,fetch(url,options) {
          calls.push(name+':'+JSON.parse(options.body).action)
          return actor.fetch(new Request(url,options))
        }})
      }
      return objects.get(id)
    }}
  }
  env.PLAYERS=binding(PlayerIndex,'index')
  env.GAMES=binding(ChessRoom,'game')
  async function request(n,path='',body,status=200,host='127.0.0.1') {
    const req=new Request('http://'+host+'/api/rooms'+path,{
      headers:{'cf-connecting-ip':'127.0.0.1','x-player':secret(n),'content-type':'application/json'},
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
    })
    const response=await worker.fetch(req,env)
    const result=await response.json()
    assert.equal(response.status,status,path+' '+JSON.stringify(result))
    return result
  }
  const create=(n,status)=>request(n,'',{color:'w'},status)
  const join=(n,code,status)=>request(n,'/'+code+'/join',{},status)
  const game=code=>env.GAMES.get(hash(code))
  const index=n=>env.PLAYERS.get(player(n))
  function reset(){reads.length=writes.length=calls.length=0}
  return {env,quotas,request,create,join,game,index,calls,reads,writes,reset}
}

test('Both production generators use the full invitation alphabet in each of six positions',()=>{
  for(const generate of [newCode,randomCode]) {
    const sample=Array.from({length:1024},generate)
    for(const code of sample) assert.match(code,/^[A-HJ-NP-Z2-9]{6}$/)
    // Tolerate random collisions. A missing character, constant column,
    // truncated random byte or repeated half must not silently pass.
    assert.ok(new Set(sample).size>=1016)
    for(let i=0;i<6;i++) {
      assert.equal(new Set(sample.map(code=>code[i])).size,32)
      for(let j=0;j<i;j++) assert.ok(new Set(sample.map(code=>code[i]+code[j])).size>=500)
    }
  }
})

test('45 pupils share an IP while individual, per-action and global ceilings remain enforced',async()=>{
  const {request,env,quotas}=fixture()
  await request(1,'',null,403,'example.invalid')
  delete env.LOCAL_ONLY
  await request(1,'',null,403)
  env.LOCAL_ONLY='1'
  assert.equal(quotas.PEER.size,0)
  for(let n=1;n<=45;n++) assert.deepEqual(await request(n),{rooms:[],pending:[]})
  assert.equal(quotas.CLASSROOM.get('list:127.0.0.1'),45)
  assert.equal(quotas.ENTRY.size,45)
  quotas.ENTRY.set('list:'+player(1),35)
  await request(1)
  assert.equal((await request(1,'',null,429)).error,'rate_limit')
  quotas.CLASSROOM.set('list:127.0.0.1',89)
  await request(2)
  await request(3,'',null,429)
  await request(3,'',{color:'b'})
  quotas.PEER.set('127.0.0.1',300)
  await request(4,'',{color:'b'},429)
})

test('An unavailable code or an existing seat needs one room probe and no reservation',async()=>{
  const {request,create,join,reset,writes,calls,reads}=fixture()
  const waiting=await create(1)
  const cancelled=await create(1)
  await request(1,'/'+cancelled.code+'/cancel',{revision:1})
  const finished=await create(1)
  await join(2,finished.code)
  await request(2,'/'+finished.code+'/resign',{revision:2})
  const active=await join(2,waiting.code)
  const missing=['AAAAAA','BBBBBB','CCCCCC','DDDDDD'].find(c=>
    ![waiting.code,cancelled.code,finished.code].includes(c))
  for(const [code,status,error] of [[missing,404,'not_found'],[active.code,409,'full'],
    [cancelled.code,409,'cancelled'],[finished.code,409,'finished'],[active.code,200,undefined]]) {
    reset()
    const result=await join(status===200?2:3,code,status)
    assert.equal(result.error,error)
    if(status===200) assert.deepEqual(result,active)
    assert.deepEqual(calls,['index:join','game:probe'])
    assert.deepEqual(reads,['game'])
    assert.deepEqual(writes,[])
  }
})

test('Index reservations recover after a lost join reply and roll back a lost seat race',async()=>{
  const {request,create,join,game,reset,writes}=fixture()
  const {code}=await create(1)
  const stub=game(code),fetch=stub.fetch
  stub.fetch=async(url,options)=>{
    const response=await fetch(url,options)
    if(JSON.parse(options.body).action==='join') throw Error('reply lost after commit')
    return response
  }
  await join(2,code,503)
  stub.fetch=fetch
  assert.deepEqual((await request(2)).rooms,[await join(2,code)])
  const other=await create(1)
  const target=game(other.code),dispatch=target.fetch
  target.fetch=async(url,options)=>{
    if(JSON.parse(options.body).action==='join') {
      target.fetch=dispatch
      await join(4,other.code)
    }
    return dispatch(url,options)
  }
  assert.equal((await join(2,other.code,409)).error,'full')
  reset()
  assert.deepEqual((await request(2)).rooms.map(r=>r.code),[code])
  assert.deepEqual(writes,[])
})

test('Only verify capacity when needed, including old indexes, a fifth invite and a twentieth seat',async()=>{
  const {request,create,join,index,reset,calls}=fixture()
  const waiting=[]
  for(let i=0;i<5;i++) {
    reset()
    waiting.push(await create(1))
    assert.deepEqual(calls,['index:create','game:create'])
  }
  const old=index(1).kv.get('index')
  delete old.waiting
  assert.equal((await create(1,409)).error,'room_limit')
  await join(2,waiting[0].code)
  await create(1)
  for(let n=3;n<17;n++) {
    const invite=await create(n)
    reset()
    await join(1,invite.code)
    assert.deepEqual(calls,['index:join','game:probe','game:join'])
  }
  const extra=await create(17)
  assert.equal((await join(1,extra.code,409)).error,'room_limit')
  await request(2,'/'+waiting[0].code+'/resign',{revision:2})
  await join(1,extra.code)
  const list=await request(1)
  assert.equal(list.rooms.length,20)
  assert.equal(list.pending.length,1)
  assert.equal(list.pending[0].code,waiting[0].code)
})

test('Overlapping lists share reads, separate lists stay current, and cleanup cannot undo a reservation',async()=>{
  const {request,create,join,game,index,reset,calls,writes}=fixture()
  const {code}=await create(1)
  await join(2,code)
  const next=await create(1)
  await request(1,'/'+next.code+'/cancel',{revision:1})
  const stub=game(code)
  const original=stub.fetch
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  stub.fetch=async(...args)=>{
    started.resolve()
    await release.promise
    return original(...args)
  }
  reset()
  const list=()=>index(1).actor.fetch({json:()=>({action:'list',player:player(1)})})
  const a=list(),b=list()
  await started.promise
  const fresh=await create(1)
  release.resolve()
  const results=await Promise.all([a,b].map(async res=>(await res).json()))
  assert.deepEqual(results[0],results[1])
  assert.equal(calls.filter(action=>action==='game:listed').length,2)
  assert.deepEqual(writes.filter(key=>key==='index'),['index'])
  await request(1,'/'+code+'/move',{revision:2,uci:'e2e4'})
  const rows=(await request(1)).rooms
  assert.deepEqual(rows.find(r=>r.code===code).moves,['e2e4'])
  assert.ok(rows.some(r=>r.code===fresh.code))
})

test('A slow second room cannot hide a new move in a room that has already replied',async()=>{
  const {request,create,join,game,index}=fixture()
  const fast=await create(1),slow=await create(1)
  await join(2,fast.code)
  const blocker=game(slow.code),fetch=blocker.fetch
  const started=Promise.withResolvers(),release=Promise.withResolvers(),read=Promise.withResolvers()
  const first=game(fast.code),dispatch=first.fetch
  first.fetch=async(...args)=>{
    first.fetch=dispatch
    const response=await dispatch(...args)
    const json=response.json.bind(response)
    response.json=()=>{read.resolve();return json()}
    return response
  }
  blocker.fetch=async(...args)=>{
    blocker.fetch=fetch
    started.resolve()
    await release.promise
    return fetch(...args)
  }
  const older=request(1)
  await Promise.all([started.promise,read.promise])
  await request(1,'/'+fast.code+'/move',{revision:2,uci:'e2e4'})
  const newer=index(1).actor.fetch({json:()=>({action:'list',player:player(1)})})
  release.resolve()
  const [,list]=await Promise.all([older,newer.then(res=>res.json())])
  assert.deepEqual(list.rooms.find(r=>r.code===fast.code).moves,['e2e4'])
})

function socket(room) {
  let seat={since:Date.now()}
  const ws={readyState:1,messages:[],
    close(code){this.code=code;this.readyState=3},
    serializeAttachment(value){seat=structuredClone(value)},
    deserializeAttachment(){return structuredClone(seat)},
    send(message){this.messages.push(JSON.parse(message))}
  }
  room.sockets.push(ws)
  return ws
}
const greet=(room,ws,code,n)=>room.actor.webSocketMessage(ws,JSON.stringify({
  code,player:secret(n),protocol:2,revision:0
}))
const move=(room,ws,id,revision,uci)=>room.actor.webSocketMessage(ws,JSON.stringify({
  id,type:'action',action:'move',body:{revision,uci}
}))

test('A WS move reads and writes one game and performs one chess move, regardless of earlier moves',async t=>{
  const {create,join,game,reset,reads,writes,calls}=fixture()
  const {code}=await create(1)
  await join(2,code)
  const room=game(code),white=socket(room),black=socket(room)
  await greet(room,white,code,1)
  await greet(room,black,code,2)
  const spy=t.mock.method(Chess.prototype,'move')
  const line=['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6','b5a4','g8f6','e1g1','f8e7',
    'f1e1','b7b5','a4b3','d7d6','c2c3','e8g8','h2h3','c6b8','d2d4','b8d7']
  for(const [i,uci] of line.entries()) {
    const [actor,other]=i%2?[black,white]:[white,black]
    reset()
    await move(room,actor,i+1,i+2,uci)
    assert.equal(actor.messages.at(-1).room.revision,i+3)
    assert.deepEqual(other.messages.at(-1).room.moves,line.slice(0,i+1))
    assert.deepEqual(reads,['game'])
    assert.deepEqual(writes,['game'])
    assert.deepEqual(calls,[])
    assert.equal(spy.mock.callCount(),i+1)
  }
  reset()
  await move(room,white,21,22,'a1a1')
  assert.equal(white.messages.at(-1).error,'illegal')
  assert.deepEqual(writes,[])
  assert.equal(spy.mock.callCount(),line.length)
  assert.deepEqual(room.kv.get('game').moves,line)
})

test('Eight pending greetings, four sockets per seat and 120 actions per minute are hard limits',async()=>{
  const {create,join,game,reset,reads,writes}=fixture()
  const {code}=await create(1)
  await join(2,code)
  const room=game(code)
  const waiting=Array.from({length:8},()=>socket(room))
  await assert.rejects(()=>room.actor.connect(),{status:429,message:'rate_limit'})
  for(const ws of waiting.slice(0,4)) {
    await greet(room,ws,code,1)
    assert.equal(ws.readyState,1)
  }
  await greet(room,waiting[4],code,1)
  assert.equal(waiting[4].code,1008)
  await greet(room,waiting[5],code,2)
  assert.equal(waiting[5].readyState,1)
  const first=waiting[0]
  first.serializeAttachment({...first.deserializeAttachment(),count:119})
  await move(room,first,1,2,'e2e4')
  assert.equal(first.messages.at(-1).room.revision,3)
  reset()
  await move(room,first,2,3,'d2d4')
  assert.equal(first.code,1008)
  assert.deepEqual(reads,[])
  assert.deepEqual(writes,[])
})

test('The shared room alarm closes only expired greetings and restores room expiry once idle',async t=>{
  const {create,game,reset,writes}=fixture()
  const {code,updatedAt}=await create(1)
  const room=game(code)
  const now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const live=socket(room)
  await greet(room,live,code,1)
  const late=socket(room),recent=socket(room)
  late.serializeAttachment({since:now-6000})
  recent.serializeAttachment({since:now-1000})
  reset()
  await room.actor.alarm()
  assert.equal(late.code,1008)
  assert.equal(live.readyState,1)
  assert.equal(recent.readyState,1)
  assert.equal(room.storage.getAlarm(),now+5000)
  await greet(room,recent,code,1)
  await room.actor.alarm()
  assert.equal(room.storage.getAlarm(),updatedAt+86400000)
  assert.deepEqual(writes,['alarm','alarm'])
})
