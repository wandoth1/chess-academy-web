# Chess Academy Web

Aprende ajedrez en español con **34 lecciones**, **1.140 ejercicios de Lichess** y **siete niveles de juego**. Puedes elegir entre un tablero clásico en 2D y uno en 3D, probar variantes y practicar con posiciones de tus propias partidas.

La web es independiente de [Chess Academy Rust](https://github.com/wandoth1/chess-academy-rust). Las reglas, los rivales y el análisis se ejecutan en el navegador. La academia funciona sin cuentas, sin servidor de aplicaciones y sin claves de API. La integración con ChatGPT es opcional.

## Ejecutar y probar

Con Git y Node.js 22 instalados, abre una terminal y ejecuta estos comandos.

```sh
git clone https://github.com/wandoth1/chess-academy-web.git
cd chess-academy-web
npm start
```

Abre [la vista previa local](http://127.0.0.1:4179/). Escribe `stop` y pulsa Intro en la consola para terminar. Puedes elegir otro puerto con `node preview.mjs 4191`. No hace falta instalar paquetes ni compilar.

- `npm test` comprueba las reglas, el contenido, el control de la partida, el guardado, el entrenamiento, los tableros, Stockfish WASM y la interfaz WebMCP con un navegador simulado.
- `npm run test:perft` compara chess.js con Stockfish en diez posiciones y coteja las listas completas de movimientos legales en los 2.442 turnos del alumno.
- `npm run test:lessons` contrasta las respuestas de las 34 lecciones con Stockfish local, incluidas las alternativas. Compara desde la perspectiva del alumno. Avisa si una respuesta convierte una posición equilibrada en una inferior o si la valoración cae mucho en una posición disputada. En «Cuenta el intercambio» exige que ambos pasos se mantengan cerca de la igualdad.
- `npm run test:deep` busca mates forzados en dos contra todas las defensas, comprueba los mates alternativos e incluye las dos comparaciones anteriores.

Al modificar una lección, reproduce cada paso en el tablero y comprueba también las defensas, las pistas y la conclusión. Añade una prueba de la afirmación que cambió y ejecuta `npm run test:lessons`. Tras revisar la lección, actualiza solo su entrada en `lessonRevisions` de `test-content.mjs` con el SHA-256 de `JSON.stringify(lesson)` en UTF-8. La huella señala cambios pendientes de revisión. La veracidad del texto sigue requiriendo criterio ajedrecístico y las evaluaciones del motor son aproximadas.
- `npm run prepare:offline` regenera la lista de recursos y la versión de la caché tras cambiar `dist/`. Ejecuta `npm run check:offline` antes de distribuir el sitio.
- `node prepare-puzzles.mjs RUTA_AL_ARCHIVO` importa un fichero de ejercicios Lichess CC0 en el formato original de Chess Academy. El sitio incluye los datos ya convertidos.

Para alojar el sitio estático, sirve **el contenido de `dist/`** con `index.html` en la raíz y conserva las subcarpetas. Utiliza HTTPS o HTTP local. El servidor debe servir los módulos JavaScript, el Worker y el archivo `.wasm` con sus tipos correctos. La vista 3D carga sus recursos bajo demanda y necesita WebGL 2. Si el navegador no lo admite, se mantiene el tablero clásico.

## Aprender y practicar

1. **Aprender** empieza con diez lecciones desde cero. El temario completo tiene 48 turnos guiados e incluye el valor del material, la defensa y los intercambios. Puedes pulsar origen y destino, arrastrar piezas en 2D o recorrer el tablero con las flechas y pulsar Intro o espacio. Si una jugada equivocada permite mate inmediato, la lección muestra una respuesta que lo demuestra.
2. **Ejercicios** permite elegir tema y dificultad. Con la selección automática, los cuatro primeros ejercicios se centran en mate en una y los cuatro siguientes en piezas sin defensa. Hay tres pistas progresivas. Se aceptan todos los mates inmediatos. En los demás temas se sigue una variante de referencia de Lichess. Si el motor confirma una alternativa equivalente, se acepta y se termina el ejercicio en ese punto. El rival no repite una respuesta prevista para una jugada distinta. Las etiquetas temáticas proceden de la selección original.
3. **Jugar** permite elegir color, deshacer jugadas y descargar el PGN. El historial permite ver posiciones anteriores y las capturas de cada bando sin modificar la partida. El balance se calcula según el material actual, incluidas las promociones. Aprendiz y Aficionado son rivales locales que cometen errores de forma deliberada. Los cinco niveles siguientes utilizan Stockfish 18 Lite en un Worker. Son niveles de práctica sin equivalencia certificada con el Elo humano.
4. **Progreso** muestra el nivel interno, las lecciones, los ejercicios, los repasos y los resultados de las partidas. Los retos personales tienen su propio calendario.

**Sesión de hoy** propone una lección, dos ejercicios con prioridad para los repasos, un reto propio si está pendiente y tres turnos contra un rival. El plan se renueva con la fecha local. Puedes omitirlo y elegir cualquier actividad.

Puedes alternar entre **2D clásico** y **3D** en cualquier momento. En 3D, arrastra para girar la cámara o ajusta la inclinación. **Ver piezas** permite bajar la cámara y girar en torno al tablero con los movimientos de las piezas desactivados. En posiciones con piezas altas puede ser necesario pulsar el lateral visible de una casilla o subir la cámara. Pulsa el icono de cámara para recuperar el ángulo inicial y Esc para salir del tablero ampliado. En **Aspecto y sonido** puedes elegir Clásico, Nogal o Alabastro, bajar la calidad para equipos modestos y activar el sonido. Tus preferencias se guardan en este navegador. Las animaciones respetan la preferencia del dispositivo de reducir el movimiento.

La interfaz usa R, D, T, A y C para rey, dama, torre, alfil y caballo. El PGN y los campos de notación algebraica de WebMCP usan las letras internacionales K, Q, R, B y N.

## Entrenador

Pulsa **Entrenador** para conversar junto al tablero. El chat lee la posición visible y el historial de ese tablero. Escribe «¿Quién defiende f7?», «¿Y por qué?», «¿Qué hizo mi rival?» o «¿Y si juego Cf3?». También entiende coordenadas como `g1f3`. Pulsa Intro para enviar o Mayús+Intro para cambiar de línea. El chat nunca ejecuta las jugadas que propones.

El **modo básico** combina preguntas en español, reglas del ajedrez y Stockfish. Su vocabulario es limitado. Tras un mate, pregunta «¿Fue buena mi jugada?» para comentar el remate o «¿Qué pude hacer mejor?» para revisar la decisión anterior. Si hay una defensa que evitaba ese mate inmediato, puedes estudiarla sin modificar la partida.

### Conversación opcional con Gemma

En **Jugar → Entrenador → Activar Gemma**, confirma el uso de Ollama en tu propio equipo. Puedes escribir «Me quedo en blanco si me frenan el ataque. ¿Qué practicarías conmigo?» y continuar el hilo. Al recargar se vuelve al modo básico. Las lecciones, los ejercicios y el progreso mantienen la ayuda guiada.

- Hace falta tener Ollama en marcha en `127.0.0.1:11434` y una copia local de `gemma3:1b` o `gemma3:4b`. La academia no instala ni descarga modelos. Si detecta los dos, empieza por el de 1B. No usa el modelo integrado del navegador.
- Se solicita CPU con tres hilos, cero capas en GPU, contexto de 2.048 tokens y liberación del modelo tras cada respuesta. Cada consulta vuelve a cargar el modelo, lo que puede tardar varios segundos y consumir varios GB de RAM. El botón de parar cancela la espera.
- El navegador consulta los modelos locales al activar la opción. Para contestar, envía a Ollama en el mismo equipo la pregunta, datos de las piezas, hasta veinte medias jugadas, ejemplos del tablero y fragmentos de los últimos seis mensajes de ese diálogo con IA. El modo básico y otras partidas quedan fuera. El modelo propone una opinión y puede elegir un ejemplo calculado por la academia. Las frases generadas pueden contener errores. Si la respuesta no pasa las comprobaciones, se avisa en el chat.
- Para probarlo en tu ordenador, usa `npm start` y abre la dirección local indicada en la terminal. Desde un alojamiento HTTPS, [Ollama debe admitir ese origen concreto](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama) y el navegador debe permitir la conexión local. Si falta acceso, el entrenador básico sigue funcionando. La academia no modifica los permisos del sistema.

El chat pide permiso antes de prestar ayuda específica en una partida sin asistencia. Al aceptarla, la partida queda marcada como asistida. En los ejercicios abiertos, pedir una pista por chat requiere confirmación y sigue las mismas reglas de puntuación que el botón de pista. El historial de conversación permanece en memoria durante esa actividad y se puede borrar desde las opciones del entrenador. No se guarda en el perfil, las copias ni el PGN.

- **Analizar** explica una recomendación a partir de jugadas legales. La valoración en peones de la posición se expresa desde el punto de vista de las blancas. Las comparaciones identifican el bando al que se refiere cada puntuación. El motor calcula durante un tiempo limitado y sus estimaciones pueden cambiar.
- **Probar variante** abre otro tablero para explorar hasta 12 jugadas sin alterar la partida. En lecciones y ejercicios, el análisis se habilita una vez completada la actividad. Analizar una partida en curso, pedir al chat que juegue o deshacer jugadas deja constancia de la ayuda en la partida.
- **Revisar partida** busca mates en una omitidos con las reglas del tablero. Examina además hasta 18 decisiones con Stockfish y vuelve a verificar las mejoras más claras. Propone hasta tres retos por revisión, dando prioridad al mate inmediato. Las búsquedas tienen límites de nodos y tiempo, por lo que pueden pasar por alto oportunidades. Una partida puede no generar ninguno. Se conservan hasta 30 en **Mis retos**. Al volver a abrir un reto guardado en una sesión anterior, el motor comprueba de nuevo la posición antes de dar pistas o proponer una mejora. Los retos no alteran el nivel interno. El calendario se conserva si cambia la respuesta recomendada. **Comparar jugadas** y **Reconstruir la jugada** parten de la jugada de la partida, incluso si fallaste el primer reintento.

Para usar ChatGPT por separado, abre la academia en un navegador compatible con WebMCP y pídele a ChatGPT que te guíe con tu cuenta. También puedes usar **Entrenador → Opciones → Copiar posición**. La academia no envía tus preguntas a ChatGPT ni llama a una API de IA de pago.

> Mira mi posición y ayúdame a encontrar la amenaza. Hazme una pregunta cada vez y comprueba la variante antes de explicarla.

Las [nueve herramientas de WebMCP](dist/mcp.js) leen el tablero o el resumen de progreso, comprueban variantes legales, estudian una jugada sin ejecutarla, marcan casillas, muestran pistas, juegan durante el turno del alumno y permiten analizar una posición o una variante con el motor local. Las acciones usan la versión de la posición y rechazan solicitudes obsoletas. El alumno confirma cada pista, movimiento o análisis de una partida en curso solicitado por el chat. La petición caduca a los 15 segundos. Los ejercicios y las lecciones pendientes no admiten consultas de variantes. La IA puede equivocarse incluso cuando la secuencia es legal.

## Guardado, repasos y límites

El nivel empieza en 800 puntos y se ajusta según la dificultad. Solo puntúan la primera resolución y los repasos vencidos. Completar tras explorar una variante legal sin evaluar mantiene el nivel. Una pista, un mate fallado, permitir mate en una o una alternativa claramente inferior en dos búsquedas de Stockfish pueden restar puntos una vez por intento. Las estimaciones dudosas quedan neutrales. Tras una ayuda, un fallo o un reintento, el repaso llega en 10 minutos. Los aciertos a la primera espacian los repasos a 1, 3 y 7 días. La práctica libre no adelanta el calendario.

IndexedDB conserva el progreso, los retos y la última partida por navegador y origen. La copia incluye las preferencias de vista, acabado, calidad y sonido. Usa **Progreso → Exportar** antes de cambiar de dispositivo, borrar datos o cambiar de dominio. **Restaurar** comprueba la copia y avisa si hay registros dañados o retirados. Dos pestañas no fusionan los datos. Si hay un conflicto se detiene el guardado para que puedas exportar tu sesión. Una recarga sin almacenamiento disponible pierde los cambios locales.

**Progreso → Preparar sin conexión** descarga los recursos del sitio, incluido Stockfish (unos 9 MB en total), y solicita almacenamiento persistente si el navegador lo permite. Abre de nuevo la misma dirección para practicar sin red. La disponibilidad de la instalación y la conservación de la caché dependen del navegador. Cierra las pestañas de la academia para que se active una actualización pendiente. La copia de progreso sigue siendo necesaria. El chat externo requiere conexión.

Las tablas se pueden reclamar en una posición ya alcanzada por triple repetición o 50 jugadas. La quíntuple repetición y las 75 jugadas producen tablas automáticas, con prioridad para el mate. Se reconocen los casos estándar de material insuficiente de chess.js. Quedan fuera las reclamaciones anticipadas con jugada anunciada y la detección exhaustiva de todas las posiciones muertas.

## Procedencia

- [Stockfish.js 18.0.0 Lite](https://github.com/nmrugg/stockfish.js/tree/3f5d4d17bee569cbec41d5f6abed23717eb17c01) incluye las instrucciones de compilación y el código fuente del motor, distribuido bajo [GPL v3](dist/licenses/stockfish-gpl.txt). Los archivos `stockfish-18-lite-single.js` y `stockfish-18-lite-single.wasm` se incluyen con nombres abreviados en `dist/vendor/`.
- [chess.js 1.4.0](https://github.com/jhlywa/chess.js/tree/v1.4.0) proporciona las reglas y la notación de jugadas bajo [BSD de dos cláusulas](dist/licenses/chess-js.txt).
- Los ejercicios proceden de [Lichess](https://database.lichess.org/#puzzles) (CC0). Las piezas [cburnett](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) son obra de Colin M. L. Burnett (GPL v2 o posterior).
- [DM Sans](dist/fonts/dm-sans-OFL.txt) y [Fraunces](dist/fonts/fraunces-OFL.txt) se distribuyen bajo la SIL Open Font License.
- [Three.js r169](https://github.com/mrdoob/three.js/tree/r169) se incluye en el proyecto bajo la [licencia MIT](dist/licenses/three.txt). Los modelos de las seis piezas, las texturas y la iluminación se generan en el navegador.
