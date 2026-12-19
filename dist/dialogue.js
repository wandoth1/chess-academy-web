import { Chess } from './vendor/chess.js'
import { sanEs, sides, standard, endings, lookup, traceLine } from './game.js'
import { boardAnswer } from './chat-board.js'
import { reviewAnswer } from './chat-reflection.js'
import { candidate, previousMove, describeChoice, unpackMove, simplify } from './chat-moves.js'
import { threatAfter } from './tutor.js'

const coach=text=>({role:'coach',text})
const askHint='Dame una pista'
const last='Explica mi jugada'
const rival='¿Qué hizo mi rival?'
const best='¿Qué me recomiendas?'
const target='¿Quién defiende f7?'
const opening=['¿Por qué e4?',target,'¿Cómo evito el mate pastor?']
const histQuestion='¿Fue buena mi jugada?'

function starters(c) {
  if(c.mode==='progress') return ['¿Cómo voy?','¿Qué practico hoy?','¿Cómo subo de nivel?']
  if(c.mode==='puzzles'&&!c.complete) return ['¿Cuál es el objetivo?',askHint,'¿Qué significa el tema?']
  if(c.mode==='learn'&&!c.complete) return c.fen===standard ? opening : ['¿Qué debo buscar?',askHint,'¿Qué significa esta idea?']
  if(c.over||c.terminal) return ['¿Cómo terminó?',histQuestion,'¿Qué pude hacer mejor?']
  if(c.moves.length) return [last,rival,best]
  return c.fen===standard ? opening : ['¿Hay amenazas?',best,'¿Qué puedo capturar?']
}

function welcome(c) {
  if(c.mode==='progress') return 'Podemos preparar una sesión con tus resultados de este navegador. ¿Qué te gustaría mejorar?'
  if(c.mode==='puzzles'&&!c.complete) return 'Vamos a resolverlo paso a paso. Puedo explicarte el tema sin revelar la jugada. Si pides una pista, te avisaré antes de mostrarla.'
  if(c.mode==='learn'&&!c.complete) return c.fen===standard ?
    'Mira el peón de e2. Si avanza, ¿a qué dos piezas les abre camino? Puedes preguntarme por una jugada o por una casilla.' :
    'Estudiemos «'+c.title+'». Pregúntame por la idea de la lección o por una casilla del tablero.'
  if(c.over||c.terminal) return 'Podemos reconstruir el final o volver a tu última decisión. ¿Qué te gustaría entender?'
  return 'Veo la posición del tablero. Pregúntame por la última jugada o propón una alternativa. Podemos estudiarla sin mover las piezas.'
}

export function panelChat(c,thread,busy) {
  const follow=thread && thread.fen===c.fen && thread.previous
  const suggestions=follow?.suggestions ?? (follow?.choice && !c.locked && !c.over && !c.terminal ?
    ['¿Y después?',follow.choice.prefix?histQuestion:'¿Es buena esa jugada?','¿Hay amenazas?'] : starters(c))
  return {messages:thread?.messages.length ? thread.messages : [coach(welcome(c))],suggestions,busy}
}

function progressAnswer(q,c) {
  const s=c.stats
  if(/nivel|puntos|rating|elo/.test(q)) return {text:'Tu nivel de práctica es '+s.rating+'. Se ajusta con los ejercicios nuevos y los repasos vencidos. Antes de probar una captura, calcula la recaptura del rival. Este nivel es orientativo y no equivale a un Elo oficial.'}
  if(/practic|entren|hoy|sesion|plan|mejor/.test(q)) {
    const next=c.plan.find(p=>!p.done)
    return {text:(next?'Empieza por «'+next.title+'». ':'Completaste el plan de hoy. ')+(s.due?'Tienes '+s.due+' ejercicios para repasar. ':'')+
      'Después juega una partida corta. Al terminar elige una jugada que te haya hecho dudar y pregúntame por ella.'}
  }
  return {text:'En este navegador llevas '+s.lessons+' de '+c.totalLessons+' lecciones y '+s.solved+' ejercicios resueltos. Partidas ganadas aquí, '+s.wins+' de '+s.played+'. ¿Preparamos una sesión para hoy?'}
}

