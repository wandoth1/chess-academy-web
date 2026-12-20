import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bridgeReply,rivalOrder,rivals,newMatch,snapshot} from '../dist/sessions.js'
import {standard,lookup,move} from '../dist/game.js'
import {fresh,decode,record} from '../dist/profile.js'
import {dailyPlan,transferPuzzle,startingPool} from '../dist/training.js'

test('El orden de presentación no cambia los rivales guardados, el color ni el PGN',()=>{
  assert.deepEqual(rivalOrder,[1,2,8,3,9,4,5,6,7])
  assert.deepEqual(rivals.slice(0,7),['Aprendiz','Aficionado','Stockfish · Inicial','Stockfish · Básico',
    'Stockfish · Intermedio','Stockfish · Avanzado','Stockfish · Experto'])
  for(const level of rivalOrder) {
    const color=level%2?'w':'b'
    const original=newMatch({level,color,moves:['e2e4','e7e5'],helped:true})
    const restored=newMatch(decode({...fresh(),match:snapshot(original)},[],[]).match)
    assert.deepEqual(snapshot(restored),snapshot(original))
    assert.equal(restored.b.pgn(),original.b.pgn())
    assert.equal(restored.b.getHeaders()[color==='w'?'Black':'White'],
      level>=3&&level<=7?'Stockfish 18':rivals[level-1])
    if(level>7) assert.ok(newMatch({color:'b',level}).status.includes(rivals[level-1]))
  }
  assert.throws(()=>newMatch({color:'w',level:10}),/Partida no válida/)
})

test('Los dos rivales puente reproducen el historial en el motor y el primero alterna con juego local',async()=>{
  const {signal}=new AbortController()
  for(const level of [8,9]) {
    const play=newMatch({level,color:'w',moves:['e2e4']})
    const before=snapshot(play)
    const calls=[]
    const engine={async search(fen,options) {
      calls.push({fen,...options})
      return {bestmove:'e7e5',pv:['e7e5','g1f3']}
    }}
    const response=await bridgeReply(engine,play,signal,{rng:()=>0.9})
    assert.deepEqual(response,{bestmove:'e7e5'})
    assert.deepEqual(calls,[{fen:standard,level:level===8?0:2,ms:level===8?120:180,
      signal,moves:['e2e4'],gameId:play.positionId}])
    assert.notEqual(calls[0].moves,play.moves)
    if(level===8) {
      const local=await bridgeReply(engine,play,signal,{rng:()=>0.3,delayMs:0})
      assert.ok(lookup(play.b,local.bestmove))
      assert.equal(calls.length,1)
    }
    assert.deepEqual(snapshot(play),before)
  }
})

test('Los rivales puente rematan el mate directo y se detienen en posiciones terminales',async()=>{
  for(const level of [8,9]) {
    const options={level,color:'w',moves:['f2f3','e7e5','g2g4']}
    assert.deepEqual(await bridgeReply(null,newMatch(options)),{bestmove:'d8h4'})
    options.moves.push('d8h4')
    assert.deepEqual(await bridgeReply(null,newMatch(options)),{bestmove:null})
  }
})

test('Se descartan jugadas imposibles, turnos cancelados y respuestas que llegan tarde',async()=>{
  const play=newMatch({color:'b',level:9})
  const abort=new AbortController()
  const engine={async search(){abort.abort();return {bestmove:'e2e4'}}}
  await assert.rejects(bridgeReply(engine,play,abort.signal),{name:'AbortError'})
  await assert.rejects(bridgeReply(null,play,abort.signal),{name:'AbortError'})
  await assert.rejects(bridgeReply({search:async()=>({bestmove:'a1a8'})},play),/ilegal/)
  const late=bridgeReply({search:async()=>({bestmove:'e2e4'})},play)
  move(play,'d2d4')
  await assert.rejects(late,{name:'AbortError'})
  const cancel=new AbortController()
  const delayed=bridgeReply(null,newMatch({color:'b',level:8}),cancel.signal,{rng:()=>0.1})
  cancel.abort()
  await assert.rejects(delayed,{name:'AbortError'})
})

