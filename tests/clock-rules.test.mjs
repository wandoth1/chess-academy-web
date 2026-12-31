import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Chess} from '../dist/vendor/chess.js'
import {createBoard} from '../dist/game.js'
import {publicRoom,roomGame,timeoutResult,updateRoomGame} from '../dist/room-game.js'
import {checkpoint,clockView,deliver,flag,flagTime,newClock,observe,play,validate,view} from '../server/room-rules.mjs'
import {deliveryGrace,firstTurnGrace,flagMargin,formatClock,timeControls,timeLeft,untilFlag,validClock} from '../dist/clock.js'

const T=1_800_000_000_000
function game(control='3+2') {
  const room={code:'ABC234',white:'w',black:'b',state:'active',revision:2,createdAt:T,updatedAt:T,
    moves:[],result:'*',reason:null,...(control?{clock:newClock(control)}:{})}
  let position=checkpoint(createBoard())
  const act=(player,action,uci,now)=>{
    position=play(room,player,action,{revision:room.revision,uci},position,now)
    room.revision++
  }
  return {room,act,move:(player,uci,now)=>act(player,'move',uci,now),get position(){return position}}
}
// Both free moves, then White receives the reply at T+10 s.
function started(control='3+2') {
  const g=game(control)
  g.move('w','e2e4',T+1000)
  g.move('b','e7e5',T+2000)
  assert.equal(deliver(g.room,'w',T+10_000),'start')
  return g
}

test('Ritmos ofrecidos y cuerpos admitidos al crear',()=>{
  assert.deepEqual(timeControls,['3+0','3+2','5+0','5+3','10+0','10+5'])
  for(const clock of timeControls) {
    validate('create',{color:'w',clock})
    assert.ok(validClock(newClock(clock)))
  }
  validate('create',{color:'random'})
  for(const body of [{color:'w',clock:'1+0'},{color:'w',clock:''},{color:'w',clock:null},
    {color:'w',clock:'3+2',w:999999},{color:'w',time:'3+2'},{clock:'3+2'}])
    assert.throws(()=>validate('create',body),/invalid/)
  // A move can never carry a time.
  assert.throws(()=>validate('move',{revision:2,uci:'e2e4',w:1}),/invalid/)
})

test('No corre al esperar ni al unirse, ni en la primera jugada de cada uno',()=>{
  const g=game('3+2')
  g.room.state='waiting'
  assert.deepEqual(view(g.room,'w',T+86_000_000).clock,{control:'3+2',w:180_000,b:180_000,running:null,wait:null})
  g.room.state='active'
  assert.equal(clockView(g.room,T+3_600_000).running,null)
  g.move('w','e2e4',T+3_600_000)
  assert.equal(clockView(g.room,T+7_200_000).running,null)
  assert.equal(g.room.clock.w,182_000,'incremento tras la primera jugada')
  g.move('b','e7e5',T+7_200_000)
  // White's clock waits for White to receive the reply, but not forever.
  const replied=T+7_200_000
  assert.deepEqual(clockView(g.room,replied+1000),{control:'3+2',w:182_000,b:182_000,running:'w',wait:59_000})
  assert.equal(clockView(g.room,replied-5000).wait,firstTurnGrace,'un reloj de servidor atrasado no invalida la respuesta')
  assert.equal(flagTime(g.room),replied+firstTurnGrace+182_000)
  assert.equal(deliver(g.room,'b',replied+1000),false,'quien ha movido no arranca el reloj')
  assert.equal(deliver(g.room,'w',replied+9000),'start')
  assert.equal(deliver(g.room,'w',replied+9500),false,'otra pestaña no reinicia')
  assert.equal(g.room.clock.since,replied+9000)
  assert.equal(clockView(g.room,replied+69_000).w,122_000)
})

test('Se descuenta al que mueve y el incremento solo llega con una jugada legal aceptada',()=>{
  const g=started('3+2')
  const before=structuredClone(g.room.clock)
  assert.throws(()=>g.move('w','e1e3',T+20_000),/illegal/)
  assert.throws(()=>g.move('b','a7a6',T+20_000),/turn/)
  assert.throws(()=>play(g.room,'w','move',{revision:1,uci:'g1f3'},g.position,T+20_000),/stale/)
  assert.deepEqual(g.room.clock,before)
  g.move('w','g1f3',T+20_000)
  assert.equal(g.room.clock.w,182_000-10_000+2000)
  assert.equal(g.room.clock.b,182_000)
  assert.equal(g.room.clock.since,T+20_000+deliveryGrace)
})

