import {makeBookmark} from './bookmark.js'
import {pending} from './profile.js'
import {tr,themeLabel} from './language.js'

// One lesson, a personal challenge and a regular exercise can each be paused.
// Keep at most three positions, including any interrupted by a due review.
export const bookmarks=profile=>[profile.bookmark,profile.pausedStudy,profile.earlierStudy].filter(Boolean)
function writeMarks(profile,marks) {
  for(const [i,name] of ['bookmark','pausedStudy','earlierStudy'].entries()) {
    if(marks[i]) profile[name]=marks[i]
    else delete profile[name]
  }
}
function matches(mark,mode,state) {
  return mark?.mode===mode && mark.personal===!!state.card &&
    mark.id===(state.card?.fen??state.item.id)
}
export function rememberStudy(profile,mode,state,settings) {
  if(mode!=='learn' && mode!=='puzzles') return false
  const saved=bookmarks(profile), old=saved[0]
  const others=saved.filter(m=>!matches(m,mode,state))
  if(state.complete) {
    if(others.length===saved.length) return false
    writeMarks(profile,others)
    return true
  }
  const bookmark=makeBookmark(state,mode,settings)
  if(!bookmark || JSON.stringify(old)===JSON.stringify(bookmark)) return false
  writeMarks(profile,[bookmark,...others.filter(m=>m.mode!==mode ||
    (mode==='puzzles' && (m.personal!==bookmark.personal || m.review!==bookmark.review)))])
  return true
}

export function nextLesson(profile,lessons) {
  const completed=new Set(profile.lessons)
  return lessons.findIndex(l=>!completed.has(l.id))
}

function suggest(profile,lessons,puzzles,mark) {
  if(mark?.mode==='puzzles') {
    if(mark.personal) {
      const card=profile.challenges.find(c=>c.fen===mark.id)
      if(card) return {mode:'puzzles',started:true,title:tr('Reto personal','Personal challenge'),
        detail:tr('Jugada ','Move ')+Math.ceil(card.ply/2)+tr(' de tu partida',' from your game')}
    } else {
      const item=puzzles.find(p=>p.id===mark.id)
      if(item) return {mode:'puzzles',started:true,title:mark.assessment?tr('Evaluación','Assessment'):themeLabel(item.theme),
        detail:tr('Ejercicio · Paso ','Puzzle · Step ')+(mark.step+1)+tr(' de ',' of ')+Math.floor(item.moves.length/2)}
    }
  }
  const saved=mark?.mode==='learn'?lessons.findIndex(l=>l.id===mark.id):-1
  const i=saved>=0?saved:nextLesson(profile,lessons)
  if(i<0) return {mode:'puzzles',started:false,title:tr('Entrenamiento de táctica','Tactics training'),
    detail:tr('Has completado todas las lecciones.','You completed every lesson.')}
  const n=lessons[i].steps.length
  const step=saved>=0?mark.step+1:1
  return {mode:'learn',started:saved>=0,title:lessons[i].title,
    detail:tr('Lección ','Lesson ')+(i+1)+tr(' de ',' of ')+lessons.length+(n>1?tr(' · Paso ',' · Step ')+step+tr(' de ',' of ')+n:'')}
}

export function todayTraining(profile,stats,lessons,puzzles,now,unconfirmed) {
  let {due,nextDue}=stats
  for(const card of profile.challenges) {
    if(!card.due || unconfirmed?.has(card)) continue
    if(card.due<=now) due++
    else if(!nextDue||card.due<nextDue) nextDue=card.due
  }
  const mark=continuation(profile,now,unconfirmed)
  return {due,nextDue,resume:suggest(profile,lessons,puzzles,mark)}
}

export function isReview(mark,first,profile) {
  if(!first || mark?.mode!=='puzzles') return false
  return mark.personal?profile.challenges[first.index]?.fen===mark.id:first.id===mark.id
}

// If the exercise left open is now due, the primary action already covers
// it. Offer the interrupted lesson instead of two links to the same board.
export function continuation(profile,now=Date.now(),unconfirmed) {
  const first=firstReview(profile,now,unconfirmed)
  return bookmarks(profile).find(mark=>{
    if(!mark || isReview(mark,first,profile)) return false
    return !mark.personal || profile.challenges.some(c=>c.fen===mark.id&&!unconfirmed?.has(c))
  })
}

export function firstReview(profile,now=Date.now(),unconfirmed) {
  const id=pending(profile,now)[0]
  let first=id?{id,due:profile.records[id].due}:null
  profile.challenges.forEach((card,index)=>{
    if(!unconfirmed?.has(card) && card.due && card.due<=now && (!first || card.due<first.due)) first={index,due:card.due}
  })
  return first
}
