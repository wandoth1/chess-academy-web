import {tr} from './language.js'
import {courseRows} from './course-data.js'

// A short set trains one shared skill. "Mates on f7 or f2" does not imply
// that the game followed the same opening, or even used the same pieces.
const sets=[
  ['primera-jugada defensa-alekhine defensa-francesa','MZ2x1 qz72m okq8N','Avances de peón','Pawn pushes'],
  ['primera-captura captura-peon al-paso defensa-caro-kann','rqrvQ WgRHl Z5R7u','Capturas de peón','Pawn captures'],
  ['torre','NsX4e cPAKy Kfcmq','Mates con torre','Rook mates'],
  ['alfil apertura-espanola','1bfPO FQAFc RbSjD','Capturas de alfil','Bishop captures'],
  ['dama','CSzhs jFfqG xhR6j','Mates con dama','Queen mates'],
  ['caballo','WvMdw shr0Y PzFeP','Capturas de caballo','Knight captures'],
  ['rey','DPNxl dmwsQ tY7QV','Capturas del rey','King captures'],
  ['primer-jaque doble-jaque','igbMD 5NJ8i 5qGfB','Jugadas con jaque','Checking moves'],
  ['evitar-jaque bloqueo prevenir-mate','DmDch bU4l3 5AX3j','Salir del jaque','Escaping check'],
  ['primer-mate','CSzhs NsX4e jFfqG','Mate en una','Mate in one'],
  ['valor-piezas','XFgUL 86muz nZcM3','Captura de torre o dama','Rook or queen captures'],
  ['sin-defensa','K6YLp WvMdw ixvnb','Piezas sin defensa','Hanging pieces'],
  ['intercambios simplificar','rqrvQ K6YLp FVhhI','Recapturas','Recaptures'],
  ['pastor defensa-pastor','udr4Z PUwVy hx1EQ','Mates en f7 o f2','Mates on f7 or f2'],
  ['italiana apertura-escocesa gambito-dama','jFfqG dTHGj iWeFc','Táctica con muchas piezas','Tactics on a crowded board'],
  ['enroque-corto enroque-largo','pADOr 7SMQS ieFav','Tras el enroque rival','After the opponent castles'],
  ['pasillo','NsX4e JnWAb Kfcmq','Mates en la primera u octava fila','Mates on the first or eighth rank'],
  ['doble','9PiJZ zHZoC Dd9YX','Ataques dobles','Double attacks'],
  ['clavada','Bgpzt IlLoH rqrvQ','Clavadas','Pins'],
  ['enfilada','iCnFD hMtci cpZg9','Enfiladas','Skewers'],
  ['descubierta','5NJ8i 86muz FQAFc','Descubiertas','Discovered attacks'],
  ['mate-coz','eBjMe udr4Z arF8T','Mates con caballo','Knight mates'],
  ['promocion cuadrado rey-peon subpromocion','rqrvQ mX279 nZcM3','Posiciones con peones avanzados','Positions with advanced pawns'],
  ['tablas recurso-ahogado oposicion','cpZg9 3OFQj zrr6H','Táctica con pocas piezas','Tactics with few pieces'],
  ['mate-dama','EI1II BKLTK JnWAb','Mates con dama','Queen mates'],
  ['mate-torre escalera','yhI6L yaObJ oVQwc','Mates con torre','Rook mates'],
  ['corte-torre','Bgpzt iCnFD hMtci','Torres en el final','Rooks in the endgame']
]
const series=new Map()
for(const [lessons,puzzles,es,en] of sets) {
  const skill={ids:puzzles.split(' '),label:tr(es,en)}
  for(const id of lessons.split(' ')) series.set(id,skill)
}
for(const {id,practice,practiceIds} of courseRows) series.set(id,{ids:practiceIds,label:series.get(practice).label})
export function practiceFor(id,items) {
  const group=series.get(id)
  if(!group) return null
  const boards=group.ids.map(key=>items.find(p=>p.id===key))
  return boards.every(Boolean)?{items:boards,label:group.label,id}:null
}
