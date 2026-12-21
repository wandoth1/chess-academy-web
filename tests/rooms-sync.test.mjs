import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {browserSession,roomSession} from '../dist/rooms.js'
import {localKey,readableRooms,storeSnapshot} from '../dist/room-storage.js'
import {roomRows,roomPanel} from '../dist/rooms-view.js'

const room=(more={})=>({code:'ABC234',state:'active',revision:2,moves:[],color:'b',
  reason:null,result:'*',updatedAt:123,...more})
const finished=room({state:'finished',reason:'resign',result:'0-1',revision:4,moves:['e2e4'],updatedAt:130})
const helpers={esc:String,icon:()=>'',linkButton:a=>a,liveNotice:()=>''}
const lobby=session=>roomRows(session.state,helpers)
const open=async s=>{await s.action('roomsOpen');await s.action('roomsResume','ABC234')}

test('El acuse exige abrir y guardar el resultado. Revisar la copia no contacta con el servidor',async t=>{
  const writes=[],calls=[],commit=Promise.withResolvers()
  const library={list:async()=>writes,async save(r){await commit.promise;writes.push(r)}}
  const session=roomSession(async(path,body)=>{
    calls.push({path,body})
    if(!path) return {rooms:[],pending:[finished]}
    return {...finished,player:'secret'}
  },()=>{},{library})
  t.after(session.detach)
  await session.prime()
  assert.equal(calls.length,0)
  await session.action('roomsOpen')
  assert.match(lobby(session),/Resultados pendientes.*Ver resultado/s)
  assert.equal(calls.length,1)
  await session.action('roomsResume',finished.code)
  assert(session.board.over)
  assert.equal(calls.length,2)
  commit.resolve()
  await tick()
  assert.deepEqual(calls.at(-1),{path:'/ABC234/ack',body:{revision:4}})
  assert.equal(writes.length,1)
  assert.equal(writes[0].player,undefined)
  assert.equal(session.state.pending.length,0)
  const offline=roomSession(async()=>{calls.push('failed');throw Error('offline')},()=>{},{library})
  t.after(offline.detach)
  await offline.action('roomsOpen')
  await tick()
  assert.match(lobby(offline),/Historial en este navegador.*roomsArchive.*ABC234.130/s)
  await offline.action('roomsArchive',localKey(finished))
  assert(offline.state.archived && offline.board.over)
  assert.equal(offline.board.b.get('e4').type,'p')
  assert.equal(offline.board.result,'0-1')
  offline.reconnect()
  await offline.action('roomsResign')
  assert.equal(calls.length,4)
})

test('Sin espacio el resultado queda pendiente y el reintento guarda antes de acusar recibo',async t=>{
  let blocked=true,ack=0
  const library={list:async()=>[],async save(){if(blocked) throw Error('quota')}}
  const session=roomSession(async path=>{
    if(!path) return {rooms:[],pending:[finished]}
    if(path.endsWith('/ack')) ack++
    return finished
  },()=>{},{library})
  t.after(session.detach)
  await open(session)
  assert(session.state.storageError)
  assert.equal(ack,0)
  assert.equal(session.state.pending.length,1)
  blocked=false
  await session.action('roomsRefresh')
  assert(!session.state.storageError)
  assert.equal(ack,1)
  assert.equal(session.state.pending.length,0)
})

test('Copias activas sin conexión, caducadas o dañadas nunca se convierten en partidas jugables',async t=>{
  const good=room({moves:['e2e4'],revision:3})
  const bad=room({moves:['e2e8'],code:'BBB234'})
  const library={list:async()=>[bad,good]}
  const calls=[]
  const s=roomSession(async p=>{calls.push(p);return {rooms:[]}},()=>{},{library})
  t.after(s.detach)
  await s.action('roomsOpen')
  await tick()
  await s.action('roomsArchive',localKey(bad))
  assert.equal(s.board,null)
  assert.match(s.state.error,/copia/)
  await s.action('roomsArchive',localKey(good))
  assert(s.state.archived)
  const panel=roomPanel({rooms:s.state,play:{history:['e4']}},'score',null,helpers)
  assert.match(panel,/Solo lectura/)
  assert.match(panel,/pgn/)
  assert.doesNotMatch(panel,/roomResign|Reclamar/)
  await s.action('move','e7e5')
  await s.action('roomsResign')
  await s.reconnect()
  assert.deepEqual(calls,[''])
})