const concepts={
  'mate en 1':'Busca un jaque que no deje ninguna salida legal. Comprueba si el rey puede escapar, si pueden capturar al atacante o si pueden tapar el jaque.',
  'mate en 2':'Tu primera jugada debe permitirte dar mate en la siguiente, haga lo que haga el rival. Intenta refutar tu idea buscando su mejor defensa.',
  'pieza sin defensa':'Busca una pieza que puedas capturar sin una recaptura inmediata. Antes de tomarla, revisa los jaques que tendría el rival.',
  'ataque doble':'Una jugada crea dos amenazas a la vez. Si una es jaque, el rival tiene que resolverlo. Comprueba si al hacerlo también puede salvar el otro objetivo.',
  'clavada':'Una pieza tapa la línea de un atacante hacia otra pieza. Si detrás está su rey, no puede apartarse dejando al rey en jaque. A veces sí puede moverse por la misma línea.',
  'enfilada':'Una pieza de largo alcance ataca una pieza y detrás hay otra. Si la primera se aparta, el atacante puede llegar a la segunda.',
  'ataque a la descubierta':'Al mover una pieza, otra de tu color gana una línea de ataque. Mira qué hay detrás de la pieza que quieres mover.',
  'captura del defensor':'Busca qué pieza sostiene el objetivo que te interesa. Si la capturas, ¿quién queda para defenderlo?',
  'desviacion':'Intenta obligar a un defensor a abandonar una casilla o una línea importante. ¿Qué dejaría de proteger?',
  'pieza atrapada':'Sigue las salidas de la pieza amenazada. Descarta las que permiten capturarla y comprueba si el rival tiene un contraataque.',
  'al paso':'Un peón puede capturar al peón rival que acaba de avanzar dos casillas y ha quedado a su lado, como si hubiera avanzado una. Solo puede hacerlo en la jugada inmediatamente siguiente y sin dejar a su rey en jaque.',
  'ahogado':'El bando al que le toca no está en jaque pero no tiene ninguna jugada legal. La partida termina en tablas.',
  'promocion':'Cuando un peón llega a la última fila, se convierte en dama, torre, alfil o caballo de su color. Puedes elegir aunque esa pieza siga en el tablero.'
}

function concept(text) {
  const term=text.replace('mate en una','mate en 1').replace('mate en dos','mate en 2').replace('horquilla','ataque doble')
  return Object.keys(concepts).find(k=>term.includes(k))
}
function rules(q) {
  if(/^(hola|buenas|que tal|ayuda|como (?:me puedes ayudar|puedes ayudarme)|que (puedes|sabes) hacer|quien eres|eres (una ia|chatgpt))$/.test(q)) return {text:'Soy el entrenador local. Leo tu tablero y puedo explicar jugadas, defensas y amenazas. Prueba «¿Quién defiende f7?» o «¿Qué hizo mi rival?». Para comparar jugadas uso Stockfish en tu dispositivo.'}
  if(/^(gracias|vale|ok|entendido|perfecto)[!. ]*$/.test(q)) return {text:'Cuando quieras, prueba una jugada y vemos qué cambia.'}
  if(/(?:cambiar|subir|dificultad|muy facil|super facil|mas dificil|mas fuerte).*(?:nivel|rival|juego|partida)|dificultad|muy facil|super facil|mas dificil/.test(q))
    return {text:'En Jugar, abre Nueva partida. Aprendiz y Aficionado cometen errores a propósito. Si ya ganas con el mate pastor, prueba el nivel 3 o 4 con Stockfish e intenta desarrollar los caballos y enrocar pronto.'}
  if(/(?:cuanto (?:vale|cuesta)|valor de|puntos vale)/.test(q)) return {text:'Como referencia, un peón vale 1 punto, un caballo o un alfil unos 3, una torre 5 y una dama 9. El rey no se cambia. Antes de intercambiar, mira también cómo quedarán tus peones y la seguridad del rey.'}
  if(/como (?:se )?mueve|como (?:puede|puedo) mover/.test(q) && !/\b[a-h][1-8]\b/.test(q)) {
    const moves={rey:'El rey se desplaza una casilla en cualquier dirección sin entrar en jaque. El enroque es un caso especial.',
      peon:'El peón avanza una casilla si está libre. Desde su fila inicial puede avanzar dos si ambas están libres. Captura en diagonal hacia delante.',
      caballo:'El caballo salta dos casillas en una dirección y una perpendicular a ella. Puede saltar sobre otras piezas.',
      torre:'La torre recorre filas y columnas sin saltar piezas.',alfil:'El alfil recorre diagonales sin saltar piezas. Siempre permanece en casillas del mismo color.',
      dama:'La dama recorre filas, columnas y diagonales sin saltar piezas.'}
    const piece=Object.keys(moves).find(k=>q.replace('reina','dama').split(' ').includes(k))
    if(piece) return {text:moves[piece]}
  }
  if(/que (?:es|significa)|explica(me)? (?:una? |la |el )?/.test(q) && concept(q)) return {text:concepts[concept(q)]}
  if(/\b(?:que es|que significa|como funciona|explicame)\b/.test(q)) {
    if(q.includes('enro')) return {text:'El rey va dos casillas hacia su torre y la torre pasa al otro lado del rey. Ninguno puede haberse movido. No puede haber piezas entre ellos y el rey no puede estar, pasar ni acabar en jaque.'}
    if(!q.includes('pastor') && (q.includes('jaque')||q.includes('mate'))) return {text:'Hay jaque si el rey está atacado. Puedes moverlo, capturar al atacante o interponer una pieza si la posición lo permite. Si ninguna jugada legal resuelve el jaque, es mate.'}
    if(q.includes('tablas')) return {text:'Tablas significa empate. Puede ocurrir, por ejemplo, si el jugador de turno no puede mover y su rey no está en jaque. Eso se llama ahogado.'}
    if(q.includes('sacrificio')) return {text:'En un sacrificio entregas material para conseguir algo a cambio, como un ataque al rey. Calcula qué pasa si aceptan la pieza y qué pasa si la rechazan.'}
  }
  return null
}

