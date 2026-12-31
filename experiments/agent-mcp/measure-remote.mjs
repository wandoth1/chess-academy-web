// What periodic polling by a remote client would cost: the real tools behind the
// SDK's HTTP handler, in memory (nothing listens), over the local Sites server.
// Times exclude the network and are not those of a deployed Site.
import './clean-start.mjs'
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import {createMcpHandler} from '@modelcontextprotocol/server'
import {startSession} from './session.mjs'
import {Seat} from './seat.mjs'
import {chessServer} from './tools.mjs'

const LINE=('a2a4 a7a5 h2h4 h7h5 b1c3 b8c6 g1f3 g8f6 a1a3 a8a6 h1h3 h8h6 a3b3 a6b6 h3g3 h6g6 '+
  'c3b5 c6b4 f3g5 f6g4 b5d4 b4d5 g5e4 g4e5 d4f3 d5f6 e4g5 e5g4 b3a3 b6a6 g3h3 g6h6 f3d4 f6d5 '+
  'g5e4 g4e5 d4b5 d5b4 e4g5 e5g4').split(' ')

let reads=0
const session=await startSession({minutes:10,fetch:(url,options)=>{
  if(options.method==='GET') reads++
  return fetch(url,options)
}})
const handler=createMcpHandler(()=>chessServer(session.seats.white))
try {
  for(const [era,mode] of [['2026-07-28',{pin:'2026-07-28'}],['2025-11-25','legacy']]) {
    let requests=0,bytes=0
    const counted=async(url,init)=>{
      requests++
      const response=await handler.fetch(new Request(url,init))
      bytes+=(await response.clone().arrayBuffer()).byteLength
      return response
    }
    const client=new Client({name:'simulated-poller',version:'1'},{versionNegotiation:{mode}})
    await client.connect(new StreamableHTTPClientTransport(new URL('http://mcp.invalid/mcp'),{fetch:counted}))
    await client.listTools()
    const connecting=requests
    const sample=async()=>{
      requests=bytes=0
      const times=[]
      // Ten samples: the server allows 100 requests a minute for each seat.
      for(let i=0;i<10;i++) {
        const from=performance.now()
        const result=await client.callTool({name:'chess_position',arguments:{}})
        // A fast refusal must not pass for a fast answer.
        if(result.isError || !result.content[0].text.includes('"fen"')) throw Error(result.content[0].text)
        times.push(performance.now()-from)
      }
      times.sort((a,b)=>a-b)
      return 'peticiones por consulta '+requests/10+', respuesta '+Math.round(bytes/10)+' B, mediana '+
        times[5].toFixed(0)+' ms, máximo '+times[9].toFixed(0)+' ms'
    }
    console.log('\nProtocolo '+era+': '+connecting+' peticiones para conectar y listar')
    console.log('  posición inicial: '+await sample())
    if(era==='2026-07-28') {
      for(const [ply,uci] of LINE.entries()) {
        const seat=session.seats[ply%2?'black':'white']
        const view=await seat.position()
        const result=await seat.move({uci,revision:view.revision})
        if(!result.accepted) throw Error(uci+' '+result.reason)
      }
      console.log('  tras '+LINE.length+' medias jugadas: '+await sample())
      reads=0
      const from=Date.now()
      // Black to read while it is white's turn: the full wait.
      await session.seats.black.position({wait_seconds:25})
      console.log('  una espera de wait_seconds=25: '+((Date.now()-from)/1000).toFixed(1)+' s y '+reads+' lecturas internas')
    }
    await client.close()
  }
} finally {
  await handler.close()
  await session.close()
}

// The real Seat on simulated time, against a fake room: how many calls an agent
// makes and how many room reads they cause while the other side thinks.
async function waiting(think,{wait=0,every=0}) {
  const real=Date.now
  let now=0,calls=0,reads=0
  const room={code:'AAAAAA',color:'b',createdAt:1,revision:1,state:'active',result:'*',reason:null}
  const seat=new Seat({origin:'http://fake.invalid',secret:'0'.repeat(64),room,
    sleep:async ms=>{now+=ms},
    fetch:async()=>{reads++;return new Response(JSON.stringify({...room,moves:now>=think*1000?['e2e4']:[]}))}})
  Date.now=()=>now
  try {
    for(;;) {
      // Periodic polling starts one interval after its own move; time the model spends is left out.
      now+=every*1000
      calls++
      if((await seat.position({wait_seconds:wait})).your_turn) return {calls,reads}
    }
  } finally {Date.now=real}
}
console.log('\nPartida de 60 medias jugadas, las dos plazas (tiempo simulado, sin modelo ni red)')
console.log('s por jugada | estrategia | llamadas MCP | lecturas internas | jugadas')
for(const think of [20,60,180]) for(const [name,how] of
    [['cada 5 s',{every:5}],['cada 15 s',{every:15}],['espera 25 s',{wait:25}]]) {
  const one=await waiting(think,how)
  console.log([think,name,60*one.calls+60,60*one.reads,60].join(' | '))
}
