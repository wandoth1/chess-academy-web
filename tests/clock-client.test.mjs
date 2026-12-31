import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {browserRooms,roomSession} from '../dist/rooms.js'
import {roomSync} from '../dist/room-sync.js'
import {paintClocks,roomClocks} from '../dist/rooms-view.js'
import {spectatorDelay} from '../dist/spectator-poll.js'

const T=1_800_000_000_000
const snapshot=(more={})=>({code:'ABC234',color:'w',state:'active',revision:4,moves:['e2e4','e7e5'],
  result:'*',reason:null,updatedAt:T,createdAt:T,clock:{control:'3+2',w:60_000,b:90_000,running:'w',wait:0},...more})
function replace(t,key,value) {
  const saved=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>saved?Object.defineProperty(globalThis,key,saved):delete globalThis[key])
}

test('Respuestas tardías, hora del dispositivo y agotamiento en el navegador',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:T})
  let now=1000,answer=snapshot()
  const calls=[]
  const ui=roomSession(async path=>{
    calls.push(path)
    return path===''?{rooms:[answer]}:structuredClone(answer)
  },()=>{},{now:()=>now,subscribe:()=>()=>{},valid:()=>true})
  t.after(()=>ui.dispose())
  const left=()=>ui.state.clock.w-Math.max(0,now-ui.state.clock.at-ui.state.clock.wait)
  await ui.action('roomsOpen')
  await ui.action('roomsResume','ABC234')
  assert.equal(left(),60_000)
  now+=20_000
  assert.equal(left(),40_000)
  // The same position, answered late, still claims a minute.
  await ui.refresh()
  assert.equal(left(),40_000,'no devuelve tiempo')
  // A newer server reading with less time is applied.
  answer=snapshot({clock:{control:'3+2',w:30_000,b:90_000,running:'w',wait:0}})
  await ui.refresh()
  assert.equal(left(),30_000)
  // Changing the device date does not touch a countdown.
  t.mock.timers.setTime(T+86_400_000)
  assert.equal(left(),30_000)
  // At zero the browser asks the server, which owns the result.
  answer=snapshot({state:'finished',revision:5,result:'0-1',reason:'timeout',
    clock:{control:'3+2',w:0,b:90_000,running:null,wait:null}})
  const before=calls.length
  now+=31_000
  t.mock.timers.tick(31_000)
  await flush();await flush()
  assert.equal(calls.length,before+1,'una sola consulta al agotarse')
  assert.equal(ui.state.current.state,'finished')
  assert.equal(ui.state.current.result,'0-1')
  t.mock.timers.tick(600_000)
  await flush()
  assert.equal(calls.length,before+1)
})

test('La consulta final se abandona tras cuatro intentos',async t=>{
  t.mock.timers.enable({apis:['setTimeout'],now:T})
  let now=0,reads=0
  const stuck=snapshot({clock:{control:'3+2',w:1000,b:90_000,running:'w',wait:0}})
  const ui=roomSession(async path=>{
    if(path!=='') reads++
    return path===''?{rooms:[stuck]}:structuredClone(stuck)
  },()=>{},{now:()=>now,subscribe:()=>()=>{},valid:()=>true})
  t.after(()=>ui.dispose())
  await ui.action('roomsOpen')
  await ui.action('roomsResume','ABC234')
  reads=0
  for(let i=0;i<60;i++) {
    now+=1000
    t.mock.timers.tick(1000)
    await flush()
  }
  assert.equal(reads,4)
})

// Refuses every request after the game is open and counts the reads.
async function refused(t,retryAfter,seconds) {
  t.mock.timers.enable({apis:['setTimeout'],now:T})
  let now=0,reads=0,refuse=false
  const stuck=snapshot({clock:{control:'3+2',w:1000,b:90_000,running:'w',wait:0}})
  const ui=roomSession(async path=>{
    if(path!=='') reads++
    if(refuse) throw Object.assign(Error('rate_limit'),{code:'rate_limit',retryAfter})
    return path===''?{rooms:[stuck]}:structuredClone(stuck)
  },()=>{},{now:()=>now,subscribe:()=>()=>{},valid:()=>true})
  t.after(()=>ui.dispose())
  await ui.action('roomsOpen')
  await ui.action('roomsResume','ABC234')
  reads=0
  refuse=true
  const times=[]
  for(let i=1;i<=seconds;i++) {
    const before=reads
    now+=1000
    t.mock.timers.tick(1000)
    await flush()
    if(reads>before) times.push(i)
  }
  return {times,error:ui.state.error}
}
const gaps=times=>times.slice(1).map((at,i)=>at-times[i])

