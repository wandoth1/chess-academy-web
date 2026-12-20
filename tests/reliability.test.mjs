import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {lessons} from '../dist/lessons.js'
import {academy} from '../dist/academy.js'
import {fresh,decode,record,pending,summary,gaps} from '../dist/profile.js'
import {newMatch,snapshot,addChallenges} from '../dist/sessions.js'
import {Chess} from '../dist/vendor/chess.js'
const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
const mate=puzzles.find(p=>p.id==='JnWAb')
function start(p=mate,options={}) {
  let view
  const files=[]
  const profile=options.profile??fresh()
  const app=academy({lessons,puzzles:[p],profile,render:s=>{view=s},
    io:{confirm:()=>true,download:(id,data)=>files.push({id,data})},...options})
  const act=app.dispatch
  const play=m=>{
    act('square',m.slice(0,2));act('square',m.slice(2,4))
    if(m.length===5) act('promote',m[4])
  }
  act('mode','puzzles')
  return {act,play,get view(){return view},profile,app,files}
}
const file=x=>({size:1000,text:async()=>JSON.stringify(x)})
test('900 ejercicios sin mate: se mantiene el nivel ante alternativas sin evaluar que evitan el mate inmediato',()=>{
  let tested=0
  for(const p of puzzles.filter(p=>!p.theme.startsWith('Mate en '))) {
    const ui=start(p)
    let off
    for(let i=1;i<p.moves.length;i+=2) {
      if(!off) {
        const board=new Chess(ui.app.bridge.read().fen)
        off=board.moves({verbose:true}).find(m=>m.lan!==p.moves[i]&&!m.san.endsWith('#')&&
          !new Chess(m.after).moves().some(r=>r.endsWith('#')))
        if(off) {
          ui.play(off.lan)
          assert.equal(ui.view.stats.rating,800)
          assert.equal(ui.view.stats.attempts,0)
          assert.equal(ui.app.bridge.read().fen,board.fen())
        }
      }
      ui.play(p.moves[i])
    }
    assert(off,p.id)
    assert(ui.view.puzzle.complete,p.id)
    const {correct,rating,attempts,retried,solved}=ui.view.stats
    assert.deepEqual({correct,rating,attempts,retried,solved},{correct:0,rating:800,attempts:1,retried:1,solved:1},p.id)
    assert.equal(ui.profile.records[p.id].stage,0)
    tested++
  }
  assert.equal(tested,900)
})
test('El desvío sobrevive a reiniciar y restaurar hasta completar el ejercicio',()=>{
  const p=puzzles.find(q=>q.theme==='Clavada')
  const ui=start(p)
  const b=new Chess(ui.app.bridge.read().fen)
  ui.play(b.moves({verbose:true}).find(m=>m.lan!==p.moves[1]).lan)
  ui.act('retry')
  const other=start(p,{profile:decode(ui.profile,lessons,[p])})
  for(let i=1;i<p.moves.length;i+=2)other.play(p.moves[i])
  assert.equal(other.view.stats.retried,1)
  assert.equal(other.view.stats.correct,0)
  assert.deepEqual(other.profile.exploring,[])
})
test('Un fallo de mate resta una sola vez. Las pistas y repetir antes de tiempo respetan el calendario',()=>{
  const ui=start(mate,{profile:{...fresh(),track:'assess'}})
  ui.play('e5c7')
  assert.equal(ui.view.stats.rating,787)
  ui.act('hint')
  ui.act('retry')
  ui.play('e5e1')
  assert.equal(ui.view.stats.correct,0)
  assert.equal(ui.view.stats.attempts,1)
  assert.equal(ui.view.stats.rating,787)
  assert.equal(ui.view.stats.solved,1)
  const before=structuredClone(ui.profile.records)
  ui.act('retry')
  ui.act('hint')
  ui.play('e5e1')
  assert.deepEqual(ui.profile.records,before)
})
test('Repetir una tarjeta dominada con pista no la rebaja',()=>{
  const profile=fresh()
  let now=Date.now()-20*86400000
  for(let i=0;i<4;i++) {
    record(profile,mate,true,true,now)
    now=profile.records[mate.id].due
  }
  const ui=start(mate,{profile})
  ui.play('e5e1')
  ui.act('retry')
  ui.act('hint')
  assert.equal(profile.records[mate.id].stage,4)
  assert.equal(profile.records[mate.id].due,0)
  assert.equal(profile.records[mate.id].attempts,4)
})
test('Retroceso del reloj sin recargar conserva el intervalo pendiente una sola vez',()=>{
  const profile=fresh(),future=Date.now()+365*86400000,now=Date.now()
  record(profile,mate,true,true,future)
  profile.savedAt=future
  assert.deepEqual(pending(profile,now),[])
  assert.deepEqual(pending(profile,now+gaps[1]-1),[])
  assert.deepEqual(pending(profile,now+gaps[1]),[mate.id])
})
test('La migración conserva registros conocidos y separa los aciertos históricos',()=>{
  const profile=fresh()
  profile.version=1
  profile.lessons=[lessons[0].id,'retirada']
  record(profile,mate,true,true)
  record(profile,puzzles[0],true,true)
  const report={}
  const p=decode(profile,lessons,[mate],Date.now(),report)
  assert.equal(report.retired,2)
  assert.deepEqual(p.lessons,[lessons[0].id])
  assert.equal(p.rating,profile.rating)
  assert.equal(summary(p,[mate]).prior,1)
  assert.equal(summary(p,[mate]).correct,0)
  assert.equal(summary(p,[mate]).solved,1)
  profile.records[puzzles[0].id].attempts=-2
  const recover=decode(profile,lessons,puzzles,Date.now(),report)
  assert.equal(report.damaged,1)
  assert.deepEqual(Object.keys(recover.records),[mate.id])
})
test('Una restauración solo sustituye los datos y anuncia éxito después de persistir',async()=>{
  const backup=fresh()
  backup.lessons=[lessons[0].id]
  for(const store of [null,{write:async()=>{throw Error('conflict')}}]) {
    const ui=start(mate,{store})
    ui.act('mode','progress')
    await ui.act('import',file(backup))
    assert.equal(ui.view.stats.saved,false)
    assert.equal(ui.view.stats.lessons,0)
    assert.equal(ui.view.notice.type,'error')
    ui.act('mode','learn')
    assert.equal(ui.view.stats.saved,false)
  }
  let resolve,written
  // Opening the exercise now writes its bookmark before the import. Keep
  // both writes pending to verify that the restore cannot overtake it.
  const ui=start(mate,{store:{write:x=>new Promise(r=>{written=x;resolve=r})}})
  ui.act('mode','progress')
  const importing=ui.act('import',file(backup))
  await tick()
  assert.equal(ui.view.stats.lessons,0)
  assert.equal(ui.view.stats.restoring,true)
  assert.equal(written.bookmark.id,mate.id)
  resolve()
  await tick()
  assert.equal(ui.view.stats.lessons,0)
  assert.equal(ui.view.stats.restoring,true)
  assert.equal(written.bookmark,undefined)
  resolve()
  await importing
  assert.equal(ui.view.notice.type,'success')
  assert.equal(ui.view.stats.lessons,1)
  assert.deepEqual(decode(written,lessons,puzzles).lessons,backup.lessons)
})
test('Una sesión bloqueada permite descargar el original y repararla sin sobrescribirlo',async()=>{
  const recovery={version:99,bad:'x'},written=[]
  const ui=start(mate,{recovery,blocked:true,store:{write:async(...args)=>written.push(args)}})
  ui.act('hint')
  await tick()
  assert.equal(written.length,0)
  ui.act('mode','progress')
  ui.act('original')
  assert.deepEqual(JSON.parse(ui.files[0].data),recovery)
  await ui.act('import',file(fresh()))
  assert.equal(ui.view.stats.saved,true)
  assert.deepEqual(written[0][1],recovery)
})
test('Partida realista guardada, color, SAN y PGN. Ganar con ayuda se identifica, perder no suma',async()=>{
  for(const [color,moves,wins] of [['w',['e2e4','f7f6','d2d4','g7g5'],1],['b',['e2e4','f7f6','d2d4'],0]]) {
    const profile=fresh()
    profile.match=snapshot(newMatch({color,level:3,moves,helped:true}))
    const ui=start(mate,{profile,engine:{search:async()=>({bestmove:'d1h5'})}})
    ui.act('mode','play')
    if(color==='b') ui.play('g7g5')
    else ui.play('d1h5')
    await tick()
    assert.equal(profile.played,1)
    assert.equal(profile.wins,wins)
    assert.equal(profile.helpedWins,wins)
    assert.equal(ui.view.play.history.at(-1),'Dh5#')
    ui.act('pgn')
    assert(ui.files[0].data.includes('Qh5#'))
    const restored=start(mate,{profile:decode(profile,lessons,puzzles)})
    restored.act('mode','play')
    assert(restored.view.play.over)
    assert.equal(restored.view.stats.played,1)
    assert.equal(restored.app.bridge.read().fen,ui.app.bridge.read().fen)
  }
})
test('Los retos locales validan la posición y no importan textos, conservan el repaso y no cambian puntos',async()=>{
  const profile=fresh()
  const fen=new Chess()
  fen.move('f3');fen.move('e5')
  const item={fen:fen.fen(),answer:'e2e4',played:'g2g4',line:['e2e4','g8f6'],ply:3,explanation:'Texto no fiable'}
  assert.throws(()=>addChallenges(profile,[{...item,line:['e2e4','d8h4','e1d1']}]))
  addChallenges(profile,[item])
  const p=decode(profile,lessons,puzzles)
  assert.equal(p.challenges[0].explanation,undefined)
  const ui=start(mate,{profile:p,engine:reviewEngine('e2e4')})
  await ui.act('challenge',0)
  assert.equal(ui.app.bridge.read().fen,item.fen)
  ui.play('e2e4')
  assert(ui.view.puzzle.complete)
  assert.equal(ui.view.stats.rating,800)
  assert.equal(ui.view.stats.attempts,0)
  assert.equal(p.challenges[0].stage,1)
  assert(p.challenges[0].due>0)
  ui.act('retry');ui.act('hint')
  assert.equal(p.challenges[0].stage,1)
  assert.equal(decode(p,lessons,puzzles).challenges.length,1)
})
test('Un análisis cancelado al volver a empezar no revela la línea en un ejercicio',async()=>{
  let end
  const ui=start(mate,{engine:{search:()=>new Promise(r=>{end=r})}})
  ui.act('mode','learn')
  ui.play('e2e4')
  const b=ui.app.bridge
  const result=b.analyze(b.read().version)
  ui.act('retry')
  end({bestmove:'e7e5',pv:['e7e5']})
  await assert.rejects(result)
  assert.equal(ui.view.analysis,null)
  assert(!ui.view.lesson.complete)
})

