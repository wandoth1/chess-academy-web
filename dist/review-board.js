import {updateRoomGame} from './room-game.js'
import {traceLine} from './game.js'
import {tr} from './language.js'

const square=/^[a-h][1-8]$/
const arrow=/^[a-h][1-8][a-h][1-8]$/
const uci=/^[a-h][1-8][a-h][1-8][qrbn]?$/
const maxGame=20_000
const maxLine=24
const maxMarks=8
const fields=['ply','line','arrows','marks']
const roots=new WeakMap()
const histories=new WeakMap()
const invalid=()=>{throw Error(tr('Posición de revisión no válida.','Invalid review position.'))}
const empty=ply=>({ply,line:[],arrows:[],marks:[]})
const copy=({ply,line,arrows,marks})=>({ply,line:line.slice(),arrows:arrows.slice(),marks:marks.slice()})
const distinct=code=>code.slice(0,2)!==code.slice(2,4)

// A transport frame is data, never a FEN, a result, a note or an identity.
// Read only plain data properties. Reject holes, accessors and extra fields
// instead of silently forwarding an unvalidated part of the original object.
function field(object,key) {
  const descriptor=Object.getOwnPropertyDescriptor(object,key)
  if(!descriptor?.enumerable || !Object.hasOwn(descriptor,'value')) invalid()
  return descriptor.value
}
function sequence(input,pattern,limit,unique) {
  if(!Array.isArray(input) || input.length>limit || Reflect.ownKeys(input).length!==input.length+1) invalid()
  const out=[]
  for(let i=0;i<input.length;i++) {
    const value=field(input,i)
    if(typeof value!=='string' || !pattern.test(value) || (pattern!==square && !distinct(value)) ||
      (unique && out.includes(value))) invalid()
    out.push(value)
  }
  return out
}
export function validateFrame(frame,maxPly) {
  if(!Number.isSafeInteger(maxPly) || maxPly<0 || maxPly>maxGame ||
    !frame || typeof frame!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(frame)) ||
    Reflect.ownKeys(frame).length!==fields.length) invalid()
  const ply=field(frame,'ply')
  if(!Number.isSafeInteger(ply) || ply<0 || ply>maxPly) invalid()
  return {ply,line:sequence(field(frame,'line'),uci,maxLine,false),
    arrows:sequence(field(frame,'arrows'),arrow,maxMarks,true),
    marks:sequence(field(frame,'marks'),square,maxMarks,true)}
}

export function sameFrame(a,b) {
  const equalSet=(x,y)=>x.length===y.length && x.every(item=>y.includes(item))
  return !!a && !!b && a.ply===b.ply && a.line.length===b.line.length && a.line.every((m,i)=>m===b.line[i]) &&
    equalSet(a.marks,b.marks) && equalSet(a.arrows,b.arrows)
}

// Only snapshots produced by a verified, finished room can be sent to the
// local engine. The earlier moves never have to travel in the shared frame.
export function reviewRoot(position,extra=[]) {
  const saved=roots.get(position)
  if(!saved) invalid()
  const {source,check,start,history}=saved
  check()
  // WebMCP probes from the visible diagram are private. Their own limit
  // is independent of the number of moves already drawn on the board.
  const moves=sequence(extra,uci,12,false)
  const {b,san,end,keys}=traceLine(source,moves)
  return {fen:b.fen(),historyKeys:keys,san,end,start,moves:history.concat(moves),check}
}

// Keep the full scan linear even for long games. Only the immutable history
// captured during a successful replay is authoritative, never UI fields.
export function reviewHistory(game) {
  if(game?.room?.state!=='finished') invalid()
  return histories.get(game)??histories.get(createReviewBoard(game.room).game)
}

const storageKey='academy-review-favorites-v1'
const maxFavorites=8
const maxTotal=64

// Storage is optional and strictly local. The server can validate a whole
// review without ever opening storage. No profile, token or engine text.
function bookmarks(owner,readFrame) {
  let previous,cache=[]
  function records() {
    const raw=globalThis.localStorage?.getItem(storageKey)??''
    if(raw===previous) return cache
    let list
    try {list=raw.length<=64_000?JSON.parse(raw):null} catch {}
    const rows=[]
    if(Array.isArray(list)) {
      for(const row of list.slice(0,maxTotal)) {
        if(typeof row?.owner!=='string' || row.owner.length>96) continue
        try {
          const frame=row.owner===owner?readFrame(row.frame):validateFrame(row.frame,maxGame)
          rows.push({owner:row.owner,frame})
        } catch {} // Keep unrelated favorites if one saved line is damaged.
      }
    }
    previous=raw
    cache=rows
    return rows
  }
  const mine=row=>row.owner===owner
  function favorites() {
    try {return records().filter(mine).slice(0,maxFavorites).map(row=>copy(row.frame))}
    catch {return []}
  }
  function toggle(frame) {
    const error=()=>Error(tr('No se pudo guardar el favorito en este navegador.',
      'This browser could not save the favorite.'))
    let rows
    try {rows=records().slice()} catch {throw error()}
    const found=rows.findIndex(row=>mine(row) && sameFrame(frame,row.frame))
    if(found>=0) rows.splice(found,1)
    else {
      if(rows.filter(mine).length>=maxFavorites)
        throw Error(tr('Ya tienes ocho favoritos en esta partida. Quita uno para añadir otro.',
          'You already have eight favorites in this game. Remove one to add another.'))
      rows.unshift({owner,frame:copy(frame)})
    }
    try {globalThis.localStorage.setItem(storageKey,JSON.stringify(rows.slice(0,maxTotal)))}
    catch {throw error()}
    return found<0
  }
  return {favorites,toggle}
}