function after(choice,c) {
  const next=unpackMove(choice)
  if(next.end) return {text:endings[next.end]+' Ahí termina la variante.'}
  if(c.locked) return {text:'En este paso fíjate en el objetivo. '+c.goal+' Cuando termines podremos probar continuaciones con el motor.'}
  const i=c.frames.findLastIndex((f,i)=>f.fen===choice.fen && c.moves[i]===choice.move)
  if(i>=0 && c.moves[i+1]) return describeChoice({fen:next.fen,move:c.moves[i+1],historyKeys:next.historyKeys,
    opponent:next.turn!==c.color,prefix:'La partida siguió con '+c.frames[i+2].es+'. '})
  if(i>=0 && c.over) return {text:c.status}
  return {calculate:{fen:next.fen,historyKeys:next.historyKeys,move:null},
    prefix:'Tras '+sanEs(next.m.san)+', juegan las '+sides[next.turn]+'. ',hypothetical:true}
}

function goalAnswer(c) {
  if(c.mode==='learn') return {text:c.complete?c.summary:c.description+' '+c.goal}
  if(c.mode==='puzzles') return {text:c.complete?c.explanation:concepts[simplify(c.goal)]??c.goal}
  return {text:'Primero revisa los jaques, luego las capturas y después las amenazas. ¿Qué ha cambiado con la última jugada?'}
}

