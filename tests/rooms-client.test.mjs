import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {readFileSync} from 'node:fs'
import {academy} from '../dist/academy.js'
import {fresh} from '../dist/profile.js'
import {lessons} from '../dist/lessons.js'
import {browserRooms,roomSession} from '../dist/rooms.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const room=(options={})=>({code:'ABC234',state:'active',revision:2,moves:[],color:'w',
  reason:null,result:'*',updatedAt:123,...options})

function setup(t,request,options={}) {
  let state,searches=0
  const files=[]
  const profile=fresh()
  profile.match={color:'w',level:3,moves:['d2d4','d7d5'],claimed:false,helped:false}
  const app=academy({lessons,puzzles,profile,initialMode:'play',engine:{search(){searches++;throw Error()}},
    render:s=>{state=s},io:{download:(...args)=>files.push(args)},
    createRooms:request?fn=>roomSession(request,fn):undefined,...options})
  t.after(()=>app.dispose())
  return {...app,profile,files,get s(){return state},get searches(){return searches}}
}
const drag=(app,from,to)=>app.dispatch('drag',{from,to,version:app.s.version})

test('Sin servidor el tablero estático no anuncia salas ni abre conexiones',t=>{
  const a=setup(t)
  a.dispatch('roomsOpen')
  assert.equal(a.s.rooms,null)
  assert.equal(a.bridge.inRoom(),false)
  assert.equal(a.s.board.locked,false)
})

test('Dos plazas, sin ayuda ni deshacer. El historial y el PGN son de la sala y el entrenamiento se conserva',async t=>{
  let game=room({state:'waiting',revision:1})
  const calls=[]
  function player(color) {
    return setup(t,async(path,body)=>{
      calls.push({path,body,color})
      if(!path && !body) return {rooms:[]}
      if(path.endsWith('/join')) game=room()
      if(path.endsWith('/move')) {
        assert.equal(body.revision,game.revision)
        game={...game,revision:game.revision+1,moves:[...game.moves,body.uci]}
      }
      return {...game,color}
    })
  }
  const w=player('w'),b=player('b')
  const original=structuredClone(w.profile.match)
  const training=w.s.fen
  await w.dispatch('roomsOpen')
  await w.dispatch('roomsCreate','w')
  assert.equal(w.s.rooms.current.state,'waiting')
  assert(w.s.board.locked)
  const id=w.s.board.positionId
  await b.dispatch('roomsOpen')
  await b.dispatch('roomsJoin','abc-234')
  assert.equal(calls.at(-1).path,'/ABC234/join')
  assert(b.s.board.flipped && b.s.board.locked)
  await w.reconnect()
  assert(!w.s.board.locked)
  assert.equal(w.s.board.positionId,id)
  assert(w.bridge.inRoom())
  assert.throws(()=>w.bridge.move('e2e4',w.s.version))
  assert.throws(()=>w.bridge.analyze(w.s.version))
  w.dispatch('trainerOpen')
  w.dispatch('analyze')
  assert(!w.s.trainer.open)
  w.dispatch('square','e2')
  const selected=w.s.version
  await w.reconnect()
  assert.equal(w.s.version,selected)
  assert.equal(w.s.board.selected,'e2')
  w.dispatch('square','e4')
  assert(w.s.board.locked)
  assert.equal(w.s.board.ply,0)
  drag(w,'d2','d4')
  await tick()
  assert.deepEqual(w.s.play.history,['e4'])
  assert(w.s.board.locked)
  assert.equal(calls.filter(c=>c.path.endsWith('/move')).length,1)
  await b.reconnect()
  assert(!b.s.board.locked)
  w.dispatch('jump',0)
  drag(b,'d7','d5')
  await tick()
  await w.reconnect()
  assert.equal(w.s.play.ply,0)
  assert.equal(w.s.play.history.length,2)
  assert(w.s.play.browsing && w.s.board.locked)
  w.dispatch('jump',2)
  assert.equal(w.s.fen,b.s.fen)
  drag(w,'e4','d5')
  await tick()
  await b.reconnect()
  w.dispatch('undo')
  assert.equal(w.s.fen,b.s.fen)
  assert.equal(w.s.board.pieces.d5,'wP')
  assert.equal(w.s.play.ply,3)
  w.dispatch('pgn')
  assert.match(w.files[0][1],/1\. e4 d5 2\. exd5/)
  assert.doesNotMatch(w.files[0][1],/ABC234|Stockfish/)
  w.dispatch('roomsLeave')
  assert.equal(w.s.fen,training)
  assert.deepEqual(w.profile.match,original)
  assert.equal(w.searches+b.searches,0)
  b.dispatch('mode','learn')
  b.dispatch('mode','play')
  assert.equal(b.s.fen,training)
  assert.equal(b.s.rooms.current,null)
})