test('El turno empieza al recibir la jugada o, como máximo, tres segundos después',()=>{
  const g=started('5+0')
  g.move('w','g1f3',T+20_000)
  assert.equal(clockView(g.room,T+21_000).b,300_000,'aún dentro del margen de entrega')
  assert.equal(clockView(g.room,T+21_000).wait,2000)
  assert.equal(deliver(g.room,'b',T+21_000),'early')
  assert.equal(clockView(g.room,T+31_000).b,290_000)
  // A closed tab does not stop the clock: it starts by itself.
  const away=started('5+0')
  away.move('w','g1f3',T+20_000)
  assert.equal(clockView(away.room,T+20_000+deliveryGrace+5000).b,295_000)
  assert.equal(deliver(away.room,'b',T+60_000),false)
  assert.equal(away.room.clock.since,T+20_000+deliveryGrace)
})

test('Quien no vuelve tras la primera jugada pierde por tiempo',()=>{
  const g=game('3+0')
  g.move('w','e2e4',T)
  g.move('b','e7e5',T+1000)
  const deadline=T+1000+firstTurnGrace+180_000
  assert.equal(flag(g.room,g.position,deadline-1),false)
  assert.equal(flag(g.room,g.position,deadline),true)
  assert.deepEqual([g.room.result,g.room.reason],['0-1','timeout'])
})

test('Justo antes, en el instante y después del vencimiento',()=>{
  const deadline=T+10_000+182_000
  const early=started('3+2')
  assert.equal(flagTime(early.room),deadline)
  assert.equal(flag(early.room,early.position,deadline-1),false)
  early.move('w','g1f3',deadline-1)
  assert.equal(early.room.clock.w,2001)
  for(const now of [deadline,deadline+1]) {
    const late=started('3+2')
    assert.equal(flag(late.room,late.position,now),true)
    assert.deepEqual([late.room.state,late.room.reason,late.room.result,late.room.clock.w,late.room.clock.since],
      ['finished','timeout','0-1',0,null])
    assert.equal(late.room.updatedAt,deadline,'la partida terminó al caer la bandera')
    assert.equal(late.room.moves.length,2,'la jugada tardía no se aplica')
    assert.equal(flag(late.room,late.position,now+9999),false,'no se termina dos veces')
  }
  // A reader waits a margin so an in-time move still being committed wins.
  const read=started('3+2')
  assert.equal(observe(read.room,read.position,'b',deadline+flagMargin-1),false)
  assert.equal(observe(read.room,read.position,'b',deadline+flagMargin),'flag')
})

test('Mate, tablas acordadas, reclamación y abandono detienen los relojes',()=>{
  const mate=game('3+0')
  for(const [i,uci] of ['f2f3','e7e5','g2g4','d8h4'].entries()) mate.move(i%2?'b':'w',uci,T+i*1000)
  assert.deepEqual([mate.room.reason,clockView(mate.room,T+1e9).running],['checkmate',null])
  assert.equal(mate.room.clock.since,null)

  const resign=started('3+0')
  resign.act('w','resign',undefined,T+40_000)
  assert.equal(resign.room.clock.w,150_000)
  assert.equal(clockView(resign.room,T+1e9).w,150_000)

  const offer=started('3+0')
  offer.act('b','offer',undefined,T+20_000)
  offer.act('w','accept',undefined,T+30_000)
  assert.deepEqual([offer.room.result,offer.room.clock.w,offer.room.clock.since],['1/2-1/2',160_000,null])

  const claim=game('10+0'),cycle=['g1f3','g8f6','f3g1','f6g8']
  for(const [i,uci] of [...cycle,...cycle].entries()) {
    claim.move(i%2?'b':'w',uci,T)
    if(i===1) deliver(claim.room,'w',T)
  }
  claim.act('w','claim',undefined,T+1000)
  assert.deepEqual([claim.room.reason,claim.room.result,claim.room.clock.since],['claim','1/2-1/2',null])
})

