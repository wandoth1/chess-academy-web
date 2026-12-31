// node launcher.mjs [--port 4480] [--minutes 30] [--plies 200]
import './clean-start.mjs'
import {parseArgs} from 'node:util'
import {startSession} from './session.mjs'
import {ownSignals} from './cleanup.mjs'

const {values}=parseArgs({options:{port:{type:'string',default:'4480'},
  minutes:{type:'string',default:'30'},plies:{type:'string',default:'200'}}})
const port=Number(values.port)
if(!Number.isInteger(port) || port<1024 || port>65535) throw Error('Puerto no válido')
const session=await startSession({port,minutes:Number(values.minutes),maxPlies:Number(values.plies)})

console.log(`Partida experimental sin reloj en ${session.origin}
Espectador (solo lectura): ${session.spectator}
Blancas, configuración MCP: ${session.connections.white.config}
Negras,  configuración MCP: ${session.connections.black.config}
Quien pueda leer ambos archivos o listar las tuberías puede jugar las dos plazas.
Se cierra sola a los ${values.minutes} min. Escribe stop y pulsa Intro para cerrarla antes.`)

const limit=setTimeout(()=>process.stdin.destroy(),Number(values.minutes)*60000+30000)
ownSignals(()=>process.stdin.destroy())
process.stdin.setEncoding('utf8')
try {
  for await(const input of process.stdin) if(input.trim()==='stop') break
} catch {}
clearTimeout(limit)
for(const seat of Object.values(session.seats))
  console.log(seat.color+': '+seat.stats.accepted+' jugadas, '+seat.stats.calls+' llamadas, '+seat.stats.requests+' peticiones HTTP')
const dirty=await session.close()
if(dirty.length) {console.log('Limpieza incompleta: '+dirty.join(', '));process.exitCode=1}
process.stdin.destroy()