test('Una respuesta tardía no reabre una sala ni cambia de actividad',async t=>{
  const pending=Promise.withResolvers()
  const a=setup(t,async(path,body)=>body?pending.promise:{rooms:[]})
  await a.dispatch('roomsOpen')
  const joined=a.dispatch('roomsJoin','ABC234')
  assert.equal(a.s.rooms.busy,true)
  a.dispatch('roomsClose')
  a.dispatch('mode','puzzles')
  const before=a.s.fen
  pending.resolve(room())
  await joined
  assert.equal(a.s.mode,'puzzles')
  assert.equal(a.s.rooms.current,null)
  assert.equal(a.s.fen,before)
})

test('Caída tras enviar una jugada. Se vuelve a leer la sala sin duplicarla ni tocar la partida contra la máquina',async t=>{
  let game=room(),posted=0
  const a=setup(t,async(path,body)=>{
    if(!path) return {rooms:[game]}
    if(body) {
      posted++
      game=room({moves:['e2e4'],revision:3})
      throw Error('offline')
    }
    return game
  })
  await a.dispatch('roomsOpen')
  await a.dispatch('roomsResume',game.code)
  drag(a,'e2','e4')
  await tick()
  assert(a.s.rooms.offline && a.s.board.locked)
  assert.equal(a.s.board.ply,0)
  await a.reconnect()
  assert(!a.s.rooms.offline)
  assert.deepEqual(a.s.play.history,['e4'])
  assert.equal(posted,1)
})

test('El servidor confirma las tablas y el abandono. Se retiran solo las salas terminadas',async t=>{
  const moves=['g1f3','g8f6','f3g1','f6g8']
  const first=room({moves:[...moves,...moves],revision:10})
  const other=room({code:'ZAQ765'})
  const a=setup(t,async(path,body)=>{
    if(!path) return {rooms:[first,other]}
    const game=path.startsWith('/ABC234')?first:other
    if(!body) return game
    const claim=path.endsWith('/claim')
    return {...game,state:'finished',reason:claim?'claim':'resign',result:claim?'1/2-1/2':'0-1',revision:game.revision+1}
  })
  await a.dispatch('roomsOpen')
  await a.dispatch('roomsResume',first.code)
  assert(a.s.play.claimable)
  await a.dispatch('claim')
  assert(a.s.play.over)
  assert.deepEqual(a.s.rooms.list.map(x=>x.code),[other.code])
  await a.dispatch('roomsOpen')
  await a.dispatch('roomsResume',other.code)
  await a.dispatch('roomsResign')
  assert.match(a.s.play.status,/abandonan/)
  assert(a.s.play.over && a.s.board.locked)
})

test('El aviso de un movimiento imposible no se arrastra al tablero de entrenamiento',async t=>{
  const a=setup(t,async path=>path?room():{rooms:[room()]})
  const original=a.s.fen
  await a.dispatch('roomsOpen')
  await a.dispatch('roomsResume',room().code)
  drag(a,'e2','e5')
  assert.match(a.s.notice.text,/No puedes mover/)
  a.dispatch('roomsLeave')
  assert.equal(a.s.fen,original)
  assert.equal(a.s.notice,null)
})

