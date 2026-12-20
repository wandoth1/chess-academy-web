import {createBoard,sides} from './game.js'
import {Chess} from './vendor/chess.js'
import {tr} from './language.js'

export function today(profile,now=new Date()) {
  const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  if(profile.day?.date!==date) profile.day={date,lesson:false,tactics:[],personal:false,turns:0}
  return profile.day
}

export function dailyPlan(profile,lessons,now=new Date(),unconfirmed) {
  const d=today(profile,now)
  const next=lessons.findIndex(l=>!profile.lessons.includes(l.id))
  const tasks=[
    {type:'lesson',title:next<0?tr('Repasa una lección','Review a lesson'):tr('Aprende una idea','Learn an idea'),
      done:d.lesson,index:next<0?(now.getDate()-1)%lessons.length:next},
    {type:'tactics',title:tr('Resuelve dos ejercicios','Solve two puzzles'),
      detail:d.tactics.length+tr(' de 2',' of 2'),done:d.tactics.length>=2}
  ]
  const due=profile.challenges.findIndex(c=>!unconfirmed?.has(c) && c.due && c.due<=now.getTime())
  const i=due<0?profile.challenges.findIndex(c=>!unconfirmed?.has(c) && !c.solved && !c.due):due
  if(i>=0||d.personal) {
    const n=i>=0?Math.ceil(profile.challenges[i].ply/2):0
    tasks.unshift({type:'personal',title:tr('Revisa una posición de tu partida','Review a position from your game'),
      detail:d.personal?tr('Reto completado','Challenge complete'):tr('Jugada '+n+' de tu partida','Move '+n+' from your game'),
      done:d.personal,index:i})
  }
  tasks.push({type:'turns',title:tr('Juega tres turnos contra un rival','Play three turns against an opponent'),
    detail:d.turns+tr(' de 3',' of 3'),done:d.turns>=3})
  return tasks
}

// Introduce one task at a time until the student chooses their own theme.
export function startingPool(profile,all,skip) {
  const count=Object.values(profile.records).filter(r=>r.solved).length
  if(count>=8) return []
  const theme=count<4?'Mate en 1':'Pieza sin defensa'
  return all.filter(p=>p.id!==skip && !profile.records[p.id] && p.theme===theme && p.rating<=750)
}

// Lichess stores the position before the opponent's move. Compare the diagram
// the learner actually sees, ignoring move counters and puzzle IDs.
function diagram(p) {
  if(!p.fen) return p.id
  const b=new Chess(p.fen)
  if(p.moves?.[0]) b.move(p.moves[0])
  return b.fen().split(' ')[0]
}

export function transferPuzzle(profile,puzzles,excludedIds=[],now=Date.now()) {
  const excluded=new Set(excludedIds)
  const {records}=profile
  if(startingPool(profile,puzzles).length) return null
  if(puzzles.some(({id})=>!excluded.has(id) && records[id]?.due && records[id].due<=now)) return null
  for(const id of profile.exploring??[]) excluded.add(id)
  for(const mark of [profile.bookmark,profile.pausedStudy,profile.earlierStudy])
    if(mark?.mode==='puzzles' && !mark.personal) excluded.add(mark.id)

  // Calendar days respect local midnight, including daylight saving changes.
  const date=new Date(now)
  const start=date.setHours(0,0,0,0)
  const yesterday=date.setDate(date.getDate()-1)
  let latestReview=0
  for(const r of Object.values(records))
    if(r.attempts>1 && r.lastPractice>=start && r.lastPractice<=now)
      latestReview=Math.max(latestReview,r.lastPractice)

  const themes=new Map()
  for(const p of puzzles) {
    const r=records[p.id]
    if(!r) continue
    if(!themes.has(p.theme)) themes.set(p.theme,{errors:0,attempts:0,missed:[]})
    const t=themes.get(p.theme)
    const attempts=r.attempts-(r.retried??0)
    t.errors+=attempts-r.correct
    t.attempts+=attempts-(r.prior??0)
    const miss=r.lastMiss??(!r.retried && !r.stage && attempts>r.correct?r.lastPractice:0)
    if((miss>=yesterday && miss<start) || (latestReview && miss===latestReview && miss===r.lastPractice && r.attempts>1))
      t.missed.push(p)
  }
  // Smooth the rate so a single miss does not always outrank a recurring issue.
  const weakness=t=>(t.errors+1)/(t.attempts+2)
  const ranked=[...themes.values()].filter(t=>t.missed.length).sort((a,b)=>weakness(b)-weakness(a))
  for(const t of ranked) {
    const candidates=puzzles.filter(p=>p.theme===t.missed[0].theme && !excluded.has(p.id) && !records[p.id])
    if(!candidates.length) continue
    const seen=new Set(t.missed.map(diagram))
    candidates.sort((a,b)=>Math.abs(a.rating-profile.rating)-Math.abs(b.rating-profile.rating))
    const next=candidates.find(p=>!seen.has(diagram(p)))
    if(next) return next
  }
  return null
}

export function previousPosition(game,index) {
  if(!Number.isInteger(index)||index<0||index>=game.moves.length) return null
  const p=createBoard(game.frames[index].fen)
  p.frames=game.frames.slice(0,index+1)
  p.moves=game.moves.slice(0,index)
  p.keys=game.keys.slice(0,index+1)
  p.last=index?[p.moves.at(-1).slice(0,2),p.moves.at(-1).slice(2,4)]:[]
  p.color=game.color
  p.flipped=game.flipped
  p.status=index?tr('Después de ','After ')+Math.ceil(index/2)+(index%2?'. ':'… ')+game.frames[index].es:
    tr('Posición inicial','Starting position')
  return p
}

export function material(p) {
  // Compute the balance on the board, since promotions change material too.
  const value={p:1,b:3,n:3,r:5,q:9,k:0}
  const taken={w:[],b:[]}
  for(const frame of p.frames) if(frame.captured) taken[frame.color].push(frame.captured)
  let balance=0
  for(const piece of p.b.board().flat()) {
    if(piece) balance+=(piece.color==='w'?1:-1)*value[piece.type]
  }
  return {taken,balance}
}

export function evaluation(turn,score) {
  if(!score || !Number.isSafeInteger(score.value)) return null
  const n=score.value*(turn==='w'?1:-1)
  if(score.type==='mate'&&n) return {width:n>0?100:0,
    label:tr('Mate en ','Mate in ')+Math.abs(n)+tr(' para ',' for ')+(n>0?sides.w:sides.b)}
  if(score.type!=='cp') return null
  const width=Math.round(50+48*Math.tanh(n/500))
  const label=(n>0?'+':'')+(n/100).toFixed(2).replace('.',tr(',','.'))+tr(' para blancas',' for White')
  return {width,label}
}