test('Multiventana, cancelación tardía y código reutilizado conservan el último estado y el resultado previo',async()=>{
  const records=new Map()
  const store={put:(r,k)=>records.set(k,r),get(k){
    const read={result:records.get(k)}
    queueMicrotask(()=>read.onsuccess())
    return read
  }}
  for(const sample of [finished,room(),room({updatedAt:200}),room({updatedAt:201,state:'cancelled'}),room({updatedAt:200})]) {
    storeSnapshot(store,sample)
    await tick()
  }
  assert.equal(records.get('ABC234').state,'cancelled')
  assert.deepEqual(readableRooms([...records.values(),null,{},{...finished,code:'bad'}]),[finished])
})

test('Un código reutilizado no elimina la única copia de otra partida activa ya caducada',async t=>{
  const records=new Map()
  const store={put:(r,k)=>records.set(k,r),get(k){
    const read={result:records.get(k)}
    queueMicrotask(()=>read.onsuccess())
    return read
  }}
  const old=room({createdAt:100,revision:3,moves:['e2e4']})
  const next=room({state:'waiting',revision:1,createdAt:Date.now(),updatedAt:Date.now()})
  const library={
    list:async()=>readableRooms([...records.values()]),
    save:async r=>{storeSnapshot(store,r);await tick()}
  }
  await library.save(old)
  const s=roomSession(async path=>path?next:{rooms:[next]},()=>{},{library})
  t.after(s.detach)
  await open(s)
  await tick()
  await tick()
  assert.deepEqual(s.state.archive,[next,old])
  await library.save(room({createdAt:100,updatedAt:119}))
  assert.deepEqual(await library.list(),[next,old])
  await s.action('roomsOpen')
  await tick()
  assert.match(lobby(s),/Caducada · Sin resultado[\s\S]*roomsArchive/)
  await s.action('roomsArchive',localKey(old))
  assert.equal(s.state.archived,true)
  assert.equal(s.board.b.get('e4').type,'p')
})

test('La confirmación del canal al volver a la pestaña prevalece sobre un GET fallido de la misma revisión',async t=>{
  const response=Promise.withResolvers(),channels=[]
  const pos=room({color:'w'})
  let slow=false
  const s=roomSession(async(path,body)=>{
    if(!path) return {rooms:[pos]}
    if(body) return {...pos,moves:[body.uci],revision:3}
    return slow?response.promise:pos
  },()=>{},{subscribe:opts=>{channels.push(opts);return ()=>{}}})
  t.after(s.detach)
  await open(s)
  slow=true
  const old=s.refresh(true)
  s.suspend()
  s.reconnect()
  channels.at(-1).onRoom(pos)
  response.reject(Error('offline'))
  await old
  assert.equal(s.state.offline,false)
  assert.equal(s.state.reconnecting,false)
  assert.equal(s.state.error,null)
  await s.action('move','e2e4')
  assert.equal(s.board.b.get('e4').type,'p')
})

test('Un aviso llega antes del POST. Solo se aplica la versión más nueva y jamás se reabre una sala cerrada',async t=>{
  const joined=room({color:'w'}),reply=Promise.withResolvers()
  const channels=[],saves=[]
  const s=roomSession(async(path,body)=>!path?{rooms:[joined]}:body?reply.promise:joined,()=>{},{
    subscribe:opts=>{channels.push(opts);return ()=>opts.closed=true},
    library:{list:async()=>[],save:async r=>saves.push(r.revision)}
  })
  t.after(s.detach)
  await open(s)
  const socket=channels[0]
  socket.onRoom(joined)
  const post=s.action('move','e2e4')
  const move={...joined,revision:3,moves:['e2e4']}
  socket.onRoom(move)
  socket.onRoom({...joined,revision:4,moves:['e2e4','e7e5']})
  assert.equal(s.state.current.revision,2)
  reply.resolve(move)
  await post
  assert.deepEqual(s.board.moves,['e2e4','e7e5'])
  socket.onRoom(move)
  assert.equal(s.state.current.revision,4)
  assert.deepEqual(saves,[2,3,4])
  assert.equal(channels.length,1)
  await s.action('roomsLeave')
  assert(socket.closed)
  socket.onRoom(joined)
  assert.equal(s.state.current,null)
})

