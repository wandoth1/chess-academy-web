import {language,themeLabel} from './language.js'
import {training,catalog,book,games} from './explorer-index.js'
import {masterGames} from './master-games.js'

export {masterGames}

// Only the first four FEN fields affect piece placement and possible moves.
// chess.js already omits en passant squares without a legal capture. This
// lookup never adjudicates a draw or replaces the actual game state.
const position=fen=>typeof fen==='string'?fen.split(' ').slice(0,4).join(' '):''
const historic=new Map(masterGames.map(g=>[g.id,g]))
const local=text=>text[language==='en'?1:0]
const normalize=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
const lines=catalog.map(row=>({...row,plan:local(row.plan),name:local(row.name),
  search:normalize([row.eco,...row.name].join(' '))}))
let course=new Map(),tactics=new Map()
export function indexTraining(lessons,puzzles) {
  course=new Map(lessons.map(l=>[l.id,l]))
  tactics=new Map(puzzles.map(p=>[p.id,p]))
}
export function trainingMatches(fen) {
  const lessons=[],puzzles=[]
  for(const [id,step] of training[position(fen)]??[]){
    const l=course.get(id),p=tactics.get(id)
    if(l) lessons.push({id,title:l.title,stage:l.stage,step})
    if(p) puzzles.push({id,theme:themeLabel(p.theme),rating:p.rating,step})
  }
  return {lessons,puzzles}
}
// Prefer a verified decision from the review, then the student's latest
// matching turn. Never describe a different position as the student's error.
export function recommendTraining(play,preview,records={}) {
  const {frames,moves,color}=play
  const focus=preview?.moves.length
  function exact(ply,reviewed=false) {
    if(!ply||!frames[ply]||(!play.over&&ply===moves.length)) return
    const {lessons,puzzles}=trainingMatches(frames[ply].fen)
    if(!lessons.length&&!puzzles.length) return
    return {ply,reviewed,lesson:lessons[0],puzzle:puzzles[0]}
  }
  if(focus!=null) return exact(focus)
  let mate
  for(const finding of play.findings??[]) {
    const i=finding.ply-1
    if(frames[i]?.fen!==finding.fen||moves[i]!==finding.played) continue
    const match=exact(i,true)
    if(match) return match
    if(finding.kind==='mateInOne') mate=i
  }
  if(mate!=null) {
    const pool=[...tactics.values()].filter(p=>p.theme==='Mate en 1')
    const p=pool.find(p=>!records[p.id])??pool[0]
    if(p) return {ply:mate,reviewed:true,thematic:true,puzzle:{id:p.id,theme:themeLabel(p.theme),rating:p.rating}}
  }
  let other
  for(let i=moves.length-1;i>0;i--) {
    const match=exact(i)
    if(!match) continue
    if(frames[i].fen.split(' ')[1]===color) return match
    other??=match
  }
  return other
}
export function searchOpenings(text='',limit=40) {
  const words=normalize(text).split(/\s+/)
  return lines.filter(row=>words.every(w=>row.search.includes(w)))
    .slice(0,Math.max(0,limit)).map(({search,...row})=>({...row,moves:row.moves.slice()}))
}
export function explorePosition(fen) {
  const k=position(fen), branch=book[k], opening=lines[branch?.opening]
  const choices=new Map(), samples=[]
  function choice(uci,name=''){
    if(!choices.has(uci)) choices.set(uci,{uci,count:0,white:0,draws:0,black:0,name})
    return choices.get(uci)
  }
  for(const [uci,next] of Object.entries(branch?.next??{})) choice(uci,lines[book[next].opening]?.name)
  for(const [gameId,ply] of games[k]??[]){
    const game=historic.get(gameId)
    const row=choice(game.moves[ply])
    samples.push({gameId,ply})
    row.count++
    if(game.result==='1-0') row.white++
    if(game.result==='0-1') row.black++
    if(game.result==='1/2-1/2') row.draws++
  }
  const exact=trainingMatches(fen)
  return {name:opening?.name??'',eco:opening?.eco??'',plan:opening?.plan??'',
    total:samples.length,games:samples,moves:[...choices.values()].sort((a,b)=>b.count-a.count),
    lessonId:exact.lessons[0]?.id,puzzleId:exact.puzzles[0]?.id}
}
