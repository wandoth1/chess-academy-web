import {Chess} from './vendor/chess.js'
import {automaticEnd,key,lookup,sanEs,sides} from './game.js'
import {tr} from './language.js'
import {teachingNote,threatAfter} from './tutor.js'
import {explainChoice} from './move-review.js'
import {reviewHistory} from './review-board.js'
import {checkedEngine} from './review-coach.js'

// One small screening search per decision, plus a restricted search only
// when the suggestion differs. Recheck significant gaps with a larger equal
// budget from the same root. Never subtract values from opposite turns.
const screen={nodes:10_000,ms:140,depth:7}
const confirm={nodes:48_000,ms:520,depth:10}
const maximum=12

function position(game,ply,signal) {
  const fen=game.fens[ply]
  const from=ply-Number(fen.split(' ')[4])
  return {fen,start:game.fens[from],moves:game.moves.slice(from,ply),
    historyKeys:game.keys.slice(from,ply+1),check(){signal?.throwIfAborted()}}
}

async function search(engine,root,signal,budget,searchmove) {
  root.check()
  try {
    const {nodes,ms,depth}=budget
    const result=await engine.search(root.fen,{level:20,nodes,ms,signal,searchmove})
    root.check()
    // A clock cutoff can mean that one side got far fewer nodes. A local
    // adapter without a node count needs a deeper completed iteration.
    const enough=result.nodes===undefined?result.depth>=12:
      Number.isSafeInteger(result.nodes) && result.nodes>=nodes && result.depth>=depth
    return {...result,rated:!!result.score && enough}
  } catch(error) {
    root.check()
    if(error?.name==='AbortError') throw error
    return null
  }
}

function gap(better,actual) {
  const value=s=>s.type==='mate'?Math.sign(s.value)*3000:Math.max(-1500,Math.min(1500,s.value))
  const a=value(better.score),b=value(actual.score)
  if(a<=b) return 0
  // In positions already judged very one-sided, a small fluctuation has
  // little instructional value. Both lines may still win or both may lose.
  if((a< -350 || b>350) && a-b<300) return 0
  return a-b
}

function comparison(root,played,suggested,better,actual) {
  const white=played.color==='w'
  const color=sides[played.color]
  const move=sanEs(played.san),option=sanEs(suggested.san)
  const decimal=value=>(value>0?'+':'')+(value/100).toFixed(2).replace('.',tr(',','.'))
  const estimate=(score,move)=>{
    if(score.type==='cp') return move+' ('+decimal(score.value)+')'
    const winner=sides[score.value>0?played.color:white?'b':'w']
    return move+tr(' (mate para las ',' (mate for ')+winner+')'
  }
  const a=estimate(better.score,option),b=estimate(actual.score,move)
  const rating=tr('En este cálculo para las '+color+', Stockfish prefiere '+a+' a '+b+'.',
    'In this search for '+color+', Stockfish prefers '+a+' to '+b+'.')
  const reply=actual.pv[1] && lookup(new Chess(played.after),actual.pv[1])
  const example=reply?tr(' Tras '+move+', una respuesta posible es ',
    ' After '+move+', one possible reply is ')+sanEs(reply.san)+'.':''
  const note=teachingNote(root.fen,suggested.lan,{historyKeys:root.historyKeys})
  return rating+example+(note?' '+option+'. '+note:'')
}

// Mate in one is decidable by the rules. Even with the engine unavailable,
// check every legal reply before describing a missed or preventable mate.
async function immediate(engine,root,move,kind,signal) {
  const bounded={search:()=>search(engine,root,signal,screen)}
  const choice=await explainChoice(bounded,{fen:root.fen,historyKeys:root.historyKeys,move:move.lan,signal})
  root.check()
  const solution=choice.suggested && lookup(new Chess(root.fen),choice.suggested)
  // If every move permits mate, the suggested square may be the opposing
  // reply. It would be misleading to list this as an avoidable error.
  if(!solution) return null
  return {kind,best:solution.san,text:choice.text,weight:kind==='missedMate'?9000:8000}
}

async function decision(engine,root,played,signal) {
  const b=new Chess(root.fen)
  const legal=b.moves({verbose:true})
  const move=legal.find(m=>m.lan===played)
  if(move.san.endsWith('#')) return immediate(engine,root,move,'mate',signal)
  if(legal.some(m=>m.san.endsWith('#'))) return immediate(engine,root,move,'missedMate',signal)
  if(legal.length===1) return null
  const next=new Chess(move.after)
  const keys=root.historyKeys.concat(key(next))
  const end=automaticEnd(next,keys)
  if(!end && next.moves().some(san=>san.endsWith('#'))) return immediate(engine,root,move,'allowsMate',signal)

  const best=await search(engine,root,signal,screen)
  if(!best?.rated) return undefined
  if(best.bestmove===played) return null
  const chosen=await search(engine,root,signal,screen,played)
  if(!chosen?.rated) return undefined
  if(gap(best,chosen)<90) return null
  const better=await search(engine,root,signal,confirm,best.bestmove)
  if(!better?.rated) return undefined
  const actual=await search(engine,root,signal,confirm,played)
  if(!actual?.rated) return undefined
  const weight=gap(better,actual)
  if(weight<150 || threatAfter(root.fen,better.bestmove,{historyKeys:root.historyKeys})) return undefined
  const suggested=legal.find(m=>m.lan===better.bestmove)
  return {kind:'mistake',best:suggested.san,weight,text:comparison(root,move,suggested,better,actual)}
}

export async function reviewFull(engine,game,signal,onProgress) {
  signal?.throwIfAborted()
  const verified=reviewHistory(game)
  const total=verified.moves.length,id=Symbol(),ranked=[]
  let mate,uncertain=0,found=0,lastYield=performance.now(),failures=0
  // A missing or malfunctioning local worker must not be restarted for
  // every remaining move. Still examine the exact mates on the board.
  const local={async search(fen,options) {
    if(failures>=2 || !engine?.search) return null
    try {
      const value=await engine.search(fen,options)
      failures=0
      return value
    } catch(error) {
      failures++
      throw error
    }
  }}
  function progress(done) {
    signal?.throwIfAborted()
    onProgress?.(done,total)
    signal?.throwIfAborted()
  }
  progress(0)
  for(let ply=0;ply<total;ply++) {
    if(performance.now()-lastYield>=16) {
      await new Promise(resolve=>setTimeout(resolve,0))
      lastYield=performance.now()
    }
    signal?.throwIfAborted()
    const root=position(verified,ply,signal)
    const result=await decision(checkedEngine(local,root,id),root,verified.moves[ply],signal)
    if(result===undefined) uncertain++
    else if(result) {
      const item={ply,played:verified.original[ply],...result}
      found++
      if(item.kind==='mate') mate=item
      else {
        ranked.push(item)
        ranked.sort((a,b)=>b.weight-a.weight || a.ply-b.ply)
        if(ranked.length>maximum) ranked.pop()
      }
    }
    progress(ply+1)
  }
  // The actual finish is an example of success. Keep it separate from
  // severity ordering, even if the game contained more than twelve issues.
  if(mate) ranked.splice(maximum-1,1,mate)
  const items=ranked.map(({weight,...item})=>item)
  return {total,reviewed:total-uncertain,uncertain,items,truncated:found>items.length}
}
