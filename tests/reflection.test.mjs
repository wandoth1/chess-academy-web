import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../dist/vendor/chess.js'
import { newMatch } from '../dist/sessions.js'
import { reflection } from '../dist/chat-reflection.js'
import { answerQuestion, panelChat } from '../dist/dialogue.js'

const c5='e4 e5 Bc4 c5 Qh5 Nf6 Qxf7#'
const classical='e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'
const reversed='e4 e5 Nc3 Bc5 a3 Qh4 Nf3 Qxf2#'
function game(line,color='w') {
  const b=new Chess()
  const moves=line.split(' ').map(m=>b.move(m).lan)
  const s=newMatch({moves,color,level:2})
  return {mode:'play',locked:false,moves,color,fen:b.fen(),frames:s.frames,historyKeys:s.keys,over:s.over,finished:s.over}
}
function chat(c) {
  const thread={fen:c.fen,messages:[]}
  return q=>{
    const a=answerQuestion(q,c,thread)
    thread.previous=a
    assert(a.text && !a.unresolved && !a.calculate,q)
    assert.doesNotMatch(a.text,/undefined|null|\uFFFD/)
    if(c.over) assert(!a.assistance)
    return a
  }
}

test('El análisis retrospectivo distingue el remate de la decisión que lo preparó',()=>{
  const c=game(c5)
  const before=structuredClone(c)
  const ask=chat(c)
  const options=panelChat(c).suggestions
  assert(options.includes('¿Fue buena mi jugada?') && options.includes('¿Qué pude hacer mejor?'))
  const improve=ask('¿Qué pude hacer mejor?')
  assert.match(improve.text,/Dxf7#.*anterior.*Dh5.*Cf6.*De7/)
  const after=ask('¿Y después?')
  assert.match(after.text,/De7.*Dxf7\+.*Dxf7.*capturar la dama/)
  assert.match(ask('¿Y después?').text,/Cf3.*controla e5/)
  const grade=ask('¿Fue buena mi jugada?')
  assert.match(grade.text,/diste mate con Dxf7#.*alfil de c4/i)
  assert.notEqual(improve.text,grade.text)
  assert.deepEqual(c,before)
  const other=game('e4 e5 Qh5 c5 Bc4 Nf6 Qxf7#')
  const advice=chat(other)('¿Qué pude hacer mejor?')
  assert.match(advice.text,/anterior, Ac4/)
  assert.doesNotMatch(advice.text,/anterior, Dh5/)
  assert.match(reflection(other),/Ac4.*Cf6.*Dxf7#/)
  assert.match(reflection(other),/dama de h5 y el alfil de c4.*f7/)
})

test('Las sugerencias del final se pueden seguir y aceptan respuestas breves',()=>{
  const c=game(c5)
  for(const first of panelChat(c).suggestions) {
    const previous=chat(c)(first)
    const next=panelChat(c,{fen:c.fen,previous,messages:[]}).suggestions
    for(const q of next) {
      const answer=answerQuestion(q,c,{fen:c.fen,previous})
      assert(answer.text && !answer.unresolved && !answer.calculate,q)
    }
  }
  const ask=chat(c)
  ask('¿Qué pude hacer mejor?')
  assert.match(ask('No').text,/Dxf7\+.*capturar la dama/)
  assert.match(ask('Cf3').text,/caballo.*g1.*e5/)
  assert.match(ask('¿Por qué falla Cf6?').text,/Cf6.*h5.*De7/)
  assert.match(ask('¿Y si Dxf7?').text,/De7.*Dxf7\+.*capturar la dama/)
  assert.match(ask('¿Tras esa defensa sería buena Dxf7?').text,/De7.*Dxf7\+.*capturar la dama/)
  assert.match(ask('¿Sería buena Dxf7 entonces?').text,/De7.*Dxf7\+.*capturar la dama/)
  assert.match(ask('¿Quién defiende g6?').text,/g6 está vacía/)
})

test('Al evaluar una jugada explícita se identifica al autor y el momento, sin felicitar por otra jugada',()=>{
  const c=game(c5)
  assert.match(chat(c)('¿Fue buena Cf6?').text,/Cf6.*h5.*De7/)
  assert.match(chat(c)('¿Fue buena la jugada g6?').text,/g6.*Dxe5\+/)
  assert.match(chat(c)('¿Fue buena la jugada de las negras?').text,/Cf6.*h5/)
  assert.match(chat(c)('¿Fue buena Dxf7#?').text,/Dxf7# dio mate/)
  const earlier=answerQuestion('¿Fue buena Dh5?',c)
  assert.equal(earlier.calculate.move,'d1h5')
  assert.equal(earlier.calculate.fen,c.frames.at(-4).fen)
  assert.doesNotMatch(chat(c)('¿Fue buena Ta6?').text,/Diste mate/)
})

test('Un comentario coloquial tras Cf6 distingue el mate disponible del mate ya jugado',()=>{
  const comment='facil no ? me lo ha dejado hecho el jaque pastor'
  const active=game('e4 e5 Bc4 c5 Qh5 Nf6')
  const ask=chat(active)
  const response=ask(comment)
  assert(response.assistance)
  assert.match(response.text,/Puedes rematar con Dxf7#.*Cf6.*h5.*alfil de c4/)
  assert.doesNotMatch(response.text,/jugaste Dxf7|diste mate/)
  assert.match(ask('¿Cómo se podía evitar?').text,/De7.*Dxf7\+/)
  assert.match(reflection(active),/pueden dar mate con Dxf7#/)
  assert.match(chat(game(c5))(comment).text,/jugaste Dxf7#.*Cf6/)
})

test('Las dos defensas y sus ejemplos se reconstruyen en la posición anterior a Cf6',()=>{
  for(const line of [c5,classical]) {
    const c=game(line)
    const evidence=reflection(c)
    const reply=chat(c)('¿Cómo se podía evitar?')
    assert.match(reply.text,/Cf6.*De7.*Dxf7\+.*Dxf7/)
    const b=new Chess(c.frames.at(-3).fen)
    b.move('Qe7')
    assert(!b.moves().some(m=>m.endsWith('#')))
    assert.equal(b.move('Qxf7+').san,'Qxf7+')
    assert.equal(b.move('Qxf7').captured,'q')
    const alternative=new Chess(c.frames.at(-3).fen)
    alternative.move('g6')
    assert.equal(alternative.move('Qxe5+').san,'Qxe5+')
    const recaptures=alternative.moves({verbose:true}).filter(m=>m.to==='e5' && m.captured==='q')
    const pawn=reply.suggestions.find(s=>s.includes('g6'))
    assert(pawn)
    const answer=chat(c)(pawn).text
    if(line===c5) {
      assert.equal(recaptures.length,0)
      for(const text of [answer,evidence]) {
        assert.match(text,/g6.*Dxe5\+.*no hay recaptura.*c5.*b8/)
        assert.doesNotMatch(text,/Cxe5|Cc6/)
      }
    } else {
      assert.equal(recaptures[0].from,'c6')
      for(const text of [answer,evidence]) assert.match(text,/g6.*Dxe5\+.*Cxe5.*c6/)
    }
    assert.doesNotMatch(evidence,/la mejor|la (?:unica|única)|inevitable/)
  }
})

test('La orientación se mantiene al dar y al recibir el mate con ambos colores',()=>{
  for(const [line,winner,mate,defense] of [[c5,'w','Dxf7#','De7'],[reversed,'b','Dxf2#','De2']]) {
    const a=chat(game(line,winner))
    assert(a('¿Fue buena mi jugada?').text.includes('Diste mate con '+mate))
    assert(a('¿Qué hizo mi rival?').text.includes('Diste mate con '+mate))
    const b=chat(game(line,winner==='w'?'b':'w'))
    assert(b('¿Fue buena mi jugada?').text.includes('Tu rival dio mate con '+mate))
    assert(b('¿Qué pude hacer mejor?').text.includes(defense))
    assert(b('¿Cómo lo evito?').text.includes(defense))
  }
})

test('Un mate ajeno al patrón y una posición sin mate no reciben la misma explicación',()=>{
  const c=game('f3 e5 g4 Qh4#')
  assert.match(reflection(c),/g4.*Dh4#/)
  assert.doesNotMatch(reflection(c),/pastor|Dxf7|Dxf2/)
  assert.match(chat(c)('¿Qué pude hacer mejor?').text,/g4.*Dh4#/)
  const normal=game('e4 e5')
  assert.match(reflection(normal),/e4.*e5.*Mueven las blancas/)
  assert.doesNotMatch(reflection(normal),/mate/)
  assert(answerQuestion('¿Fue buena mi jugada?',normal).calculate)
})

test('La evidencia es pura, se limita al historial visible y no da pistas en tareas protegidas',()=>{
  const c=game(c5)
  const original=structuredClone(c)
  assert.equal(reflection(c),reflection(c))
  assert.deepEqual(c,original)
  for(const mode of ['learn','puzzles','progress']) {
    const hidden={...c,mode,locked:true,complete:false,goal:'Mate en 1'}
    assert.equal(reflection(hidden),'')
    assert.equal(reflection({...hidden,locked:false}),'')
    if(mode==='puzzles') {
      const answer=answerQuestion('¿Qué pude hacer mejor?',hidden)
      assert.doesNotMatch(answer.text,/Dxf7|De7|Cf6|Dxe5/)
      assert(!answer.squares && !answer.calculate && !answer.hint)
    }
  }
  assert.equal(reflection({...c,locked:true}),'')
  assert.equal(reflection({...c,moves:c.moves.slice(1)}),'')
  assert.equal(reflection({...c,fen:c.frames[1].fen}),'')
  assert.equal(reflection({...c,fen:'inválida'}),'')
  assert.equal(reflection(null),'')
})
