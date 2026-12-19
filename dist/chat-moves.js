import { Chess } from './vendor/chess.js'
import { lookup, sanEs, sides, automaticEnd, endings, key, standard } from './game.js'
import { explainMove } from './coach.js'
import { teachingNote } from './tutor.js'

const pieceCodes={peon:'p',caballo:'n',alfil:'b',torre:'r',rey:'k',dama:'q',reina:'q'}
const notation=s=>s.replace(/[+#?!]+$/,'').replaceAll('0','O').toLowerCase()
export const simplify=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()

// Resolve what the student typed against legal moves, without ever playing one.
// Prefer Spanish SAN (R = rey) over English. Coordinates are unambiguous.
export function candidate(text,fen) {
  const b=new Chess(fen)
  const q=simplify(text)
  const coordinate=q.match(/\b([a-h][1-8])\s*(?:[-x→]|a|hasta|al)?\s*([a-h][1-8])([qrbn])?\b/)
  const described=q.match(/\b(peon|caballo|alfil|torre|rey|dama|reina)\s+(?:(?:a|al|en|hasta|por|captura en)\s+)?([a-h][1-8])\b/)
  const tokens=q.match(/\b(?:[o0]-[o0](?:-[o0])?|[dtcarqknbr][a-h1-8]?x?[a-h][1-8](?:=[dtcaqrbn])?|[a-h]x[a-h][1-8](?:=[dtcaqrbn])?|[a-h][1-8](?:=[dtcaqrbn])?)\b/g)??[]
  // A square can be a question about a target rather than a pawn move.
  const asksMove=/\b(jugar|juego|jugase|jugara|jugaria|juegan|juega|jugaron|jugo|jugue|hago|hace|hizo|muevo|mover|moviera|mueve|avanzar|avanzo|pruebo|probar|saco|si|seria|es buena|es malo|es buena idea|funciona|sirve|conviene|evaluar|analiza)\b/.test(q)
  if(!coordinate && !tokens.length) return null
  if(!coordinate && tokens.length>1) return {text:'Estudiemos una jugada cada vez. Escribe la primera, por ejemplo «¿Y si juego Cf3?».'}
  const tok=tokens[0]
  if(!coordinate && /^[a-h]\d$/.test(tok) && !asksMove &&
      !/^(?:¿?(?:por que|que tal|mejor|como ves|explicame|y|que opinas de) )?[a-h]\d[?.!]*$/.test(q)) return null
  const legal=b.moves({verbose:true})
  let matches
  if(coordinate) {
    const [,from,to,promotion]=coordinate
    matches=legal.filter(m=>m.from===from && m.to===to && (!promotion || m.promotion===promotion))
  } else if(described && asksMove) {
    matches=legal.filter(m=>m.to===described[2] && m.piece===pieceCodes[described[1]])
  } else {
    matches=legal.filter(m=>notation(sanEs(m.san))===notation(tok))
    if(!matches.length && !tok.startsWith('r')) matches=legal.filter(m=>notation(m.san)===notation(tok))
  }
  if(matches.length>1) return {text:'Hay varias opciones. Indica cuál quieres probar con sus casillas, por ejemplo '+matches.map(m=>m.lan).join(' o ')+'.'}
  if(!matches.length) return {text:'No encuentro esa jugada entre las legales de las '+sides[b.turn()]+'. Comprueba el turno y escribe origen y destino, por ejemplo e2e4. Para coronar añade q, r, b o n.'}
  return {move:matches[0].lan}
}

export function previousMove(ctx,who) {
  for(let i=ctx.moves.length-1;i>=0;i--) {
    const f=ctx.frames[i+1]
    if(who && f.color!==who) continue
    return {fen:ctx.frames[i].fen,move:ctx.moves[i],historyKeys:ctx.historyKeys.slice(0,i+1),opponent:f.color!==ctx.color,
      prefix:(f.color===ctx.color?'Jugaste ':'Tu rival jugó ')+f.es+'. '}
  }
  return null
}

export function unpackMove(choice) {
  const b=new Chess(choice.fen)
  const m=lookup(b,choice.move)
  if(!m) throw Error('Jugada no disponible')
  b.move(m)
  const historyKeys=[...choice.historyKeys,key(b)]
  const end=automaticEnd(b,historyKeys)
  return {fen:b.fen(),historyKeys,end,m,turn:b.turn()}
}

export function describeChoice(choice) {
  const {m,end}=unpackMove(choice)
  const {fen,move,historyKeys}=choice
  const prefix=choice.prefix??sanEs(m.san)+' es legal para las '+sides[m.color]+'. '
  let text=explainMove(fen,move,{reply:choice.opponent})
  const note=teachingNote(fen,move,{historyKeys})
  if(end && !text.includes(endings[end])) text=endings[end]
  if(note && !text.includes(note) && (!choice.opponent||end) && !note.startsWith('El rival puede dar mate en una')) text+=' '+note
  if(fen===standard && move==='e2e4') text='El peón ocupa el centro y controla d5 y f5. Al dejar libre e2, abre dos diagonales, la de la dama de d1 y la del alfil de f1. ¿Ves cómo podrían llegar a atacar juntos f7?'
  return {text:prefix+text,squares:[m.from,m.to],choice,focus:m.to}
}