test('La identidad privada solo viaja en la cabecera y se conserva al volver a abrir',async t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const saved=new Map(),calls=[]
  const storage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)}
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
  t.after(()=>{
    if(old) Object.defineProperty(globalThis,'localStorage',old)
    else delete globalThis.localStorage
  })
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push({path,...options})
    return Response.json({rooms:[]})
  })
  await browserRooms('')
  await browserRooms('/ABC234/join',{})
  const key=calls[0].headers['X-Player']
  assert.match(key,/^[a-f0-9]{64}$/)
  assert.equal(calls[1].headers['X-Player'],key)
  assert.equal(calls[1].path,'/api/rooms/ABC234/join')
  assert.equal(calls[1].body,'{}')
  assert.equal(calls[1].redirect,'error')
  storage.getItem=()=>{throw Error('disabled')}
  await assert.rejects(browserRooms(''),{code:'storage'})
  assert.equal(calls.length,2)
})

test('Se reabre la última sala al recargar, cambiar de idioma o volver a Jugar. Salir explícitamente lo desactiva',async t=>{
  let code=null
  const bookmark={read:()=>code,write:c=>{code=c}}
  const calls=[]
  const r=room({moves:['e2e4','e7e5'],revision:4})
  const service=async(path,body)=>{
    calls.push({path,body})
    return path?r:{rooms:[r]}
  }
  const options={createRooms:cb=>roomSession(service,cb,{bookmark})}
  const a=setup(t,null,options)
  await a.dispatch('roomsOpen')
  await a.dispatch('roomsResume',r.code)
  assert.equal(code,r.code)
  a.dispatch('mode','learn')
  await a.dispatch('mode','play')
  assert.deepEqual(a.s.play.history,['e4','e5'])
  a.dispose()
  const b=setup(t,null,options)
  assert(b.bridge.inRoom())
  await tick()
  assert.equal(b.s.rooms.current.code,r.code)
  assert.deepEqual(b.s.play.history,['e4','e5'])
  assert.equal(b.searches,0)
  assert(calls.every(({body})=>body===undefined))
  assert.deepEqual(calls.map(c=>c.path),['','/ABC234','/ABC234','/ABC234'])
  b.dispatch('roomsLeave')
  assert.equal(code,null)
  b.dispatch('mode','learn')
  b.dispatch('mode','play')
  assert(!b.bridge.inRoom())
  assert.deepEqual(b.s.play.history,['d4','d5'])
  assert.equal(calls.length,4)
})

test('Una recarga oculta bloquea al motor y a WebMCP hasta reabrir la sala visible con un solo GET',async t=>{
  const profile=fresh()
  profile.match={color:'w',level:3,moves:['d2d4'],claimed:false,helped:false}
  const calls=[]
  const bookmark={read:()=>'ABC234',write(){}}
  const a=setup(t,null,{profile,createRooms:cb=>{
    const s=roomSession(async(path,body)=>{calls.push({path,body});return room()},cb,{bookmark})
    s.suspend()
    return s
  }})
  await tick()
  assert.equal(a.searches,0)
  assert(a.bridge.inRoom())
  assert(a.s.board.locked)
  assert.equal(calls.length,0)
  await a.reconnect()
  assert.equal(a.s.rooms.current.code,'ABC234')
  assert.deepEqual(calls,[{path:'/ABC234',body:undefined}])
  assert.deepEqual(profile.match.moves,['d2d4'])
  assert.equal(a.searches,0)
})

test('Una sala caducada al restaurar nunca se ocupa de nuevo ni reemplaza la partida de entrenamiento',async t=>{
  let code='ABC234'
  const bookmark={read:()=>code,write:v=>{code=v}}
  const calls=[]
  const a=setup(t,null,{createRooms:cb=>roomSession(async(path,body)=>{
    calls.push({path,body})
    throw Object.assign(Error(),{code:'not_found'})
  },cb,{bookmark})})
  await tick()
  assert.equal(code,null)
  assert.match(a.s.rooms.error,/No encontramos/)
  assert.deepEqual(calls,[{path:'/ABC234',body:undefined}])
  a.dispatch('roomsClose')
  assert.deepEqual(a.s.play.history,['d4','d5'])
})
