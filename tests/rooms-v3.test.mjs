import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {academy,watchVisibility} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {browserRooms,roomSession,readSeatFile,serverId} from '../dist/rooms.js'
import {alphabet} from '../server/room-rules.mjs'

const puzzles=JSON.parse(await readFile(new URL('../dist/puzzles.json',import.meta.url)))
const room={code:'ABC234',state:'active',revision:2,moves:[],color:'w',reason:null,result:'*',updatedAt:123}
const calls=[]
const request=async(path,body)=>{
  calls.push({path,body})
  return path?room:{rooms:[room]}
}

test('El código usa 32 símbolos distintos, sin caracteres ambiguos',()=>{
  assert.equal(alphabet.length,32)
  assert.equal(new Set(alphabet).size,32)
  assert.match(alphabet,/^[A-HJ-NP-Z2-9]+$/)
})
test('Una invitación prevalece sobre la sesión anterior sin ocupar una plaza automáticamente',async t=>{
  const urls=[]
  const session=roomSession(async path=>{urls.push(path);return {rooms:[]}},()=>{},
    {invite:'ABC234',bookmark:{read:()=>'QAZ345'}})
  t.after(session.dispose)
  await session.restore()
  assert.equal(session.state.invite,'ABC234')
  assert.deepEqual(urls,[''])
  session.action('roomsClose')
  assert.equal(session.state.invite,null)
})
test('La copia privada solo sirve en su servidor y debe contener una identidad válida',t=>{
  const server='http://localhost:4471',key='c'.repeat(64)
  const file=JSON.stringify({server,key,format:'chess-academy-seat-v1'})
  const saved=globalThis.location
  t.after(()=>{if(saved) globalThis.location=saved;else delete globalThis.location})
  globalThis.location=new URL('http://127.0.0.1:4471/path?lang=en')
  assert.equal(serverId(),server)
  assert.equal(readSeatFile(file,serverId()),key)
  assert.throws(()=>readSeatFile(file,'http://localhost:4460'),{code:'wrong_server'})
  assert.throws(()=>readSeatFile(file.replace(key,'1234'),server),{code:'invalid_file'})
  assert.throws(()=>readSeatFile('no json',server),{code:'invalid_file'})
  assert.throws(()=>readSeatFile(JSON.stringify({profile:{key}}),server))
})
test('Reintentar solo un busy explícito y nunca una respuesta no recibida',async t=>{
  let count=0
  t.mock.method(globalThis,'fetch',async()=>{
    count++
    if(count===1) return Response.json({error:'busy'},{status:503})
    if(count===2) return Response.json(room)
    throw Error('lost')
  })
  const post=()=>browserRooms('/ABC234/resign',{revision:2},undefined,()=>Promise.resolve('b'.repeat(64)))
  assert.deepEqual(await post(),room)
  await assert.rejects(post(),/lost/)
  assert.equal(count,3)
})
test('El evento de pestaña oculta quita la conexión y bloquea incluso el envío directo sin conexión',async t=>{
  const page=new EventTarget()
  const subs=[]
  const s=roomSession(request,()=>{},{subscribe:opts=>{
    subs.push(opts)
    return ()=>{opts.closed=true}
  }})
  t.after(s.dispose)
  await s.action('roomsOpen')
  await s.action('roomsResume',room.code)
  assert.equal(subs.length,1)
  calls.length=0
  watchVisibility({...s,show(){}},page)
  page.hidden=true
  page.dispatchEvent(new Event('visibilitychange'))
  assert.equal(subs[0].closed,true)
  await s.action('move','e2e4')
  page.hidden=false
  page.dispatchEvent(new Event('visibilitychange'))
  assert.equal(subs.length,2)
  subs[1].onRoom(room)
  assert.equal(s.state.offline,false)
  s.suspend(true)
  assert.equal(s.state.offline,true)
  for(const name of ['move','roomsResign','roomsOffer','roomsArchiveIdle']) await s.action(name,'e2e4')
  assert.deepEqual(calls,[])
})
test('Solo el botón de revisión local habilita el motor al terminar, con cancelación al salir',{timeout:30000},async t=>{
  let state,channel,signal
  const deferred=Promise.withResolvers(),started=Promise.withResolvers()
  const actual={...room,moves:['e2e4','e7e5'],revision:4}
  const end={...actual,state:'finished',result:'1/2-1/2',reason:'agreement',revision:5}
  const app=academy({lessons,puzzles,initialMode:'play',render:s=>{state=s},
    engine:{search:(_,options)=>{signal=options.signal;started.resolve();return deferred.promise}},
    createRooms:changed=>roomSession(async p=>p?actual:{rooms:[actual]},changed,
      {subscribe:opts=>{channel=opts;return ()=>{}}})})
  t.after(app.dispose)
  await app.dispatch('roomsOpen')
  await app.dispatch('roomsResume',room.code)
  await app.dispatch('roomsAnalyze')
  assert.equal(signal,undefined)
  channel.onRoom(end)
  assert.equal(state.play.over,true)
  assert.throws(()=>app.bridge.analyze(state.version),/desactivada/)
  const pending=app.dispatch('roomsAnalyze')
  await Promise.race([started.promise,pending])
  assert.ok(state.play.reviewing && signal)
  app.dispatch('roomsLeave')
  assert.equal(signal.aborted,true)
  deferred.resolve({})
  await pending
  assert.equal(state.play.reviewing,false)
  assert.equal(state.rooms.current,null)
  assert.equal(state.challenges.length,0)
})
