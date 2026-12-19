import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../dist/vendor/chess.js'
import { boardAnswer } from '../dist/chat-board.js'
import { key, sanEs, standard } from '../dist/game.js'
import { lessons } from '../dist/lessons.js'

const fen = id => lessons.find(l=>l.id===id).fen
function ask(question,position=standard,options={}) {
  const b=new Chess(position)
  const context={fen:position,historyKeys:[key(b)],mode:'play',color:b.turn(),over:false,...options}
  const before=structuredClone(context)
  const reply=boardAnswer(question,context)
  assert.deepEqual(context,before)
  assert.equal(typeof reply?.text,'string',question)
  assert.doesNotMatch(reply.text,/undefined|null|\uFFFD|\[object Object\]/)
  assert(reply.squares.length<=8 && reply.squares.every(s=>/^[a-h][1-8]$/.test(s)))
  assert.equal(new Set(reply.squares).size,reply.squares.length)
  if (reply.focus) assert.equal(reply.focus,reply.squares[0])
  return reply
}

test('El foco conserva f7, explica su debilidad y después pasa a una casilla vacía',()=>{
  const start=ask('¿QUIÉN defiende F7?')
  assert.deepEqual(start.squares,['f7','e8'])
  assert.match(start.text,/Solo el rey de e8 cubre f7/)
  const follow=ask('¿Por qué es débil?',standard,{focus:start.focus})
  assert.match(follow.text,/rey de e8.*pieza rival protegida/)
  assert.notEqual(follow.text,start.text)
  const next=ask('¿Y en e4?',standard,{focus:follow.focus})
  assert.equal(next.focus,'e4')
  assert.match(next.text,/e4 está vacía.*Ninguna pieza/)
  const changed=ask('¿Y en e4?',fen('pastor'),{focus:'f7'})
  assert.match(changed.text,/peón blanco.*caballo de f6/i)
})

test('El turno determina qué se puede capturar. Una clavada puede impedir una recaptura',()=>{
  const before=fen('clavada')
  const pressure=ask('¿Quién defiende d5?',before)
  assert.match(pressure.text,/caballo de e7.*Txd5 no hay recaptura legal.*torre de e1.*rey de e8/)
  const b=new Chess(before)
  b.move('Rxd5')
  assert.deepEqual(b.attackers('d5','b'),['e7'])
  assert(!b.moves().includes('Nxd5'))
  const threat=ask('¿Puedo comer la torre de d5?',b.fen())
  assert.match(threat.text,/no tienen una captura legal en d5/)
  assert.doesNotMatch(threat.text,/Cxd5/)
  const knight=ask('¿Qué ataca el caballo de e7?',b.fen())
  assert.match(knight.text,/apunta a d5.*No hay capturas legales/)
  assert.match(ask('¿Qué puedo capturar?',b.fen()).text,/no tienen capturas legales/)
})

test('Una torre clavada todavía puede desplazarse por la línea',()=>{
  const b=new Chess('4k3/4r1pp/8/8/8/7P/5PP1/R5K1 w - - 0 28')
  b.move('Re1')
  const r=ask('¿Está clavada esta pieza?',b.fen(),{selected:'e7'})
  assert.match(r.text,/torre de e7.*torre de e1.*rey de e8.*jugada legal/)
  assert.doesNotMatch(r.text,/inmóvil|ninguna jugada/)
  const takes=ask('¿Qué puedo capturar con esta torre?',b.fen(),{selected:'e7'})
  assert.match(takes.text,/Txe1\+/)
})

test('El peón capturado al paso no está en la casilla de llegada',()=>{
  const position=fen('al-paso')
  const occupied=ask('¿Puedo capturar en d5?',position)
  assert.match(occupied.text,/exd6.*peón de d5/)
  assert(occupied.squares.includes('e5') && occupied.squares.includes('d6'))
  assert.match(ask('¿Y en d6?',position).text,/d6 está vacía.*exd6.*d5/)
  assert.match(ask('¿Hay captura al paso?',position).text,/exd6/)
  const pinned='k7/8/8/r4pPK/8/8/8/8 w - f6 0 42'
  assert.match(ask('¿Hay captura al paso?',pinned).text,/no tienen una captura al paso legal/)
  assert.doesNotMatch(ask('¿Qué puedo capturar?',pinned).text,/gxf6/)
})

