import {Chess} from './vendor/chess.js'
import {automaticEnd,key,names,sanEs,standard} from './game.js'
import {tr} from './language.js'

const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim()
export const local=pair=>tr(pair[0],pair[1])
export const tabs=['openings','games','guess']
export function findGames(games,query,guess=false) {
  const words=fold(query).split(' ')
  return games.filter(g=>{
    if(guess&&!g.moments.length) return false
    // Neither the titles nor a search match should give away the motif.
    const fields=[g.white,g.black,g.year,g.event]
    if(!guess) fields.push(local(g.title))
    const text=fold(fields.join(' '))
    return words.every(w=>text.includes(w))
  })
}
const notation=(move,n)=>(move.color==='w'?n+'. ':n+'… ')+sanEs(move.san)
function play(board,uci) {
  const n=board.moveNumber()
  const m=board.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
  return {uci,fen:board.fen(),label:notation(m,n),san:sanEs(m.san),color:m.color,key:key(board)}
}
function line(start,moves=[]) {
  const b=new Chess(start)
  const frames=[{fen:b.fen(),key:key(b),label:tr('Inicio','Start')}]
  for(const uci of moves) frames.push(play(b,uci))
  return frames
}
const clamp=(p,n)=>Number.isInteger(p)?Math.min(n,Math.max(0,p)):0

// A historical score is immutable. Only the opening board can branch. A guess
// uses the position before the recorded move and never guesses the opponent's reply.
export function explorerStudy(games,{fen=standard,tab='openings',gameId,ply=0}={}) {
  const scores=new Map()
  function score(game) {
    if(!scores.has(game.id)) scores.set(game.id,line(standard,game.moves))
    return scores.get(game.id)
  }
  const challenges=games.filter(g=>g.moments.length)
  const choose=(list,id)=>list.find(g=>g.id===id)??list[0]
  let mode=tabs.includes(tab)?tab:'openings'
  let opening=line(fen||standard),cursor=0
  let game=choose(games,gameId)
  let at=clamp(ply,game?.moves.length??0)
  let challenge=choose(challenges,gameId)
  let moment=0,hints=0,answer='',attempt=''
  let back=null
  if(!game&&mode==='games'||!challenge&&mode==='guess') mode='openings'
  function focusMoment(index) {
    moment=clamp(index,challenge.moments.length-1)
    hints=0
    answer=attempt=''
  }
  function nearest(target) {
    const i=challenge.moments.findIndex(m=>m.ply>=target)
    focusMoment(i<0?challenge.moments.length-1:i)
  }
  if(mode==='guess') nearest(ply)
  function current() {
    if(mode==='guess') {
      const task=challenge.moments[moment]
      return {game:challenge,frames:score(challenge),index:task.ply+(answer?1:0),task}
    }
    if(mode==='games') return {game,frames:score(game),index:at}
    return {frames:opening,index:cursor}
  }
  function read() {
    const {game:active,frames,index,task}=current()
    const frame=frames[index],board=new Chess(frame.fen)
    const guessing=mode==='guess'&&!answer
    const terminal=automaticEnd(board,frames.slice(0,index+1).map(f=>f.key))
    const legal=terminal?[]:board.moves({verbose:true})
    const startFen=frames[0].fen
    const info={tab:mode,gameId:active?.id,ply:index,fen:frame.fen,guessing,startFen,
      moves:frames.slice(1,index+1).map(f=>f.uci)}
    let hint='',mark=''
    if(guessing&&hints) {
      const from=active.moves[index].slice(0,2)
      const piece=names[board.get(from).type]
      if(hints===2) mark=from
      hint=mark?tr('La pieza sale de '+from+'.','The piece starts on '+from+'.'):
        tr('Pieza que se movió: '+piece+'.','Piece played: '+piece+'.')
    }
    return {info,game:active,frames,index,frame,board,terminal,legal,back,task,moment,answer,attempt,hints,hint,mark}
  }
  function selectGame(id,index=0) {
    game=choose(games,id)
    if(!game) return
    at=clamp(index,game.moves.length)
    mode='games'
  }
  function selectGuess(id,index=0) {
    challenge=choose(challenges,id)
    if(!challenge) return
    nearest(index)
    mode='guess'
  }
  function change(tab) {
    if(tab==='games'&&game) {
      if(mode==='guess') selectGame(challenge.id,current().index)
      else mode=tab
    }
    if(tab==='guess'&&challenge) {
      if(mode==='games') selectGuess(game.id,game.moments.length?at:0)
      else mode=tab
    }
    if(tab==='openings') mode=tab
  }
  function branch() {
    if(mode==='openings'||mode==='guess'&&!answer) return
    const {frames,index,game:source}=current()
    back={id:source.id,ply:index}
    opening=frames.slice(0,index+1)
    cursor=index
    mode='openings'
  }
  function pickOpening(moves) {
    opening=line(standard,moves)
    cursor=moves.length
    back=null
    mode='openings'
  }
  function travel(index) {
    if(mode==='openings') cursor=clamp(index,opening.length-1)
    if(mode==='games') at=clamp(index,game.moves.length)
    if(mode==='guess') focusMoment(index)
  }
  function move(uci) {
    if(mode==='games'||mode==='guess'&&answer) return false
    const {board,legal,index}=read()
    const m=legal.find(m=>m.lan===uci)
    if(!m) return false
    if(mode==='guess') {
      if(challenge.moves[index]===uci) {answer='matched';attempt=''}
      else attempt=notation(m,board.moveNumber())
    } else {
      if(opening[cursor+1]?.uci!==uci) opening.splice(cursor+1,Infinity,play(board,uci))
      cursor++
    }
    return true
  }
  return {
    read,move,travel,selectGame,selectGuess,pickOpening,branch,change,
    hint(){if(mode==='guess'&&!answer) hints=Math.min(2,hints+1)},
    solve(){if(mode==='guess'&&!answer) {answer='shown';attempt=''}},
    nextGame(){
      if(challenge) selectGuess(challenges[(challenges.indexOf(challenge)+1)%challenges.length].id)
    }
  }
}
