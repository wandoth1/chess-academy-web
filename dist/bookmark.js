import {lookup,traceLine} from './game.js'
import {checkChallenge} from './sessions.js'

const index=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max
const bands=['auto','700','1200','1750']

// Keep only the student's place in the activity. The board, hint text and
// highlighted squares are rebuilt from the current catalogue on resume.
export function makeBookmark(state,mode,{filter='Todos',band='auto',count=0}={}) {
  if(!state?.item || state.complete || state.over || !['learn','puzzles'].includes(mode)) return null
  const {item,card,step,hints,flipped,alternative}=state
  const personal=mode==='puzzles' && !!card
  const id=personal?card.fen:item.id
  const total=mode==='learn'?item.steps?.length:personal?1:item.moves?.length/2
  if(typeof id!=='string' || !id || !index(step,total-1) || !index(hints,3) || typeof flipped!=='boolean') return null
  const base={mode,id,personal,step,hints,flipped}
  if(mode==='learn') return base
  const mark={...base,assisted:!!state.assisted || hints>0,review:!!state.review,free:!!state.free,filter,band,count}
  if(state.assessment && !personal) mark.assessment=true
  if(state.series && !personal) mark.series=state.series.id
  // For a personal challenge the comparison uses the original game move.
  // Its current answer is verified again on each visit.
  if(alternative && !personal) {
    const {fen,played,answer}=alternative
    mark.alternative={fen,played,answer}
  }
  return mark
}

function atTurn(fen,prefix,answer) {
  const {b,end}=traceLine({fen},prefix)
  return !end && lookup(b,answer) ? b : null
}

// An earlier attempt can belong to a previous step, even after a retry.
// Never load the submitted FEN or use its answer to choose the next move.
function checkAlternative(candidate,item) {
  const {fen,played,answer}=candidate
  if(typeof played!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(played) || played===answer) return null
  const moves=item.moves
  for(let i=1;i<moves.length;i+=2) {
    if(moves[i]!==answer) continue
    const b=atTurn(item.fen,moves.slice(0,i),moves[i])
    if(!b || b.fen()!==fen) continue
    const move=lookup(b,played)
    if(move && !move.san.endsWith('#')) return {fen:b.fen(),played:move.lan,answer:moves[i]}
  }
  return null
}

export function checkBookmark(value,lessons,puzzles,challenges=[]) {
  try {
    if(!value || typeof value!=='object' || Array.isArray(value) || value.complete || value.version!==undefined) return null
    const {mode,id,personal,step,hints,flipped}=value
    if(typeof id!=='string' || !id || typeof personal!=='boolean' || typeof flipped!=='boolean' || !index(hints,3)) return null
    const base={mode,id,personal,step,hints,flipped}
    if(mode==='learn') {
      const lesson=lessons.find(l=>l.id===id)
      if(personal || !lesson || !index(step,lesson.steps.length-1)) return null
      const prefix=lesson.steps.slice(0,step).flatMap(s=>[s.answer,s.reply])
      return atTurn(lesson.fen,prefix,lesson.steps[step].answer) ? base : null
    }
    if(mode!=='puzzles') return null
    const {assisted,review,free,filter,band,count,alternative}=value
    if(![assisted,review,free].every(x=>typeof x==='boolean') || !bands.includes(band) ||
      !index(count,1e7) || (hints && !assisted)) return null
    let item
    if(personal) {
      if(step!==0 || review || (filter!=='Todos' && !puzzles.some(p=>p.theme===filter))) return null
      item=checkChallenge(challenges.find(c=>c.fen===id))
    } else {
      item=puzzles.find(p=>p.id===id)
      if(!item || (filter!=='Todos' && filter!==item.theme) || !Array.isArray(item.moves) ||
         item.moves.length%2 || !index(step,item.moves.length/2-1)) return null
      const i=2*step+1
      if(!atTurn(item.fen,item.moves.slice(0,i),item.moves[i])) return null
    }
    const mark={...base,assisted,review,free,filter,band,count}
    if(value.assessment===true && !personal && !review && filter==='Todos' && band==='auto') mark.assessment=true
    if(!personal && !review && !mark.assessment && lessons.some(l=>l.id===value.series)) mark.series=value.series
    if(alternative!=null && !personal) {
      mark.alternative=checkAlternative(alternative,item)
      if(!mark.alternative) return null
    }
    return mark
  } catch {
    // A changed line, retired challenge or damaged bookmark is independent
    // of the student's saved game, scores and review dates.
    return null
  }
}