test('El reto personal aparece primero e indica el número de jugada de blancas y negras',()=>{
  const profile=fresh()
  const now=new Date()
  const lessons=[{id:'uno'}]
  const white={ply:23,solved:false,due:0}
  const black={ply:14,solved:true,due:now.getTime()}
  profile.challenges=[white,black]
  const tasks=dailyPlan(profile,lessons,now)
  assert.deepEqual(tasks.map(t=>t.type),['personal','lesson','tactics','turns'])
  assert.equal(tasks[0].detail,'Jugada 7 de tu partida')
  assert.equal(tasks[0].index,1)
  assert.equal(dailyPlan(profile,lessons,now,new Set([black]))[0].detail,'Jugada 12 de tu partida')
  assert.equal(dailyPlan(profile,lessons,now,new Set([black,white]))[0].type,'lesson')
  profile.day.personal=true
  assert.equal(dailyPlan(profile,lessons,now)[0].detail,'Reto completado')
})

const now=+new Date(2026,2,30,0,1)
const yesterday=+new Date(2026,2,29,0,0)
const pin=(id,rating=800)=>({id,rating,theme:'Clavada'})
const fork=id=>({id,rating:800,theme:'Ataque doble'})
const failed={correct:0,attempts:1,stage:0,due:now+600000,lastPractice:yesterday,lastMiss:yesterday}

test('La transferencia respeta la iniciación y los repasos vencidos incluso si queda un ejercicio del mismo tema',()=>{
  const profile=fresh()
  const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
  const source=puzzles.find(p=>p.theme==='Clavada')
  record(profile,source,false,false,yesterday)
  assert.equal(transferPuzzle(profile,puzzles,[source.id],now),null)
  for(let i=0;i<8;i++) record(profile,startingPool(profile,puzzles)[0],true,true,now)
  assert.equal(transferPuzzle(profile,puzzles,[],now),null)
  record(profile,source,true,true,now)
  const restored=decode(profile,[],puzzles,now)
  const before=structuredClone(restored)
  const next=transferPuzzle(restored,puzzles,[source.id],now)
  assert.equal(next.theme,source.theme)
  assert.ok(!profile.records[next.id])
  assert.deepEqual(before,restored)
})

test('Se elige el patrón más débil cerca del nivel actual sin repetir intentos, reservas o diagramas',()=>{
  const profile=fresh()
  profile.records.a={...failed}
  profile.records.b={...failed,attempts:10,correct:9}
  const source={...pin('a'),fen:standard,moves:['e2e4']}
  const duplicate={...source,id:'duplicate',fen:standard.replace('0 1','0 8')}
  const next=pin('near',850)
  const fallback=fork('other')
  const all=[source,fork('b'),fallback,duplicate,pin('active'),pin('paused'),pin('earlier'),pin('uncertain'),
    pin('skip'),pin('far',1300),next]
  profile.bookmark={mode:'puzzles',id:'active'}
  profile.pausedStudy={mode:'puzzles',id:'paused'}
  profile.earlierStudy={mode:'puzzles',id:'earlier'}
  profile.exploring=['uncertain']
  assert.equal(transferPuzzle(profile,all,['skip'],now),next)
  assert.equal(transferPuzzle(profile,all,['skip','near','far'],now),fallback)
})

test('Solo cuentan fallos de ayer o del último repaso de hoy, nunca intentos neutrales ni fechas futuras',()=>{
  const profile=fresh()
  const all=[pin('a'),pin('next'),fork('b'),fork('other')]
  const choose=()=>transferPuzzle(profile,all,[],now)
  for(const at of [yesterday-1,now,now+1]) {
    profile.records.a={...failed,lastMiss:at,lastPractice:at}
    assert.equal(choose(),null)
  }
  profile.records.a={...failed,lastMiss:undefined}
  assert.equal(choose(),all[1])
  profile.records.a.retried=1
  assert.equal(choose(),null)
  profile.records.a={...failed,attempts:2,lastMiss:now-1,lastPractice:now-1}
  assert.equal(choose(),all[1])
  profile.records.b={...failed,attempts:2,lastMiss:now,lastPractice:now}
  assert.equal(choose(),all[3])
  profile.records.b={attempts:2,correct:2,lastPractice:now,stage:2}
  assert.equal(choose(),null)
})
