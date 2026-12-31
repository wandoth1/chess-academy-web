import {test} from 'node:test'
import assert from 'node:assert/strict'
import {estimate,scenarios} from '../sites-usage.mjs'
import {roomSync} from '../dist/room-sync.js'

test('El coste separa aperturas, mensajes sin tarifa confirmada y consumo compartido',()=>{
  const base={visits:30000,games:15000,databaseGiB:0.1}
  assert.equal(estimate(base).credits,134.5)
  const report=estimate({...base,reviews:3750,otherCredits:10,cachedVisits:24000,engineLoads:2000,
    reconnects:600,offlineDownloads:50,offlineRequests:100,extraRequests:200})
  assert.deepEqual(report.breakdown,{pages:126000,games:120000,reviews:7500,
    reconnects:600,engine:4000,offline:5000,extraRequests:200,
    library:0,mcpExtras:0,roomChecks:0,revalidations:0})
  assert.equal(report.requests,263300)
  assert.equal(report.credits,89.5)
  assert.equal(report.webSocket.estimatedMessages,5168550)
  assert.equal(report.webSocket.pricingConfirmed,false)
  assert.ok(report.plans.Pro.exceedsIfAllMessagesCount && !report.plans.Pro.exceeds)
  assert.ok(report.invitations.capacityWarning && !report.invitations.hardSpendingCap)
  assert.ok(estimate({...base,games:0,peakInvites:500}).invitations.capacityWarning)
  for(const options of [{offlineDownloads:1,offlineRequests:0},{cachedVisits:30001},{engineLoads:-1},
    {reviews:1.2},{reconnects:1e30},{gameUp:500},{offlineReloads:1,cachedVisits:30000},{roomChecks:-1}])
    assert.throws(()=>estimate({...base,...options}))
})

test('Biblioteca, revalidación del motor, modo sin conexión y acceso a una plaza antigua',()=>{
  const cost=estimate({visits:3,games:0,databaseGiB:0,cachedVisits:1,offlineReloads:1,
    libraryLoads:1,cachedEngineLoads:1,offlineDownloads:1,roomChecks:1,mcpExtras:1})
  assert.equal(cost.requests,17+1+2+4+2+71+1+1)
  assert.equal(cost.webSocket.estimatedMessages,0)
  assert.equal(cost.webSocket.creditsIfAllMessagesCount,cost.credits)
})

test('El cálculo incluye espectadores, carga inicial y enlaces en el caso activo',()=>{
  const cost=estimate({visits:0,games:0,databaseGiB:0,spectatorVisits:5,spectatorLinks:1})
  assert.equal(cost.breakdown.spectators,5*(81+10)+1)
  assert.equal(cost.requests,456)
  assert.equal(cost.spectators.estimatedPolls,405)
  assert.equal(cost.spectators.dailySuccessfulPollLimit,5000)
  assert.equal(cost.spectators.hardSpendingCap,false)
  assert.throws(()=>estimate({visits:0,games:0,databaseGiB:0,spectatorVisits:-1}))
})

test('Mil jugadores con caché o con mayor actividad y límites compartidos',()=>{
  const {central,busy}=scenarios(1000)
  assert.equal(central.requests,38150)
  assert.equal(central.credits,30.76)
  assert.equal(central.webSocket.creditsIfInboundMessagesCount,61.61)
  assert.equal(central.webSocket.creditsIfAllMessagesCount,82.52)
  assert.equal(central.plans.Plus.reviewIfAllMessagesCount,false)
  assert.equal(busy.plans.Plus.exceedsIfInboundMessagesCount,true)
  assert.equal(busy.plans.Pro.exceedsIfAllMessagesCount,false)
  assert.equal(scenarios(1000,45).central.plans.Plus.exceedsIfAllMessagesCount,true)
  assert.throws(()=>scenarios(0))
})

// Deterministic two-tab model. The real scheduler runs on both sides.
// A move is visible to the rival only after a watch crosses the server.
// HTTP counts and wire transport are separately exercised by sites.test.
test('Dos pestañas, 80 medias jugadas y 20 minutos de reloj simulado',t=>{
  const saved=globalThis.document
  globalThis.document={querySelector:()=>({content:'sites'})}
  t.after(()=>{if(saved) globalThis.document=saved;else delete globalThis.document})
  t.mock.timers.enable({apis:['setTimeout']})
  let time=0,ply=0,watches=0,opens=0
  const received=[]
  function seat(color) {
    let count=0
    const room=()=>({color,code:'ABC234',state:'active',revision:count+2,moves:Array(count)})
    const sync=roomSync({now:()=>time,current:room,pause:()=>assert.fail('pausa durante el juego'),
      subscribe:({onStatus})=>{
        opens++
        onStatus('open')
        const off=()=>{}
        off.watch=()=>{
          watches++
          if(count<ply) {
            assert.equal(count+1,ply)
            count=ply
            received.push(time-ply*15000)
            sync.follow()
          }
        }
        return off
      }})
    t.after(sync.stop)
    sync.follow()
    return ()=>{
      assert.equal(count,ply)
      count=++ply
      sync.follow()
    }
  }
  const players=[seat('w'),seat('b')]
  for(time=100;time<=1205000;time+=100) {
    t.mock.timers.tick(100)
    if(time%15000===0) players[ply%2]()
  }
  t.diagnostic(JSON.stringify({watches,opens,confirmed:received.length,maxDelayMs:Math.max(...received)}))
  assert.equal(received.length,80)
  assert.ok(Math.max(...received)<=5000)
  assert.ok(watches<=410)
  assert.equal(opens,2)
})
