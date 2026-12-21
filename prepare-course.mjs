// Rebuild the bilingual lesson data locally. Only the selected positions are needed.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {Chess} from './dist/vendor/chess.js'
import {plans} from './curriculum/plans.mjs'
import {assignPractice} from './curriculum/practice.mjs'

const file=path=>new URL(path,import.meta.url)
const read=path=>readFileSync(file(path),'utf8').replaceAll('\r\n','\n')
function keyed(name,width) {
  const result=new Map()
  for(const line of read('curriculum/'+name+'.txt').trim().split('\n')) {
    const [key,...text]=line.split('|')
    assert(!result.has(key) && text.length===width,key)
    result.set(key,text)
  }
  return result
}
const texts=keyed('cases',4), methods=keyed('methods',4)
const positions=read('curriculum/positions.csv').trim().split('\n').slice(1).map(row=>{
  const [id,level,key,fen,moves,rating,url]=row.split(',')
  assert.match(id,/^[a-zA-Z0-9]{5}$/)
  assert.match(url,/^https:\/\/lichess\.org\/game\//)
  const b=new Chess(fen)
  const [previous,...line]=moves.split(' ').map(uci=>b.move(uci))
  assert(line.length%2===1&&+rating>0&&methods.has(key)&&texts.has(id),id)
  return {id,stage:+level,key,previous,line}
})
assert.equal(texts.size,181)
assert.equal(new Set(positions.map(r=>r.id)).size,texts.size)

// Use the same board facts and notation as the coach, in independent language
// contexts. Do not run hundreds of chess analyses on a learner's phone.
async function describe(lang) {
  globalThis.location={href:'https://localhost/?lang='+lang}
  const {inspectMove}=await import('./dist/tutor.js')
  const {names,sanEs}=await import('./dist/game.js')
  const say=(es,en)=>lang==='en'?en:es
  const piece=t=>say(('qr'.includes(t)?'la ':'el '),'the ')+names[t]
  return positions.map(({id,line,previous,key})=>{
    const [title,enTitle,summary,enSummary]=texts.get(id)
    const [,,es,en]=methods.get(key)
    const start=sanEs(previous.san)
    const description=say('La posición inicial surge tras '+start+'. ','The starting position follows '+start+'. ')+say(es,en)
    const steps=[]
    for(let i=0;i<line.length;i+=2) {
      const m=line[i],reply=line[i+1],san=sanEs(m.san)
      const x=inspectMove(m.before,m.lan)
      assert(x?.m&&!x.mate,id+' '+san)
      const check=x.b.inCheck(), prev=i?line[i-1]:previous
      const king=x.before.findPiece({color:m.color,type:'k'})[0]
      const nextPawnRank=m.color==='w'?8:1
      const remaining=Math.abs(+m.to[1]-nextPawnRank)
      const lastRank=m.to[0]+nextPawnRank
      const recapture=x.replies.some(r=>r.captured&&r.to===m.to)
      const target=m.isEnPassant()?m.to[0]+m.from[1]:m.to
      const first=x.before.inCheck()
      let prompt=x.question.text
      if(first&&!m.san.endsWith('#')) prompt=check?
        say('¿Cómo responderías al jaque dando otro jaque?','How can you answer check with a check?'):
        say('El jaque en '+king+' exige respuesta. ¿Cómo continúas el plan?','You are in check on '+king+'. How can you escape and continue the plan?')
      else if(m.san.endsWith('#')) prompt=say('¿Cómo das mate al rey de '+x.king+' en esta jugada?','How can you mate the king on '+x.king+' in one move?')
      else if(m.promotion==='n') prompt=say('¿Qué promoción en '+m.to+' da jaque al rey de '+x.king+'?','Which promotion on '+m.to+' checks the king on '+x.king+'?')
      else if(m.promotion==='q') prompt=say('Corona en '+m.to+' con la pieza que controla filas, columnas y diagonales.','Promote on '+m.to+' to the piece that controls ranks, files and diagonals.')
      else if(m.isEnPassant()) prompt=x.question.text
      else if(!x.tactic && check) prompt=x.replies.length===1?
        say('Busca un jaque al rey de '+x.king+' que deje una sola respuesta legal. Calcula la continuación.','Find a check against the king on '+x.king+' that leaves just one legal reply. Calculate what follows.'):
        m.captured?say('¿Qué puedes capturar dando jaque al rey de '+x.king+'?','What can you capture with check against the king on '+x.king+'?'):
        say('Busca un jaque al rey de '+x.king+'. Calcula las posibles defensas.','Find a check against the king on '+x.king+'. Work out the possible defences.')
      else if(!x.tactic && m.captured) prompt=prev.captured&&m.to===prev.to?
        say('El rival acaba de capturar en '+target+'. ¿Cómo recuperas material allí?','Your opponent has just captured on '+target+'. How can you take back there?'):
        recapture?say('Calcula el cambio en '+target+'. ¿Qué pieza usarías para tomar primero?','Calculate the trade on '+target+'. Which piece would you take with first?'):
        say('¿Cómo puedes tomar '+piece(m.captured)+' sin permitir una recaptura en esa casilla?','How can you take '+piece(m.captured)+' without allowing a recapture on that square?')
      else if(!x.tactic && m.piece==='p') prompt=remaining===1?
        say('¿Qué avance deja a un peón a un paso de coronar en '+lastRank+'?','Which push brings a pawn one step from promotion on '+lastRank+'?'):
        say('Tras '+sanEs(prev.san)+', ¿qué avance de peón favorece tu plan? Comprueba qué casillas controlará.','After '+sanEs(prev.san)+', which pawn push helps your plan? Check which squares it will control.')
      else if(!x.tactic && m.piece==='k'&&!m.isQueensideCastle()) prompt=say('Tras '+sanEs(prev.san)+', ¿hacia dónde conviene llevar al rey de '+king+'?','After '+sanEs(prev.san)+', where should the king on '+king+' head?')
      const hint=m.captured?
        say('Comprueba qué ocurre si tomas '+piece(m.captured)+' de '+target+'.','See what happens if you take '+piece(m.captured)+' on '+target+'.'):
        say('Busca un movimiento de tu '+names[m.piece]+' hacia la columna '+m.to[0]+'.','Look for a move by '+piece(m.piece)+' to the '+m.to[0]+'-file.')
      let fact=x.note
      if(!fact) {
        const squares=x.b.board().flat().filter(p=>p&&p.color===m.color&&x.b.attackers(p.square,m.color).includes(m.to))
        const support=squares.find(p=>p.type==='p')??squares[0]
        if(m.piece==='p'&&remaining<=3&&!x.b.get(lastRank)) {
          fact=remaining===1?say('El peón ya está a un paso de '+lastRank+'.','The pawn is one step from '+lastRank+'.'):
            say('Faltan '+remaining+' casillas para llegar a '+lastRank+'. ¿Puede intervenir el rey de '+x.king+'?','There are '+remaining+' squares left to '+lastRank+'. Can the king on '+x.king+' intervene?')
        } else if(support) fact=say('Desde '+m.to+' proteges '+support.square+'.','From '+m.to+' you guard '+support.square+'.')
        else fact=say('Has llevado '+piece(m.piece)+' de '+m.from+' a '+m.to+'.','You moved '+piece(m.piece)+' from '+m.from+' to '+m.to+'.')
      }
      if(id==='0FElV') {
        prompt=say([
          'El peón de f4 da jaque. ¿Dónde puede el rey bloquear el futuro avance del peón de d5?',
          'El rey negro protege d4. ¿Cómo puedes ganar un tiempo sin mover tu rey?',
          'El rey rival sigue junto a d4. Crea una amenaza por el flanco más alejado de los peones de a2 y a3.',
          'Tu rey bloquea d4. ¿Cómo tentarías al otro rey a dejar de defender ese peón?'
        ],[
          'The pawn on f4 checks. Where can the king block the future advance of the pawn on d5?',
          'The black king guards d4. How can you gain a tempo without moving your king?',
          'The enemy king is still next to d4. Create a threat on the wing furthest from the pawns on a2 and a3.',
          'Your king blockades d4. How would you tempt the other king away from that pawn?'
        ])[i/2]
        fact=say([
          'Desde d3 tu rey vigila d4 y sale del ataque del peón de f4.',
          'El rey sigue bloqueando el peón de d4. El avance a h4 conserva el peón de g2 junto a la casilla f3.',
          'El peón de h5 ya está a tres pasos de coronar. El rey negro todavía protege d4.',
          'Desde h6 faltan dos avances hasta la última fila. Comprueba qué deja de proteger el rey si se acerca.'
        ],[
          'From d3 your king watches d4 and escapes the attack of the pawn on f4.',
          'The king still blockades the pawn on d4. Pushing to h4 leaves the pawn on g2 guarding f3.',
          'The pawn on h5 is three steps from promotion. The black king still guards d4.',
          'The pawn on h6 needs two pushes to reach the last rank. Check what the king stops guarding if it approaches.'
        ])[i/2]
      }
      const response=reply?say(' En esta línea sigue ',' The example continues with ')+sanEs(reply.san)+'.':''
      steps.push({prompt,hint,explanation:san+'. '+fact+response})
    }
    return {title:say(title,enTitle),description,summary:say(summary,enSummary),steps}
  })
}
function parallel(lang) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:lang})
    worker.once('message',resolve)
    worker.once('error',reject)
  })
}
function coursePlan({setup,...p}) {
  if(setup) {
    const b=new Chess()
    for(const san of setup.split(' ')) b.move(san,{strict:true})
    p.fen=b.fen()
  }
  const b=new Chess(p.fen)
  const first=b.move(p.steps[0].answer)
  const practice=first.isKingsideCastle()||first.isQueensideCastle()?'enroque-corto':
    first.captured?'intercambios':first.piece==='p'?'primera-jugada':
    first.piece==='n'?'caballo':first.piece==='b'?'alfil':'italiana'
  return {...p,practice}
}
if(!isMainThread) parentPort.postMessage(await describe(workerData))
else {
  const [es,en]=await Promise.all(['es','en'].map(parallel))
  const cases=positions.map(({id,stage,key,previous,line},i)=>{
    const [section,practice]=methods.get(key)
    const pair=k=>[es[i][k],en[i][k]]
    return {id:'case-'+id,stage,section,practice,fen:previous.after,
      title:pair('title'),description:pair('description'),summary:pair('summary'),
      steps:es[i].steps.map((s,j)=>{
        const answer=line[2*j].lan, reply=line[2*j+1]?.lan
        return {answer,...(reply?{reply}:{}),...Object.fromEntries(Object.keys(s).map(k=>[k,[s[k],en[i].steps[j][k]]]))}
      })}
  })
  const course=[...plans.map(coursePlan),...cases].sort((a,b)=>a.stage-b.stage)
  assignPractice(course,JSON.parse(read('dist/puzzles.json')))
  const compiled='// Generated by prepare-course.mjs from curriculum/.\nexport const courseRows=[\n'+course.map(c=>JSON.stringify(c)).join(',\n')+'\n]\n'
  const output='dist/course-data.js'
  if(process.argv.includes('--check')) assert(read(output)===compiled,'Run node prepare-course.mjs and review the changes.')
  else writeFileSync(file(output),compiled)
  console.log(plans.length,'plans +',cases.length,'annotated positions')
}