function reviewEngine(answer) {
  return {async search(fen,{searchmove}) {
    const bestmove=searchmove??answer
    return {bestmove,pv:[bestmove],depth:12,score:{type:'cp',value:searchmove?-330:15}}
  }}
}
function simpleChallenge() {
  return {fen:new Chess().fen(),played:'a2a3',answer:'e2e4',line:['e2e4'],ply:1}
}
test('Un reto con pista sigue en práctica libre hasta el repaso aunque se vuelva a abrir',async()=>{
  const profile=fresh()
  addChallenges(profile,[simpleChallenge()])
  const ui=start(mate,{profile,engine:reviewEngine('e2e4')})
  await ui.act('challenge',0)
  ui.act('hint')
  const due=profile.challenges[0].due
  assert(due>Date.now())
  await ui.act('challenge',0)
  assert(ui.view.puzzle.free)
  ui.play('e2e4')
  assert(ui.view.puzzle.complete)
  assert.equal(profile.challenges[0].stage,0)
  assert.equal(profile.challenges[0].due,due)
})
test('Revisar de nuevo una partida no desvincula su reto abierto',async()=>{
  const profile=fresh()
  profile.match=snapshot(newMatch({color:'w',level:3,moves:['a2a3','e7e5']}))
  const ui=start(mate,{profile,engine:reviewEngine('e2e4')})
  ui.act('mode','play')
  assert.equal(ui.view.play.coverage,null)
  ui.act('reviewGame')
  await tick()
  assert.equal(ui.view.play.coverage.done,1)
  assert.equal(ui.view.play.coverage.total,1)
  assert.equal(ui.view.play.recentChallenge,0)
  await ui.act('challenge',ui.view.play.recentChallenge)
  assert.equal(ui.view.puzzle.personal,true)
  ui.act('mode','play')
  ui.act('reviewGame')
  await tick()
  ui.act('mode','puzzles')
  ui.play('e2e4')
  assert.equal(profile.challenges.length,1)
  assert(profile.challenges[0].solved)
  ui.act('mode','play')
  assert.equal(ui.view.play.recentChallenge,null)
  ui.act('undo')
  assert.equal(ui.view.play.coverage,null)
})
test('Un reto importado no puede inventar una torre, crear una captura al paso ni recomendar dejarse dar mate',()=>{
  const profile=fresh()
  const b=new Chess()
  b.move('f3');b.move('e5')
  for(const [fen,answer,ply] of [
    ['4k3/8/8/8/8/8/4P3/4K3 w K - 0 1','e1g1',1],
    ['4k3/8/8/4P3/8/8/4P3/4K3 w - d6 0 1','e5d6',1],
    [b.fen(),'g2g4',3]
  ]) assert.throws(()=>addChallenges(profile,[{fen,answer,played:'e2e4',ply,line:[answer]}]))
  assert.equal(profile.challenges.length,0)
})
test('Una propuesta restaurada requiere verificación antes de poder jugar o pedir pistas',async()=>{
  const profile=fresh()
  addChallenges(profile,[simpleChallenge()])
  const ui=start(mate,{profile,engine:reviewEngine('a2a3')})
  const pendingCheck=ui.act('challenge',0)
  assert.equal(ui.app.bridge.read().canMove,false)
  assert.throws(()=>ui.app.bridge.hint(ui.app.bridge.read().version))
  await pendingCheck
  assert(ui.view.puzzle.unverified)
  assert.match(ui.view.notice.text,/no confirma/)
  ui.play('e2e4')
  assert(!ui.view.puzzle.complete)
  assert.equal(profile.challenges[0].solved,false)
})
test('La corrección del reloj queda guardada aunque solo se consulte Progreso',async()=>{
  const old=fresh()
  const future=Date.now()+365*gaps[1]
  record(old,mate,true,true,future)
  old.savedAt=future
  const corrected=decode(old,lessons,puzzles)
  const writes=[]
  const ui=start(mate,{profile:corrected,store:{write:async data=>writes.push(data)}})
  ui.act('mode','progress')
  await tick()
  assert.equal(writes.length,2)
  assert.equal(writes[1].bookmark.id,mate.id)
  assert.deepEqual(writes[0].records,writes[1].records)
  let current=writes[0]
  for(let i=1;i<=4;i++) {
    const now=Date.now()+gaps[1]*i
    current=decode(current,lessons,puzzles,now)
    assert.deepEqual(pending(current,now),[mate.id])
  }
})
test('El análisis conserva las repeticiones de la partida y se detiene en las tablas automáticas',async()=>{
  const cycle=['g1f3','g8f6','f3g1','f6g8']
  const profile=fresh()
  profile.match=snapshot(newMatch({color:'w',level:1,moves:[...cycle,...cycle,...cycle]}))
  const ui=start(mate,{profile})
  ui.act('mode','play')
  const bridge=ui.app.bridge
  const before=bridge.read()
  assert.throws(()=>bridge.analyze(before.version,[...cycle,'e2e4']),/ilegal/)
  const last=await bridge.analyze(before.version,cycle)
  assert.match(last.analysis,/quíntuple/)
  assert.equal(last.result,null)
  assert.equal(bridge.read().fen,before.fen)
})
function storedMate() {
  const {fen}=lessons.find(l=>l.id==='pastor')
  return {fen,ply:7,played:'h2h3',answer:'h5f7',line:['h5f7']}
}
test('Comparar y reconstruir usan la partida original incluso tras reintentar otro error',async()=>{
  const profile=fresh(),searched=[]
  addChallenges(profile,[storedMate()])
  const ui=start(mate,{profile,engine:{async search(fen,{searchmove}) {
    searched.push(searchmove)
    return {bestmove:searchmove,pv:[searchmove],depth:15,score:{type:'mate',value:1}}
  }}})
  await ui.act('challenge',0)
  assert.equal(ui.app.bridge.read().goal,'Mate en 1')
  ui.play('g1f3')
  assert(ui.view.puzzle.assisted)
  ui.play('h5f7')
  assert(ui.view.puzzle.complete)
  assert.deepEqual(ui.view.puzzle.reconstruction.line,['h2h3'])
  ui.act('compare')
  await tick()
  assert.deepEqual(searched,['h5f7','h2h3'])
  assert.match(ui.view.puzzle.comparison,/En la partida jugaste h3/)
  assert.doesNotMatch(ui.view.puzzle.comparison,/\bcp\b|[+−]\d|\d,\d/)
  assert.match(ui.view.puzzle.comparisonDetail,/Dxf7#/)
  assert.equal(profile.challenges[0].stage,0)
})
test('Dh6+ resuelve el reto y la siguiente sesión respeta su repaso aunque cambie la mejor jugada',async()=>{
  const card={fen:'3R2BQ/8/8/8/5k2/8/5K2/r7 w - - 1 42',ply:83,played:'h8e5',answer:'h8f6',line:['h8f6']}
  const profile=fresh()
  addChallenges(profile,[card])
  const motor=changed=>({async search(fen,{searchmove}) {
    const bestmove=searchmove??'d8d4'
    const score=bestmove===card.played||changed&&bestmove===card.answer?{type:'cp',value:-200}:{type:'mate',value:3}
    return {bestmove,depth:15,score,pv:[bestmove]}
  }})
  const ui=start(mate,{profile,engine:motor(false)})
  await ui.act('challenge',0)
  ui.play('h8h6')
  await tick()
  assert(ui.view.puzzle.complete)
  assert.equal(ui.view.puzzle.reconstruction.answer,'h8h6')
  const {due,stage,solved}=profile.challenges[0]
  assert.equal(stage,1)
  assert(solved && due>Date.now())
  const again=start(mate,{profile:decode(profile,lessons,puzzles),engine:motor(true)})
  await again.act('challenge',0)
  const next=again.profile.challenges[0]
  assert.equal(next.answer,'d8d4')
  assert.deepEqual([next.due,next.stage,next.solved],[due,stage,solved])
  assert(again.view.puzzle.free)
})
test('Un motor no disponible deja pasar el ejercicio siguiente y permite volver a verificar a mano',async()=>{
  const profile=fresh()
  addChallenges(profile,[simpleChallenge()])
  record(profile,mate,false,false,Date.now()-620000)
  profile.challenges[0].due=Date.now()-30000
  const engine={async search(){throw Error('offline')}}
  const u=start(mate,{profile,engine})
  u.act('mode','progress')
  await u.act('reviewDue')
  u.act('mode','progress')
  assert.equal(u.view.training.due,1)
  await u.act('reviewDue')
  assert.equal(u.view.puzzle.id,mate.id)
  engine.search=reviewEngine('e2e4').search
  await u.act('challenge',0)
  u.act('mode','progress')
  assert.equal(u.view.training.due,2)
})
test('Repasar ahora y Continuar saltan los retos no confirmados sin cambiar su fecha',async()=>{
  const profile=fresh()
  addChallenges(profile,[simpleChallenge()])
  record(profile,mate,false,false,Date.now()-620000)
  const due=profile.challenges[0].due=Date.now()-30000
  const u=start(mate,{profile,engine:reviewEngine('a2a3')})
  u.act('mode','progress')
  assert.equal(u.view.training.due,2)
  await u.act('reviewDue')
  assert.equal(u.view.puzzle.unverified,true)
  u.act('mode','progress')
  assert.equal(u.view.training.due,1)
  assert.equal(u.view.training.resume.mode,'learn')
  await u.act('reviewDue')
  assert.equal(u.view.puzzle.id,mate.id)
  u.play(mate.moves[1])
  u.act('mode','progress')
  assert.equal(u.view.training.due,0)
  u.act('continueStudy')
  assert.equal(u.view.mode,'learn')
  assert.equal(profile.challenges[0].due,due)
  await u.act('challenge',0)
  assert.equal(u.view.puzzle.unverified,true)
})
test('El plan diario salta los retos sin confirmar y conserva su calendario',async()=>{
  const profile=fresh()
  addChallenges(profile,[storedMate(),simpleChallenge()])
  const ui=start(mate,{profile,engine:reviewEngine('a2a3')})
  const saved=structuredClone(profile.challenges[0])
  await ui.act('daily','personal')
  assert.equal(ui.view.puzzle.unverified,true)
  assert.equal(ui.view.plan.find(t=>t.type==='personal').index,1)
  assert.deepEqual(saved,profile.challenges[0])
  await ui.act('daily','personal')
  ui.play('h5f7')
  assert(ui.view.plan.find(t=>t.type==='personal').done)
  assert.equal(profile.challenges[1].stage,1)
})
test('Defiende f7 y DPNxl avisan del mate exacto y el fallo computa una sola vez',()=>{
  const ui=start(puzzles.find(p=>p.id==='DPNxl'),{profile:{...fresh(),track:'assess'}})
  ui.act('lesson',lessons.findIndex(l=>l.id==='defensa-pastor'))
  const before=ui.view.fen
  ui.play('g8f6')
  assert.match(ui.view.notice.text,/Dxf7#/)
  assert.equal(ui.view.fen,before)
  assert.deepEqual(ui.view.board.marks,['h5','f7'])
  assert.deepEqual(ui.app.bridge.read().marks,['h5','f7'])
  ui.play('g7g6')
  assert.deepEqual(ui.view.board.marks,[])
  ui.act('mode','puzzles')
  ui.play('b1a1')
  assert.match(ui.view.notice.text,/Db2#/)
  const {attempts,rating}=ui.view.stats
  assert.equal(attempts,1)
  assert(rating<800)
  ui.play('b1a1')
  ui.act('hint')
  assert.equal(ui.view.stats.rating,rating)
  assert.equal(ui.view.stats.attempts,1)
})
test('Cancelar una comparación pendiente impide premiar una alternativa en otra actividad',async()=>{
  let pending
  const p=puzzles.find(q=>q.theme==='Clavada')
  const ui=start(p,{engine:{search:()=>new Promise(resolve=>{pending=resolve})}})
  const b=new Chess(ui.app.bridge.read().fen)
  const alt=b.moves({verbose:true}).find(m=>m.lan!==p.moves[1]&&!m.san.endsWith('#')&&
    !new Chess(m.after).moves().some(r=>r.endsWith('#')))
  ui.play(alt.lan)
  assert(ui.view.puzzle.assessing)
  assert(!ui.app.bridge.read().canMove)
  ui.act('mode','learn')
  const state=ui.app.bridge.read()
  pending({bestmove:alt.lan,score:{type:'mate',value:3},pv:[alt.lan],depth:16})
  await tick()
  assert.deepEqual(ui.app.bridge.read(),state)
  assert.equal(ui.view.stats.attempts,0)
  assert.deepEqual(ui.profile.exploring,[p.id])
})
test('Arrastre versionado, navegación y material no modifican el historial guardado',async()=>{
  const profile=fresh()
  profile.match={color:'w',level:3,moves:['e2e4','d7d5','e4d5','d8d5']}
  const ui=start(mate,{profile,engine:reviewEngine('d5d4')})
  ui.act('mode','play')
  const before=ui.app.bridge.read()
  assert.deepEqual(ui.view.play.history,['e4','d5','exd5','Dxd5'])
  ui.act('jump',3)
  assert.equal(ui.view.play.material.balance,1)
  assert.deepEqual(ui.view.play.material.taken,{w:['p'],b:[]})
  assert(!ui.app.bridge.read().canMove)
  assert.throws(()=>ui.app.bridge.move('d5d4',ui.app.bridge.read().version))
  ui.act('jump',4)
  assert.equal(ui.view.play.material.balance,0)
  ui.act('drag',{from:'b1',to:'c3',version:before.version})
  assert.equal(ui.app.bridge.read().fen,before.fen)
  ui.act('drag',{from:'b1',to:'c3',version:ui.app.bridge.read().version})
  await tick()
  assert.deepEqual(ui.view.play.history.slice(-2),['Cc3','Dd4'])
  assert.equal(profile.match.moves.length,6)
})
test('La copia recupera preferencias y sesión, aísla un nivel corrupto y recorta los retos sobrantes',async()=>{
  const preferences={finish:'walnut',quality:'low',audio:true,view:'3d'}
  const p=fresh()
  addChallenges(p,[simpleChallenge()])
  const raw={...p,preferences,rating:-1,lessons:['primera-jugada'],challenges:Array(31).fill(p.challenges[0]),
    day:{date:'2026-01-02',lesson:true,tactics:[mate.id],personal:false,turns:2}}
  const report={}
  const recovered=decode(raw,lessons,puzzles,Date.now(),report)
  assert.equal(report.rating,true)
  assert(report.retired>=1)
  assert.equal(recovered.rating,800)
  assert.equal(recovered.challenges.length,1)
  assert.deepEqual(recovered.lessons,raw.lessons)
  assert.deepEqual(recovered.day,raw.day)
  assert.deepEqual(recovered.preferences,preferences)
  let warning,applied,backup
  const ui=start(mate,{store:{async write(){}},io:{
    async confirm(message){warning=message;return true},
    preferences:()=>applied,applyPreferences:v=>{applied=v},
    download:(_,data)=>{backup=JSON.parse(data)}
  }})
  ui.act('mode','progress')
  await ui.act('import',file(raw))
  assert.match(warning,/800 puntos/)
  ui.act('export')
  assert.deepEqual(backup.preferences,preferences)
  assert.deepEqual(backup.lessons,raw.lessons)
})
test('Un mate en una importado no justifica nueve peones ni promociones imposibles',()=>{
  const profile=fresh()
  for (const extra of ['P','Q','B']) {
    const rank3=extra==='B'?'B2Q4':'P2Q4'
    const rank4=extra==='B'?'1B6':extra+'7'
    const rank2=extra==='B'?'PPPPPPPP':'PPPP1PPP'
    const fen='6k1/5ppp/8/8/'+rank4+'/'+rank3+'/'+rank2+'/4R1K1 w - - 0 42'
    const item={fen,ply:83,played:'h2h3',answer:'e1e8',line:['e1e8']}
    assert.throws(()=>addChallenges(profile,[item]),/Material imposible/)
  }
  assert.equal(profile.challenges.length,0)
})
test('En ejercicios, una alternativa equivalente puntúa y un error confirmado solo descuenta una vez',async()=>{
  const p=puzzles.find(q=>q.theme==='Clavada'&&q.moves.length>2)
  const base=new Chess(p.fen)
  base.move(p.moves[0])
  const alt=base.moves({verbose:true}).find(m=>m.lan!==p.moves[1]&&!m.san.endsWith('#')&&
    !new Chess(m.after).moves().some(r=>r.endsWith('#')))
  for(const [delta,ok] of [[15,true],[185,false]]){
    const search=async(fen,{searchmove})=>{
      assert.equal(fen,base.fen())
      return {bestmove:searchmove,depth:13,pv:[searchmove],score:{type:'cp',value:110-(searchmove===alt.lan?delta:0)}}
    }
    const ui=start(p,{engine:{search},profile:{...fresh(),track:'assess'}})
    ui.play(alt.lan)
    await tick()
    assert.equal(ui.view.puzzle.complete,ok)
    assert.equal(ui.view.stats.attempts,1)
    assert.equal(ui.view.stats.correct,Number(ok))
    assert.equal(ui.profile.records[p.id].stage,Number(ok))
    assert.equal(ui.app.bridge.read().fen,ok?alt.after:base.fen())
    if(ok) {
      assert(ui.view.stats.rating>800)
      assert.match(ui.view.puzzle.explanation,/otra jugada/)
    } else {
      const rating=ui.view.stats.rating
      assert(rating<800)
      ui.play(alt.lan)
      await tick()
      for(let i=1;i<p.moves.length;i+=2) ui.play(p.moves[i])
      assert(ui.view.puzzle.complete)
      assert.equal(ui.view.stats.attempts,1)
      assert.equal(ui.view.stats.rating,rating)
    }
  }
})