test('Con reloj, un rechazo se reintenta a los pocos segundos y la bandera no añade lecturas',async t=>{
  const {times,error}=await refused(t,undefined,800)
  // The flag reads once, then only the retries: every 5 s for ten minutes.
  assert.ok(gaps(times).slice(0,100).every(n=>n===5),times.join())
  assert.ok(gaps(times).slice(-3).every(n=>n===30),times.join())
  assert.match(error,/Reintentamos en 30 s/)
})

test('Si el servidor pide esperar, no se insiste antes',async t=>{
  const {times}=await refused(t,40,100)
  assert.equal(times.length,3,times.join())
  assert.ok(gaps(times).slice(1).every(n=>n===40),times.join())
})

test('Quien espera mantiene una escucha; quien piensa no consulta cada segundo',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:T})
  replace(t,'document',{querySelector:()=>({content:'sites'})})
  function run(room,seconds) {
    const sent=[]
    let paused=false
    const sync=roomSync({player:()=>'',current:()=>room,receive(){},now:()=>Date.now(),
      pause:()=>paused=true,
      subscribe({onStatus}) {
        const cancel=()=>{}
        cancel.watch=kind=>sent.push(kind??'watch')
        queueMicrotask(()=>onStatus('open'))
        return cancel
      }})
    sync.follow()
    return {sync,sent,async advance() {
      await flush()
      for(let i=0;i<seconds;i++) {t.mock.timers.tick(1000);await flush()}
      sync.stop()
      return {sent,paused}
    }}
  }
  const base={code:'ABC234',color:'w',state:'active',revision:3,moves:['e2e4','e7e5']}
  const clock={control:'10+0',w:600_000,b:600_000,running:'w',wait:0}
  return (async()=>{
    const waiting=await run({...base,color:'b',clock},60).advance()
    assert.ok(waiting.sent.length>=55 && waiting.sent.every(k=>k==='listen'),String(waiting.sent.length))
    const thinking=await run({...base,clock},300).advance()
    assert.ok(thinking.sent.length<=14,String(thinking.sent.length))
    assert.equal(thinking.paused,false)
    // A long think with a running clock does not pause; without clock it does.
    assert.equal((await run({...base,color:'b',clock},400).advance()).paused,false)
    assert.equal((await run({...base,color:'b'},400).advance()).paused,true)
  })()
})

test('Con reloj en marcha no se rinde al perder la conexión ni se pausa esperando la primera respuesta',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:T})
  replace(t,'document',{querySelector:()=>({content:'sites'})})
  const seconds=async n=>{
    await flush()
    for(let i=0;i<n;i++) {t.mock.timers.tick(1000);await flush()}
  }
  function run(room,online) {
    const seen={tries:0,polls:0,paused:[],sent:[]}
    let sync
    sync=roomSync({player:()=>'',current:()=>room,receive(){},now:()=>Date.now(),
      poll:()=>{seen.polls++;sync.follow()},
      pause:reason=>seen.paused.push(reason??'idle'),
      subscribe({onStatus}) {
        seen.tries++
        const cancel=()=>{}
        cancel.watch=kind=>seen.sent.push({at:Date.now(),kind})
        queueMicrotask(()=>onStatus(online?'open':'closed'))
        return cancel
      }})
    sync.follow()
    return {sync,seen}
  }
  const base={code:'ABC234',color:'w',state:'active',revision:3,moves:['e2e4','e7e5']}
  const clock={control:'10+0',w:600_000,b:600_000,running:'w',wait:0}
  const down=run({...base,clock},false)
  await seconds(120)
  assert.deepEqual(down.seen.paused,[])
  assert.ok(down.seen.tries>=4 && down.seen.polls>=6,down.seen.tries+' '+down.seen.polls)
  down.sync.stop()
  const untimed=run(base,false)
  await seconds(120)
  assert.deepEqual(untimed.seen.paused,['manual'],'sin reloj todo sigue igual')
  untimed.sync.stop()
  // White waits ten minutes for the first reply: checks stay within the grace.
  const opening=run({...base,moves:['e2e4'],clock:{...clock,running:null,wait:null}},true)
  const from=Date.now()
  await seconds(600)
  assert.deepEqual(opening.seen.paused,[])
  const times=[from,...opening.seen.sent.map(s=>s.at),Date.now()]
  assert.ok(Math.max(...times.slice(1).map((at,i)=>at-times[i]))<=30_000)
  assert.ok(opening.seen.sent.length<40,String(opening.seen.sent.length))
  opening.sync.stop()
})