export function createReviewBoard(room) {
  if(room?.state!=='finished') invalid()
  // Replay from standard chess. Neither optional fields on the wire nor the
  // public game returned to the caller can replace these verified snapshots.
  const game=updateRoomGame(null,room)
  if(!game.over || game.room.state!=='finished') invalid()
  const moves=game.moves.slice(),keys=game.keys.slice()
  const fens=game.frames.map(f=>f.fen)
  const original=game.frames.slice(1).map(f=>f.san)
  histories.set(game,Object.freeze({moves:Object.freeze(moves),keys:Object.freeze(keys),
    fens:Object.freeze(fens),original:Object.freeze(original)}))
  const n=moves.length
  function replay(input) {
    const frame=validateFrame(input,n)
    const {ply,line}=frame
    // Do not carry a later repetition, claim or resignation into this line.
    const start={fen:fens[ply],historyKeys:keys.slice(0,ply+1)}
    const {b,san,end,keys:historyKeys}=traceLine(start,line)
    const last=line.at(-1)??moves[ply-1]
    return {frame,fen:b.fen(),turn:b.turn(),historyKeys,variation:san,
      last:last?[last.slice(0,2),last.slice(2,4)]:[],check:b.inCheck(),terminal:end,
      legal:end || line.length===maxLine?[]:b.moves({verbose:true}).map(m=>m.lan)}
  }
  let current=replay(empty(n))
  const ancestors=[]
  const {code,createdAt,updatedAt,color}=game.room
  const local=bookmarks(JSON.stringify([code,createdAt??updatedAt,color]),input=>replay(input).frame)
  const snapshot=()=>copy(current.frame)
  function position() {
    const source=current
    const {fen,turn,historyKeys,last,check,terminal,legal,variation}=source
    const view={...snapshot(),fen,turn,check,terminal,historyKeys:historyKeys.slice(),
      history:original.slice(0,current.frame.ply).concat(variation),last:last.slice(),
      legal:legal.slice(),original:original.slice(),variation:variation.slice()}
    // Repetitions cannot cross a pawn move or capture. Supply Stockfish with
    // the reversible tail plus the hypothetical branch, not just a bare FEN.
    const from=view.ply-Number(fens[view.ply].split(' ')[4])
    roots.set(view,{source,start:fens[from],history:moves.slice(from,view.ply).concat(view.line),
      check(){
        if(current!==source || view.fen!==fen || view.ply!==source.frame.ply ||
          view.line.length!==source.frame.line.length || view.line.some((m,i)=>m!==source.frame.line[i])) invalid()
      }})
    return view
  }
  const checked=input=>copy(replay(input).frame)
  function apply(input,{fresh=false}={}) {
    // Only confirmed frames enter this trail. No speculative online edit,
    // private overlay or diagram from another shared session belongs here.
    const next=replay(input)
    const previous=current.frame
    if(fresh || previous.ply!==next.frame.ply) ancestors.length=0
    else {
      const a=previous.line,b=next.frame.line
      let common=0
      while(common<a.length && a[common]===b[common]) common++
      ancestors.length=Math.min(ancestors.length,common+1,b.length)
      if(common===a.length && b.length>a.length) ancestors[a.length]=previous
    }
    if(!fresh && sameFrame(previous,next.frame)) current.frame=next.frame
    else current=next
    return snapshot()
  }
  function edit(action,value) {
    const frame=snapshot()
    if(action==='jump') return empty(value)
    if(action==='reset') return copy(ancestors[0]??empty(frame.ply))
    if(action==='move' || action==='undo') {
      if(action==='move') {
        if(frame.line.length===maxLine)
          throw Error(tr('La variante admite hasta 24 medias jugadas.','The line can contain up to 24 plies.'))
        frame.line.push(value)
      } else {
        if(!frame.line.pop()) return frame
        const saved=ancestors[frame.line.length]
        if(saved) return copy(saved)
      }
      return {...empty(frame.ply),line:frame.line}
    }
    if(action==='clear') {
      frame.arrows=[]
      frame.marks=[]
    } else if(action==='mark' || action==='arrow') {
      const set=action==='mark'?frame.marks:frame.arrows
      const index=set.indexOf(value)
      if(index!==-1) set.splice(index,1)
      else {
        if(set.length===maxMarks) throw Error(tr('Puedes dibujar hasta ocho flechas y ocho marcas.',
          'You can draw up to eight arrows and eight marks.'))
        set.push(value)
      }
    } else invalid()
    return frame
  }
  const propose=(action,value)=>checked(edit(action,value))
  function change(action,value) {
    const frame=edit(action,value)
    if(action!=='mark' && action!=='arrow' && action!=='clear') return apply(frame)
    current.frame=validateFrame(frame,n)
    return snapshot()
  }
  return {game,snapshot,position,apply,change,checked,propose,favorites:local.favorites,
    toggleFavorite:()=>local.toggle(current.frame)}
}
