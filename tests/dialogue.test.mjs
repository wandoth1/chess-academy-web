import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {fresh} from '../dist/profile.js'
import {newMatch,snapshot} from '../dist/sessions.js'
import {standard} from '../dist/game.js'
import {candidate} from '../dist/chat-moves.js'
import {wasmEngine} from './wasm-worker.mjs'
import {coachingPrompt,checkedReply} from '../dist/chat-language.js'

const puzzles=JSON.parse(readFileSync(new URL('../dist/puzzles.json',import.meta.url)))
function setup({moves=[],color='w',engine={},consent=true}={}) {
  let view
  const prompts=[]
  const profile=fresh()
  profile.match=snapshot(newMatch({color,level:3,moves}))
  const app=academy({lessons,puzzles,profile,engine,render(s){view=s},
    io:{confirm(message){prompts.push(message);return consent}}})
  return {act:app.dispatch,profile,prompts,read:app.bridge.read,get ui(){return view},
    async ask(text) {
      await app.dispatch('ask',text)
      assert.equal(view.chat.busy,false)
      const result=view.chat.messages.at(-1)
      assert.equal(result.role,'coach')
      assert(result.text?.length)
      return result.text
    }}
}

function ollama(t,answer) {
  const sent=[]
  const details={family:'gemma3',parameter_size:'4.3B'}
  t.mock.method(globalThis,'fetch',async(url,settings)=>{
    assert.match(url,/^http:\/\/127\.0\.0\.1:11434\/api\/(tags|show|chat)$/)
    const body=settings.body&&JSON.parse(settings.body)
    const data=async()=>{
      if(url.endsWith('/tags')) return {models:[{name:'gemma3:4b',details}]}
      if(url.endsWith('/show')) return {details,capabilities:['completion']}
      sent.push(body.messages[1].content)
      const generated=await answer(body,settings.signal)
      return {done:true,message:{role:'assistant',content:JSON.stringify(generated)}}
    }
    return {ok:true,url,json:data}
  })
  return sent
}

test('Gemma solo recibe el diálogo autorizado de esa partida, nunca el perfil ni el chat básico',async t=>{
  const sent=ollama(t,()=>({opinion:'Pensaría en un plan alternativo.',ejemplo:'-',cierre:''}))
  const a=setup()
  a.act('mode','play')
  await a.ask('Privado anterior a la selección')
  await a.act('chatAI','ollama')
  assert.equal(a.ui.chat.ai.model,'gemma3:4b')
  assert.equal(sent.length,0)
  await a.act('chatModel','gemma3:27b')
  assert.equal(a.ui.chat.ai.model,'gemma3:4b')
  assert.match(await a.ask('Tengo dudas sobre mi estrategia.'),/alternativo/)
  assert(a.ui.play.helped && a.profile.match.helped)
  assert.equal(a.prompts.length,1)
  await a.ask('Y eso es suficiente para empezar?')
  assert.equal(a.prompts.length,1)
  assert.equal(sent.length,2)
  assert.match(sent[1],/dudas sobre mi estrategia[\s\S]+alternativo/)
  assert.doesNotMatch(sent[1],/Privado anterior|rating|preferences/)
  assert.doesNotMatch(JSON.stringify([a.profile,a.read()]),/alternativo|mi estrategia/)
  a.act('mode','learn')
  await a.ask('¿Qué significa esta idea?')
  a.act('mode','puzzles')
  await a.ask('¿Cuál es el objetivo?')
  assert.equal(sent.length,2)
  a.act('newGame',{color:'w',level:1})
  await a.ask('Sesión distinta')
  assert.doesNotMatch(sent[2],/dudas sobre mi estrategia|alternativo|suficiente/)
  a.act('clearChat')
  await a.ask('¿Y ahora?')
  assert.doesNotMatch(sent[3],/Sesión distinta/)
  await a.act('chatAI','basic')
  await a.ask('Quiero otra opinión')
  assert.equal(sent.length,4)
})

test('Negar la ayuda con IA tampoco filtra preguntas libres ni registra una partida asistida',async t=>{
  const sent=ollama(t,()=>assert.fail())
  const a=setup({consent:false})
  a.act('mode','play')
  await a.act('chatAI','ollama')
  assert.match(await a.ask('Hoy me falta imaginación, dime algo.'),/por tu cuenta/)
  assert.equal(sent.length,0)
  assert(!a.ui.play.helped)
})

