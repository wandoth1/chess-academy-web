import {makeBookmark} from './bookmark.js'
import {pending} from './profile.js'

// A review can interrupt another exercise. Keep the interrupted activity until
// the review is complete, without keeping an ever-growing stack of positions.
function matches(mark,mode,state) {
  return mark?.mode===mode && mark.personal===!!state.card &&
    mark.id===(state.card?.fen??state.item.id)
}
export function rememberStudy(profile,mode,state,settings) {
  if(mode!=='learn' && mode!=='puzzles') return false
  const old=profile.bookmark, paused=profile.pausedStudy
  if(state.complete) {
    if(matches(old,mode,state)) {
      if(paused) profile.bookmark=paused
      else delete profile.bookmark
      delete profile.pausedStudy
    } else if(matches(paused,mode,state)) delete profile.pausedStudy
    else return false
    return true
  }
  const bookmark=makeBookmark(state,mode,settings)
  if(!bookmark || JSON.stringify(old)===JSON.stringify(bookmark)) return false
  if(old && !matches(old,mode,state)) {
    if(matches(paused,mode,state) || old.mode!==mode || (bookmark.review && !old.review) || (bookmark.personal && !old.personal))
      profile.pausedStudy=old
  }
  profile.bookmark=bookmark
  return true
}

export function nextLesson(profile,lessons) {
  return lessons.findIndex(l=>!profile.lessons.includes(l.id))
}

function suggest(profile,lessons,puzzles,mark) {
  if(mark?.mode==='puzzles') {
    if(mark.personal) {
      const card=profile.challenges.find(c=>c.fen===mark.id)
      if(card) return {mode:'puzzles',started:true,title:'Reto personal',
        detail:'Jugada '+Math.ceil(card.ply/2)+' de tu partida'}
    } else {
      const item=puzzles.find(p=>p.id===mark.id)
      if(item) return {mode:'puzzles',started:true,title:item.theme,
        detail:'Ejercicio #'+item.id+' · Paso '+(mark.step+1)+' de '+Math.floor(item.moves.length/2)}
    }
  }
  const saved=mark?.mode==='learn'?lessons.findIndex(l=>l.id===mark.id):-1
  const i=saved>=0?saved:nextLesson(profile,lessons)
  if(i<0) return {mode:'puzzles',started:false,title:'Entrenamiento de táctica',detail:'Has completado todas las lecciones.'}
  const n=lessons[i].steps.length
  const step=saved>=0?mark.step+1:1
  return {mode:'learn',started:saved>=0,title:lessons[i].title,
    detail:'Lección '+(i+1)+' de '+lessons.length+(n>1?' · Paso '+step+' de '+n:'')}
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
  return [profile.bookmark,profile.pausedStudy].find(mark=>{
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