test('Con el WebSocket bloqueado se lee por HTTP, se puede mover y se sigue probando el socket',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:T})
  replace(t,'document',{querySelector:()=>({content:'sites'})})
  const room={code:'ABC234',color:'w',state:'active',revision:3,moves:['e2e4','e7e5'],
    clock:{control:'10+0',w:600_000,b:600_000,running:'w',wait:0}}
  const seen={polls:0,sockets:[],paused:[]}
  let blocked=true,sync
  sync=roomSync({player:()=>'',current:()=>room,receive(){},now:()=>Date.now(),
    pause:reason=>seen.paused.push(reason??'idle'),
    poll:()=>{seen.polls++;sync.follow()},
    subscribe({onStatus}) {
      seen.sockets.push(Date.now())
      const cancel=()=>{}
      cancel.watch=()=>{}
      queueMicrotask(()=>onStatus(blocked?'closed':'open'))
      return cancel
    }})
  const seconds=async n=>{
    await flush()
    for(let i=0;i<n;i++) {t.mock.timers.tick(1000);await flush()}
  }
  sync.follow()
  await seconds(40)
  assert.ok(seen.polls>=2,String(seen.polls))
  assert.equal(sync.send('move',{revision:3}),null,'la jugada va por HTTP')
  await seconds(80)
  assert.deepEqual(seen.paused,[])
  assert.ok(seen.sockets.length<=7,String(seen.sockets.length))
  const polls=seen.polls
  blocked=false
  await seconds(60)
  assert.ok(seen.polls-polls<10,'al abrir el socket deja de consultar')
  sync.stop()
})

test('Sin WebSocket, volver a la pestaña lee al momento, y un canal colgado pasa a HTTP en dos segundos',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:T})
  replace(t,'document',{querySelector:()=>({content:'sites'})})
  const room={code:'ABC234',color:'w',state:'active',revision:3,moves:['e2e4','e7e5'],
    clock:{control:'3+0',w:180_000,b:180_000,running:'w',wait:0}}
  function run(status) {
    const seen={polls:[]}
    let sync
    sync=roomSync({player:()=>'',current:()=>room,receive(){},now:()=>Date.now(),pause(){},
      poll:()=>{seen.polls.push(Date.now());sync.follow()},
      subscribe({onStatus}) {
        const cancel=()=>{}
        cancel.watch=()=>{}
        if(status) queueMicrotask(()=>onStatus(status))
        return cancel
      }})
    return {sync,seen}
  }
  const tenths=async n=>{
    await flush()
    for(let i=0;i<n;i++) {t.mock.timers.tick(100);await flush()}
  }
  // Refused upgrades: the board falls back, then the tab is hidden and shown.
  const refused=run('closed')
  refused.sync.follow()
  await tenths(300)
  refused.sync.suspend()
  await tenths(30)
  const before=refused.seen.polls.length,back=Date.now()
  refused.sync.retry()
  refused.sync.follow()
  await tenths(5)
  assert.ok(refused.seen.polls.length>before && refused.seen.polls[before]-back<=500)
  refused.sync.stop()
  // An upgrade that neither opens nor closes.
  const from=Date.now(),hung=run(null)
  hung.sync.follow()
  await tenths(19)
  assert.equal(hung.seen.polls.length,0)
  await tenths(3)
  assert.equal(hung.seen.polls.length,1)
  assert.ok(hung.seen.polls[0]-from<=2100)
  assert.equal(hung.sync.send('move',{revision:3}),null,'la jugada va por HTTP')
  hung.sync.stop()
})

