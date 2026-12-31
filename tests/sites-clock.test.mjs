import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {rm} from 'node:fs/promises'
import {WebSocket} from 'ws'
import {previewSites} from '../sites-local.mjs'
import {apply,spectatorLink,spectatorRead} from '../server/sites-store.mjs'
import {flagMargin} from '../dist/clock.js'
import {updateRoomGame} from '../dist/room-game.js'

const secret=()=>randomBytes(32).toString('hex')

test('Sites: relojes con D1 real, carreras, espectadores, salas antiguas y datos dañados',{timeout:165000},async t=>{
  const {mf,db,url,artifacts,directory}=await previewSites()
  const sockets=[]
  t.after(async()=>{
    for(const ws of sockets) ws.close()
    await mf.dispose()
    for(const folder of [directory,artifacts.directory]) await rm(folder,{recursive:true,maxRetries:4,force:true})
  })
  const {origin}=url
  const stored=code=>db.prepare('SELECT * FROM chess_rooms WHERE code=?').bind(code).first()
  const clockOf=async code=>JSON.parse((await stored(code)).data).clock
  const finished=async()=>(await db.prepare('SELECT coalesce(sum(finished),0) AS n FROM chess_daily').first()).n
  const T=Date.now()
  let seats=0

  // Direct access to the deployed store with an explicit server time.
  async function game(control='3+2') {
    const n=++seats,white='white'+n,black='black'+n
    const run=(player,action,now,body,more={})=>apply(db,{player,code,action,body,clocks:true,
      allowance:['net'+n,'player'+n],...more},now)
    let code
    code=(await run(white,'create',T,{color:'w',...(control?{clock:control}:{})})).code
    await run(black,'join',T+10,{})
    return {code,white,black,run,
      move:(player,revision,uci,now)=>run(player,'move',now,{revision,uci})}
  }
  async function started(control) {
    const g=await game(control)
    await g.move(g.white,2,'e2e4',T+100)
    await g.move(g.black,3,'e7e5',T+200)
    const view=await g.run(g.white,'read',T+1000)
    assert.equal(view.revision,5,'recibir la jugada arranca el reloj')
    return g
  }
  const deadline=T+1000+182_000

  await t.test('Recargas y pestañas simultáneas no reinician ni duplican el arranque',async()=>{
    const g=await game()
    await g.move(g.white,2,'e2e4',T+100)
    await g.move(g.black,3,'e7e5',T+200)
    assert.equal((await g.run(g.black,'read',T+5000)).clock.wait,55_200,'las negras no arrancan el reloj blanco')
    assert.equal((await clockOf(g.code)).since,T+60_200)
    await Promise.all([1,2,3].map(i=>g.run(g.white,'read',T+9000+i)))
    const since=(await clockOf(g.code)).since
    assert.ok(since>T+9000 && since<=T+9003)
    assert.equal((await stored(g.code)).revision,5)
    const later=await g.run(g.white,'read',since+60_000)
    assert.deepEqual([later.clock.w,later.clock.b],[122_000,182_000])
    assert.equal((await clockOf(g.code)).since,since)
  })

  await t.test('La jugada repetida o simultánea cuenta una sola vez',async()=>{
    const g=await started('3+2')
    const tries=await Promise.allSettled([1,2,3].map(()=>g.move(g.white,5,'g1f3',T+11_000)))
    assert.equal(tries.filter(r=>r.status==='fulfilled').length,1)
    assert.ok(tries.filter(r=>r.status==='rejected').every(r=>r.reason.message==='stale'))
    assert.equal((await clockOf(g.code)).w,182_000-10_000+2000)
    await assert.rejects(g.move(g.white,5,'g1f3',T+12_000),/stale/)
    await assert.rejects(g.move(g.white,6,'b1c3',T+12_000),/turn/)
    await assert.rejects(g.move(g.black,6,'b8b5',T+12_000),/illegal/)
    assert.equal((await clockOf(g.code)).w,174_000)
  })

  await t.test('Vencimiento: antes, justo, después y a la vez que una lectura',async()=>{
    const early=await started('3+2')
    assert.equal((await early.move(early.white,5,'g1f3',deadline-1)).state,'active')
    for(const offset of [0,1,60_000]) {
      const g=await started('3+2'),before=await finished()
      const late=await g.move(g.white,5,'g1f3',deadline+offset)
      assert.deepEqual([late.state,late.reason,late.result,late.moves.length,late.clock.w],
        ['finished','timeout','0-1',2,0])
      assert.equal(await finished(),before+1)
      updateRoomGame(null,late)
    }
    // Every late action returns the same result; none of them can change it.
    const g=await started('3+2'),before=await finished()
    const settled=await Promise.allSettled([
      g.move(g.white,5,'g1f3',deadline+2000),
      g.run(g.white,'resign',deadline+2000,{revision:5}),
      g.run(g.black,'resign',deadline+2000,{revision:5}),
      g.run(g.black,'offer',deadline+2000,{revision:5}),
      g.run(g.black,'read',deadline+2000),
      g.run(g.white,'list',deadline+2000)])
    // Whoever loses the race to store the result is told to refresh.
    for(const r of settled.slice(0,5)) if(r.status==='fulfilled')
      assert.deepEqual([r.value.result,r.value.reason,r.value.revision],['0-1','timeout',6])
    else assert.match(r.reason.message,/^(stale|state)$/)
    assert.ok(settled.slice(0,5).some(r=>r.status==='fulfilled'))
    const row=await stored(g.code)
    assert.deepEqual([row.state,row.revision,JSON.parse(row.data).moves.length,JSON.parse(row.data).result],
      ['finished',6,2,'0-1'])
    assert.equal(await finished(),before+1,'un solo final registrado')
    await assert.rejects(g.move(g.white,6,'g1f3',deadline+3000),/state/)
    // Inside the reading margin the pending move wins the race.
    const race=await started('3+2')
    const [read,moved]=await Promise.all([race.run(race.black,'read',deadline+flagMargin-2),
      race.move(race.white,5,'g1f3',deadline-1)])
    assert.equal(moved.state,'active')
    assert.equal(read.state,'active')
    // Past the margin only one of the two writes can apply.
    for(let i=0;i<5;i++) {
      const g=await started('3+2'),before=await finished()
      const [a,b]=await Promise.allSettled([g.run(g.black,'read',deadline+flagMargin),
        g.move(g.white,5,'g1f3',deadline-1)])
      const row=await stored(g.code)
      assert.equal(a.status,'fulfilled')
      assert.equal(row.revision,6)
      if(row.state==='finished') {
        assert.equal(JSON.parse(row.data).moves.length,2)
        assert.equal(await finished(),before+1)
        assert.ok(b.status==='rejected' || b.value.reason==='timeout')
      } else {
        assert.equal(JSON.parse(row.data).moves.length,3)
        assert.equal(a.value.moves.length,3)
      }
    }
  })

  await t.test('Varios espectadores ven relojes y vencimiento sin escribir la partida',async()=>{
    const g=await started('3+2')
    const hash='viewer-'+g.code
    await spectatorLink(db,g.white,g.code,hash,T+2000)
    const row=await stored(g.code)
    const seen=await Promise.all(Array.from({length:6},()=>spectatorRead(db,hash,T+31_000)))
    for(const view of seen) assert.deepEqual(view.clock,
      {control:'3+2',w:152_000,b:182_000,running:'w',wait:0})
    const gone=await Promise.all(Array.from({length:6},()=>spectatorRead(db,hash,deadline+flagMargin)))
    for(const view of gone) assert.deepEqual([view.state,view.reason,view.result,view.revision,view.clock.w],
      ['finished','timeout','0-1',6,0])
    assert.deepEqual(await stored(g.code),row,'la sala no cambia al observar')
    // The next player request stores exactly what the spectators saw.
    const player=await g.run(g.black,'read',deadline+flagMargin)
    assert.deepEqual([player.state,player.result,player.revision],['finished','0-1',6])
  })

  await t.test('El vencimiento recién caído es provisional para quien mira',async()=>{
    const g=await started('3+2'),hash='late-'+g.code
    await spectatorLink(db,g.white,g.code,hash,T+2000)
    const early=await spectatorRead(db,hash,deadline+flagMargin)
    assert.deepEqual([early.state,early.provisional,early.revision],['finished',true,6])
    // A move received in time and committed late replaces that guess.
    await g.move(g.white,5,'g1f3',deadline-100)
    const real=await spectatorRead(db,hash,deadline+flagMargin+1000)
    assert.deepEqual([real.state,real.revision,real.moves.length,real.provisional],['active',6,3,undefined])
    const h=await started('3+2'),other='settled-'+h.code
    await spectatorLink(db,h.white,h.code,other,T+2000)
    assert.equal((await spectatorRead(db,other,deadline+10_000)).provisional,undefined)
  })

  await t.test('Una oferta de tablas cruzada no descarta la jugada',async()=>{
    const g=await started('3+2')
    await g.run(g.black,'offer',T+2000,{revision:5})
    // White had not yet seen the offer and still sends revision 5.
    await assert.rejects(g.run(g.white,'resign',T+3000,{revision:5}),/stale/)
    await assert.rejects(g.move(g.white,4,'g1f3',T+3000),/stale/)
    const moved=await g.move(g.white,5,'g1f3',T+4000)
    assert.deepEqual([moved.moves.length,moved.revision,moved.offer],[3,7,undefined])
    // An ordinary old revision is still rejected.
    await assert.rejects(g.move(g.black,6,'b8c6',T+5000),/stale/)
    const u=await game(null)
    await u.move(u.white,2,'e2e4',T)
    await u.move(u.black,3,'e7e5',T)
    await u.run(u.black,'offer',T,{revision:4})
    await assert.rejects(u.move(u.white,4,'g1f3',T),/stale/)
  })

  await t.test('Una posición dañada con la bandera caída no bloquea la lista',async()=>{
    const good=await game('5+0'),bad=await started('3+2')
    await db.prepare(`UPDATE chess_rooms SET white=?,data=json_set(data,'$.position.fen','x') WHERE code=?`)
      .bind(good.white,bad.code).run()
    const row=await stored(bad.code)
    const list=await good.run(good.white,'list',deadline+60_000)
    assert.deepEqual([list.rooms.map(r=>r.code),list.skipped],[[good.code],1])
    await assert.rejects(good.run(good.white,'read',deadline+60_000,undefined,{code:bad.code}),/corrupt_room/)
    assert.deepEqual(await stored(bad.code),row)
  })

  await t.test('Cada primera jugada tiene cinco minutos y la partida se cierra sin resultado',async()=>{
    const limit=300_000
    // White never moves. The join is at T+10.
    const a=await game('3+0')
    const early=await a.run(a.white,'read',T+10+limit-1)
    assert.deepEqual([early.state,early.clock.opening,early.clock.running],['active',1,null])
    const closed=await a.run(a.black,'read',T+10+limit+flagMargin)
    assert.deepEqual([closed.state,closed.reason,closed.result,closed.clock.opening],['finished','inactive','*',undefined])
    // Black never answers: a late move closes the game instead of counting.
    const b=await game('3+0')
    await b.move(b.white,2,'e2e4',T+100)
    const late=await b.move(b.black,3,'e7e5',T+100+limit)
    assert.deepEqual([late.state,late.reason,late.result,late.moves],['finished','inactive','*',['e2e4']])
    // A move received in time counts, and the list closes an abandoned game.
    const c=await game('3+0')
    await c.move(c.white,2,'e2e4',T+100)
    const inTime=await c.move(c.black,3,'e7e5',T+100+limit-1)
    assert.deepEqual([inTime.state,inTime.moves.length,inTime.clock.opening],['active',2,undefined])
    const d=await game('3+0')
    const listed=await d.run(d.white,'list',T+10+limit+flagMargin)
    assert.deepEqual([listed.rooms.length,listed.pending[0].reason],[0,'inactive'])
    // An unchanged watch notices the deadline.
    const e=await game('3+0')
    const seen=await e.run(e.white,'read',T+20)
    const more={createdAt:seen.createdAt,last:seen.revision}
    assert.equal(await e.run(e.white,'watch',T+10+limit,undefined,more),null)
    assert.equal((await e.run(e.white,'watch',T+10+limit+flagMargin,undefined,more)).reason,'inactive')
    // Both players can replay the closed game. Without a clock nothing closes.
    assert.match(updateRoomGame(null,closed).status,/primera jugada|first move/)
    const u=await game(null)
    assert.equal((await u.run(u.white,'read',T+10+limit*10)).state,'active')
  })

  await t.test('Sin reloj y salas anteriores se comportan como antes',async()=>{
    const g=await game(null)
    await g.move(g.white,2,'e2e4',T+100)
    const view=await g.run(g.black,'read',T+30*86_400_000)
    assert.equal(view.state,'active')
    assert.equal(view.clock,undefined)
    assert.equal(view.revision,3)
    assert.ok(!('clock' in JSON.parse((await stored(g.code)).data)))
    assert.equal((await g.move(g.black,3,'e7e5',T+31*86_400_000)).moves.length,2)
    assert.equal(await g.run(g.white,'watch',T+31*86_400_000,undefined,
      {createdAt:T,last:4}),null)
  })

  await t.test('Un reloj dañado no se adivina ni bloquea las demás salas',async()=>{
    const good=await game('5+0'),bad=await game('5+0')
    await db.prepare(`UPDATE chess_rooms SET white=?,data=json_set(data,'$.clock.w',-5) WHERE code=?`)
      .bind(good.white,bad.code).run()
    const row=await stored(bad.code)
    await assert.rejects(good.run(good.white,'read',T+1000,undefined,{code:bad.code}),/corrupt_room/)
    await assert.rejects(good.run(good.white,'move',T+1000,{revision:2,uci:'e2e4'},{code:bad.code}),/corrupt_room/)
    const list=await good.run(good.white,'list',T+1000)
    assert.deepEqual([list.rooms.map(r=>r.code),list.skipped],[[good.code],1])
    assert.deepEqual(await stored(bad.code),row,'no se reescribe ni se borra')
  })

  await t.test('HTTP y WebSocket del Worker compilado: clientes antiguos, hora ajena y aviso de bandera',async()=>{
    const white=secret(),black=secret()
    async function req(key,path='',body,headers={}) {
      const res=await fetch(origin+'/api/rooms'+path,{method:body?'POST':'GET',
        headers:{'X-Player':key,Origin:origin,'Content-Type':'application/json',...headers},
        body:body?JSON.stringify(body):undefined})
      return {status:res.status,data:await res.json()}
    }
    assert.equal((await req(white,'',{color:'w',clock:'2+2'})).status,400)
    const {code}=(await req(white,'',{color:'w',clock:'3+2'})).data
    const old=await req(black,'/'+code+'/join',{})
    assert.deepEqual([old.status,old.data.error],[409,'clock'])
    assert.equal((await stored(code)).state,'waiting')
    const joined=await req(black,'/'+code+'/join',{},{'X-Chess-Clock':'1'})
    const {opening,...idle}=joined.data.clock
    assert.deepEqual(idle,{control:'3+2',w:180_000,b:180_000,running:null,wait:null})
    assert.ok(opening>299_000 && opening<=300_000,String(opening))
    assert.equal((await req(white,'/'+code+'/move',{revision:2,uci:'e2e4',w:999999})).status,400)
    // The device clock is never sent; a forged Date header changes nothing.
    await req(white,'/'+code+'/move',{revision:2,uci:'e2e4'},{Date:'Mon, 01 Jan 2035 00:00:00 GMT'})
    await req(black,'/'+code+'/move',{revision:3,uci:'e7e5'})
    const seen=await req(white,'/'+code)
    assert.equal(seen.data.clock.running,'w')
    assert.ok(seen.data.clock.w>181_000)

    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/events',{origin})
    sockets.push(ws)
    await once(ws,'open')
    const next=()=>once(ws,'message').then(([data])=>JSON.parse(data))
    let reply=next()
    ws.send(JSON.stringify({code,player:black,revision:0,protocol:2}))
    const first=await reply
    assert.equal(first.room.clock.running,'w')
    // Leave one second to White, as if the rest had already been used.
    await db.prepare(`UPDATE chess_rooms SET data=json_set(data,'$.clock.since',?,'$.clock.w',1000)
      WHERE code=?`).bind(Date.now(),code).run()
    reply=next()
    const asked=Date.now()
    ws.send(JSON.stringify('listen'))
    const fallen=await reply
    assert.equal(fallen.type,'room')
    assert.deepEqual([fallen.room.reason,fallen.room.result,fallen.room.clock.w],['timeout','0-1',0])
    assert.ok(Date.now()-asked<6000,'la escucha detecta la bandera sin otra petición')
  })

  await t.test('Con reloj la escucha responde pronto y un rechazo dice cuándo volver',async()=>{
    const white=secret(),black=secret()
    const req=(key,path='',body)=>fetch(origin+'/api/rooms'+path,{method:body?'POST':'GET',
      headers:{'X-Player':key,Origin:origin,'Content-Type':'application/json','X-Chess-Clock':'1'},
      body:body?JSON.stringify(body):undefined})
    const {code}=await (await req(white,'',{color:'w',clock:'3+2'})).json()
    await req(black,'/'+code+'/join',{})
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/events',{origin})
    sockets.push(ws)
    await once(ws,'open')
    const next=()=>once(ws,'message').then(([data])=>JSON.parse(data))
    let reply=next()
    ws.send(JSON.stringify({code,player:black,revision:0,protocol:2}))
    await reply
    reply=next()
    const asked=Date.now()
    ws.send(JSON.stringify('listen'))
    assert.equal((await reply).type,'unchanged')
    assert.ok(Date.now()-asked<10_000,'antes de que el navegador dé el canal por muerto')

    let refused
    for(let i=0;i<=200 && !refused;i++) {
      const response=await req(white,'/'+code)
      if(response.status===429) refused=response
    }
    const wait=Number(refused.headers.get('retry-after'))
    assert.ok(wait>=1 && wait<=60,String(wait))
  })
})
