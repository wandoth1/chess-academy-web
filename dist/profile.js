const day = 86400000
export const gaps = [600000, day, 3 * day, 7 * day]

export function fresh() {
  return {version:1, lessons:[], records:{}, rating:800, played:0, wins:0, savedAt:Date.now()}
}
function integer(n, max=1e7, min=0) {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw Error('Valor de progreso inválido')
  return n
}
// Reconstruct only known fields. Never render imported strings or restore arbitrary FEN.
export function decode(value, lessonList, puzzles, now=Date.now()) {
  const x = value
  if (x?.version !== 1 || !Array.isArray(x.lessons) || !x.records ||
      typeof x.records !== 'object' || Array.isArray(x.records)) throw Error('Formato desconocido')
  const ids = new Set(puzzles.map(p=>p.id))
  const y = fresh()
  y.rating = integer(x.rating,3200,100)
  y.played = integer(x.played)
  y.wins = integer(x.wins,x.played)
  integer(x.savedAt, 8640000000000000)
  y.savedAt = now
  y.lessons = lessonList.filter(l=>x.lessons.includes(l.id)).map(l=>l.id)
  if (y.lessons.length !== x.lessons.length) throw Error('Lecciones desconocidas')
  for (const [id,r] of Object.entries(x.records)) {
    if (!ids.has(id)) throw Error('Ejercicio desconocido')
    const attempts = integer(r.attempts,1e6,1)
    const correct = integer(r.correct,attempts)
    const stage = integer(r.stage,Math.min(4,correct))
    if (typeof r.solved !== 'boolean' || (!r.solved && (correct || stage))) throw Error('Datos incoherentes')
    const due = integer(r.due,8640000000000000)
    if ((stage === 4) !== (due === 0)) throw Error('Fecha inválida')
    // After a clock rollback preserve the remaining interval, bounded by the current step.
    const wait = Math.max(0, due-Math.max(now,x.savedAt))
    y.records[id] = {attempts, correct, solved:r.solved, stage, due:stage===4 ? 0 : now+Math.min(wait,gaps[stage])}
  }
  return y
}
export function record(profile,puzzle,independent,solved,now=Date.now()) {
  const r = profile.records[puzzle.id] ??= {attempts:0,correct:0,stage:0,solved:false,due:0}
  const due = r.due && now >= r.due
  const first = !r.attempts
  if (solved) r.solved = true
  const clean = solved && independent
  // Replaying the same card before it is due never advances its review schedule.
  if (!first && !due && clean) return
  if (first || due) {
    r.attempts++
    if (clean) r.correct++
    const expected = 1/(1+10**((puzzle.rating-profile.rating)/400))
    profile.rating = Math.min(3200,Math.max(100,profile.rating+Math.round(24*(Number(clean)-expected))))
  }
  r.stage = clean ? Math.min(4, r.stage+1) : 0
  r.due = r.stage === 4 ? 0 : now+gaps[r.stage]
}
export function pending(profile,now=Date.now()) {
  return Object.entries(profile.records).filter(([,r])=>r.due && r.due<=now)
    .sort((a,b)=>a[1].due-b[1].due).map(([id])=>id)
}
export function summary(profile,puzzles) {
  const groups = new Map()
  let solved = 0, attempts = 0, correct = 0
  for (const p of puzzles) {
    if (!groups.has(p.theme)) groups.set(p.theme,{theme:p.theme,solved:0,total:0})
    const t = groups.get(p.theme)
    t.total++
    const r = profile.records[p.id]
    if (r?.solved) { t.solved++; solved++ }
    attempts += r?.attempts || 0
    correct += r?.correct || 0
  }
  return {lessons:profile.lessons.length,solved,attempts,correct,due:pending(profile).length,
    rating:profile.rating,played:profile.played,wins:profile.wins,themes:Array.from(groups.values())}
}
export async function connect() {
  const db = await new Promise((resolve,reject)=>{
    const req = indexedDB.open('chess-academy-local',1)
    req.onupgradeneeded = () => req.result.createObjectStore('progress')
    req.onerror = req.onblocked = () => reject(Error('Sin almacenamiento local'))
    req.onsuccess = () => resolve(req.result)
  })
  db.onversionchange = () => db.close()
  let revision
  function read() {
    return new Promise((resolve,reject)=>{
      const tx = db.transaction('progress','readonly')
      const s = tx.objectStore('progress')
      const req = s.get('profile')
      const rev = s.get('revision')
      tx.oncomplete = () => {
        revision=rev.result ?? 0
        resolve(req.result)
      }
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  }
  // Compare before writing in the same transaction, including during an import.
  function write(profile) {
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
        s.put(snapshot,'profile')
        s.put(revision+1,'revision')
      }
      tx.oncomplete=()=>{revision++;resolve()}
      tx.onabort=()=>reject(conflict ? Error('conflict') : tx.error)
    })
  }
  return {read,write}
}