test('Los relojes se pintan con turno, poco tiempo y un solo aviso hablado',()=>{
  // 3+2 counts as low below 18 seconds.
  const clock={control:'3+2',w:16_000,b:90_000,running:'w',wait:0,at:0,key:'ABC234.1',revision:4}
  const rooms={current:{...snapshot(),b:undefined},clock,open:false}
  const html=roomClocks(rooms)
  assert.ok(html.indexOf('data-clock="b"')<html.indexOf('data-clock="w"'),'rival arriba')
  assert.match(html,/aria-current="true"/)
  assert.equal((html.match(/role="timer"/g)??[]).length,2)
  assert.equal(roomClocks({...rooms,current:{...rooms.current,clock:undefined}}),'')
  assert.equal(roomClocks({...rooms,open:true}),'')
  const boxes=['b','w'].map(side=>{
    const field={textContent:''},classes=new Map()
    return {dataset:{clock:side},field,classes,querySelector:()=>field,
      classList:{toggle:(name,on)=>classes.set(name,on)}}
  })
  const alert={textContent:''},note={textContent:''},spoken=[]
  const root={querySelectorAll:key=>key==='.room-clock'?boxes:[note],querySelector:()=>alert}
  const paint=now=>{
    const before=alert.textContent
    paintClocks(rooms,root,now)
    if(alert.textContent && alert.textContent!==before) spoken.push(alert.textContent)
  }
  paint(0)
  assert.deepEqual(boxes.map(b=>b.field.textContent),['1:30','0:16'])
  assert.equal(boxes[1].classes.get('room-clock-low'),true)
  assert.equal(boxes[0].classes.get('room-clock-low'),false)
  for(let now=100;now<=16_000;now+=100) paint(now)
  assert.equal(boxes[1].field.textContent,'0.0')
  assert.equal(spoken.length,2,spoken.join(' | '))
  // An increment lifting the clock over a threshold does not repeat it.
  for(const w of [20_000,9000,20_000,9000]) {clock.w=w;paint(0)}
  assert.equal(spoken.length,2,spoken.join(' | '))
  assert.equal(spectatorDelay(0,true),10_000)
  assert.equal(spectatorDelay(5),30_000)
})

const problem=(code,more={})=>Object.assign(Error(code),{code,...more})
// A session on Sites whose socket the test opens, silences or refuses.
function live(t,{answer=snapshot(),reads,open=true,bookmark}={}) {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:T})
  replace(t,'document',{querySelector:()=>({content:'sites'})})
  const calls=[],watches=[]
  let now=0
  const ui=roomSession(async(path,body)=>{
    calls.push({path,body,at:now})
    if(reads) return reads(path,body)
    return path===''?{rooms:[answer]}:structuredClone(answer)
  },()=>{},{now:()=>now,valid:()=>true,bookmark,player:()=>'a'.repeat(64),
    subscribe({onRoom,onStatus}) {
      const cancel=()=>{}
      cancel.watch=(mode,timed)=>watches.push([mode,timed])
      cancel.send=()=>Promise.reject(problem('uncertain'))
      // A real socket delivers the board before it reports being open.
      queueMicrotask(()=>{const connected=typeof open==='function'?open(now):open
        if(connected) onRoom(structuredClone(answer));onStatus(connected?'open':'closed')})
      return cancel
    }})
  t.after(()=>ui.dispose())
  async function advance(seconds) {
    await flush()
    for(let i=0;i<seconds;i++) {now+=1000;t.mock.timers.tick(1000);await flush();await flush()}
  }
  return {ui,calls,watches,advance}
}
async function enter(h) {
  await h.ui.action('roomsOpen')
  await h.ui.action('roomsResume','ABC234')
  await h.advance(0)
  h.calls.length=0
}

