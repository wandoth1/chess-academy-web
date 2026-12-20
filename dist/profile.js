import {checkChallenge,newMatch,snapshot} from './sessions.js'
import {checkBookmark} from './bookmark.js'
const day = 86400000
export const gaps = [600000, day, 3 * day, 7 * day]
const lastSeen=new WeakMap()
const rebased=new WeakSet()
export function clockAdjusted(profile) { return rebased.has(profile) }
export function clockCaptured(profile) { rebased.delete(profile) }

export function fresh() {
  return {version:2, track:'learn', lessons:[], records:{}, rating:800, played:0, wins:0, helpedWins:0,
    exploring:[], challenges:[], match:null, savedAt:Date.now()}
}
function integer(n, max=1e7, min=0) {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw Error('Valor de progreso inválido')
  return n
}
const maxDate=8640000000000000
function rebase(r,now,previous) {
  if(!r.due) return
  const before=r.due
  const wait=Math.max(0,r.due-Math.max(now,previous))
  // Keep the original date of an overdue card unless the clock rolled back.
  if(now<previous || wait>gaps[r.stage]) r.due=now+Math.min(wait,gaps[r.stage])
  return r.due!==before
}
// Preserve the time still outstanding if the wall clock goes backwards mid-session.
export function syncClock(profile,now=Date.now()) {
  const last=lastSeen.get(profile)??profile.savedAt
  if(now<last) {
    for(const r of [...Object.values(profile.records),...profile.challenges]) {
      if(rebase(r,now,last)) rebased.add(profile)
    }
    profile.savedAt=now
  }
  lastSeen.set(profile,now)
}
function decodeRecord(r,legacy) {
  const attempts = integer(r.attempts,1e6,1)
  const correct = integer(r.correct,attempts)
  const stage = integer(r.stage,Math.min(4,correct))
  if (typeof r.solved !== 'boolean' || (!r.solved && (correct || stage))) throw Error('Datos incoherentes')
  const due = integer(r.due,maxDate)
  if ((stage === 4) !== (due === 0)) throw Error('Fecha inválida')
  const prior=legacy?correct:integer(r.prior??0,correct)
  const retried=integer(r.retried??0,attempts-correct)
  const hints=integer(r.hints??0,attempts-correct-retried)
  const record={attempts,correct,prior,retried,hints,solved:r.solved,stage,due}
  for(const field of ['lastPractice','lastMiss']) {
    if(r[field]!==undefined) record[field]=integer(r[field],maxDate)
  }
  if(r.rated===true) record.rated=true
  if(r.reviewed===true && attempts>1 && correct>prior && stage>0) record.reviewed=true
  return record
}
// A removed id belongs to an older syllabus. Isolate damaged records only when
// the caller supplies a report and can warn the student about partial recovery.
export function preferences(values) {
  const {finish,quality,audio,view}=values??{}
  if(!['classic','walnut','alabaster'].includes(finish) || !['auto','low','high'].includes(quality) ||
     typeof audio!=='boolean' || !['2d','3d'].includes(view)) throw Error('Ajustes inválidos')
  return {finish,quality,audio,view,...(values.language==='en'||values.language==='es'?{language:values.language}:{})}
}
function resumeMark(value,profile,lessons,puzzles,now) {
  const mark=checkBookmark(value,lessons,puzzles,profile.challenges)
  if(mark?.mode!=='puzzles') return mark
  const r=mark.personal ? profile.challenges.find(c=>c.fen===mark.id) : profile.records[mark.id]
  // A bookmark never grants another scored attempt or changes a due date.
  // An assisted attempt has already been charged. If its record is missing,
  // let the student finish in practice mode without manufacturing a record.
  if(mark.assisted) {
    if(!r || (mark.personal && !r.due)) mark.free=true
  } else if(mark.personal) {
    if((r.solved || r.due) && !eligible(r,now)) mark.free=true
  } else if(!eligible(r,now) || (mark.review && !r) ||
      (mark.alternative && !profile.exploring.includes(mark.id))) mark.free=true
  return mark
}
export function decode(x,lessonList,puzzles,now=Date.now(),report=null) {
  if (![1,2].includes(x?.version) || !Array.isArray(x.lessons) || !x.records ||
      typeof x.records!=='object' || Array.isArray(x.records)) throw Error('Formato desconocido')
  const ids=new Set(puzzles.map(p=>p.id))
  const y=fresh()
  if(x.track==='assess') y.track='assess'
  const recover=(read,section)=>{
    try{read()} catch(error) {
      if(!report) throw error
      report.damaged=(report.damaged||0)+1
      if(section) report[section]=true
    }
  }
  recover(()=>{y.rating=integer(x.rating,3200,100)},'rating')
  recover(()=>{y.played=integer(x.played)})
  recover(()=>{y.wins=integer(x.wins,y.played)})
  recover(()=>{y.helpedWins=integer(x.helpedWins??0,y.wins)})
  if(x.preferences!==undefined) recover(()=>{y.preferences=preferences(x.preferences)})
  let savedAt=now
  recover(()=>{savedAt=integer(x.savedAt,maxDate)})
  y.savedAt=now
  y.lessons=lessonList.filter(l=>x.lessons.includes(l.id)).map(l=>l.id)
  if(report) report.retired=x.lessons.length-y.lessons.length
  for(const [id,r] of Object.entries(x.records)) {
    if(!ids.has(id)) { if(report) report.retired++; continue }
    recover(()=>{
      const valid=decodeRecord(r,x.version===1)
      if(rebase(valid,now,savedAt)) rebased.add(y)
      y.records[id]=valid
    })
  }
  if(x.version===2) {
    recover(()=>{
      if(!Array.isArray(x.exploring)) throw Error('Intentos inválidos')
      y.exploring=Array.from(new Set(x.exploring.filter(id=>ids.has(id))))
    })
    if(x.match!=null) recover(()=>{ y.match=snapshot(newMatch(x.match)) },'match')
    if(x.day!=null) recover(()=>{
      const {date,lesson,tactics,personal,turns}=x.day
      if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof lesson!=='boolean' ||
        typeof personal!=='boolean'|| !Array.isArray(tactics)) throw Error('Sesión inválida')
      y.day={date,lesson,personal,tactics:[...new Set(tactics.filter(id=>ids.has(id)))].slice(0,2),turns:integer(turns,3)}
    })
    let cards=[]
    recover(()=>{
      if(!Array.isArray(x.challenges)) throw Error('Retos inválidos')
      cards=x.challenges.slice(0,30)
      if(x.challenges.length>30) {
        if(!report) throw Error('Demasiados retos')
        report.retired+=x.challenges.length-30
      }
    })
    for(const c of cards) recover(()=>{
      const item=checkChallenge(c)
      item.stage=integer(c.stage,4)
      item.due=integer(c.due,maxDate)
      if(typeof c.solved!=='boolean'||(item.stage>0&&!c.solved)||(item.stage===4&&item.due)||
        (item.stage>0&&item.stage<4&&!item.due)) throw Error('Estado de reto inválido')
      item.solved=c.solved
      if(rebase(item,now,savedAt)) rebased.add(y)
      if(!y.challenges.some(v=>v.fen===item.fen)) y.challenges.push(item)
      else if(report) report.retired++
    })
    const marks=[]
    for(const value of [x.bookmark,x.pausedStudy,x.earlierStudy]) {
      const m=resumeMark(value,y,lessonList,puzzles,now)
      if(!m || marks.some(a=>a.mode===m.mode && a.personal===m.personal && a.id===m.id)) continue
      y[['bookmark','pausedStudy','earlierStudy'][marks.length]]=m
      marks.push(m)
    }
  }
  return y
}
export function eligible(r,now=Date.now()) {
  return !r || !!(r.due && now>=r.due)
}
export function schedule(r,clean,now=Date.now()) {
  r.stage=clean ? Math.min(4,r.stage+1) : 0
  r.due=r.stage===4?0:now+gaps[r.stage]
}
export function record(profile,puzzle,independent,solved,now=Date.now(),reason='miss',rated=profile.track==='assess') {
  syncClock(profile,now)
  const old=profile.records[puzzle.id]
  if (!eligible(old,now)) {
    if(solved) old.solved=true
    return false
  }
  const r=profile.records[puzzle.id]??={attempts:0,correct:0,prior:0,retried:0,hints:0,stage:0,solved:false,due:0}
  const uncertain=profile.exploring.includes(puzzle.id)
  const retried=independent && uncertain
  profile.exploring=profile.exploring.filter(id=>id!==puzzle.id)
  const clean=solved && independent && !retried
  r.lastPractice=now
  if(clean && old) r.reviewed=true
  if(!clean) {
    delete r.reviewed
    if(!retried) r.lastMiss=now
  }
  if(solved) r.solved=true
  r.attempts++
  if(clean) r.correct++
  if(reason==='hint') r.hints++
  if(retried) r.retried++
  // A move outside the reference line need not be a mistake. Keep it neutral.
  // Only a new mixed assessment measures the general rating. A later review
  // measures recall and can never award extra rating for a known position.
  if(!uncertain && rated && !old && profile.track==='assess') {
    r.rated=true
    const expected=1/(1+10**((puzzle.rating-profile.rating)/400))
    profile.rating=Math.min(3200,Math.max(100,profile.rating+Math.round(24*(Number(clean)-expected))))
  }
  schedule(r,clean,now)
  return true
}
export function pending(profile,now=Date.now()) {
  syncClock(profile,now)
  return Object.entries(profile.records).filter(([,r])=>r.due && r.due<=now)
    .sort((a,b)=>a[1].due-b[1].due).map(([id])=>id)
}
export function summary(profile,puzzles,now=Date.now()) {
  const due=pending(profile,now).length
  const groups=new Map()
  let solved=0,attempts=0,correct=0,prior=0,retried=0,hints=0,upcoming=0,nextDue=0,rated=0
  for (const p of puzzles) {
    if (!groups.has(p.theme)) groups.set(p.theme,{theme:p.theme,solved:0,total:0,mastered:0})
    const t=groups.get(p.theme)
    t.total++
    const r=profile.records[p.id]
    if(!r) continue
    if(r.rated) rated++
    if(r.reviewed) t.mastered++
    if(r.solved) { t.solved++; solved++ }
    attempts+=r.attempts
    correct+=r.correct-r.prior
    prior+=r.prior
    retried+=r.retried
    hints+=r.hints
    if(r.due>now) {upcoming++; nextDue=Math.min(nextDue||Infinity,r.due)}
  }
  return {lessons:profile.lessons.length,solved,attempts,correct,prior,retried,hints,due,upcoming,nextDue,rated,track:profile.track,
    rating:profile.rating,played:profile.played,wins:profile.wins,helpedWins:profile.helpedWins,themes:Array.from(groups.values())}
}
export async function connect() {
  const db = await new Promise((resolve,reject)=>{
    const req = indexedDB.open('chess-academy-local',1)
    req.onupgradeneeded = () => req.result.createObjectStore('progress')
    req.onerror = req.onblocked = () => reject(Error('Sin almacenamiento local'))
    req.onsuccess = () => resolve(req.result)
  })
  db.onversionchange = () => db.close()
  let revision,archive
  function read() {
    return new Promise((resolve,reject)=>{
      const tx = db.transaction('progress','readonly')
      const s = tx.objectStore('progress')
      const req = s.get('profile')
      const rev = s.get('revision')
      const backup = s.get('recovery')
      tx.oncomplete = () => {
        revision=rev.result ?? 0
        archive=backup.result
        resolve(req.result)
      }
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  }
  // Compare before writing in the same transaction, including during an import.
  function write(profile,recovery) {
    const snapshot=structuredClone(profile)
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('progress','readwrite')
      const s=tx.objectStore('progress')
      const req=s.get('revision')
      let conflict=false
      req.onsuccess=()=>{
        if ((req.result ?? 0)!==revision) {
          conflict=true
          tx.abort()
          return
        }
        if(recovery!==undefined) s.put(recovery,'recovery')
        s.put(snapshot,'profile')
        s.put(revision+1,'revision')
      }
      tx.oncomplete=()=>{revision++;if(recovery!==undefined) archive=recovery;resolve()}
      tx.onabort=()=>reject(conflict ? Error('conflict') : tx.error)
    })
  }
  return {read,write,get recovery(){return archive}}
}