function gameQuestion(q,c,prev) {
  const own=previousMove(c,c.color)
  const theirs=previousMove(c,c.color==='w'?'b':'w')
  const lastMove=previousMove(c)
  const now={fen:c.fen,historyKeys:c.historyKeys}
  const why=/^(?:y )?(?:por ?que|explica(?:me)?(?: mejor)?|no (?:lo )?entiendo|no se|no lo se|cuentame mas|puedes explicarmelo|que significa eso)$/.test(q)
  if(c.mode==='play' && c.fen===standard && c.color==='w') {
    if(prev?.topic==='opening-plan' && (why||/^(?:y )?(?:si )?(?:juega |juegan )?(?:cc6|como sigo|despues|que sigue|como lo defiende)$/.test(q))) {
      const {b}=traceLine(c,['e2e4','e7e5','g1f3','b8c6','f1c4'])
      if(b.attackers('e5','b').includes('c6') && b.attackers('f7','w').includes('c4'))
        return {text:'En el ejemplo, 2…Cc6 defiende el peón de e5. Con 3.Ac4 sigues apuntando a f7 y ya has despejado el camino entre el rey y la torre de h1. Antes de enrocar, comprueba la respuesta de las negras.',
          suggestions:['¿Cómo funciona el enroque?','¿Por qué e4?']}
    }
    if(/\b(?:plan|sin ideas|en blanco|otra forma|practicar|entrenar|primera jugada|alternativa|apertura)\b/.test(q) && !/[a-h][1-8]|[0o]-[0o]/.test(q)) {
      const {b}=traceLine(c,['e2e4','e7e5','g1f3'])
      if(b.attackers('e5','w').includes('f3') && b.attackers('d4','w').includes('f3'))
        return {topic:'opening-plan',text:'Prueba un reto en la próxima partida. Deja la dama en casa mientras sacas un caballo y un alfil. Por ejemplo, tras 1.e4 e5, con 2.Cf3 atacas el peón de e5 y controlas d4. Ya tienes un plan aunque tu rival proteja f7.',
          suggestions:['¿Y si juega Cc6?','¿Por qué e4?','¿Cómo se mueve el caballo?']}
    }
  }
  if(prev?.topic==='pastor') {
    if(/^(?:como se defiende|como lo evito|y si g6|g6)$/.test(q)) return {
      text:'En el ejemplo, 3...g6 interpone el peón entre h5 y f7 y ataca a la dama. Si la dama retrocede a f3, vuelve a amenazar f7. Ahora 4...Cf6 sí corta su línea.',topic:'pastor'}
    if(why||/^(?:por que falla cf6|cf6|cual la protege|cual|que pieza|quien|no se|c4|(?:creo que |es )?(?:el |la |un |una )?(?:alfil|rey|caballo|dama|torre|peon)(?: (?:de |en )?c4)?)$/.test(q))
      return {text:'En esa variante el alfil de c4 protege a la dama por la diagonal c4–d5–e6–f7. El rey no puede tomarla. Con 3...Cf6 el caballo ataca h5, pero deja abierta la diagonal h5–g6–f7 y la dama da mate antes de que puedan capturarla.',
        topic:'pastor',suggestions:['¿Cómo se defiende?','¿Quién defiende f7?']}
  }
  if(c.fen===standard && c.mode==='learn' && !prev && (why || /^(?:(?:el |la )?(?:dama|alfil|reina|caballo|rey|torre)(?: y | )?)+$/.test(q))) {
    return {text:'La dama de d1 y el alfil de f1 tienen una diagonal que pasa por e2. Al avanzar ese peón quedan libres los caminos hacia h5 y c4. ¿Qué casilla podrían atacar juntos desde allí?',squares:['d1','f1','e2'],topic:'diagonals'}
  }
  if(prev?.topic==='diagonals' && (why||/^(?:el |la |en )?(?:(?:casilla|peon de) )?[a-h]\d$/.test(q))) {
    return {text:'El punto que buscamos es f7. Desde c4 el alfil mira hacia d5, e6 y f7. Desde h5 la dama puede apuntar a f7 pasando por g6. Esa es la idea del mate pastor si las negras lo permiten.',squares:['f7','c4','h5'],focus:'f7'}
  }
  if(prev?.focus && !prev.choice && (why||/^(?:y )?(por que es debil|que pasaria|como es eso|le daria mate|seria mate|mate|si|no)$/.test(q))) {
    const b=new Chess(c.fen), target=prev.focus, p=b.get(target)
    if(p && p.type!=='k') {
      const defend=b.attackers(target,p.color)
      if(defend.length===1 && b.get(defend[0]).type==='k') return {
        text:'El rey de '+defend[0]+' es el único defensor de '+target+'. Si una pieza rival captura ahí y otra la protege, el rey no podrá tomarla porque entraría en jaque. Para saber si sería mate, aún debes comprobar las demás defensas.',
        squares:[target,...defend],focus:target}
    }
    return boardAnswer('¿Quién controla '+target+'?',c)
  }
  if(prev?.choice && /^(?:y )?(?:despues|luego|ahora que|que sigue|como sigue|como responderia|que responderia|que pasaria despues)$/.test(q)) return after(prev.choice,c)
  if(prev?.choice && why && !prev.detail) return {...describeChoice(prev.choice),detail:true}
  if(prev?.choice?.fen===standard && prev.choice.move==='e2e4' &&
    /^(?:y )?(?:como|no|si|no se|no lo se|no entiendo|no lo veo|porque|por que|explicamelo|el alfil y la dama|la dama y el alfil)$/.test(q))
    return {text:'Una idea es llevar el alfil a c4 y la dama a h5. Desde allí los dos apuntan a f7. El rival también juega y puede defenderse, por ejemplo cortando la diagonal de la dama. ¿Cómo evitarías el mate pastor?',squares:['c4','h5','f7'],focus:'f7'}
  if(c.over && /como (?:podia|podria|puedo|debia)|haberlo evitado|evitarlo|defendido|que debi/.test(q) && own)
    return {calculate:own,choice:own,prefix:'Volvamos a tu última decisión. '}
  const wantsBest=/\b(mejor|buena|mala|bien|mal|error|fallo|evalua|aconsejas|analiz|equivoque|deberia|pude|debia|habria|recomiend|compara|fuerte|convenia)/.test(q)
  const asksOwn=/\b(mi (ultima |ultimo |anterior )?(jugada|movimiento|error)|jugue|he jugado|lo hice|hice mal|me equivoque|debi\b|pude hacer|tendria que haber|deberia haber|hice bien|que hice|mi turno anterior|mi fallo|falle|mi movimiento)/.test(q)
  const asksOther=/(hizo|ha hecho|acaba de hacer|jugo|jugada (?:del|de mi)|movimiento (?:del|de mi)|respondio|respondieron).*(?:rival|contrario|oponente|maquina|motor|bot|negras|blancas)|(?:por que|que) (?:ha )?(?:movio|jug[o]|ha jugado|respondio)/.test(q)
  const asksLast=/ultima (?:jugada|movimiento)|ultimo movimiento|esta jugada|ese movimiento|que acaba de pasar|que ha pasado|que paso/.test(q)
  if((c.over||c.terminal) && /termin|resultado|por que (?:he )?(?:perdi|gane|ganado|perdido)|como (?:he )?(?:gane|perdi|ganado|perdido)|que paso/.test(q)) {
    if(c.terminal||new Chess(c.fen).isCheckmate()) return boardAnswer('jaque',c)
    return {text:c.status}
  }
  if(c.mode==='learn' && c.mistake && (why||asksOwn||asksLast||/no (vale|sirve|puedo)|incorrect/.test(q))) {
    const m=lookup(new Chess(c.fen),c.mistake)
    return {text:sanEs(m.san)+' es legal, pero este paso pide otra cosa. '+(threatAfter(c.fen,m.lan)??c.goal),squares:[m.from,m.to]}
  }
  if(!c.over && !c.terminal && !(why||asksOwn||asksLast||asksOther)) {
    if(prev?.choice && /(?:esa jugada|esa idea|esa opcion|es buena|es malo|es mejor|es mala)$/.test(q) && !c.locked)
      return {calculate:prev.choice,choice:prev.choice}
    if(/^(por que|explicame|que significa|que tal) /.test(q)) {
      const earlier=[own,theirs].find(v=>v && q.split(' ').at(-1)===sanEs(lookup(new Chess(v.fen),v.move).san).replace(/[+#]/g,'').toLowerCase())
      if(earlier) return {...describeChoice(earlier),detail:true}
    }
    const proposal=candidate(q,c.fen)
    if(proposal) {
      if(!proposal.move) return proposal
      const choice={...now,move:proposal.move}
      if(wantsBest&&!c.locked) return {calculate:choice,choice}
      return {...describeChoice(choice),detail:true}
    }
  }
  if((why && prev?.choice) && !c.locked) return {calculate:prev.choice,choice:prev.choice}
  if(asksOther||asksOwn||asksLast||(!prev?.focus&&why&&lastMove)||/que (?:habria|debia) (?:hecho|jugado)/.test(q)) {
    const choice=asksOther?theirs:asksOwn?own:lastMove
    if(!choice) return {noAdvice:true,text:'Todavía no veo esa jugada en el historial de esta posición. Puedes proponer una con sus casillas, por ejemplo «¿Y si juego e2e4?».'}
    if(wantsBest&&!c.locked) return {calculate:choice,choice,prefix:choice.opponent?'Desde el punto de vista de las '+sides[choice.fen.split(' ')[1]]+'. ':''}
    const result=describeChoice(choice)
    if(c.mode==='learn' && choice===own && c.explanation) result.text=choice.prefix+c.explanation
    return {...result,detail:true}
  }
  if(c.mode==='learn' && (why||/que significa esta idea|como (?:va|funciona) (?:esto|la leccion)/.test(q)) && !prev?.focus) return goalAnswer(c)
  if(c.mode==='puzzles'&&c.complete && /solucion|explica|por que/.test(q)) return goalAnswer(c)
  if(/(?:que (?:me )?(?:recomiendas|aconsejas|juego|muevo|hago|debo (?:hacer|jugar|mover)|deberia (?:hacer|jugar|mover))|(?:mejor|proxima|siguiente) (?:jugada|movimiento)|que (?:pieza|jugada|movimiento) (?:hago|muevo|har[iy]|recom|debo|seria|es mejor)|sugiere|recomiendame|ayudame|analiza|evalua|como (?:puedo )?(?:ganar|gano|sigo)|pista|consejo|stockfish|que jugar|jugada recomiendas)/.test(q)) {
    if(c.locked) return goalAnswer(c)
    if(c.over||c.terminal) return own ? {calculate:own,choice:own,prefix:'Volvamos a tu última decisión. '+own.prefix} : {text:c.status}
    return {calculate:{...now,move:null},prefix:'Juegan las '+sides[c.fen.split(' ')[1]]+'. '}
  }
  if(c.over && !new Chess(c.fen).isCheckmate()) return {text:c.status+' Puedes preguntar por tu última jugada.'}
  if(/(?:mi rey|seguridad del rey|estoy en jaque)/.test(q)) {
    const b=new Chess(c.fen)
    const square=b.findPiece({color:c.color,type:'k'})[0]
    return boardAnswer('¿Quién ataca '+square+'?',c)
  }
  if(c.fen===standard && /\b(?:apertura|empiezo|abrir|empezar|comenzar|desarrollo|centro)\b/.test(q))
    return {text:'Empieza por controlar el centro. Con e4 o d4 ocupas una casilla central y abres camino a un alfil. Después, desarrolla los caballos y los alfiles para poder enrocar. ¿Qué cambia si juegas e4?',squares:['d4','e4','d5','e5']}
  return boardAnswer(q,{...c,focus:prev?.focus})
}

export function answerQuestion(question,c,previous) {
  const q=simplify(question).replace(/[¿?¡!.,;:]/g,' ').replace(/\s+/g,' ').trim()
    .replace(/^(?:hola |oye |entrenador |por favor |me puedes decir |dime |quiero saber )+(?=\w)/,'')
    .replace(/ (?:por favor|porfa)$/,'')
  const prev=previous && previous.fen===c.fen?previous.previous:null
  if(!q) return {text:'Escribe una pregunta sobre la posición.'}
  if(c.mode==='progress') return progressAnswer(q,c)
  const review=reviewAnswer(q,c,prev)
  if(review) return {...review,assistance:!c.finished&&!c.over}
  const generic=rules(q)
  if(generic) return generic
  if(c.locked && /\b(?:pista|pistas|ayuda|solucion|otra pista)\b/.test(q) && !/\b(?:sin|no)\b/.test(q)) return {hint:true}
  if(/objetivo|debo buscar|que (?:tengo que hacer|aprendo|busco)|significa el tema|de que (?:trata|va)|sin (?:darme|decirme|revelar|mostrar)|no me (?:digas|des)/.test(q))
    return c.mode==='play'?{text:'Mira los dos reyes. ¿Hay algún jaque que debas resolver? Después busca capturas y pregúntate qué podría contestar el rival antes de mover.'}:goalAnswer(c)
  if(c.mode==='puzzles' && !c.complete) return {text:goalAnswer(c).text+' Para ayudarte con la jugada sin saltarnos el ejercicio, puedes pedirme una pista.'}
  const answer=gameQuestion(q,c,prev)
  if(!answer) return {unresolved:true,text:'No he entendido bien la pregunta. Dime una casilla, una jugada o a quién te refieres. Por ejemplo, «¿Quién defiende f7?» o «Explica mi jugada».'}
  return {...answer,assistance:!answer.noAdvice&&c.mode==='play'&&!c.finished}
}
