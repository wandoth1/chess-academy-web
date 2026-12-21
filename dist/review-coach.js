import {Chess} from './vendor/chess.js'
import {endings,lookup,sanEs,traceLine} from './game.js'
import {structuredAnalysis} from './coach.js'
import {analysisLayers} from './analysis-layers.js'
import {explainChoice} from './move-review.js'
import {createReviewBoard,reviewRoot} from './review-board.js'
import {tr} from './language.js'

const unavailable=()=>{throw Error(tr('No se pudo verificar el análisis de esta posición.',
  'The analysis of this position could not be verified.'))}

// Stockfish sees the same game history as the rules engine. Limit what can
// come back across the bridge to legal moves, a depth and a checked score.
export function checkedEngine(engine,root,gameId) {
  return {async search(fen,options) {
    const {signal}=options
    signal?.throwIfAborted()
    root.check()
    if(fen!==root.fen) unavailable()
    const result=await engine.search(root.start,{...options,moves:root.moves.slice(),gameId})
    signal?.throwIfAborted()
    root.check()
    if(!result?.bestmove || (result.pv!==undefined && (!Array.isArray(result.pv) || result.pv.length>24)))
      unavailable()
    const {bestmove,depth,score,pv}=structuredAnalysis(fen,result)
    if(!bestmove || (options.searchmove && options.searchmove!==bestmove)) unavailable()
    // A draw can be claimed before the final move of the principal line.
    // Keep its legal moves, but withhold the numerical verdict in that case.
    let claim=false
    const {end}=traceLine(root,pv,(board,keys)=>{
      claim ||= Number(board.fen().split(' ')[4])>=100 ||
        keys.length>=5 && keys.filter(k=>k===keys.at(-1)).length>=3
    })
    const usable=result.pv?.length && !claim && (score?.type==='mate' ? end==='checkmate' :
      end!=='checkmate' && (!end || score?.value===0))
    return {bestmove,depth,pv,score:usable?score:null,nodes:result.nodes}
  }}
}

export async function reviewAnalysis(engine,position,moves=[],signal) {
  signal?.throwIfAborted()
  const root=reviewRoot(position,moves)
  const {fen,san,end:terminal,historyKeys}=root
  const prefix=san.length?tr('Has probado ','You tried ')+san.map(sanEs).join(' ')+'. ':''
  if(terminal) return {fen,san,terminal,analysis:prefix+endings[terminal],marks:[],result:null}
  const raw=await checkedEngine(engine,root,Symbol()).search(fen,{signal,ms:900,level:20})
  signal?.throwIfAborted()
  root.check()
  const {simple,detail,score}=analysisLayers(fen,raw,{historyKeys})
  const {bestmove,depth}=raw
  return {fen,san,terminal,analysis:prefix+[simple,detail].filter(Boolean).join(' '),
    marks:san.length?[]:[bestmove.slice(0,2),bestmove.slice(2,4)],
    result:{bestmove,depth,pv:score?raw.pv.slice():[bestmove],score}}
}

// Pick examples, not "mistakes". Prioritise the decision before a mate,
// the mate itself, promotions, captures and checks that actually happened.
// Neither this shortlist nor one principal line proves a forced outcome.
function shortlist(game) {
  const values={p:1,b:3,n:3,r:5,q:9}
  const candidates=game.moves.map((uci,ply)=>{
    const step=game.frames[ply+1],reply=game.frames[ply+2]
    const weight=reply?.san.endsWith('#')?120:step.san.endsWith('#')?110:uci.length===5?100:
      (values[reply?.captured]??0)*6+(values[step.captured]??0)*4+
      (step.san.endsWith('+')?14:step.san.startsWith('O-O')?8:0)
    return {ply,weight,color:step.color}
  }).sort((a,b)=>b.weight-a.weight || b.ply-a.ply)
  if(candidates.length<=3) return candidates.sort((a,b)=>a.ply-b.ply)
  const first=candidates.shift()
  const second=candidates.splice(candidates.findIndex(c=>c.color!==first.color),1)[0]
  return [first,second,candidates[0]].sort((a,b)=>a.ply-b.ply)
}

export async function reviewMoments(engine,game,signal,onProgress) {
  signal?.throwIfAborted()
  // Use only the independently replayed room. Ignore any altered frames,
  // profile hints, current branch or analysis attached to the caller's game.
  const board=createReviewBoard(game?.room)
  const selected=shortlist(board.game)
  const id=Symbol(),moments=[]
  function progress() {
    signal?.throwIfAborted()
    onProgress?.(moments.length,selected.length)
    signal?.throwIfAborted()
  }
  progress()
  for(const {ply} of selected) {
    board.change('jump',ply)
    const root=reviewRoot(board.position())
    const {fen,historyKeys}=root
    const move=board.game.moves[ply]
    const {text,suggested}=await explainChoice(checkedEngine(engine,root,id),
      {fen,historyKeys,move,gameId:id,signal})
    signal?.throwIfAborted()
    // If all moves allow immediate mate, explainChoice may point at the
    // opponent's reply. Never turn that into a suggestion for this side.
    const choice=suggested && lookup(new Chess(fen),suggested)
    const played=board.game.frames[ply+1].san
    const after=traceLine(root,[move])
    const kind=played.endsWith('#')?'mate':choice?.san.endsWith('#')?'missedMate':
      !after.end && after.b.moves().some(san=>san.endsWith('#'))?'allowsMate':'example'
    moments.push({ply,played,best:choice?.san??'',text,kind})
    progress()
  }
  return moments
}
