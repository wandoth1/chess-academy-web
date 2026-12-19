import {createBoard} from './game.js'

export function today(profile,now=new Date()) {
  const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  if(profile.day?.date!==date) profile.day={date,lesson:false,tactics:[],personal:false,turns:0}
  return profile.day
}

export function dailyPlan(profile,lessons,now=new Date(),unconfirmed) {
  const d=today(profile,now)
  const next=lessons.findIndex(l=>!profile.lessons.includes(l.id))
  const tasks=[
    {type:'lesson',title:next<0?'Repasa una lección':'Aprende una idea',done:d.lesson,index:next<0?(now.getDate()-1)%lessons.length:next},
    {type:'tactics',title:'Resuelve dos ejercicios',detail:d.tactics.length+' de 2',done:d.tactics.length>=2}
  ]
  const due=profile.challenges.findIndex(c=>!unconfirmed?.has(c) && c.due && c.due<=now.getTime())
  const i=due<0?profile.challenges.findIndex(c=>!unconfirmed?.has(c) && !c.solved && !c.due):due
  if(i>=0||d.personal) tasks.push({type:'personal',title:'Revisa una posición de tu partida',done:d.personal,index:i})
  tasks.push({type:'turns',title:'Juega tres turnos contra un rival',detail:d.turns+' de 3',done:d.turns>=3})
  return tasks
}

// Introduce one task at a time until the student chooses their own theme.
export function startingPool(profile,all,skip) {
  const count=Object.values(profile.records).filter(r=>r.solved).length
  if(count>=8) return []
  const theme=count<4?'Mate en 1':'Pieza sin defensa'
  return all.filter(p=>p.id!==skip && !profile.records[p.id] && p.theme===theme && p.rating<=750)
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
  p.status=index?'Después de '+Math.ceil(index/2)+(index%2?'. ':'… ')+game.frames[index].es:'Posición inicial'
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
  if(score.type==='mate'&&n) return {width:n>0?100:0,label:'Mate en '+Math.abs(n)+' para '+(n>0?'blancas':'negras')}
  if(score.type!=='cp') return null
  const width=Math.round(50+48*Math.tanh(n/500))
  const label=(n>0?'+':'')+(n/100).toFixed(2).replace('.',',')+' para blancas'
  return {width,label}
}