test('20 minutos sin movimientos, pestaña oculta y sala cerrada no emiten consultas periódicas con WebSocket',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const channels=[],calls=[]
  const s=roomSession(async p=>{calls.push(p);return p?room():{rooms:[room()]}},()=>{},{
    subscribe:opts=>{channels.push(opts);return ()=>opts.closed=true}
  })
  t.after(s.detach)
  await s.action('roomsOpen')
  t.mock.timers.tick(1200000)
  assert.equal(channels.length,0)
  await s.action('roomsResume','ABC234')
  channels[0].onRoom(room())
  t.mock.timers.tick(1200000)
  s.suspend()
  assert(channels[0].closed)
  t.mock.timers.tick(1200000)
  s.reconnect()
  assert.equal(channels.length,2)
  channels[1].onRoom(room({moves:['e2e4'],revision:3}))
  assert.equal(s.board.b.get('e4').type,'p')
  await s.action('roomsLeave')
  t.mock.timers.tick(1200000)
  assert(channels[1].closed)
  assert.deepEqual(calls,['','/ABC234'])
})

test('Sin WebSocket se espacian las consultas, se detienen y el botón de reintento vuelve a activarlas',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let time=0,count=0
  const advance=async delay=>{time+=delay;t.mock.timers.tick(delay);await tick()}
  const s=roomSession(async p=>{count++;return p?room():{rooms:[room()]}},()=>{},{now:()=>time})
  t.after(s.detach)
  await open(s)
  for(let n=0;n<200;n++) await advance(1500)
  assert(s.state.paused)
  const limit=count
  assert(limit>=45 && limit<=57,String(limit))
  await advance(900000)
  assert.equal(count,limit)
  await s.action('roomsRefresh')
  await advance(1500)
  assert.equal(count,limit+2)
  assert(!s.state.paused)
})

test('Un proxy que rechaza las conexiones y un servidor caído no producen reintentos en bucle',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let time=0,count=0,attempts=0
  const s=roomSession(async p=>{
    if(++count>2) throw Error('disconnected')
    return p?room():{rooms:[room()]}
  },()=>{},{now:()=>time,subscribe:opts=>{
    attempts++
    queueMicrotask(()=>opts.onStatus('closed'))
    return ()=>{}
  }})
  t.after(s.detach)
  await open(s)
  for(let i=0;i<1200;i++) {
    time+=1000
    t.mock.timers.tick(1000)
    await tick()
  }
  assert(s.state.paused)
  assert(count<=22 && attempts<=5,JSON.stringify({count,attempts}))
})

test('Si el rival entra mientras cancelamos una invitación, la lista se actualiza una sola vez',async t=>{
  const calls=[]
  const s=roomSession(async(path,body)=>{
    calls.push({path,body})
    if(path.endsWith('/cancel')) throw Object.assign(Error(),{code:'stale'})
    return {rooms:[calls.length===1?room({state:'waiting',revision:1}):room()]}
  },()=>{})
  t.after(s.detach)
  await s.action('roomsOpen')
  await s.action('roomsCancel','ABC234')
  await tick()
  assert.deepEqual(calls.map(c=>c.path),['','/ABC234/cancel',''])
  assert.equal(s.state.list[0].state,'active')
  assert(!s.state.error && s.state.open)
})

test('El resultado pendiente reemplaza la copia parcial anterior en la lista',()=>{
  const html=roomRows({list:[],loaded:true,archive:[room()],pending:[finished]},helpers)
  assert.match(html,/Ver resultado/)
  assert.doesNotMatch(html,/roomsArchive/)
})

