# Chess Academy Web

Aprende ajedrez en español con **30 lecciones**, **1.140 ejercicios de Lichess** y **siete niveles de juego**. Puedes elegir entre un tablero clásico en 2D y uno en 3D, probar variantes y practicar con posiciones de tus propias partidas.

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
- `npm run test:perft` compara chess.js con Stockfish en diez posiciones y coteja las listas completas de movimientos legales en los 2.436 turnos del alumno.
- `npm run test:deep` busca mates forzados en dos contra todas las defensas, comprueba los mates alternativos e incluye la comparación anterior.
- `node prepare-puzzles.mjs RUTA_AL_ARCHIVO` importa un fichero de ejercicios Lichess CC0 en el formato original de Chess Academy. El sitio incluye los datos ya convertidos.

Para alojar el sitio estático, sirve **el contenido de `dist/`** con `index.html` en la raíz y conserva las subcarpetas. Utiliza HTTPS o HTTP local. El servidor debe servir los módulos JavaScript, el Worker y el archivo `.wasm` con sus tipos correctos. La vista 3D carga sus recursos bajo demanda y necesita WebGL 2. Si el navegador no lo admite, se mantiene el tablero clásico.

## Aprender y practicar

1. **Aprender** empieza con diez lecciones desde cero. El temario completo tiene 42 turnos guiados. Mueve las piezas pulsando origen y destino, o utiliza las flechas y pulsa Intro o espacio.
2. **Ejercicios** permite elegir tema y dificultad. Tienes tres pistas progresivas. Se aceptan todos los mates inmediatos. En los demás temas se sigue una variante de referencia de Lichess. Si pruebas otra jugada legal, puedes compararla con la referencia al terminar. Las etiquetas temáticas proceden de la selección original.
3. **Jugar** permite elegir color, deshacer jugadas y descargar el PGN. Aprendiz y Aficionado son rivales locales que cometen errores de forma deliberada. Los cinco niveles siguientes utilizan Stockfish 18 Lite en un Worker. Son niveles de práctica sin equivalencia certificada con el Elo humano.
4. **Progreso** muestra el nivel interno, las lecciones, los ejercicios, los repasos y los resultados de las partidas. Los retos personales tienen su propio calendario.

Puedes alternar entre **2D clásico** y **3D** en cualquier momento. En 3D, arrastra para girar la cámara o ajusta la inclinación. Pulsa el icono de cámara para recuperar el ángulo inicial y Esc para salir del tablero ampliado. En **Aspecto y sonido** puedes elegir Clásico, Nogal o Alabastro, bajar la calidad para equipos modestos y activar el sonido. Tus preferencias se guardan en este navegador. Las animaciones respetan la preferencia del dispositivo de reducir el movimiento.

La interfaz usa R, D, T, A y C para rey, dama, torre, alfil y caballo. El PGN y los campos de notación algebraica de WebMCP usan las letras internacionales K, Q, R, B y N.

## Entrenador

- **Analizar** explica una recomendación a partir de jugadas legales. La valoración en peones de la posición se expresa desde el punto de vista de las blancas. Las comparaciones identifican el bando al que se refiere cada puntuación. El motor calcula durante un tiempo limitado y sus estimaciones pueden cambiar.
- **Probar variante** abre otro tablero para explorar hasta 12 jugadas sin alterar la partida. En lecciones y ejercicios, el análisis se habilita una vez completada la actividad. Analizar una partida en curso, pedir al chat que juegue o deshacer jugadas deja constancia de la ayuda en la partida.
- **Revisar partida** examina hasta 18 decisiones del alumno y vuelve a comprobar hasta tres posibles mejoras con una búsqueda más larga. Las que superan ambos filtros se convierten en retos. Una partida puede no generar ninguno. Se conservan hasta 30 en **Mis retos**. Al volver a abrir un reto guardado en una sesión anterior, el motor comprueba de nuevo la posición antes de dar pistas o proponer una mejora. Los retos no alteran el nivel interno.

En un navegador compatible, abre la web y pide a ChatGPT que te guíe con tu cuenta. En otros navegadores, usa **Entrenador → Copiar posición** y pega el contexto en tu conversación. La disponibilidad, los permisos y los límites del chat dependen del entorno de cada alumno. La academia no realiza llamadas a una API de modelos.

> Mira mi posición y ayúdame a encontrar la amenaza. Hazme una pregunta cada vez y comprueba la variante antes de explicarla.

Las [ocho herramientas de WebMCP](dist/mcp.js) leen el tablero o el resumen de progreso, comprueban variantes legales, marcan casillas, muestran pistas, juegan durante el turno del alumno y permiten analizar una posición o una variante con el motor local. Las acciones usan la versión de la posición y rechazan solicitudes obsoletas. Cada pista o movimiento solicitado por el chat requiere confirmación del alumno. La IA puede equivocarse incluso cuando la secuencia es legal.

## Guardado, repasos y límites

El nivel empieza en 800 puntos y se ajusta según la dificultad. Solo puntúan la primera resolución y los repasos vencidos. Completar tras explorar una variante legal sin evaluar mantiene el nivel. Una pista o un error demostrado en un ejercicio de mate pueden restar puntos una vez por intento. Tras una ayuda, un fallo o un reintento, el repaso llega en 10 minutos. Los aciertos a la primera espacian los repasos a 1, 3 y 7 días. La práctica libre no adelanta el calendario.

IndexedDB conserva el progreso, los retos y la última partida por navegador y origen. Usa **Progreso → Exportar** antes de cambiar de dispositivo, borrar datos o cambiar de dominio. **Restaurar** comprueba la copia y avisa si hay registros dañados o retirados. Dos pestañas no fusionan los datos. Si hay un conflicto se detiene el guardado para que puedas exportar tu sesión. Una recarga sin almacenamiento disponible pierde los cambios locales.

Las tablas se pueden reclamar en una posición ya alcanzada por triple repetición o 50 jugadas. La quíntuple repetición y las 75 jugadas producen tablas automáticas, con prioridad para el mate. Se reconocen los casos estándar de material insuficiente de chess.js. Quedan fuera las reclamaciones anticipadas con jugada anunciada y la detección exhaustiva de todas las posiciones muertas.

## Procedencia

- [Stockfish.js 18.0.0 Lite](https://github.com/nmrugg/stockfish.js/tree/3f5d4d17bee569cbec41d5f6abed23717eb17c01) incluye las instrucciones de compilación y el código fuente del motor, distribuido bajo [GPL v3](dist/licenses/stockfish-gpl.txt). Los archivos `stockfish-18-lite-single.js` y `stockfish-18-lite-single.wasm` se incluyen con nombres abreviados en `dist/vendor/`.
- [chess.js 1.4.0](https://github.com/jhlywa/chess.js/tree/v1.4.0) proporciona las reglas y la notación de jugadas bajo [BSD de dos cláusulas](dist/licenses/chess-js.txt).
- Los ejercicios proceden de [Lichess](https://database.lichess.org/#puzzles) (CC0). Las piezas [cburnett](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) son obra de Colin M. L. Burnett (GPL v2 o posterior).
- [DM Sans](dist/fonts/dm-sans-OFL.txt) y [Fraunces](dist/fonts/fraunces-OFL.txt) se distribuyen bajo la SIL Open Font License.
- [Three.js r169](https://github.com/mrdoob/three.js/tree/r169) se incluye en el proyecto bajo la [licencia MIT](dist/licenses/three.txt). Los modelos de las seis piezas, las texturas y la iluminación se generan en el navegador.
