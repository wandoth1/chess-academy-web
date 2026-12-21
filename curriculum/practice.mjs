import {Chess} from '../dist/vendor/chess.js'

// The practice keys are the existing skill groups from dist/practice.js.
// Select only from the separate 1,140-puzzle collection, never a lesson diagram.
function skills(puzzle) {
  const b=new Chess(puzzle.fen)
  const previous=b.move(puzzle.moves[0])
  const check=b.inCheck()
  const m=b.move(puzzle.moves[1]), mate=b.isCheckmate()
  const pieces=b.board().flat().filter(Boolean)
  const match={
    'primera-jugada':m.piece==='p'&&!m.captured,
    'al-paso':m.piece==='p'&&m.captured,
    caballo:m.piece==='n'&&m.captured,
    alfil:m.piece==='b'&&m.captured,
    italiana:pieces.length>24,
    'enroque-largo':previous.isKingsideCastle()||previous.isQueensideCastle(),
    'enroque-corto':previous.isKingsideCastle()||previous.isQueensideCastle(),
    'primer-jaque':b.inCheck(),
    'doble-jaque':b.inCheck(),
    'evitar-jaque':check,
    'primer-mate':mate,
    'mate-torre':mate&&m.piece==='r',
    'mate-dama':mate&&m.piece==='q',
    'mate-coz':mate&&m.piece==='n',
    pasillo:mate&&/[18]/.test(m.to),
    pastor:mate&&['f2','f7'].includes(m.to),
    'valor-piezas':['q','r'].includes(m.captured),
    'sin-defensa':puzzle.theme==='Pieza sin defensa',
    intercambios:m.captured&&previous.captured&&m.to===previous.to,
    simplificar:m.captured&&previous.captured&&m.to===previous.to,
    doble:puzzle.theme==='Ataque doble',
    clavada:puzzle.theme==='Clavada',
    enfilada:puzzle.theme==='Enfilada',
    descubierta:puzzle.theme==='Ataque a la descubierta',
    'corte-torre':pieces.length<=13&&m.piece==='r',
    oposicion:pieces.length<=8,
    tablas:pieces.length<=8,
    promocion:pieces.some(p=>p.type==='p'&&p.square[1]===(p.color==='w'?'7':'2'))
  }
  match.subpromocion=match.promocion
  return Object.keys(match).filter(key=>match[key])
}

export function assignPractice(course,puzzles) {
  const pools=new Map(),plays=new Map()
  for(const p of puzzles) for(const key of skills(p)) {
    if(!pools.has(key)) pools.set(key,[])
    pools.get(key).push(p)
  }
  for(const lesson of course) {
    const target=[700,840,1000,1200,1450,1700][lesson.stage-1]
    const cost=p=>Math.abs(p.rating-target)+(plays.get(p.id)??0)*150
    const pool=pools.get(lesson.practice)
    if(!pool||pool.length<3) throw Error('Insufficient practice for '+lesson.practice)
    const selection=pool.slice().sort((a,b)=>cost(a)-cost(b)).slice(0,3).sort((a,b)=>a.rating-b.rating)
    lesson.practiceIds=selection.map(({id})=>id)
    for(const id of lesson.practiceIds) plays.set(id,(plays.get(id)??0)+1)
  }
}