test('Localhost sigue operativo sin Internet al reanudar, volver o confirmar un envío',async t=>{
  for(const situation of ['resume','close','post','hidden']) {
    let active=room({color:'w'}),moves=0,connected=0
    const reply=Promise.withResolvers()
    const s=roomSession(async(path,body)=>{
      if(!path) return {rooms:[active]}
      if(body) {
        moves++
        await reply.promise
        active={...active,revision:3,moves:[body.uci]}
      }
      return active
    },()=>{},{subscribe:()=>{connected++;return ()=>connected--}})
    t.after(s.detach)
    await open(s)
    if(['resume','close'].includes(situation)) {
      s.suspend(true)
      assert.equal(connected,0)
      assert(s.state.offline)
      await s.action('roomsOpen')
      await s.action(situation==='resume'?'roomsResume':'roomsClose',active.code)
      assert.equal(connected,1)
      assert(!s.state.offline)
    }
    const post=s.action('move','e2e4')
    if(situation==='post'||situation==='hidden') s.suspend(true)
    if(situation==='hidden') s.suspend()
    reply.resolve()
    await post
    assert.equal(moves,1)
    assert.deepEqual(s.board.moves,['e2e4'])
    assert.equal(connected,situation==='hidden'?0:1)
    if(situation==='hidden') {
      await s.reconnect()
      assert.equal(connected,1)
    }
  }
})

test('Si falla el guardado al restaurar la identidad, cancelar conserva tanto la plaza como la página',async t=>{
  const original='a'.repeat(64),restored='b'.repeat(64),saving=Promise.withResolvers()
  let token=original,loads=0,questions=0,proceed=false
  for(const [key,value] of Object.entries({
    location:{origin:'http://127.0.0.1:8123',reload:()=>loads++},
    localStorage:{getItem:()=>token,setItem:(_,v)=>{token=v}},
    indexedDB:{open(){throw Error('disabled')}},
    confirm:text=>{questions++;assert.match(text,/progreso/);return proceed}
  })) {
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  t.mock.method(globalThis,'fetch',async()=>Response.json({rooms:[]}))
  const s=browserSession(()=>{},{beforeReload:()=>saving.promise})
  t.after(s.dispose)
  await s.action('roomsOpen')
  const file={size:180,text:async()=>JSON.stringify({
    format:'chess-academy-seat-v1',server:'http://localhost:8123',key:restored
  })}
  const recovering=s.action('roomsRecover',file)
  await tick()
  assert.deepEqual([token,loads,questions],[original,0,0])
  saving.resolve(false)
  await recovering
  assert.deepEqual([token,loads,questions],[original,0,1])
  proceed=true
  await s.action('roomsRecover',file)
  assert.deepEqual([token,loads,questions],[restored,1,2])
})

test('Cambiar o borrar la clave en otra pestaña cierra el canal y descarta la posición anterior',async t=>{
  const original='a'.repeat(64),opened=[],requests=[]
  let token,channel
  function install(key,value) {
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  install('location',new URL('http://127.0.0.1:8123'))
  install('localStorage',{getItem:()=>token,setItem:(_,v)=>{token=v}})
  install('indexedDB',{open(name){opened.push(name);throw Error('disabled')}})
  install('WebSocket',class {
    constructor(url) {
      this.url=url
      channel=this
      queueMicrotask(()=>this.onopen?.())
    }
    send(data){this.secret=JSON.parse(data).player}
    close(){this.closed=true}
  })
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    requests.push([path,options.headers['X-Player']])
    return Response.json(path==='/api/rooms'?{rooms:[room()]}:room())
  })
  for(const rotated of [null,'b'.repeat(64)]) {
    token=original
    const s=browserSession(()=>{})
    t.after(s.dispose)
    await open(s)
    await tick()
    assert.equal(channel.secret,original)
    const count=requests.length
    token=rotated
    channel.onmessage({data:JSON.stringify(finished)})
    await tick()
    assert(channel.closed)
    assert.equal(s.board,null)
    assert.deepEqual(s.state.list,[])
    assert.deepEqual(s.state.archive,[])
    assert(s.state.open && s.state.offline)
    assert.match(s.state.error,/Recarga/)
    await s.action('roomsRefresh')
    assert.equal(token,rotated)
    assert.equal(requests.length,count)
    s.dispose()
  }
  assert(requests.every(([,seat])=>seat===original))
  assert(new Set(opened).size<=1)
  assert(!JSON.stringify(opened).includes(original))
})
