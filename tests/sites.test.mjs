import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {previewSites} from '../sites-local.mjs'
import {apply,dailyLimit,invitationLimits} from '../server/sites-store.mjs'
import {invitationBuckets} from '../server/sites-worker.mjs'
import {updateRoomGame} from '../dist/room-game.js'

const secret=()=>randomBytes(32).toString('hex')

test('Sites real local · Worker compilado, D1, WebSocket y navegador sin cuentas',{timeout:165000},async t=>{
  const {mf,db,url,artifacts,directory}=await previewSites()
  const sockets=[]
  t.after(async()=>{
    for(const ws of sockets) ws.close()
    await mf.dispose()
    for(const folder of [directory,artifacts.directory]) await rm(folder,{recursive:true,maxRetries:4,force:true})
  })
  const {origin}=url
  const a=secret(),b=secret(),c=secret()
  let gets=0,posts=0,frames=0
  async function req(key,path='',body,status=200,extra={}) {
    const method=body?'POST':'GET'
    if(body) posts++
    else gets++
    const r=await fetch(origin+'/api/rooms'+path,{method,headers:{'X-Player':key,
      'Content-Type':'application/json',Origin:origin,...extra},body:body?JSON.stringify(body):undefined})
    const text=await r.text()
    assert.equal(r.status,status,path+' '+text.slice(0,100))
    assert(![a,b,c,'whiteAckAt','position','blackAckAt'].some(item=>text.includes(item)))
    assert.match(r.headers.get('cache-control'),/no-store/)
    return JSON.parse(text)
  }
  async function socket(player,code) {
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/events',{origin})
    sockets.push(ws)
    await once(ws,'open')
    async function send(msg) {
      const res=new Promise((resolve,reject)=>{
        const closed=status=>{clearTimeout(timer);reject(Error('WebSocket closed '+status+' after '+frames+' frames'))}
        const timer=setTimeout(()=>reject(Error('WebSocket timed out after '+frames+' frames')),14000)
        ws.once('close',closed)
        ws.once('message',data=>{clearTimeout(timer);ws.off('close',closed);resolve(data)})
      })
      ws.send(JSON.stringify(msg))
      const data=await res
      frames++
      const text=data.toString()
      assert(!text.includes(player))
      return JSON.parse(text)
    }
    const first=await send({code,player,revision:0,protocol:2})
    assert.equal(first.type,'room')
    assert.equal(first.batch,1)
    return {send,first:first.room,watch:()=>send({type:'watch'})}
  }
  const tally=()=>db.prepare('SELECT sum(created) AS made,sum(started) AS begun,sum(finished) AS done FROM chess_daily').first()
  await t.test('La edición sin conexión solo carga recursos estáticos, con el motor bajo demanda',async()=>{
    assert.match(await (await fetch(origin)).text(),/name="chess-rooms" content="sites"/)
    const offline=await readFile(join(artifacts.client,'offline-list.js'),'utf8')
    assert(!offline.includes('/api/'))
    assert(!offline.includes('_headers'))
    const immutable=artifacts.resources.filter(name=>/^(module|asset)-/.test(name))
    for(const extension of ['js','svg','woff2','css','json']) {
      const name=immutable.find(asset=>asset.endsWith('.'+extension))
      assert.ok(name)
      const r=await fetch(origin+'/'+name)
      assert.equal(r.status,200)
      assert.match(r.headers.get('cache-control'),/immutable/)
      await r.arrayBuffer()
    }
    for(const path of ['/','/sw.js','/offline-list.js','/credits']) {
      const r=await fetch(origin+path)
      assert.ok(!r.headers.get('cache-control')?.includes('immutable'))
      await r.arrayBuffer()
    }
    assert(offline.includes('vendor/stockfish.wasm'))
    assert.equal((await fetch(origin+'/server/index.js')).status,404)
    assert.equal((await fetch(origin+'/drizzle/0000_chess.sql')).status,404)
    assert.equal((await fetch(origin+'/api/rooms')).status,403)
    await req(a,'',null,403,{Origin:'https://otro.invalid'})
    await req(a,'',{color:'x'},400)
    assert.equal((await req(c,'/ABC234/join',{},404)).error,'not_found')
  })
  await t.test('Dos plazas completan 80 medias jugadas y dos acuses simultáneos',async()=>{
    gets=posts=0
    await req(a);await req(b)
    const {code}=await req(a,'',{color:'w'})
    const w=await socket(a,code)
    assert.equal(w.first.state,'waiting')
    const pendingJoin=w.send('listen')
    const joined=await req(b,'/'+code+'/join',{})
    const black=await socket(b,code)
    assert.equal(black.first.color,'b')
    assert.equal((await pendingJoin).room.state,'active')
    assert.deepEqual(await w.watch(),{type:'unchanged'})
    let board=updateRoomGame(null,joined),seed=427
    for(let i=0;i<80;i++) {
      const [actor,other]=i%2?[black,w]:[w,black]
      const choices=board.b.moves({verbose:true}).filter(m=>!m.san.endsWith('#'))
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const m=choices[seed%choices.length]
      const res=await actor.send({type:'action',id:i+1,action:'move',body:{revision:2+i,uci:m.from+m.to+(m.promotion??'')}})
      assert.equal(res.type,'result')
      assert.equal(res.room?.revision,i+3,res.error)
      const otherView=await other.watch()
      assert.deepEqual(res.room.moves,otherView.room.moves)
      board=updateRoomGame(board,i%2?res.room:otherView.room)
    }
    const result=await w.send({type:'action',id:82,action:'resign',body:{revision:82}})
    assert.equal(result.room.result,'0-1')
    assert.equal((await black.watch()).room.result,'0-1')
    const ack=key=>req(key,'/'+code+'/ack',{revision:83})
    await Promise.all([ack(a),ack(b)])
    assert.deepEqual([gets,posts,sockets.length],[2,4,2])
    t.diagnostic(JSON.stringify({gets,posts,upgrades:sockets.length,frames}))
    assert.equal((await req(a)).pending.length,0)
    assert.equal((await req(b)).pending.length,0)
    const stored=await db.prepare('select * from chess_rooms where code=?').bind(code).first()
    assert(stored.white_ack && stored.black_ack)
    assert.equal(stored.expires-stored.updated,7*86400000)
    assert(!JSON.stringify(stored).includes(a))
    assert.deepEqual(await tally(),{made:1,begun:1,done:1})
  })
  await t.test('Carreras de entrada, jugadas simultáneas, tercero, tablas y caducidad',async()=>{
    const {code}=await req(a,'',{color:'w'})
    const path='/'+code
    const join=async key=>{
      const r=await fetch(origin+'/api/rooms'+path+'/join',{method:'POST',
        headers:{'X-Player':key,'Content-Type':'application/json',Origin:origin},body:'{}'})
      return r.status
    }
    const entrants=await Promise.all([join(b),join(c)])
    assert.deepEqual([...entrants].sort(),[200,409])
    const [guest,out]=entrants[0]===200?[b,c]:[c,b]
    await req(out,path,null,404)
    await req(out,path+'/resign',{revision:2},404)
    await req(guest,path+'/move',{revision:2,uci:'e7e5'},409)
    await req(a,path+'/move',{revision:2,uci:'e2e5'},422)
    const move=async uci=>(await fetch(origin+'/api/rooms'+path+'/move',{method:'POST',
      headers:{'X-Player':a,'Content-Type':'application/json',Origin:origin},body:JSON.stringify({revision:2,uci})})).status
    assert.deepEqual((await Promise.all([move('d2d4'),move('e2e4')])).sort(),[200,409])
    assert.equal((await req(a,path)).moves.length,1)
    await req(guest,path+'/move',{revision:3,uci:'e7e5'})
    await req(guest,path+'/offer',{revision:4})
    await req(a,path+'/accept',{revision:5})
    assert.deepEqual(await tally(),{made:2,begun:2,done:2})
    assert.equal((await req(a)).pending.length,1)
    await db.prepare('UPDATE chess_rooms SET expires=0 WHERE code=?').bind(code).run()
    await req(a,path,null,404)
    assert.equal((await req(a)).pending.length,0)
    await req(c,'',{color:'random'})
    assert.equal(await db.prepare('SELECT 1 FROM chess_rooms WHERE code=?').bind(code).first(),null)
  })
  await t.test('Una clase de 45 en la misma red, tope por plaza y límite diario atómico',async()=>{
    for(let i=0;i<45;i+=5) await Promise.all(Array.from({length:5},()=>req(secret(),'',{color:'b'})))
    const key=secret()
    for(let i=0;i<5;i++) await req(key,'',{color:'w'})
    assert.equal((await req(key,'',{color:'w'},409)).error,'room_limit')
    assert.equal((await req(key)).rooms.length,5)
    assert.equal((await tally()).made,53)
    const {code}=await req(a,'',{color:'w'})
    await db.prepare('UPDATE chess_daily SET created=? WHERE utc=?')
      .bind(dailyLimit,new Date().toISOString().slice(0,10)).run()
    assert.equal((await req(secret(),'',{color:'b'},429)).error,'quota')
    await req(b,'/'+code+'/join',{})
    await req(a,'/'+code+'/move',{revision:2,uci:'e2e4'})
    assert.equal((await req(b,'/'+code)).revision,3)
    assert.equal((await tally()).made,dailyLimit)
  })
  await t.test('La cuota UTC es independiente por red y por plaza. Solo cuentan invitaciones confirmadas',async()=>{
    const now=Date.now()+2*86400000
    const day=new Date(now).toISOString().slice(0,10)
    const create=async(ip,player=secret(),time=now)=>{
      const allowance=await invitationBuckets(ip,player,time)
      return apply(db,{action:'create',body:{color:'w'},player,allowance},time)
    }
    const quota=key=>db.prepare('SELECT created FROM chess_invites WHERE utc=? AND bucket=?').bind(day,key).first('created')
    const ip='2001:db8:0:1::1',different='2001:db8:0:2::1'
    const [net,p]=await invitationBuckets(ip,a,now)
    assert.equal((await invitationBuckets('2001:db8:0:1:abcd::2',b,now))[0],net)
    assert.notEqual((await invitationBuckets(different,b,now))[0],net)
    assert.notEqual((await invitationBuckets(ip,a,now+86400000))[1],p)
    const insert=(key,n)=>db.prepare('INSERT INTO chess_invites VALUES(?,?,?)').bind(day,key,n).run()
    await insert(net,invitationLimits.network-1)
    await insert(p,invitationLimits.player-1)
    const race=await Promise.allSettled([create(ip,a),create(ip,a)])
    assert.equal(race.filter(result=>result.status==='fulfilled').length,1)
    assert.equal(race.find(result=>result.status==='rejected').reason.message,'create_limit')
    const {code}=race.find(result=>result.status==='fulfilled').value
    await assert.rejects(create(different,a),/create_limit/)
    await assert.rejects(create(ip,b),/create_limit/)
    assert.equal(await quota(net),invitationLimits.network)
    assert.equal(await quota(p),invitationLimits.player)
    assert.equal(await quota((await invitationBuckets(ip,b,now))[1]),null)
    await create(different,b)
    assert.equal((await apply(db,{player:b,action:'join',code,body:{}},now)).state,'active')
    assert.equal(await db.prepare('SELECT created FROM chess_daily WHERE utc=?').bind(day).first('created'),2)
    await create(ip,a,now+86400000)
    assert.equal(await quota(net),null)
    assert.equal(await quota(p),null)
  })
})