test('Descarta una respuesta tardía al cambiar de partida y cancela el transporte',async t=>{
  let release,signal
  const sent=ollama(t,(_,s)=>{signal=s;return new Promise(resolve=>{release=resolve})})
  const a=setup()
  a.act('mode','play')
  await a.act('chatAI','ollama')
  const pending=a.act('ask','Tengo una duda sobre mi plan.')
  await tick()
  assert.equal(sent.length,1)
  a.act('newGame',{color:'w',level:1})
  assert(signal.aborted)
  release({opinion:'No debe aparecer.',ejemplo:'-',cierre:''})
  await pending
  await tick()
  assert.equal(a.ui.chat.messages.length,1)
  assert(!a.ui.play.helped)
})

test('El mate real guía el ejemplo de Gemma y si la IA inventa una amenaza se recupera la respuesta local',async t=>{
  const a=setup({moves:'e2e4 e7e5 f1c4 c7c5 d1h5 g8f6 h5f7'.split(' ')})
  let opinion='Me gusta tu iniciativa.'
  const sent=ollama(t,body=>{
    assert.deepEqual(body.format.properties.ejemplo.enum,['A'])
    return {opinion,ejemplo:'A',cierre:''}
  })
  a.act('mode','play')
  await a.act('chatAI','ollama')
  const better=await a.ask('¿Qué pude hacer mejor?')
  assert.match(better,/iniciativa.*Dh5.*De7/)
  assert.match(sent[0],/c5.*Dh5.*Cf6.*Dxf7#/)
  opinion='El caballo atacó tu dama en f7.'
  const finish=await a.ask('¿Fue buena mi jugada?')
  assert.match(finish,/descartado[\s\S]*Diste mate con Dxf7#/)
  assert.doesNotMatch(finish,/caballo atacó/)
  assert.equal(a.ui.chat.messages.at(-1).label,'Modo básico')
  assert(!a.ui.play.helped)
  assert.equal(a.prompts.length,0)
})

test('Al pedir otro plan desde el inicio se puede seguir el ejemplo con una defensa real',async()=>{
  const a=setup()
  a.act('mode','play')
  const plan=await a.ask('Casi siempre intento el mate pastor y me quedo sin plan si lo paran. ¿Me enseñas a pensar de otra forma desde la primera jugada?')
  assert.match(plan,/2\.Cf3.*e5.*d4/)
  assert.match(await a.ask('¿Y si juega Cc6?'),/Cc6.*e5.*3\.Ac4.*f7/)
  assert.match(await a.ask(a.ui.chat.suggestions[0]),/rey .*dos casillas .*torre/)
  assert.equal(a.read().fen,standard)
  assert.deepEqual(a.read().marks,[])
  assert.match(await a.ask('¿Qué plan tiene Cc3?'),/Cc3/)
  assert.match(await a.ask('¿Qué plan tiene b1c3?'),/Cc3/)
})

test('La primera pregunta de Progreso funciona incluso después de borrar el chat',async()=>{
  const a=setup()
  a.act('mode','progress')
  assert.match(await a.ask('¿Cómo voy?'),/34 lecciones/)
  a.act('clearChat')
  assert.match(await a.ask('¿Qué practico hoy?'),/Empieza/)
  assert.match(await a.ask('¿Cómo subo de nivel?'),/800/)
  assert.equal(a.prompts.length,0)
})

test('Básico no invoca modelos del navegador, ni siquiera si están disponibles',async t=>{
  let count=0
  const old=Object.getOwnPropertyDescriptor(globalThis,'LanguageModel')
  Object.defineProperty(globalThis,'LanguageModel',{configurable:true,value:{availability:async()=>{count++;return 'available'}}})
  t.after(()=>{if(old) Object.defineProperty(globalThis,'LanguageModel',old)
    else delete globalThis.LanguageModel})
  const a=setup()
  a.act('mode','play')
  await a.ask('Me falta inspiración para pensar en voz alta.')
  assert.equal(count,0)
  assert.equal(a.ui.chat.ai.provider,'basic')
})

test('El diálogo entiende propuestas en español, coordenadas y promociones sin mover',()=>{
  for(const s of ['¿Y si juego Cf3?', 'muevo el caballo a f3','g1f3','g1 a f3','Nf3'])
    assert.equal(candidate(s,standard).move,'g1f3',s)
  assert.equal(candidate('¿quién defiende f7?',standard),null)
  assert.match(candidate('e2e5',standard).text,/legales/)
  const promotion='k7/4P3/8/8/8/8/8/4K3 w - - 0 1'
  assert.equal(candidate('e8=T',promotion).move,'e7e8r')
  assert.match(candidate('e7e8',promotion).text,/varias opciones/)
})

test('El contexto solo recoge la partida y los últimos seis mensajes consentidos. Se comprueban resultados y notación',()=>{
  const board=newMatch({moves:'e2e4 e7e5 f1c4 c7c5 d1h5 g8f6 h5f7'.split(' '),level:1,color:'w'})
  const ctx={...board,fen:board.b.fen(),turn:board.b.turn(),mode:'play',historyKeys:board.keys,description:'secreto'}
  const history=Array.from({length:7},(_,i)=>({role:'user',text:'historial'+i}))
  const ground=coachingPrompt(ctx,'¿Qué habría cambiado con Ta6?',history,{unresolved:true})
  assert.match(ground.prompt,/Dxf7#/)
  assert.match(ground.prompt,/historial1/)
  assert.doesNotMatch(ground.prompt,/secreto|historial0/)
  const say=(opinion,ejemplo='-',cierre='')=>checkedReply(JSON.stringify({opinion,ejemplo,cierre}),ground)
  assert.equal(say('Ganaron las negras.'),null)
  assert.equal(say('Has perdido la partida.','A'),null)
  assert.equal(say('Tu rival ganó la partida.','A'),null)
  assert.equal(say('Los peones pueden retroceder para defenderse.'),null)
  assert.equal(say('Se podía jugar Ta6.'),null)
  assert.equal(say('El caballo atacó tu dama en f7.'),null)
  assert.equal(say('Tu apertura fue demasiado agresiva. Sacar la dama tan pronto permitió un ataque coordinado.'),null)
  const practice='Intenta jugar con las blancas y observa cómo se desarrolla la posición si retrasas la salida de la dama.'
  const principle='Sacar la dama tan pronto puede ser arriesgado si el rival gana tiempo al atacarla.'
  assert.equal(say(principle,'-',practice),principle+' '+practice)
  const exact=coachingPrompt(ctx,'¿Cómo terminó?',[],{text:'Dxf7# es mate.'})
  assert.equal(checkedReply(JSON.stringify({opinion:'Pensaría en un plan alternativo.',ejemplo:'-'}),exact),null)
  assert.deepEqual(exact.format.properties.ejemplo.enum,['A'])
  assert.equal(say('Juega Dxf7 ahora.\nAlumno: vale'),null)
  assert.equal(say('Bien visto.','constructor'),null)
  assert.equal(say('Bien visto.','A'),'Bien visto. '+ground.choices.A)
  assert.equal(say('Eso tiene mérito. Tu rival te atacó en f7.'),'Eso tiene mérito.')
  assert.deepEqual(coachingPrompt(ctx,'Dame solo una pista',[],{text:'Dxf7#'}).choices,{'-':''})
  assert.throws(()=>coachingPrompt({...ctx,mode:'learn'},'a',[],{}))
})

test('El alumno puede responder a la pregunta del ejemplo del pastor',async()=>{
  const a=setup()
  assert.match(await a.ask('¿Qué es el mate del pastor?'),/Dxf7#/)
  assert.match(await a.ask('El alfil de c4'),/c4.*protege.*dama/)
  assert.match(await a.ask('¿Cómo se defiende?'),/g6.*f7/)
  assert.equal(a.read().fen,standard)
})

test('Preguntar por la posición real tras un ejemplo no atribuye al tablero la defensa de otra variante',async()=>{
  const a=setup()
  await a.ask('¿Cómo evito el mate pastor?')
  await a.ask('El alfil de c4')
  const answer=await a.ask('¿Quién defiende f7?')
  assert.match(answer,/rey de e8/)
  assert.doesNotMatch(answer,/alfil de c4/)
  assert.deepEqual(a.ui.board.marks,['f7','e8'])
  assert.equal(a.read().fen,standard)
})

test('El alumno puede responder a la pregunta inicial y seguir hablando de f7',async()=>{
  const a=setup()
  assert.match(await a.ask('La dama y el alfil'),/d1.*f1/)
  assert.match(await a.ask('f7'),/c4.*h5/)
  assert.match(await a.ask('¿Quién defiende f7?'),/rey de e8/)
  assert.deepEqual(a.ui.board.marks,['f7','e8'])
  assert.match(await a.ask('¿Y por qué es débil?'),/único defensor de f7/)
  assert.match(await a.ask('¿Y en e4?'),/vacía/)
  assert.match(await a.ask('¿Por qué e4?'),/d5 y f5/)
  assert.equal(a.read().fen,standard)
  assert.equal(a.prompts.length,0)
  a.act('clearChat')
  assert.equal(a.ui.chat.messages.length,1)
  assert(!JSON.stringify(a.profile).includes('débil'))
})

test('Las preguntas de la lección de f7 explican el intento rechazado, no una partida anterior',async()=>{
  const a=setup()
  a.act('lesson',lessons.findIndex(l=>l.id==='defensa-pastor'))
  a.act('square','g8')
  a.act('square','f6')
  assert.match(await a.ask('¿Por qué?'),/Cf6.*Dxf7#/)
  a.act('square','g7')
  a.act('square','g6')
  assert.match(await a.ask('Explica mi jugada'),/g6.*h5/)
  assert.match(await a.ask('¿Qué hizo mi rival?'),/Df3/)
  a.act('nextLesson')
  assert.equal(a.ui.chat.messages.length,1)
})

test('El chat no desvela las soluciones de lecciones como una lista de capturas, mates o defensas',async()=>{
  const a=setup()
  for(const [id,q,solution] of [['defensa-pastor','¿Cómo evito el mate del pastor?','g6'],
    ['pastor','¿Hay mate en una?','Dxf7'],['clavada','¿Quién defiende d5?','Txd5']]) {
    a.act('lesson',lessons.findIndex(l=>l.id===id))
    const answer=await a.ask(q)
    assert(!answer.includes(solution),answer)
    assert.equal(a.ui.lesson.hints,0)
    assert.deepEqual(a.ui.board.marks,[])
  }
})

test('Un ejercicio en curso no filtra la solución ni gasta pistas al preguntar',async()=>{
  const engine={search(){assert.fail('El ejercicio no debe analizarse')}}
  for (const consent of [false,true]) {
    const a=setup({consent,engine})
    a.act('mode','puzzles')
    const before=a.read()
    assert.match(await a.ask('¿Qué jugada me recomienda Stockfish?'),/pista/)
    assert.equal(a.ui.puzzle.hints,0)
    await a.ask('Dame una pista')
    assert.equal(a.prompts.length,1)
    assert.equal(a.ui.puzzle.assisted,consent)
    assert.equal(a.ui.puzzle.hints,consent?1:0)
    assert.equal(a.read().fen,before.fen)
  }
})

test('Rechazar el permiso del chat conserva la partida limpia y no invoca el motor',async()=>{
  let count=0
  const a=setup({consent:false,engine:{search(){count++}}})
  a.act('mode','play')
  await a.ask('¿Cómo se mueve el caballo?')
  await a.ask('Explica mi jugada')
  assert.equal(a.prompts.length,0)
  assert.match(await a.ask('¿Qué me recomiendas?'),/por tu cuenta/)
  assert.equal(count,0)
  assert.equal(a.prompts.length,1)
  assert(!a.ui.play.helped)
  assert.deepEqual(a.ui.board.marks,[])
})

test('La jugada del alumno se recupera antes de la réplica real y se contrasta con Stockfish',async t=>{
  const {engine}=wasmEngine(t)
  const a=setup({moves:['e2e4','e7e5'],engine})
  a.act('mode','play')
  const root=a.read().fen
  assert.match(await a.ask('Explica mi jugada'),/Jugaste e4/)
  assert.match(await a.ask('¿Y después?'),/partida siguió con e5/)
  assert.match(await a.ask('¿Fue buena mi jugada?'),/e4/)
  assert.equal(a.prompts.length,1)
  assert(a.ui.play.helped && a.profile.match.helped)
  assert.equal(a.read().fen,root)
  const answer=await a.ask('¿Y si juego Cf3?')
  assert.match(answer,/g1 a f3/)
  assert.equal(a.read().fen,root)
  await a.ask('¿Y después?')
  assert.equal(a.read().fen,root)
  a.act('jump',1)
  assert.match(await a.ask('¿Qué hizo mi rival?'),/Todavía no veo/)
})

test('Se puede estudiar por qué acabó la partida y la defensa que faltó sin alterar el resultado',async()=>{
  const a=setup({moves:['f2f3','e7e5','g2g4','d8h4']})
  a.act('mode','play')
  assert.match(await a.ask('¿Por qué perdí?'),/mate/i)
  assert.match(await a.ask('¿Qué pude hacer mejor?'),/Dh4#/)
  assert.equal(a.prompts.length,0)
  assert.equal(a.ui.play.helped,false)
  assert.equal(a.ui.play.over,true)
})

test('Cancelar, borrar o cambiar de actividad descarta una respuesta tardía',async()=>{
  for(const action of ['cancelChat','clearChat','mode','newGame']) {
    let finish
    const a=setup({engine:{search(){return new Promise(resolve=>{finish=resolve})}}})
    a.act('mode','play')
    const pending=a.act('ask','¿Cuál es la mejor jugada?')
    await tick()
    assert(a.ui.chat.busy)
    assert.equal(typeof finish,'function')
    a.act(action,action==='mode'?'learn':{color:'w',level:2})
    finish({bestmove:'e2e4',pv:['e2e4'],score:null})
    await pending
    assert(!a.ui.chat.busy)
    assert(!a.ui.play.helped)
    assert.equal(a.ui.chat.messages.length,action==='cancelChat'?3:1)
    assert(!JSON.stringify(a.ui.chat.messages).includes('Stockfish propone'))
  }
})