// The flag always belongs to the side to move in these positions.
const flagCases=[
  ['dama contra rey solo: el rival no tiene material','4k3/8/8/8/8/8/8/3QK3 w - - 0 1','1/2-1/2'],
  ['caballo contra dama sola','4k3/8/8/8/8/8/3Q4/n3K3 w - - 0 1','1/2-1/2'],
  ['alfiles del mismo color','4k3/8/8/8/8/8/1b6/B3K3 w - - 0 1','1/2-1/2'],
  ['caballo contra peón: existe mate de ayuda','4k3/8/8/8/8/8/P7/n3K3 w - - 0 1','0-1'],
  ['alfil contra peón: existe mate de ayuda','4k3/8/8/8/8/8/P7/b3K3 w - - 0 1','0-1'],
  ['rey en jaque obligado a capturar la última pieza','k7/1Q6/8/8/8/8/8/4K3 b - - 0 1','1/2-1/2'],
  ['muralla de peones que ningún rey puede cruzar','8/8/8/1k6/p1p1p1p1/P1P1P1P1/8/4K3 w - - 0 1','1/2-1/2'],
  ['muralla con un hueco: el rey entra','8/8/8/1k6/p1p1p3/P1P1P3/8/4K3 w - - 0 1','0-1'],
  ['posición inicial','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1','0-1'],
  ['negras sin tiempo ante una torre','4k3/8/8/8/8/8/8/R3K3 b - - 0 1','1-0']
]
test('Resultado por tiempo según las posibilidades reales de mate',()=>{
  for(const [name,fen,result] of flagCases) {
    const b=new Chess(fen)
    assert.equal(timeoutResult(b,b.turn()),result,name)
    assert.equal(b.fen(),fen,'no altera el tablero')
  }
  // The same kind of wall with an en passant capture is still open.
  const ep=new Chess('3k4/8/8/4p2p/1p1pP1pP/pPpP1pP1/P1P2P2/K7 b - e3 0 1')
  assert.ok(ep.moves().includes('dxe3'))
  assert.equal(timeoutResult(ep,'b'),'1-0')
  // Proof that the two helpmates claimed above are real checkmates.
  for(const fen of ['8/8/8/8/8/1N6/p1K5/k7 b - - 0 1','8/8/8/8/8/2B5/p7/k1K5 b - - 0 1'])
    assert.ok(new Chess(fen).isCheckmate(),fen)
})

test('Límite documentado: una fortaleza con alfil se puntúa como derrota',()=>{
  // Dead by hand analysis, but outside the pawn-only wall detector.
  const b=new Chess('2b1k3/8/8/1p1p1p1p/1P1P1P1P/8/8/4K3 w - - 0 1')
  assert.equal(timeoutResult(b,'w'),'0-1')
})

const invite=(more={})=>({code:'ABC234',color:'w',state:'active',revision:4,moves:['e2e4','e7e5'],
  result:'*',reason:null,updatedAt:T,createdAt:T,clock:{control:'3+2',w:100,b:200,running:'w',wait:0},...more})

test('El cliente acepta un final por tiempo válido y rechaza relojes dañados',()=>{
  const done={state:'finished',reason:'timeout',result:'0-1',revision:5,clock:{control:'3+2',w:0,b:200,running:null,wait:null}}
  const live=updateRoomGame(null,invite())
  const ended=updateRoomGame(live,invite(done))
  assert.match(ended.status,/sin tiempo/)
  assert.equal(ended.b.getHeaders().Termination,'time forfeit')
  assert.equal(ended.b.getHeaders().TimeControl,'180+2')
  assert.equal(roomGame({color:'b',moves:['e2e4','e7e5'],reason:'timeout',result:'1/2-1/2'}).result,'1/2-1/2')
  assert.throws(()=>roomGame({color:'w',moves:['e2e4','e7e5'],reason:'timeout',result:'1-0'}),'no puede ganar quien no mueve el reloj')
  assert.throws(()=>roomGame({color:'w',moves:['e2e4'],reason:'timeout',result:'1-0'}))
  for(const clock of [null,{},{control:'1+0',w:1,b:1,running:null,wait:null},
    {control:'3+2',w:-1,b:1,running:null,wait:null},{control:'3+2',w:1.5,b:1,running:null,wait:null},
    {control:'3+2',w:1,b:1,running:null,wait:0},{control:'3+2',w:1,b:1,running:'x',wait:0}])
    assert.throws(()=>publicRoom(invite({clock})),undefined,JSON.stringify(clock))
  assert.throws(()=>publicRoom(invite({...done,clock:{control:'3+2',w:0,b:1,running:'w',wait:0}})))
  assert.equal(publicRoom(invite({clock:undefined})).clock,undefined,'las salas sin reloj no cambian')
  assert.equal(publicRoom(invite({clock:{...invite().clock,secret:'x'}})).clock.secret,undefined)
})

test('La cuenta local usa solo el tiempo transcurrido desde la respuesta',()=>{
  const clock={control:'3+2',w:12_000,b:9000,running:'w',wait:3000,at:500}
  assert.equal(timeLeft(clock,'w',500),12_000)
  assert.equal(timeLeft(clock,'w',3500),12_000)
  assert.equal(timeLeft(clock,'w',8500),7000)
  assert.equal(timeLeft(clock,'b',8500),9000)
  assert.equal(timeLeft(clock,'w',1e9),0)
  assert.equal(untilFlag(clock,1500),14_000)
  assert.equal(untilFlag({...clock,wait:null},1500),null)
  assert.deepEqual([180_000,59_001,10_000,9999,1,0].map(formatClock),['3:00','1:00','0:10','10.0','0.1','0.0'])
})
