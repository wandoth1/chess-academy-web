import {tr} from './language.js'
import {courseRows} from './course-data.js'

// These ranges guide a choice of lesson. They never assign a rating or lock a stage.
const bands=[
  ['Desde cero','Starting out','0–600'],
  ['Primeras partidas','First games','600–800'],
  ['Táctica y finales','Tactics and endgames','800–1000'],
  ['Planes y defensa','Planning and defence','1000–1200'],
  ['Cálculo y estrategia','Calculation and strategy','1200–1500'],
  ['Juego de competición','Tournament play','1500–1800']
]
export const stages=bands.map(([es,en,range],i)=>({id:i+1,title:tr(es,en),range}))
export const stageName=(stage,lang)=>bands[stage-1][lang==='en'?1:0]
const byId=new Map(courseRows.map(({id,stage})=>[id,stage]))
for(const id of 'apertura-espanola apertura-escocesa defensa-francesa defensa-caro-kann gambito-dama defensa-alekhine doble clavada enfilada cuadrado rey-peon'.split(' ')) byId.set(id,2)
for(const id of 'descubierta mate-coz doble-jaque oposicion simplificar recurso-ahogado corte-torre'.split(' ')) byId.set(id,3)
export function courseStep(id) { return byId.get(id)??1 }