test('Con el canal en marcha, una lectura rechazada no bloquea el tablero',async t=>{
  let refuse=false
  const h=live(t,{reads:async path=>{
    if(refuse) throw problem('rate_limit')
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  refuse=true
  await h.ui.action('roomsRefresh')
  assert.equal(h.ui.state.offline,false)
  assert.equal(h.ui.state.error,null)
  assert.equal(h.ui.state.paused,false)
})

test('Sin respuesta a una jugada, se lee el tablero al momento',async t=>{
  const h=live(t)
  await enter(h)
  await h.ui.action('move','d2d4')
  await h.advance(0)
  assert.deepEqual(h.calls.map(c=>[c.path,c.at]),[['/ABC234',0]])
})

test('Una sala con reloj que espera rival no se pausa a los cinco minutos, ni sin WebSocket',async t=>{
  const waiting=snapshot({state:'waiting',revision:0,moves:[],
    clock:{control:'3+2',w:180_000,b:180_000,running:null,wait:null}})
  const h=live(t,{answer:waiting,open:false})
  await enter(h)
  await h.advance(600)
  assert.equal(h.ui.state.paused,false)
  assert.equal(h.ui.state.manual,false)
  const late=h.calls.filter(c=>c.at>500_000).length
  assert.ok(late>=8,String(late))
})

test('Una reapertura que falla conserva la plaza y se reintenta; una sala desaparecida se olvida',async t=>{
  let code='ABC234',failures=3,gone=false
  const bookmark={read:()=>code,write:v=>{code=v}}
  const h=live(t,{bookmark,reads:async()=>{
    if(gone) throw problem('not_found')
    if(failures-->0) throw problem('unavailable')
    return snapshot()
  }})
  await h.ui.restore()
  assert.equal(code,'ABC234')
  assert.equal(h.ui.state.resume,'ABC234')
  await h.advance(20)
  assert.equal(h.ui.state.current?.code,'ABC234')
  assert.equal(h.ui.state.resume,null)
  h.ui.detach()
  code='ABC234'
  gone=true
  await h.ui.restore()
  assert.equal(code,null)
  assert.equal(h.ui.state.resume,null)
})

test('Abrir el vestíbulo durante una reapertura no cancela la recuperación',async t=>{
  let mark='ABC234',fail=true
  const h=live(t,{bookmark:{read:()=>mark,write:v=>{mark=v}},reads:async path=>{
    if(fail) throw problem('unavailable')
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await h.ui.restore()
  await h.ui.action('roomsOpen')
  fail=false
  await h.advance(5)
  assert.equal(h.ui.state.current?.code,'ABC234')
})

test('Una espera HTTP larga permite recuperar el canal sin repetir la petición limitada',async t=>{
  let reject=false
  const h=live(t,{open:now=>now>=3000,reads:async path=>{
    if(reject) throw problem('rate_limit',{retryAfter:50})
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  reject=true
  await h.ui.action('roomsRefresh')
  reject=false
  const count=h.calls.length
  await h.advance(4)
  assert.equal(h.ui.state.paused,false)
  assert.equal(h.ui.state.offline,false)
  assert.equal(h.calls.length,count,'no se repite HTTP antes de Retry-After')
})

test('Un canal rechazado no provoca lecturas durante Retry-After',async t=>{
  let reject=false
  const h=live(t,{open:false,reads:async path=>{
    if(reject) throw problem('rate_limit',{retryAfter:50})
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  reject=true
  await h.ui.action('roomsRefresh')
  const count=h.calls.length
  await h.ui.action('roomsRefresh')
  await h.advance(45)
  assert.equal(h.calls.length,count)
  assert.equal(h.ui.state.paused,true)
})

test('El canal se recupera al volver a una pestaña durante Retry-After',async t=>{
  let reject=false
  const h=live(t,{open:now=>now>=3000,reads:async path=>{
    if(reject) throw problem('rate_limit',{retryAfter:50})
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  reject=true
  await h.ui.action('roomsRefresh')
  h.ui.suspend()
  await h.advance(5)
  h.ui.reconnect(true,'focus')
  await h.advance(5)
  assert.equal(h.ui.state.paused,false)
  assert.equal(h.ui.state.offline,false)
})

test('Una caída breve tras mover reintenta la lectura sin esperar el turno completo',async t=>{
  let fail=false
  const h=live(t,{open:false,reads:async path=>{
    if(fail) throw problem(undefined)
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  await h.advance(5)
  fail=true
  await h.ui.action('move','d2d4')
  await h.advance(1)
  fail=false
  const restoredAt=h.calls.length
  await h.advance(5)
  assert.ok(h.calls.length>restoredAt,'se consulta pronto tras recuperar la red')
  assert.equal(h.ui.state.offline,false)
})

test('La cuenta atrás de la primera jugada avanza en pantalla',t=>{
  const opening=snapshot({revision:1,moves:[],clock:{control:'3+2',w:180_000,b:180_000,running:null,wait:null,
    opening:300_000,at:0,key:'k',revision:1}})
  const note={textContent:''}
  const root={querySelectorAll:s=>s==='[data-clock-note]'?[note]:[]}
  const rooms={current:opening,clock:opening.clock}
  paintClocks(rooms,root,0)
  assert.match(note.textContent,/5:00/)
  paintClocks(rooms,root,61_000)
  assert.match(note.textContent,/3:59/)
})

test('Las peticiones envían la sesión del Site y respetan Retry-After',async t=>{
  const seen=[]
  replace(t,'fetch',async(url,options)=>{
    seen.push(options.credentials)
    return new Response('{"error":"rate_limit"}',{status:429,headers:{'Retry-After':'7'}})
  })
  await assert.rejects(browserRooms('',undefined,undefined,async()=>'a'.repeat(64)),
    {code:'rate_limit',retryAfter:7})
  assert.deepEqual(seen,['same-origin'])
})

test('Pulsar Reintentar no alarga la espera de los reintentos',async t=>{
  let down=false
  const h=live(t,{open:false,reads:async path=>{
    if(down) throw problem('unavailable')
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  down=true
  for(let i=0;i<150;i++) await h.ui.action('roomsRefresh')
  h.calls.length=0
  await h.advance(20)
  assert.ok(h.calls.length>=3,String(h.calls.length))
})

test('Con el canal en marcha, ningún fallo de una lectura bloquea el tablero',async t=>{
  let failure
  const h=live(t,{reads:async path=>{
    if(failure) throw failure
    return path===''?{rooms:[snapshot()]}:snapshot()
  }})
  await enter(h)
  for(failure of [problem('response'),problem(undefined),Object.assign(Error(),{code:20})]) {
    await h.ui.action('roomsRefresh')
    assert.equal(h.ui.state.offline,false)
    assert.equal(h.ui.state.error,null)
  }
})

test('Sin reintento programado no se promete ninguno',async t=>{
  const casual=snapshot({clock:undefined})
  let refuse=false
  const h=live(t,{answer:casual,open:false,reads:async path=>{
    if(refuse) throw problem('rate_limit')
    return path===''?{rooms:[casual]}:structuredClone(casual)
  }})
  await enter(h)
  refuse=true
  await h.ui.action('roomsRefresh')
  assert.match(h.ui.state.error,/Espera un minuto/)
  await h.ui.action('roomsOpen')
  assert.match(h.ui.state.error,/Espera un minuto/)
})

test('Una jugada que no llegó se avisa hasta que se vuelve a mover',async t=>{
  let answer=snapshot()
  const h=live(t,{reads:async path=>path===''?{rooms:[answer]}:structuredClone(answer)})
  await enter(h)
  await h.ui.action('move','d2d4')
  await h.advance(1)
  assert.match(h.ui.state.moveWarning,/no se registró/)
  assert.equal(h.ui.state.offline,false)
  // Looking again does not erase it.
  await h.ui.action('roomsRefresh')
  assert.match(h.ui.state.moveWarning,/no se registró/)
  // Once the board has another move, there is nothing to warn about.
  answer=snapshot({revision:5,moves:['e2e4','e7e5','d2d4']})
  await h.ui.action('roomsRefresh')
  assert.equal(h.ui.state.moveWarning,null)
})

test('Cerrar el vestíbulo durante una reapertura olvida la plaza',async t=>{
  let code='ABC234'
  const h=live(t,{bookmark:{read:()=>code,write:v=>{code=v}},reads:async()=>{throw problem('unavailable')}})
  await h.ui.restore()
  h.ui.action('roomsClose')
  assert.equal(code,null)
  assert.equal(h.ui.restore(),undefined)
})
