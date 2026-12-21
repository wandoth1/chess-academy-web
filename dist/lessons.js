import { language } from './language.js'
import { inEnglish } from './lessons-en.js'
import { courseStep, stageName } from './course-levels.js'
import { courseRows } from './course-data.js'

// Las posiciones de apertura se reconstruyen en test-content.mjs.
// Cada paso describe la jugada del alumno y, si figura "reply", una respuesta de ejemplo.
// Las alternativas solo se aceptan al final de una lección, sin forzar otra continuación.
export const originalLessons = [
  {
    id: 'primera-jugada', title: 'Tu primera jugada', section: 'Desde cero', level: 'Inicial',
    description: 'Las blancas empiezan. Cada casilla tiene un nombre formado por la letra de su columna y el número de su fila.',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    steps: [{
      prompt: 'Pulsa el peón blanco de e2 y después la casilla e4.',
      hint: 'Busca la columna e y la segunda fila. Ese peón está delante del rey, la pieza con la cruz.',
      answer: 'e2e4',
      explanation: 'El peón avanzó dos casillas porque estaba en su posición inicial y tanto e3 como e4 estaban libres. Ahora les toca a las negras.'
    }],
    summary: 'El peón avanza una casilla de frente a una casilla vacía. En su primer movimiento también puede avanzar dos si el camino está libre.'
  },
  {
    id: 'primera-captura', title: 'Tu primera captura', section: 'Desde cero', level: 'Inicial',
    description: 'Las negras respondieron con su peón de d7 a d5. Para capturar, tu peón avanza una casilla en diagonal.',
    fen: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    steps: [{
      prompt: 'Pulsa tu peón de e4 y captura el peón negro de d5.',
      hint: 'La casilla d5 está una fila más cerca del lado negro y una columna al lado de tu peón.',
      answer: 'e4d5',
      explanation: 'Tu peón ocupa d5 y el peón negro sale del tablero. La dama negra de d8 tiene el camino libre para capturar ahora tu peón.'
    }],
    summary: 'Un peón captura en diagonal y avanza de frente cuando no captura. Los peones nunca retroceden.'
  },
  {
    id: 'torre', title: 'La torre en línea recta', section: 'Desde cero', level: 'Inicial',
    description: 'La torre se mueve por filas o columnas. Puede recorrer varias casillas de una vez si nada le corta el paso.',
    fen: 'k7/8/3n2p1/8/8/8/3R3P/6K1 w - - 0 32',
    steps: [{
      prompt: 'Mueve la torre de d2 por su columna y captura el caballo negro.',
      hint: 'Sigue la columna d hasta la pieza negra con cabeza de caballo en d6.',
      answer: 'd2d6', reply: 'a8b8',
      explanation: 'Tu torre llega a d6 y el caballo sale del tablero. Las negras responden moviendo el rey a b8.'
    }, {
      prompt: 'Ahora captura el peón negro con esa misma torre.',
      hint: 'Sigue la sexta fila desde d6 hasta g6.',
      answer: 'd6g6',
      explanation: 'La torre ha cambiado de dirección en su segundo turno. En cada jugada ha seguido una sola línea recta.'
    }],
    summary: 'La torre no puede saltar sobre una pieza. Si la primera pieza del camino es rival, la torre puede capturarla si su rey queda a salvo.'
  },
  {
    id: 'alfil', title: 'El alfil en diagonal', section: 'Desde cero', level: 'Inicial',
    description: 'El alfil recorre diagonales sin saltar piezas. Todas las casillas de una diagonal tienen el mismo color.',
    fen: '7k/8/8/6r1/8/p3P3/8/2B1K3 w - - 0 34',
    steps: [{
      prompt: 'Captura la única pieza negra que el alfil de c1 puede alcanzar.',
      hint: 'El peón blanco de e3 bloquea el camino hacia g5. Prueba la diagonal que pasa por b2.',
      answer: 'c1a3',
      explanation: 'El alfil pasa por b2 y captura en a3. Tu propio peón le impedía llegar a la torre de g5.'
    }],
    summary: 'Un alfil permanece toda la partida en casillas del mismo color que su casilla de origen.'
  },
  {
    id: 'dama', title: 'Los caminos de la dama', section: 'Desde cero', level: 'Inicial',
    description: 'La dama combina los movimientos de la torre y del alfil. Elige una fila, una columna o una diagonal para cada jugada.',
    fen: '8/k7/2r5/8/8/5p2/2Q5/7K w - - 0 36',
    steps: [{
      prompt: 'Usa la dama de c2 para capturar la torre de c6.',
      hint: 'Las dos piezas comparten la columna c. Mueve la dama como si fuera una torre.',
      answer: 'c2c6', reply: 'a7b8',
      explanation: 'La dama ha recorrido la columna c. Las negras llevan su rey a b8.'
    }, {
      prompt: 'Ahora captura el peón negro moviendo la dama como un alfil.',
      hint: 'Desde c6, sigue en diagonal por d5 y e4 hasta f3.',
      answer: 'c6f3',
      explanation: 'La dama captura en f3. Ha seguido una diagonal sin cambiar de dirección ni saltar piezas.'
    }],
    summary: 'La dama puede ir en ocho direcciones desde el centro si tiene el camino libre.'
  },
  {
    id: 'caballo', title: 'El salto del caballo', section: 'Desde cero', level: 'Inicial',
    description: 'El caballo salta en forma de L. Su destino está dos casillas en una dirección y una hacia un lado.',
    fen: 'rnb1kbnr/ppp1pppp/8/3q4/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3',
    steps: [{
      prompt: 'Salta con un caballo blanco para atacar la dama de d5.',
      hint: 'Desde b1, salta dos filas y una columna hasta c3. No importa que haya peones delante.',
      answer: 'b1c3',
      explanation: 'El caballo ha saltado a c3. Desde ahí amenaza con otro salto hasta d5 si la dama sigue en esa casilla.'
    }],
    summary: 'El caballo puede saltar sobre piezas de ambos colores. Solo captura la pieza rival de la casilla donde aterriza.'
  },
  {
    id: 'rey', title: 'Un paso seguro del rey', section: 'Desde cero', level: 'Inicial',
    description: 'En una jugada normal el rey se mueve una casilla en cualquier dirección. Tiene prohibido entrar en una casilla atacada. Aquí las negras tienen tres peones de ventaja.',
    fen: '7k/8/3p4/4p3/4K3/3p4/8/8 w - - 0 42',
    steps: [{
      prompt: 'Captura con tu rey de e4 el peón vecino que no está protegido.',
      hint: 'El peón de d6 protege e5 en diagonal. Mira el otro peón junto al rey, en d3.',
      answer: 'e4d3',
      explanation: 'El rey captura en d3 sin quedar bajo ataque. Capturar en e5 habría sido ilegal porque el peón de d6 ataca esa casilla.'
    }],
    summary: 'Antes de mover el rey, comprueba los ataques de todas las piezas contrarias, incluido el otro rey.'
  },
  {
    id: 'primer-jaque', title: 'Da tu primer jaque', section: 'Desde cero', level: 'Inicial',
    description: 'Cuando una pieza ataca al rey rival, decimos que da jaque. El rival debe sacar a su rey de ese peligro en su turno.',
    fen: '4k3/8/8/8/8/8/8/R5K1 w - - 0 48',
    steps: [{
      prompt: 'Da jaque con la torre de a1. Hay dos soluciones.',
      hint: 'Lleva la torre a la octava fila o a la columna e para apuntar al rey de e8.',
      answer: 'a1a8', alternatives: ['a1e1'],
      explanation: 'La torre puede dar jaque desde a8 por la fila o desde e1 por la columna. En ambos casos el rey tiene casillas para escapar.'
    }],
    summary: 'El signo + al final de una jugada indica jaque. Dar jaque no basta para ganar si el rival puede defenderse.'
  },
  {
    id: 'evitar-jaque', title: 'Pon a salvo a tu rey', section: 'Desde cero', level: 'Inicial',
    description: 'La torre negra de e8 ataca a tu rey en e1. Estás en jaque y tienes que resolverlo ahora. Las negras aún tienen ventaja de material.',
    fen: '4r1k1/8/8/8/8/8/3P1P2/4K3 w - - 0 40',
    steps: [{
      prompt: 'Mueve tu rey blanco a una de las dos casillas seguras.',
      hint: 'Tus peones ocupan d2 y f2. La torre ataca e2. Mira a ambos lados del rey en la primera fila.',
      answer: 'e1d1', alternatives: ['e1f1'],
      explanation: 'Tanto d1 como f1 están libres y fuera de la columna atacada. No hay otra pieza negra que controle esas casillas.'
    }],
    summary: 'Mover al rey es una forma de resolver un jaque. A veces también puedes capturar al atacante o bloquear su ataque.'
  },
  {
    id: 'primer-mate', title: 'Tu primer jaque mate', section: 'Desde cero', level: 'Inicial',
    description: 'Si el rey está en jaque y ninguna jugada legal lo salva, es jaque mate. La partida termina y gana quien da el mate.',
    fen: '8/8/8/8/5K1k/8/8/R7 w - - 0 50',
    steps: [{
      prompt: 'Da mate en una jugada. Tu rey ya impide que el rey negro se aleje del borde.',
      hint: 'Desde a1, lleva la torre hasta la columna h para dar jaque al rey de h4.',
      answer: 'a1h1',
      explanation: 'El rey negro seguiría en jaque en h3 o h5. Tu rey de f4 cubre g3, g4 y g5. Las negras tampoco pueden bloquear el jaque ni capturar la torre.'
    }],
    summary: 'El signo # indica jaque mate. La partida termina con el rey aún en el tablero.'
  },
  {
    id: 'valor-piezas', title: '¿Cuánto vale cada pieza?', section: 'Antes de practicar', level: 'Inicial',
    description: 'Una guía para comparar capturas es contar 1 punto por peón, 3 por caballo o alfil, 5 por torre y 9 por dama.',
    fen: '7k/8/8/1q3p2/3N4/5r2/6PP/6K1 w - - 0 29',
    steps: [{
      prompt: 'Tu caballo de d4 puede capturar tres piezas. Elige la de mayor valor.',
      hint: 'Compara el peón de f5, la torre de f3 y la dama de b5. ¿Cuál vale más según la escala?',
      answer: 'd4b5',
      explanation: 'El caballo captura la dama de b5, unos 9 puntos. Ni la torre ni el peón negro pueden recapturar en b5.'
    }],
    summary: 'Estos valores son aproximados. El rey queda fuera de la cuenta porque dar mate decide la partida, aunque tengas menos material.'
  },
  {
    id: 'sin-defensa', title: '¿Quién protege la pieza?', section: 'Antes de practicar', level: 'Inicial',
    description: 'Tu torre ataca dos caballos. Valen lo mismo, pero uno de ellos tiene un defensor que podría llevarse tu torre.',
    fen: '6k1/4p3/3n4/8/n2R4/8/7P/6K1 w - - 0 29',
    steps: [{
      prompt: 'Captura el caballo que está sin defensa.',
      hint: 'El peón de e7 apunta a d6. ¿Hay alguna pieza negra que pueda capturar tu torre si llega a la casilla a4?',
      answer: 'd4a4',
      explanation: 'En a4 no hay recaptura legal. Si hubieras capturado en d6, el peón de e7 podría haber tomado tu torre.'
    }],
    summary: 'Antes de capturar, imagina tu pieza en la casilla de destino. ¿Qué respuesta tendría el rival?'
  },
  {
    id: 'intercambios', title: 'Cuenta el intercambio', section: 'Antes de practicar', level: 'Básico',
    description: 'Recapturar es tomar la pieza que acaba de capturar una tuya. Compara el valor de las piezas que salen del tablero en cada cambio.',
    fen: '6k1/5rpp/2p5/1b6/2BN4/8/1P4PP/6K1 w - - 0 25',
    steps: [{
      prompt: 'Captura con tu alfil la pieza que vale más que él, aunque el rey pueda recapturar.',
      hint: 'El alfil de c4 alcanza un alfil y una torre. ¿Qué cambio mejora más tu balance de material?',
      answer: 'c4f7', reply: 'g8f7',
      explanation: 'El rey ha recapturado en f7. Cambiaste un alfil de unos 3 puntos por una torre de unos 5. Has recuperado unos 2 puntos de material.'
    }, {
      prompt: 'Ahora captura con el caballo la pieza que vale aproximadamente lo mismo que él.',
      hint: 'El caballo alcanza el peón de c6 y el alfil de b5. ¿Cuál de los dos vale unos 3 puntos?',
      answer: 'd4b5',
      explanation: 'Si el peón de c6 recaptura en b5, quedarán tres peones por bando. El peón negro de b5 no será un peón pasado porque tendrá delante al blanco de b2.'
    }],
    summary: 'El caballo y el alfil valen unos 3 puntos cada uno. Antes de cambiarlos, mira también cómo quedarán los peones.'
  },
  {
    id: 'prevenir-mate', title: 'Anticípate al mate', section: 'Antes de practicar', level: 'Básico',
    description: 'Si avanzas el peón de a2 una casilla, la torre negra puede dar mate en e1. Antes de atacar, busca una salida para tu rey.',
    fen: '4r1k1/R4ppp/8/8/8/8/P4PPP/6K1 w - - 0 31',
    steps: [{
      prompt: 'Deja libre h2 para que tu rey pueda escapar. Hay dos avances válidos.',
      hint: 'Selecciona el peón de h2. Comprueba qué casillas de su columna tiene libres.',
      answer: 'h2h3', alternatives: ['h2h4'],
      explanation: 'Tanto con h3 como con h4, si la torre da jaque en e1, tu rey tiene una salida en h2. Es la única respuesta legal a ese jaque.'
    }],
    summary: 'Antes de decidir, pregúntate qué haría el rival si ignorases su amenaza. Comprueba sus jaques y las salidas de tu rey.'
  },
  {
    id: 'promocion', title: 'La promoción', section: 'Antes de practicar', level: 'Inicial',
    description: 'Un peón blanco corona al alcanzar la octava fila y uno negro al alcanzar la primera. Se convierte en dama, torre, alfil o caballo de su color.',
    fen: '8/4P3/4K3/8/8/8/7k/8 w - - 0 56',
    steps: [{
      prompt: 'Corona en una pieza que permita dar mate con la ayuda de tu rey.',
      hint: 'Con rey y alfil o rey y caballo es imposible dar mate a un rey solo. Hay dos elecciones válidas.',
      answer: 'e7e8q', alternatives: ['e7e8r'],
      explanation: 'Tanto la dama como la torre permiten dar mate con apoyo del rey en esta posición. Ninguna de las dos deja ahogado al rival.'
    }],
    summary: 'Antes de coronar, compara las opciones. Puedes elegir una pieza aunque ya tengas otra igual.'
  },
  {
    id: 'subpromocion', title: 'Evita el ahogado', section: 'Antes de practicar', level: 'Básico',
    description: 'Si el rival recibe el turno sin estar en jaque y sin ninguna jugada legal, la partida acaba en tablas por ahogado.',
    fen: '8/k1P5/2K5/8/8/8/8/8 w - - 0 55',
    steps: [{
      prompt: 'Corona sin ahogar al rey negro y conserva material suficiente para dar mate.',
      hint: 'Una dama en c8 controlaría a6 en diagonal. Necesitas dominar la octava fila y dejar libre a6.',
      answer: 'c7c8r',
      explanation: 'La torre deja la salida a6. Con dama, el rey negro no estaría en jaque y ninguna de sus cinco casillas vecinas sería segura.'
    }],
    summary: 'La torre conserva la posibilidad de ganar. Con alfil o caballo quedaría material insuficiente para dar mate.'
  },
  {
    id: 'tablas', title: 'Tablas por falta de material', section: 'Antes de practicar', level: 'Básico',
    description: 'En unas tablas nadie gana. Aquí las negras tienen dos peones cerca de coronar, pero puedes eliminarlos antes de que avancen.',
    fen: '7k/8/8/8/8/2p1pK2/3B4/8 w - - 0 52',
    steps: [{
      prompt: 'Captura un peón con el alfil y da jaque a la vez.',
      hint: 'El alfil de d2 alcanza los dos peones. ¿Cuál está en la misma diagonal que el rey de h8?',
      answer: 'd2c3', reply: 'h8g8',
      explanation: 'Desde c3 tu alfil da jaque. Las negras deben mover el rey y en este ejemplo eligen g8. El peón de e3 sigue al alcance de tu rey.'
    }, {
      prompt: 'Toma el último peón con el rey y comprueba qué material queda.',
      hint: 'El rey de f3 puede dar un paso hacia e3. Ni el otro rey ni ninguna otra pieza negra atacan esa casilla.',
      answer: 'f3e3',
      explanation: 'Quedan rey y alfil contra rey. Ningún bando puede dar mate. Son tablas automáticas por material insuficiente.'
    }],
    summary: 'Otras tablas se pueden reclamar al repetirse la misma posición tres veces o tras 50 jugadas de cada bando sin capturas ni movimientos de peón. Para que la posición se repita, deben coincidir las piezas, el turno y las jugadas posibles.'
  },
  {
    id: 'pastor', title: 'El mate del pastor', section: 'Primeros pasos', level: 'Inicial',
    description: 'La dama y el alfil apuntan a la misma casilla. Juntos pueden cerrar la partida en la cuarta jugada.',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    steps: [{
      prompt: 'Juegan blancas. Encuentra el mate en una jugada.',
      hint: 'Sigue la diagonal del alfil de c4. ¿Qué peón protege solo el rey negro?',
      answer: 'h5f7',
      explanation: 'La dama captura en f7 y da jaque. El alfil de c4 la protege, así que el rey no puede tomarla. Tampoco tiene escapatoria.'
    }],
    summary: 'Antes de dar jaque de cerca, comprueba qué pieza protege a la que da el jaque.'
  },
  {
    id: 'defensa-pastor', title: 'Defiende f7', section: 'Primeros pasos', level: 'Básico',
    description: 'Ahora llevas las negras, una jugada antes del error. Frena el mismo ataque desde dos direcciones.',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
    steps: [{
      prompt: 'Bloquea la diagonal de la dama con un peón que la ataque.',
      hint: 'Solo hay una casilla entre h5 y f7. Avanza hasta ella con el peón de g7.',
      answer: 'g7g6', reply: 'h5f3',
      explanation: 'El peón de g6 corta la diagonal y ataca h5. Desde f3, la dama blanca vuelve a apuntar a f7.'
    }, {
      prompt: 'Corta la línea de la dama hacia f7 con un caballo.',
      hint: 'Desde g8, busca una casilla libre entre f3 y f7.',
      answer: 'g8f6',
      explanation: 'El caballo en f6 corta la columna y desarrolla una pieza. La dama ya no puede capturar en f7 desde f3.'
    }],
    summary: 'Cuando el rival retira una pieza amenazada, comprueba si ha creado una amenaza nueva.'
  },
  {
    id: 'italiana', title: 'Los primeros movimientos', section: 'Primeros pasos', level: 'Inicial',
    description: 'Practica el inicio de la apertura italiana. Cada jugada lleva una pieza al centro o apunta hacia él.',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    steps: [{
      prompt: 'Avanza dos casillas el peón que está delante del rey blanco.',
      hint: 'El peón de e2 puede dar dos pasos porque e3 y e4 están libres.',
      answer: 'e2e4', reply: 'e7e5',
      explanation: 'El peón ocupa e4 y abre la diagonal del alfil de f1. Las negras también ocupan el centro.'
    }, {
      prompt: 'Saca un caballo y ataca el peón de e5.',
      hint: 'El caballo de g1 puede saltar dos filas y una columna hasta f3.',
      answer: 'g1f3', reply: 'b8c6',
      explanation: 'Desde f3 el caballo ataca e5. En esta variante el caballo negro de c6 defiende ese peón.'
    }, {
      prompt: 'Lleva el alfil de f1 a una casilla desde la que ataque f7.',
      hint: 'Compara la diagonal f1–e2–d3–c4 con la que conduce a f7.',
      answer: 'f1c4',
      explanation: 'En c4 el alfil apunta a f7 y controla d5. Las casillas entre el rey y la torre de h1 ya están libres.'
    }],
    summary: 'Desarrollar una pieza consiste en sacarla de su casilla inicial para darle una función activa.'
  },
  {
    id: 'enroque-corto', title: 'El enroque corto', section: 'Primeros pasos', level: 'Inicial',
    description: 'En el enroque, el rey y una torre se mueven en un solo turno. Aquí puedes hacerlo por el flanco de rey.',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    steps: [{
      prompt: 'Enroca con la torre de h1 moviendo el rey dos casillas hacia ella.',
      hint: 'Selecciona el rey de e1 y llévalo a g1. La torre se moverá sola.',
      answer: 'e1g1',
      explanation: 'El rey queda en g1 y la torre en f1. Ninguno se había movido y el rey ni estaba en jaque ni cruzó o acabó en una casilla atacada.'
    }],
    summary: 'Para enrocar también deben estar libres todas las casillas entre el rey y la torre elegida.'
  },
  {
    id: 'enroque-largo', title: 'El enroque largo', section: 'Primeros pasos', level: 'Básico',
    description: 'Las negras ya han sacado la dama, el alfil y el caballo del flanco de dama.',
    fen: 'r3kbnr/ppp1pppp/2n5/q7/3P2b1/2N2N2/PPP1BPPP/R1BQK2R b KQkq - 4 6',
    steps: [{
      prompt: 'Enroca con la torre de a8. Haz la jugada con el rey.',
      hint: 'El rey avanza dos casillas hacia la torre, aunque esta vez haya tres casillas vacías entre ambos.',
      answer: 'e8c8',
      explanation: 'El rey va de e8 a c8 y la torre de a8 a d8. El rey no pasa por b8.'
    }],
    summary: 'En el enroque largo b8 debe estar libre, pero un ataque sobre b8 por sí solo no impide enrocar.'
  },
  {
    id: 'captura-peon', title: 'Un cambio en la Siciliana', section: 'Primeros pasos', level: 'Básico',
    description: 'En la defensa siciliana, las negras responden a e4 con c5. Ahora las blancas acaban de avanzar su peón de d2 a d4.',
    fen: 'rnbqkbnr/pp2pppp/3p4/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq - 0 3',
    steps: [{
      prompt: 'Con negras, cambia tu peón de la columna c por el peón central de d4.',
      hint: 'El peón de c5 avanza hacia la primera fila. El caballo blanco de f3 puede recapturar en d4.',
      answer: 'c5d4', reply: 'f3d4',
      explanation: 'Las blancas recapturan con el caballo. Cada bando ha perdido un peón. Las negras conservan los dos peones centrales, en d6 y e7.'
    }, {
      prompt: 'Desarrolla un caballo negro para atacar el peón blanco de e4.',
      hint: 'El caballo de g8 puede alcanzar una casilla desde la que se llega a e4 en otro salto.',
      answer: 'g8f6',
      explanation: 'El caballo sale a f6 y ataca e4. Las blancas pueden defender el peón sacando el caballo de b1 a c3.'
    }],
    summary: 'Tras un cambio en el centro, revisa qué peones quedan y qué pieza puedes desarrollar para atacarlos.'
  },
  {
    id: 'al-paso', title: 'La captura al paso', section: 'Primeros pasos', level: 'Básico',
    description: 'Las negras acaban de avanzar su peón de d7 a d5. Al pasar por d6 cruzaron una casilla atacada por tu peón.',
    fen: 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
    steps: [{
      prompt: 'Captura al paso el peón de d5.',
      hint: 'Mueve el peón de e5 como si su rival hubiera avanzado solo un paso, hasta d6.',
      answer: 'e5d6',
      explanation: 'Tu peón llega a d6 y el peón negro desaparece de d5. Es una captura en una casilla que estaba vacía.'
    }],
    summary: 'Solo puedes capturar al paso justo después del avance doble del peón rival. Aquí también puedes jugar d4. Compara las opciones antes de elegir.'
  },
  {
    id: 'bloqueo', title: 'Sal del jaque', section: 'Primeros pasos', level: 'Básico',
    description: 'La torre de a1 da jaque a tu rey. Tus dos peones le quitan las salidas de la segunda fila.',
    fen: '5R2/1k6/8/8/8/8/5RPP/r6K w - - 0 42',
    steps: [{
      prompt: 'Encuentra la única jugada legal para salir del jaque.',
      hint: 'No puedes capturar la torre ni mover al rey. Interpón una torre en la primera fila.',
      answer: 'f2f1', reply: 'a1f1',
      explanation: 'Tu torre corta el jaque en f1. Las negras pueden retirar su torre. Aquí practicamos qué hacer si capturan la tuya con jaque.'
    }, {
      prompt: 'Ahora elimina la pieza que da jaque.',
      hint: 'Mira la columna f. La torre de f8 tiene el camino libre.',
      answer: 'f8f1',
      explanation: 'La segunda torre recaptura en f1. Te quedan una torre y dos peones contra el rey solo.'
    }],
    summary: 'Ante un jaque, busca una salida del rey, una captura del atacante o una pieza que corte el ataque.'
  },
  {
    id: 'apertura-espanola', title: 'La apertura española', section: 'Aperturas', level: 'Básico',
    description: 'Tras 1.e4 e5 2.Cf3 Cc6, el caballo negro defiende e5. En la Española, las blancas atacan a ese defensor con un alfil.',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    steps: [{
      prompt: 'Desarrolla el alfil de f1 para atacar al caballo de c6.',
      hint: 'Sigue la diagonal desde f1 más allá de c4. Busca la casilla contigua al caballo.',
      answer: 'f1b5', reply: 'a7a6',
      explanation: 'Desde b5 el alfil ataca al caballo. El peón de d7 aún separa al caballo de su rey. Las negras responden con a6 y atacan tu alfil.'
    }, {
      prompt: 'Retira el alfil a la columna a sin dejar de atacar al caballo.',
      hint: 'Desde b5 solo una casilla de la columna a mantiene la diagonal hacia c6.',
      answer: 'b5a4', reply: 'g8f6',
      explanation: 'El alfil conserva la presión desde a4. Las negras sacan su caballo de g8 a f6 y atacan el peón de e4.'
    }, {
      prompt: 'Enroca por el lado del rey antes de decidir cómo tratar el ataque a e4.',
      hint: 'Tu alfil y tu caballo ya han dejado libres f1 y g1. Mueve el rey dos casillas.',
      answer: 'e1g1',
      explanation: 'El rey queda en g1 y la torre en f1. El caballo negro sigue atacando e4. Si lo captura, puedes llevar la torre a e1 para atacar al caballo.'
    }],
    summary: 'Antes de retirar una pieza atacada, busca una casilla desde la que conserve su función. En a4 el alfil sigue mirando a c6.'
  },
  {
    id: 'apertura-escocesa', title: 'La apertura escocesa', section: 'Aperturas', level: 'Básico',
    description: 'Tras 1.e4 e5 2.Cf3 Cc6, puedes abrir el centro de inmediato. En la Escocesa se adelanta el peón de dama.',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    steps: [{
      prompt: 'Ataca el peón de e5 con tu peón de la columna d.',
      hint: 'Desde d2 avanza dos casillas. Comprueba qué peón negro podría capturar allí.',
      answer: 'd2d4', reply: 'e5d4',
      explanation: 'El peón de d4 ataca e5. En este ejemplo las negras aceptan el cambio con su peón de e5.'
    }, {
      prompt: 'Recaptura en el centro con un caballo.',
      hint: 'El caballo de f3 alcanza d4. La dama también llega, pero queremos mantenerla en d1.',
      answer: 'f3d4', reply: 'f8c5',
      explanation: 'Tu caballo ocupa d4. Las negras sacan el alfil de f8 a c5. Ese alfil y el caballo de c6 atacan al tuyo.'
    }, {
      prompt: 'Desarrolla el alfil de c1 para sumar una segunda defensa al caballo de d4.',
      hint: 'La dama ya protege d4 por la columna. Busca una casilla de la columna e para el alfil.',
      answer: 'c1e3',
      explanation: 'Desde e3 el alfil se suma a la dama en la defensa del caballo. Si el alfil negro captura en d4, puedes retomar con el tuyo.'
    }],
    summary: 'Después de abrir el centro, cuenta cuántas piezas atacan y defienden el punto donde terminaste el cambio.'
  },
  {
    id: 'defensa-francesa', title: 'La defensa francesa', section: 'Aperturas', level: 'Básico',
    description: 'Juegas con negras. Tras 1.e4 e6 2.d4, el peón de e6 puede apoyar un avance en el centro.',
    fen: 'rnbqkbnr/pppp1ppp/4p3/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2',
    steps: [{
      prompt: 'Avanza dos casillas el peón de dama para atacar e4.',
      hint: 'Tu peón de e6 ya controla d5. Lleva allí el peón de d7.',
      answer: 'd7d5', reply: 'e4e5',
      explanation: 'El peón de d5 ataca e4. Las blancas avanzan a e5 y el peón de d4 sostiene al de e5.'
    }, {
      prompt: 'Ataca la base de esa cadena de peones con el peón de la columna c.',
      hint: 'Busca desde qué casilla tu peón de c7 atacaría d4 en diagonal.',
      answer: 'c7c5', reply: 'c2c3',
      explanation: 'Desde c5 el peón ataca d4. En esta línea las blancas juegan c3 para defender d4 con otro peón.'
    }, {
      prompt: 'Saca el caballo de b8 para aumentar la presión sobre d4.',
      hint: 'Desde b8 busca un salto que deje d4 a un segundo salto de distancia.',
      answer: 'b8c6',
      explanation: 'El caballo de c6 y el peón de c5 atacan d4. El peón de c3 y la dama de d1 lo defienden.'
    }],
    summary: 'Si un peón sostiene a otro, puedes atacar al que da el apoyo. Comprueba las defensas antes de capturar.'
  },
  {
    id: 'defensa-caro-kann', title: 'La defensa Caro-Kann', section: 'Aperturas', level: 'Básico',
    description: 'Juegas con negras. Tras 1.e4 c6 2.d4, tu peón de c6 apoya d5 y el de e7 sigue en casa.',
    fen: 'rnbqkbnr/pp1ppppp/2p5/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2',
    steps: [{
      prompt: 'Ocupa d5 con un peón y ataca e4.',
      hint: 'Desde d7 avanza dos casillas hasta el punto que ya protege c6.',
      answer: 'd7d5', reply: 'b1c3',
      explanation: 'El peón de d5 ataca e4. Las blancas sacan su caballo de b1 a c3 para proteger ese peón.'
    }, {
      prompt: 'Cambia tu peón de d5 por el de e4.',
      hint: 'Los peones capturan una casilla en diagonal hacia delante. Con negras avanzas hacia la primera fila.',
      answer: 'd5e4', reply: 'c3e4',
      explanation: 'El caballo de c3 recaptura en e4. Como ya moviste el peón de d7, el alfil de c8 tiene la diagonal libre hasta f5.'
    }, {
      prompt: 'Desarrolla el alfil de c8 hasta la columna f para atacar al caballo.',
      hint: 'Sigue la diagonal por d7 y e6. El peón de e7 no bloquea el paso.',
      answer: 'c8f5',
      explanation: 'Desde f5 el alfil ataca e4 y el caballo blanco puede retirarse, por ejemplo a g3.'
    }],
    summary: 'Antes de avanzar un peón, mira si cerraría el paso a un alfil. Aquí el de c8 sale antes de que el peón de e7 ocupe e6.'
  },
  {
    id: 'gambito-dama', title: 'El gambito de dama', section: 'Aperturas', level: 'Intermedio',
    description: 'Tras 1.d4 d5, las blancas ofrecen el peón de la columna c para disputar el centro.',
    fen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2',
    steps: [{
      prompt: 'Avanza el peón de c2 para atacar el de d5.',
      hint: 'Observa desde qué casilla de la columna c atacarías d5 en diagonal.',
      answer: 'c2c4', reply: 'e7e6',
      explanation: 'Las negras podían capturar en c4. Aquí eligen e6 para defender d5 con un peón. Esta respuesta se llama gambito de dama declinado.'
    }, {
      prompt: 'Desarrolla un caballo blanco que también ataque d5.',
      hint: 'El caballo de b1 puede saltar a una casilla de la columna c desde la que alcanza d5.',
      answer: 'b1c3', reply: 'g8f6',
      explanation: 'El caballo de c3 y el peón de c4 apuntan a d5. Las negras llevan un caballo a f6 para defender ese peón.'
    }, {
      prompt: 'Desarrolla tu alfil de c1 para clavar el caballo de f6 contra la dama.',
      hint: 'Busca una casilla de la columna g alineada en diagonal con f6 y d8.',
      answer: 'c1g5',
      explanation: 'Desde g5 el alfil apunta al caballo de f6 y detrás está la dama de d8. El caballo puede moverse legalmente, pero dejaría a la dama bajo ataque.'
    }],
    summary: 'La clavada es relativa cuando detrás hay una pieza como la dama. Antes de mover la pieza clavada, calcula qué pasaría si el rival capturase la que está detrás.'
  },
  {
    id: 'defensa-alekhine', title: 'Frente a la defensa Alekhine', section: 'Aperturas', level: 'Básico',
    description: 'Tras 1.e4 Cf6 el caballo negro ya ataca tu peón central. Puedes avanzar con una amenaza propia.',
    fen: 'rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2',
    steps: [{
      prompt: 'Avanza el peón de e4 y ataca al caballo.',
      hint: 'Desde la quinta fila tu peón atacará d6 y f6.',
      answer: 'e4e5', reply: 'f6d5',
      explanation: 'El peón de e5 ataca al caballo de f6. En este ejemplo el caballo se retira a d5.'
    }, {
      prompt: 'Sostén el peón de e5 con el peón de la columna d.',
      hint: 'Para proteger e5, tu peón tiene que estar una fila por detrás y una columna al lado.',
      answer: 'd2d4', reply: 'd7d6',
      explanation: 'El peón de d4 protege e5. Las negras responden con d6 y vuelven a atacar e5.'
    }, {
      prompt: 'Desarrolla un caballo blanco que también proteja e5.',
      hint: 'Desde g1, busca una casilla de la tercera fila a un salto de e5.',
      answer: 'g1f3',
      explanation: 'El caballo de f3 y el peón de d4 protegen e5. Si las negras capturan allí con el peón de d6, puedes recapturar con cualquiera de los dos.'
    }],
    summary: 'Ganar espacio con un peón cambia las casillas que controla. Antes de seguir avanzando, revisa quién lo sostiene.'
  },
  {
    id: 'pasillo', title: 'El mate del pasillo', section: 'Táctica', level: 'Inicial',
    description: 'Los peones de f7, g7 y h7 protegen al rey de frente, pero también le cierran el paso.',
    fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 32',
    steps: [{
      prompt: 'Da mate en una jugada con la torre.',
      hint: 'Usa la columna e para alcanzar la fila del rey negro.',
      answer: 'e1e8',
      explanation: 'La torre domina la octava fila. El rey no puede bajar porque sus propios peones ocupan las tres casillas de salida.'
    }],
    summary: 'Antes de alejar una torre de la fila de tu rey, comprueba si el rey conserva alguna salida.'
  },
  {
    id: 'doble', title: 'El ataque doble', section: 'Táctica', level: 'Básico',
    description: 'Un caballo puede atacar dos piezas a la vez. Si una es el rey, el rival debe atender el jaque.',
    fen: '4k3/5ppp/q7/3N4/8/8/5PPP/6K1 w - - 0 26',
    steps: [{
      prompt: 'Da jaque con el caballo y ataca también la dama.',
      hint: 'El caballo puede dar dos jaques. Solo desde una de esas casillas ataca también a la dama de a6.',
      answer: 'd5c7', reply: 'e8d7',
      explanation: 'En c7 el caballo ataca al rey de e8 y a la dama de a6. El rey elige d7, una de sus cuatro salidas.'
    }, {
      prompt: 'Captura la dama que ha quedado a tu alcance.',
      hint: 'Desde c7, salta dos columnas hacia la columna a y una fila hacia la sexta.',
      answer: 'c7a6',
      explanation: 'El caballo captura la dama en a6. Tras cualquier respuesta negra puede saltar a b4 sin quedar atacado allí.'
    }],
    summary: 'Busca un salto que ataque dos objetivos valiosos. Antes de capturar uno, comprueba si el caballo tendrá una salida segura.'
  },
  {
    id: 'clavada', title: 'La clavada absoluta', section: 'Táctica', level: 'Básico',
    description: 'El caballo de e7 está entre la torre de e1 y el rey negro. Si salta, deja a su rey en jaque.',
    fen: '4k3/4n1pp/8/3p4/8/8/5PPP/3RR1K1 w - - 0 28',
    steps: [{
      prompt: 'Captura con una torre el peón al que apunta el caballo clavado.',
      hint: 'Mantén la torre de e1 donde está. Sigue la columna de la otra torre.',
      answer: 'd1d5',
      explanation: 'El caballo de e7 alcanza d5 por su forma de mover, pero capturar allí sería ilegal porque abriría la columna e contra su rey.'
    }],
    summary: 'En una clavada absoluta es ilegal dejar expuesto al rey. Algunas piezas pueden seguir moviéndose por la línea de clavada.'
  },
  {
    id: 'enfilada', title: 'La enfilada', section: 'Táctica', level: 'Básico',
    description: 'El rey y la dama negros comparten fila. Puedes dar jaque al primero y alcanzar después la pieza de detrás.',
    fen: '8/4k2q/8/8/8/8/1K6/R7 w - - 0 46',
    steps: [{
      prompt: 'Da jaque con la torre por la fila que comparten el rey y la dama.',
      hint: 'Busca el punto donde se cruzan la columna a y la séptima fila.',
      answer: 'a1a7', reply: 'e7f6',
      explanation: 'El rey sale de la séptima fila. En esta variante elige f6, con lo que deja libre el camino hacia la dama.'
    }, {
      prompt: 'Aprovecha la línea abierta y captura la dama.',
      hint: 'Recorre la séptima fila desde a7 hasta h7.',
      answer: 'a7h7',
      explanation: 'La torre captura en h7. Desde f6 el rey negro no alcanza a la torre.'
    }],
    summary: 'En una enfilada, la primera pieza se aparta y deja expuesta la que estaba detrás.'
  },
  {
    id: 'descubierta', title: 'Ataque a la descubierta', section: 'Táctica', level: 'Intermedio',
    description: 'Tu torre y la dama negra están en la misma columna. Tu caballo se interpone entre ellas.',
    fen: 'q7/8/4k3/8/N7/8/5PPP/R5K1 w - - 0 28',
    steps: [{
      prompt: 'Mueve el caballo con jaque para abrir el ataque de la torre.',
      hint: 'Busca un salto desde a4 que ataque al rey de e6.',
      answer: 'a4c5', reply: 'e6e7',
      explanation: 'El caballo da jaque desde c5 y descubre el ataque de la torre. El rey tiene varias salidas. Aquí practicamos qué hacer si se retira a e7.'
    }, {
      prompt: 'Captura con la pieza cuyo ataque acabas de descubrir.',
      hint: 'La columna a ya está despejada hasta la octava fila.',
      answer: 'a1a8',
      explanation: 'La torre captura la dama en a8. El jaque anterior impidió que las negras dedicaran el turno a retirarla.'
    }],
    summary: 'Una descubierta crea dos tareas para el rival si la pieza que se aparta también genera una amenaza.'
  },
  {
    id: 'mate-coz', title: 'El mate de la coz', section: 'Táctica', level: 'Intermedio',
    description: 'El rey de e8 está rodeado de piezas propias. El caballo blanco puede saltar dentro de esa defensa.',
    fen: 'r1bqkb1r/pp1npppp/2p2n2/8/4N3/5N2/PPPPQPPP/R1B1KB1R w KQkq - 3 6',
    steps: [{
      prompt: 'Encuentra el único mate en una jugada.',
      hint: 'Mira la columna de la dama blanca. ¿Podría el peón de e7 capturar un caballo en d6?',
      answer: 'e4d6',
      explanation: 'El caballo da mate en d6. El peón de e7 está clavado por la dama de e2 y el rey está encerrado por sus propias piezas.'
    }],
    summary: 'Un jaque de caballo no se puede bloquear. Hay que capturar al caballo o mover al rey a una casilla segura.'
  },
  {
    id: 'doble-jaque', title: 'El jaque doble', section: 'Táctica', level: 'Intermedio',
    description: 'Prepara un ataque de alfil y torre. Primero atrae al rey negro a la columna d con un sacrificio.',
    fen: 'rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w kq - 0 9',
    steps: [{
      prompt: 'Ofrece la dama con jaque en la octava fila para atraer al rey a d8.',
      hint: 'La columna d está libre desde la dama hasta el borde. Comprueba qué pieza negra podría capturar allí.',
      answer: 'd3d8', reply: 'e8d8',
      explanation: 'La única respuesta es capturar con el rey. Tu alfil de d2 es ahora la única pieza que separa a tu torre de ese rey.'
    }, {
      prompt: 'Da jaque doble con alfil y torre de modo que el rey no pueda ir a e7.',
      hint: 'Busca el cruce entre la diagonal que sale de d2 hacia h6 y la que va de d8 a h4.',
      answer: 'd2g5', reply: 'd8c7',
      explanation: 'Desde g5 el alfil da jaque y abre la columna de la torre. Aquí el rey va a c7. Si volviera a e8, la torre daría mate en d8.'
    }, {
      prompt: 'Remata con mate en una jugada contra el rey de c7.',
      hint: 'El alfil puede regresar por la diagonal hacia d8, bajo la protección de la torre.',
      answer: 'g5d8',
      explanation: 'El alfil da mate desde d8. La torre impide que el rey lo capture y las demás salidas están ocupadas o atacadas.'
    }],
    summary: 'Frente a un jaque doble hay que mover el rey. Para calcular la combinación, revisa todas sus salidas.'
  },
  {
    id: 'mate-dama', title: 'Mate con dama y rey', section: 'Finales', level: 'Inicial',
    description: 'Tu rey ya está cerca del rey rival. Úsalo para proteger a la dama en el momento decisivo.',
    fen: '7k/8/5K2/8/8/6Q1/8/8 w - - 0 46',
    steps: [{
      prompt: 'Da mate en una jugada con la dama.',
      hint: 'Busca una casilla de la columna g que esté junto a los dos reyes.',
      answer: 'g3g7',
      explanation: 'El rey blanco protege g7. La dama da jaque en diagonal y cubre las salidas de g8 y h7.'
    }],
    summary: 'Cuando tu rey protege la dama, el rey rival no puede capturarla.'
  },
  {
    id: 'mate-torre', title: 'Mate con torre y rey', section: 'Finales', level: 'Básico',
    description: 'Tu rey controla las tres casillas por las que el rey negro podría bajar a la séptima fila.',
    fen: '5k2/8/5K2/8/8/8/8/R7 w - - 0 43',
    steps: [{
      prompt: 'Aprovecha la posición de tu rey y da mate en una jugada.',
      hint: 'La torre puede dar jaque desde lejos en la fila del rey negro.',
      answer: 'a1a8',
      explanation: 'La torre domina la octava fila. El rey de f6 controla e7, f7 y g7, de modo que el rey negro no tiene salida.'
    }],
    summary: 'En este patrón el rey corta la retirada y la torre da el jaque desde una distancia segura.'
  },
  {
    id: 'oposicion', title: 'La oposición', section: 'Finales', level: 'Intermedio',
    description: 'En este final de peón, tu rey puede ganar terreno si obliga al contrario a apartarse.',
    fen: '8/4k3/8/8/4K3/4P3/8/8 w - - 0 52',
    steps: [{
      prompt: 'Enfrenta los dos reyes en la misma columna con una sola casilla entre ellos.',
      hint: 'Avanza una casilla con tu rey hacia el de e7.',
      answer: 'e4e5', reply: 'e7d7',
      explanation: 'Tu rey toma la oposición. El rey negro no puede bajar a e6 y, en esta línea, se desplaza a d7.'
    }, {
      prompt: 'Entra con tu rey en la sexta fila por el lado que ha dejado libre el rival.',
      hint: 'El rey negro de d7 controla d6 y e6. Busca una casilla de la columna f.',
      answer: 'e5f6',
      explanation: 'Desde f6 tu rey controla e5, e6 y e7. Puede apoyar el avance del peón desde delante.'
    }],
    summary: 'En una posición de oposición directa, quien debe mover puede verse obligado a ceder el paso.'
  },
  {
    id: 'cuadrado', title: 'La regla del cuadrado', section: 'Finales', level: 'Básico',
    description: 'Juegas con negras. El peón de b5 necesita tres avances para coronar. Imagina un cuadrado con vértices en b5, b8, e8 y e5. Tu rey está justo fuera.',
    fen: '8/8/8/1P3k2/8/8/8/7K b - - 0 50',
    steps: [{
      prompt: 'Entra en el cuadrado con un paso diagonal hacia la octava fila.',
      hint: 'Desde f5, busca la casilla de la columna e que te acerque también a la octava fila.',
      answer: 'f5e6', reply: 'b5b6',
      explanation: 'Tu rey entra en e6. Tras b6, el peón queda a dos avances de coronar y el cuadrado se reduce hasta la columna d.'
    }, {
      prompt: 'Sigue en diagonal hacia la casilla de coronación.',
      hint: 'Acércate una columna a la columna b y una fila a la octava.',
      answer: 'e6d7', reply: 'b6b7',
      explanation: 'Tu rey llega a d7. Las blancas avanzan a b7. Ahora basta llegar a una casilla vecina de b8 para poder capturar la nueva pieza.'
    }, {
      prompt: 'Acércate al peón por la séptima fila y controla b8.',
      hint: 'Desde d7 da un paso hacia la columna b sin cambiar de fila.',
      answer: 'd7c7', reply: 'b7b8q',
      explanation: 'El rey de c7 controla b8. En esta línea las blancas coronan en dama y dan jaque, pero la dama queda sin defensa.'
    }, {
      prompt: 'Elimina la pieza que acaba de coronar.',
      hint: 'Comprueba si el rey blanco de h1 puede proteger la dama de b8.',
      answer: 'c7b8',
      explanation: 'Tu rey captura la dama en b8. Solo quedan los dos reyes y la partida termina en tablas.'
    }],
    summary: 'El cuadrado ayuda a calcular si un rey alcanza a un peón que corre solo. Cuenta quién mueve primero y si el peón aún puede avanzar dos casillas.'
  },
  {
    id: 'rey-peon', title: 'El rey escolta al peón', section: 'Finales', level: 'Básico',
    description: 'Tu rey de d6 acompaña al peón de e6. Antes de coronar necesitas controlar e8, donde está el rey negro.',
    fen: '4k3/8/3KP3/8/8/8/8/8 w - - 0 55',
    steps: [{
      prompt: 'Avanza el peón a la séptima fila con el apoyo de tu rey.',
      hint: 'Tu rey de d6 protege e7. El peón no dará jaque al avanzar.',
      answer: 'e6e7', reply: 'e8f7',
      explanation: 'El peón controla d8 y f8. Tu rey protege d7 y e7. Al rey negro solo le queda f7.'
    }, {
      prompt: 'Avanza tu rey por la columna d para proteger la casilla de coronación.',
      hint: 'Si coronas ahora, el rey de f7 puede capturar en e8. Busca la casilla que protege e7 y e8 a la vez.',
      answer: 'd6d7', reply: 'f7f6',
      explanation: 'El rey de d7 controla e8 y protege el peón de e7. Aquí las negras eligen f6.'
    }, {
      prompt: 'Corona en una pieza que permita dar mate con tu rey. Hay dos opciones.',
      hint: 'Una sola pieza menor junto al rey no basta para dar mate a un rey solo.',
      answer: 'e7e8q', alternatives: ['e7e8r'],
      explanation: 'Con dama o torre conservas material suficiente para dar mate. El rey negro tiene movimientos legales en ambos casos.'
    }],
    summary: 'Defender al peón es solo el primer paso. Comprueba también si la pieza que corone se podrá quedar en el tablero.'
  },
  {
    id: 'escalera', title: 'La escalera de dos torres', section: 'Finales', level: 'Básico',
    description: 'El rey negro está en la sexta fila. Tu torre de a5 le corta el paso a la quinta. Usa la otra torre para obligarlo a retroceder.',
    fen: '8/8/4k3/R7/1R6/8/8/6K1 w - - 0 53',
    steps: [{
      prompt: 'Da jaque por la sexta fila sin mover la torre de a5.',
      hint: 'La torre de b4 puede subir por su columna hasta la fila del rey negro.',
      answer: 'b4b6', reply: 'e6e7',
      explanation: 'La torre de b6 da jaque y la de a5 cubre la fila inferior. Las negras solo pueden ir a la séptima fila. En este ejemplo eligen e7.'
    }, {
      prompt: 'Mantén el corte de la sexta fila y da jaque por la séptima con la otra torre.',
      hint: 'Desde a5, sube dos casillas por la misma columna.',
      answer: 'a5a7', reply: 'e7e8',
      explanation: 'La torre de a7 da jaque. La de b6 impide bajar a la sexta fila. Las negras llevan el rey al borde, a e8.'
    }, {
      prompt: 'Completa la escalera con mate en una jugada.',
      hint: 'Deja la torre de a7 en su sitio y lleva la otra a la última fila.',
      answer: 'b6b8',
      explanation: 'La torre de b8 da mate. El rey no puede refugiarse en la séptima fila porque la torre de a7 la controla.'
    }],
    summary: 'Alterna las torres. Mientras una da jaque, la otra corta la retirada. Vigila que el rey rival no se acerque lo suficiente para capturar una torre.'
  },
  {
    id: 'simplificar', title: 'Cambia damas y corona', section: 'Finales', level: 'Intermedio',
    description: 'Tu peón de a6 está a dos pasos de coronar. Si desaparecen las damas, importa qué rey llegará antes a la columna a.',
    fen: '3kq3/8/PK6/8/8/8/8/4Q3 w - - 0 53',
    steps: [{
      prompt: 'Fuerza el cambio de damas dando jaque con una captura.',
      hint: 'Las damas comparten la columna e. Tras tu captura, mira qué puede hacer el rey de d8.',
      answer: 'e1e8', reply: 'd8e8',
      explanation: 'La única respuesta es capturar tu dama con el rey. El rey negro se ha alejado hasta e8 y tu peón conserva el apoyo del rey de b6.'
    }, {
      prompt: 'Avanza el peón, ahora que las damas ya no pueden intervenir.',
      hint: 'Desde a6 solo falta un paso para alcanzar la séptima fila.',
      answer: 'a6a7', reply: 'e8d7',
      explanation: 'El rey blanco protege a7. En este ejemplo el rey negro llega a d7 y queda demasiado lejos para impedir la promoción.'
    }, {
      prompt: 'Corona en una de las dos piezas que permiten dar mate con tu rey.',
      hint: 'Elige la dama o la torre. Comprueba que el rival seguirá teniendo alguna jugada.',
      answer: 'a7a8q', alternatives: ['a7a8r'],
      explanation: 'Las dos promociones conservan la posibilidad de dar mate. El rey negro puede moverse y no puede capturar la nueva pieza de inmediato.'
    }],
    summary: 'Antes de cambiar damas, calcula el final que quedará. Cuenta los pasos del peón y los del rey que intenta detenerlo.'
  },
  {
    id: 'recurso-ahogado', title: 'El ahogado como defensa', section: 'Finales', level: 'Intermedio',
    description: 'Juegas con negras. Tu rey de h8 no está en jaque y no tiene salidas. Solo puedes mover la dama. ¿Qué pasaría si te quedaras sin ella?',
    fen: '3q3k/5K2/6Q1/8/8/8/8/8 b - - 0 62',
    steps: [{
      prompt: 'Ofrece la dama con jaque en la séptima fila para forzar tablas por ahogado.',
      hint: 'Colócala al lado del rey de f7, en una casilla donde solo el rey pueda capturarla.',
      answer: 'd8e7',
      explanation: 'La única respuesta al jaque de e7 es que el rey capture la dama. Entonces te tocará mover. La dama blanca de g6 controla g7, g8 y h7 sin dar jaque en h8. Son tablas por ahogado.'
    }],
    summary: 'Un sacrificio puede salvar la partida si obliga al rival a dejarte sin jugadas legales y sin jaque. Comprueba todas sus respuestas.'
  },
  {
    id: 'corte-torre', title: 'La torre limita al rey', section: 'Finales', level: 'Intermedio',
    description: 'El rey negro ya está en la última fila. Practica una forma de mantenerlo allí mientras acercas tu rey.',
    fen: '1k6/8/8/1K6/8/8/8/7R w - - 0 56',
    steps: [{
      prompt: 'Corta la séptima fila con la torre de h1, sin dar jaque.',
      hint: 'Mueve la torre por la columna h hasta una fila antes de la del rey negro.',
      answer: 'h1h7', reply: 'b8c8',
      explanation: 'Desde h7 la torre impide bajar al rey negro. Solo puede ir a a8 o c8. Practicaremos la salida a c8.'
    }, {
      prompt: 'Lleva tu rey a la sexta fila, en la misma columna que el rey rival.',
      hint: 'Desde b5 da un paso en diagonal hasta quedar frente al rey de c8.',
      answer: 'b5c6', reply: 'c8d8',
      explanation: 'El rey de c6 protege b7, c7 y d7. Las negras vuelven a desplazarse por el borde, esta vez a d8.'
    }, {
      prompt: 'Sigue al rey rival con un paso lateral para volver a quedar frente a él.',
      hint: 'Mueve tu rey por la sexta fila hasta la columna d.',
      answer: 'c6d6',
      explanation: 'Desde d6 tu rey controla c7, d7 y e7. El rey negro puede ir a c8 o a e8 y la torre sigue cortando la séptima fila.'
    }],
    summary: 'Una torre puede limitar al rey rival incluso sin dar jaque. Usa el tiempo para acercar tu propio rey y revisa cómo cambia la posición tras cada respuesta.'
  }
];

const added=courseRows.map(({id,stage,section,fen,title,description,summary,steps})=>({
  id,stage,section,fen,level:stageName(stage,'es'),title:title[0],description:description[0],summary:summary[0],
  steps:steps.map(({prompt,hint,explanation,...moves})=>({...moves,prompt:prompt[0],hint:hint[0],explanation:explanation[0]}))
}))
export const spanishLessons=[...originalLessons.map(l=>({...l,stage:courseStep(l.id)})),...added].sort((a,b)=>a.stage-b.stage)
export const lessons = language==='en' ? spanishLessons.map(inEnglish) : spanishLessons;