test('Jaque con una única defensa, jaques disponibles y mates inmediatos reales',()=>{
  assert.match(ask('¿Cómo salgo del jaque?',fen('bloqueo')).text,/torre de a1.*única respuesta legal es Tf1/)
  assert.match(ask('¿Qué jaques tengo?',fen('pastor')).text,/Dxf7#.*Dxe5\+.*Axf7\+/)
  assert.match(ask('¿Hay mate en una?',fen('pastor')).text,/blancas.*Dxf7#/)
  assert.match(ask('¿Hay mate en una?').text,/no tienen mate en una/)
  assert.match(ask('¿Estoy en jaque?').text,/Ningún rey está en jaque/)
})

test('Mate del pastor y defensa en dos posiciones diferentes, sin inventar historial',()=>{
  const b=new Chess()
  for (const m of ['e4','e5','Bc4','Nc6','Qh5']) b.move(m)
  assert.equal(b.fen(),fen('defensa-pastor'))
  assert.match(ask('¿Cómo evito el mate del pastor?',b.fen()).text,/g6.*no tiene mate en una/)
  assert.match(ask('¿Cómo la defiendo?',b.fen(),{focus:'f7'}).text,/g6/)
  assert.match(ask('¿Qué amenaza mi rival?',b.fen(),{focus:'e4'}).text,/dama de h5.*alfil de c4/)
  b.move('g6')
  assert(!b.moves().some(s=>s.endsWith('#')))
  b.move('Qf3')
  assert.match(ask('¿Cómo defiendo f7?',b.fen()).text,/Cf6/)
  b.move('Nf6')
  assert(!b.moves().some(s=>s.endsWith('#')))

  const loss=new Chess(fen('defensa-pastor'))
  loss.move('Nf6')
  assert.match(ask('¿Hay un mate del pastor?',loss.fen()).text,/Dxf7#/)
  loss.move('Qxf7#')
  const result=ask('¿Cómo podía evitar el mate del pastor?',loss.fen(),{over:true})
  assert.match(result.text,/dama de f7.*alfil de c4.*no puede tomarla.*Por ejemplo.*g6/)
  assert.doesNotMatch(result.text,/jugaste|tendrías que haber jugado/)
  assert.match(ask('¿Por qué no puedo comer con el rey?',loss.fen(),{over:true}).text,/alfil de c4 protege f7.*no puede capturar/)
  const other=new Chess()
  for (const m of ['f3','e5','g4','Qh4#']) other.move(m)
  assert.match(ask('¿Es mate del pastor?',other.fen()).text,/no coincide/)
})

test('Un ejemplo de amenaza reproduce dos jugadas legales, sin conceder turno extra al rival',()=>{
  const position=fen('prevenir-mate')
  const {text}=ask('¿Me pueden dar mate en una?',position)
  assert.equal(ask('¿Qué amenaza mi rival?',position).text,text)
  const match=text.match(/Si eliges (\S+), el rival puede dar mate con (\S+#)/)
  assert(match)
  const b=new Chess(position)
  for(const san of match.slice(1)) {
    const m=b.moves({verbose:true}).find(m=>sanEs(m.san)===san)
    assert(m)
    b.move(m)
  }
  assert(b.isCheckmate())
})

test('El consejo de apertura se puede jugar y la selección explícita tiene prioridad sobre el foco previo',()=>{
  const {text,squares}=ask('Dame un consejo')
  const b=new Chess(standard)
  const move=b.move({from:squares[0],to:squares[1]})
  assert(text.includes(sanEs(move.san)))
  assert(['e4','e5','d4','d5'].some(s=>b.attackers(s,'w').includes(move.to)))
  const selected=ask('¿Qué ataca esta pieza?',standard,{selected:'b1',focus:'f7'})
  assert.equal(selected.focus,'b1')
  assert.match(selected.text,/caballo de b1.*No hay capturas legales/)
})

test('Si mueve el rival, la respuesta usa sus capturas y sus mates legales',()=>{
  const position=fen('pastor')
  assert.match(ask('¿Qué amenaza mi rival?',position,{color:'b'}).text,/blancas.*Dxf7#/)
  assert.doesNotMatch(ask('¿Qué jaques tiene mi rival?',position,{color:'w'}).text,/Dxf7#/)
  assert.match(ask('¿Qué piezas me pueden capturar?',fen('clavada'),{color:'b'}).text,/Txd5.*d5/)
})

test('El enroque comprueba turno, derechos y ataques a las casillas del rey',()=>{
  assert.match(ask('¿Por qué no puedo enrocar?').text,/f1 y g1.*b1, c1 y d1/)
  assert.match(ask('¿Puedo enrocar corto?',fen('enroque-corto')).text,/corto es legal \(O-O\)/)
  assert.match(ask('¿Puedo enrocar largo?',fen('enroque-largo')).text,/negras.*largo es legal \(O-O-O\)/)
  assert.match(ask('¿Puedo enrocar corto?','2k2r2/8/8/8/8/8/8/R3K2R w KQ - 0 23').text,/f1.*ataque.*torre de f8/)
  assert.match(ask('¿Puedo enrocar largo?','1r2k3/8/8/8/8/8/8/R3K2R w KQ - 0 23').text,/largo es legal/)
  assert.match(ask('¿Puedo enrocar corto?','4k3/8/8/8/8/8/8/R3K2R w - - 0 23').text,/No hay derecho/)
  assert.match(ask('¿Me puedo enrocar?',fen('bloqueo')).text,/No se puede enrocar en jaque/)
})

test('El material es una aproximación y los avisos de tablas cierran las propuestas de juego',()=>{
  assert.match(ask('¿Quién tiene más material?').text,/39 puntos/)
  assert.match(ask('¿Quién tiene más material?',fen('intercambios')).text,/negras tienen 2 puntos más/)
  const s=new Chess(standard)
  const historyKeys=Array(5).fill(key(s))
  assert.match(ask('¿Qué puedo capturar?',standard,{historyKeys}).text,/quíntuple/)
  assert.match(ask('¿Qué jaques tengo?',standard,{over:true}).text,/ya terminó/)
  const stale=new Chess(fen('subpromocion'))
  stale.move('c8=Q')
  assert.match(ask('¿Por qué no puedo mover?',stale.fen()).text,/ahogado/)
  assert.match(ask('¿Hay mate en una?',stale.fen()).text,/ahogado/)
})

test('Preguntas fuera del ámbito y variantes se dejan al controlador principal',()=>{
  for (const q of ['¿Cómo funciona el reloj?', '¿Qué pasa si juego e2e4?', 'Analiza f7', '¿Mate en dos?', 'e4', '¿Y en z9?','']) {
    assert.equal(boardAnswer(q,{fen:standard}),null,q)
  }
  assert.equal(boardAnswer('¿Quién defiende f7?',{fen:'FEN no válida'}),null)
  assert.equal(boardAnswer('¿Quién defiende f7?',{}),null)
})
