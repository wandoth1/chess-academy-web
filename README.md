# Chess Academy

[Abrir la academia](https://chess-academy-lab.wandoth.chatgpt.site/) · [Open in English](https://chess-academy-lab.wandoth.chatgpt.site/?lang=en)

Aprende ajedrez en español o inglés con **47 lecciones**, **1.140 ejercicios de Lichess** y **nueve niveles de juego**. Puedes elegir entre un tablero clásico en 2D y uno en 3D, probar variantes y practicar con posiciones de tus propias partidas.

La web es independiente de [Chess Academy Rust](https://github.com/wandoth1/chess-academy-rust). Las reglas, los rivales y el análisis se ejecutan en el navegador. La academia funciona sin cuentas, sin servidor de aplicaciones y sin claves de API. Las herramientas WebMCP son opcionales.

El botón **EN / ES** cambia el idioma del tablero, el temario, los ejercicios y el entrenador. La primera visita sigue el idioma del navegador si es inglés y usa español en los demás casos. La elección se guarda localmente cuando el navegador lo permite. Ambas versiones comparten el progreso.

## Ejecutar y probar

Con Git y Node.js 22 instalados, abre una terminal y ejecuta estos comandos.

```sh
git clone https://github.com/wandoth1/chess-academy-web.git
cd chess-academy-web
npm start
```

Abre [la vista previa local](http://127.0.0.1:4179/). Escribe `stop` y pulsa Intro en la consola para terminar. Puedes elegir otro puerto con `node preview.mjs 4191`. No hace falta instalar paquetes ni compilar.

- `npm test` comprueba las reglas, el contenido, el control de la partida, el guardado, el entrenamiento, los tableros, Stockfish WASM y la interfaz WebMCP con un navegador simulado. Incluye la verificación de lecciones con Stockfish y la coherencia de los recursos sin conexión.
- `npm run test:perft` compara chess.js con Stockfish en diez posiciones y coteja las listas completas de movimientos legales en los 2.479 turnos del alumno.
- `npm run test:lessons` contrasta las respuestas de las 47 lecciones con Stockfish local, incluidas las alternativas. Compara desde la perspectiva del alumno. Avisa si una respuesta convierte una posición equilibrada en una inferior o si la valoración cae mucho en una posición disputada. En «Cuenta el intercambio» exige que ambos pasos se mantengan cerca de la igualdad.
- `npm run test:deep` busca mates forzados en dos contra todas las defensas, comprueba los mates alternativos e incluye las dos comparaciones anteriores.

Al modificar una lección, reproduce cada paso en el tablero y comprueba también las defensas, las pistas y la conclusión. Añade una prueba de la afirmación que cambió y ejecuta `npm run test:lessons`. Tras revisar la lección, actualiza la entrada correspondiente en `lessonRevisions` y `englishRevisions` de `test-content.mjs` con el SHA-256 de `JSON.stringify(lesson)` en UTF-8. La huella señala cambios pendientes de revisión. La veracidad del texto sigue requiriendo criterio ajedrecístico y las evaluaciones del motor son aproximadas.
- `npm run prepare:offline` genera `bundle.css` y `piece-art.js` a partir de las hojas de estilo y los SVG originales, y actualiza la lista de recursos y la versión de la caché. Ejecuta `npm run check:offline` antes de distribuir el sitio.
- `node test-offline-browser.mjs` sirve una prueba en un origen local de uso exclusivo. Abre la dirección indicada y comprueba que termine con «PRUEBA COMPLETA». Simula las redirecciones de Sites y deja de servir el contenido mientras el navegador reabre nueve rutas con opciones de idioma. Escribe `stop` para terminar. Después de publicar, comprueba los recursos públicos y repite la instalación y la reapertura en un perfil de prueba.
- `node prepare-puzzles.mjs RUTA_AL_ARCHIVO` importa un fichero de ejercicios Lichess CC0 en el formato original de Chess Academy. El sitio incluye los datos ya convertidos.

Para alojar el sitio estático, sirve **el contenido de `dist/`** con `index.html` en la raíz y conserva las subcarpetas. Utiliza HTTPS o HTTP local. El servidor debe servir los módulos JavaScript, el Worker y el archivo `.wasm` con sus tipos correctos. La vista 3D carga sus recursos bajo demanda y necesita WebGL 2. Si el navegador no lo admite, se mantiene el tablero clásico.

## Visita de bienvenida

La primera vez que entras en **Jugar**, una invitación a la visita de siete pasos aparece encima del tablero. Puedes cerrarla y jugar de inmediato. Para repetir el recorrido, pulsa **Visita guiada** junto a **Entrenador** (**Visita** en pantallas estrechas). También está disponible en **Aspecto y sonido** y **Progreso → Datos de estudio**, incluso sin conexión. Puedes saltar la visita o salir con Escape.

Los tableros de práctica son independientes. Puedes avanzar un peón, descubrir qué cambia tras 1.e4 y ensayar defensas contra el mate del pastor sin gastar pistas, iniciar partidas ni puntuar. La visita distingue entre evitar el mate en una y permitirlo dos jugadas después. La vista previa en 3D se activa solo si la pides y usa el acabado Nogal con calidad baja. Al final puedes elegir entre cuatro niveles y recibir una recomendación. Solo **Empezar lección** cambia de actividad y se ofrece cuando no interrumpirá tu práctica.

El navegador guarda por separado si ya viste la bienvenida y el nivel que elegiste. Estas preferencias no cambian la puntuación y no forman parte de la copia de progreso. Si se bloquea el almacenamiento local, se usa el de sesión y, si tampoco está disponible, la memoria de la página. En ese caso la bienvenida puede volver a aparecer.

## Aprender y practicar

1. **Jugar** es la pantalla de inicio. Permite elegir color, deshacer jugadas y descargar el PGN. El historial permite ver posiciones anteriores y las capturas de cada bando sin modificar la partida. El balance se calcula según el material actual, incluidas las promociones. Aprendiz y Aficionado son rivales locales que cometen errores de forma deliberada. El tercero alterna entre un Aficionado más atento y Stockfish. Los seis niveles siguientes utilizan Stockfish 18 Lite en un Worker. Son niveles de práctica sin equivalencia certificada con el Elo humano.
2. **Aprender** empieza con diez lecciones desde cero. El temario por secciones incluye 85 turnos guiados. Antes de practicar se explican la promoción y las tablas. Hay seis nuevas aperturas y seis nuevos finales. Cada lección terminada enlaza tres ejercicios para aplicar una habilidad relacionada. Puedes pulsar origen y destino, arrastrar piezas en 2D y 3D o recorrer el tablero con las flechas y pulsar Intro o espacio. Si el intento no se acepta, se señala la casilla y se explica si el movimiento incumple una regla o si es legal pero la lección pide otra jugada. Puedes repetir el paso sin gastar pistas. Si una jugada equivocada permite mate inmediato, la lección muestra una respuesta que lo demuestra.
3. **Ejercicios** permite elegir tema y dificultad. En **Aprender**, con la selección automática, los cuatro primeros ejercicios se centran en mate en una y los cuatro siguientes en piezas sin defensa. Hay tres pistas progresivas. Se aceptan todos los mates inmediatos. En los demás temas se sigue una variante de referencia de Lichess. Si el motor confirma una alternativa equivalente, se acepta y se termina el ejercicio en ese punto. El rival no repite una respuesta prevista para una jugada distinta. Las etiquetas temáticas proceden de la selección original.
4. **Progreso** abre **Tu entrenamiento de hoy**. Si tienes ejercicios o retos personales pendientes, **Repasar ahora** abre el más atrasado. La fecha del próximo repaso se muestra en tu hora local. También puedes continuar tu actividad o empezar la primera lección que te falte.

**Sesión de hoy** da prioridad a un reto de tu partida si lo hay. También propone una lección, dos ejercicios con prioridad para los repasos y tres turnos contra un rival. Si no quedan repasos y ya completaste la iniciación, puede ofrecer la misma idea del día anterior en otro tablero. El plan se renueva con la fecha local. Puedes omitirlo y elegir cualquier actividad.

**Pantalla completa** oculta los paneles y solicita al navegador que oculte sus barras. Si el navegador no lo permite, el tablero ocupa el espacio de la pestaña. También puedes marcar **Jugar en pantalla completa** al crear una partida. Para volver pulsa **Salir** o **Esc**. La lupa **Ampliar tablero** conserva los mandos de la vista.

Puedes alternar entre **2D clásico**, **3D** y **3D inmersivo** en cualquier momento. En 3D, al coger una pieza propia se levanta y aparecen sus destinos legales. Arrástrala y suéltala en uno de ellos para jugar. Mientras la sujetas, puedes girarla con la rueda del ratón o deslizando un segundo dedo sobre el tablero. Suéltala fuera de los destinos legales o pulsa Esc para cancelar. Para girar la cámara, arrastra desde una casilla vacía o desde el fondo. **Ver piezas** permite bajar la cámara y girar en torno al tablero con los movimientos de las piezas desactivados. En posiciones con piezas altas puede ser necesario pulsar el lateral visible de una casilla o subir la cámara. Pulsa el icono de cámara para recuperar el ángulo inicial y Esc para salir del tablero ampliado. En **Aspecto y sonido** puedes elegir Clásico, Nogal o Alabastro, bajar la calidad para equipos modestos y activar el sonido. Tus preferencias se guardan en este navegador. Las animaciones respetan la preferencia del dispositivo de reducir el movimiento.

En **3D inmersivo**, el castillo muestra la misma partida, lección o ejercicio que las demás vistas. En pantallas estrechas se identifica por el icono del castillo. Elige **Libre** para mirar alrededor arrastrando el fondo, caminar con **W A S D** y cambiar de altura con **Q** y **E**. La rueda te acerca o te aleja. Si sujetas una pieza, la rueda la gira. También tienes controles táctiles. Usa **Ver todo** o **R** para recuperar una vista despejada y **H** para alternar la pantalla completa. Al recargar se recupera tu última elección entre 2D y 3D clásico.

La interfaz en español usa R, D, T, A y C para rey, dama, torre, alfil y caballo. La interfaz en inglés, el PGN y los campos de notación algebraica de WebMCP usan las letras internacionales K, Q, R, B y N.

El taller **Predice y defiende** del temario incluye seis posiciones independientes. En tres se trata de dar jaque y encontrar la única respuesta legal. En las otras tres, da mate y luego retrocede para defender con el otro bando. Se admite cualquier defensa que evite el mate inmediato. El taller no modifica la partida ni la puntuación.

## Entrenador

Abre **Entrenador** para trabajar con el tablero visible. Puedes seguir moviendo y cerrar el panel con la cruz o con **Esc**. La academia utiliza las reglas del tablero y el motor de ajedrez Stockfish en tu dispositivo. No necesita instalar un modelo de lenguaje ni conectar un servidor local de IA.

- **Aprender y Ejercicios** ofrecen tres pistas progresivas. El análisis y las variantes se habilitan al completar la actividad si la posición permite seguir jugando.
- **Explicar última jugada** parte de la posición anterior al movimiento seleccionado. En el historial puedes retroceder y regresar a la partida sin modificar las jugadas.
- **Piezas atacadas** señala tus piezas bajo ataque y explica qué pieza rival las amenaza. Una pieza clavada también puede atacar una casilla, aunque la captura sea ilegal.
- **Fin de la partida** explica el mate o el motivo de las tablas. Si existía una defensa contra un mate inmediato, muestra un ejemplo legal. Evitar el mate en una no garantiza salvar la partida.
- **Progreso** abre la sesión de práctica de hoy.

Durante una partida sin asistencia, el entrenador pide permiso antes de explicar la última jugada o marcar piezas atacadas. Al aceptar y recibir la ayuda, la partida queda registrada como asistida. Revisar una partida ya terminada no altera el resultado.

- **Analizar posición** explica la jugada propuesta por Stockfish y su efecto sobre el tablero. **Ver análisis avanzado** permite consultar la valoración desde el punto de vista de las blancas y una posible continuación cuando el motor ofrece datos verificables. El motor calcula durante un tiempo limitado y sus estimaciones pueden cambiar.
- **Probar variante** abre otro tablero para explorar hasta 12 jugadas sin alterar la partida. En lecciones y ejercicios, el análisis se habilita una vez completada la actividad. Analizar una partida en curso, aceptar una jugada de un agente externo o deshacer jugadas deja constancia de la ayuda en la partida.
- **Revisar partida** busca mates en una omitidos con las reglas del tablero. Recorre las decisiones del alumno y muestra el progreso del análisis. Stockfish vuelve a verificar las mejoras más claras. Propone hasta tres retos por revisión, dando prioridad al mate inmediato. Las búsquedas tienen límites de nodos y tiempo, por lo que pueden pasar por alto oportunidades. Una partida puede no generar ninguno. Se conservan hasta 30 en **Mis retos**. Al volver a abrir un reto guardado en una sesión anterior, el motor comprueba de nuevo la posición antes de dar pistas o proponer una mejora. Los retos no alteran el nivel interno. El calendario se conserva si cambia la respuesta recomendada. **Comparar jugadas** y **Reconstruir la jugada** parten de la jugada de la partida, incluso si fallaste el primer reintento.

### WebMCP

Un agente externo compatible puede consultar el tablero mientras la página está abierta. La academia no utiliza una API de IA de pago.

Las [nueve herramientas de WebMCP](dist/mcp.js) leen el tablero o el resumen de progreso, comprueban variantes legales, estudian una jugada sin ejecutarla, marcan casillas, muestran pistas, juegan durante el turno del alumno y permiten analizar una posición o una variante con el motor local. Las acciones usan la versión de la posición y rechazan solicitudes obsoletas. El alumno confirma cada pista, movimiento o análisis de una partida en curso solicitado por el agente. La petición caduca a los 15 segundos. Los ejercicios y las lecciones pendientes no admiten consultas de variantes. La IA puede equivocarse incluso cuando la secuencia es legal.

## Guardado, repasos y límites

Al abrir la academia se recupera la partida de **Jugar**. Si le toca al rival, responde automáticamente. Al cambiar de idioma conservas la sección abierta. **Aprender** y **Ejercicios** recuperan el paso, la orientación y las pistas de cada actividad pendiente sin volver a puntuar las jugadas. Se guardan hasta tres actividades interrumpidas. Los retos de partida se vuelven a verificar con el motor antes de mostrar las pistas. Las copias antiguas sin marcador conservan su progreso.

El nivel empieza en 800 puntos y se ajusta según la dificultad. Solo puntúa el primer intento de un ejercicio nuevo en **Evaluar**, con todos los temas y dificultad automática. En **Aprender**, las pistas, los ejercicios temáticos y los repasos no cambian ese nivel. El progreso por tema permite ver lo que has sabido resolver de nuevo sin ayuda. Completar tras explorar una variante legal sin evaluar mantiene el nivel. En evaluación, una pista, un mate fallado, permitir mate en una o una alternativa claramente inferior en dos búsquedas de Stockfish pueden restar puntos una vez por intento. Las estimaciones dudosas quedan neutrales. Tras una ayuda, un fallo o un reintento, el repaso llega en 10 minutos. Los aciertos a la primera espacian los repasos a 1, 3 y 7 días. La práctica libre no adelanta el calendario.

IndexedDB conserva el progreso, los retos y la última partida por navegador y origen. La copia incluye las preferencias de idioma, vista, acabado, calidad y sonido. Usa **Progreso → Exportar** antes de cambiar de dispositivo, borrar datos o cambiar de dominio. **Restaurar** comprueba la copia y avisa si hay registros dañados o retirados. Dos pestañas no fusionan los datos. Si hay un conflicto se detiene el guardado para que puedas exportar tu sesión. Una recarga sin almacenamiento disponible pierde los cambios locales.

**Progreso → Preparar sin conexión** descarga los recursos del sitio, incluido Stockfish, y solicita almacenamiento persistente si el navegador lo permite. Abre de nuevo la misma dirección para practicar sin red. Si aparece el aviso de actualización, recarga al terminar tu actividad. Una copia antigua bloqueada por una redirección puede necesitar dos aperturas con red para recuperarse. No borres los datos del sitio. Si faltan recursos, vuelve a pulsar el botón con conexión. La conservación de la caché depende del navegador y la copia de progreso sigue siendo necesaria.

Las tablas se pueden reclamar en una posición ya alcanzada por triple repetición o 50 jugadas. La quíntuple repetición y las 75 jugadas producen tablas automáticas, con prioridad para el mate. Se reconocen los casos estándar de material insuficiente de chess.js. Quedan fuera las reclamaciones anticipadas con jugada anunciada y la detección exhaustiva de todas las posiciones muertas.

## Procedencia

Consulta el [aviso sobre el material original](LICENSE) y los [créditos de terceros](dist/credits.html).

- [Stockfish.js 18.0.0 Lite](https://github.com/nmrugg/stockfish.js/tree/3f5d4d17bee569cbec41d5f6abed23717eb17c01) incluye las instrucciones de compilación y el código fuente del motor, distribuido bajo [GPL v3](dist/licenses/stockfish-gpl.txt). Los archivos `stockfish-18-lite-single.js` y `stockfish-18-lite-single.wasm` se incluyen con nombres abreviados en `dist/vendor/`.
- [chess.js 1.4.0](https://github.com/jhlywa/chess.js/tree/v1.4.0) proporciona las reglas y la notación de jugadas bajo [BSD de dos cláusulas](dist/licenses/chess-js.txt).
- Los ejercicios proceden de [Lichess](https://database.lichess.org/#puzzles) (CC0). Las piezas [cburnett](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) son obra de Colin M. L. Burnett (GPL v2 o posterior).
- [DM Sans](dist/fonts/dm-sans-OFL.txt) y [Fraunces](dist/fonts/fraunces-OFL.txt) se distribuyen bajo la SIL Open Font License.
- [Three.js r169](https://github.com/mrdoob/three.js/tree/r169) se incluye en el proyecto bajo la [licencia MIT](dist/licenses/three.txt). Los modelos de las seis piezas, las texturas y la iluminación se generan en el navegador.
