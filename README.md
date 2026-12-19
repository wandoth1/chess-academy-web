# Chess Academy Web

Aprende ajedrez en español con **20 lecciones interactivas**, **1.140 ejercicios de Lichess** y partidas contra Stockfish 18 en cinco niveles. En navegadores compatibles, WebMCP permite que ChatGPT lea el tablero y compruebe variantes contigo.

Esta versión web funciona de forma independiente de [Chess Academy Rust](https://github.com/wandoth1/chess-academy-rust). El tablero, los ejercicios y el motor se ejecutan en el navegador. El directorio `dist/` incluye todos los recursos necesarios para servir la aplicación como sitio estático.

## Ejecutar y probar

Con Git y Node.js 22 instalados, abre una terminal y ejecuta estos comandos.

```sh
git clone https://github.com/wandoth1/chess-academy-web.git
cd chess-academy-web
npm start
```

Abre [la vista previa local](http://127.0.0.1:4179/). Escribe `stop` y pulsa Intro en la consola para terminar la vista previa. Se necesita un origen HTTP local o HTTPS para los módulos, el motor y WebMCP.

- `npm test` comprueba la interfaz de acciones, las lecciones, el banco de ejercicios, las tablas, las promociones, los repasos, el motor WASM y el contrato simulado de WebMCP.
- `npm run test:deep` examina las respuestas legales para detectar mates alternativos en dos.
- `node prepare-puzzles.mjs RUTA_AL_ARCHIVO` importa un fichero de ejercicios Lichess CC0 en el formato original de Chess Academy. El sitio funciona con los datos ya convertidos.

## Cómo usarlo

El tablero se abre en **2D clásico**. Pulsa **3D** para cambiar a las piezas de marfil y ónice, con cámara regulable. Puedes cambiar de vista durante una partida, una lección o un ejercicio sin perder la selección. Tu navegador recuerda la última vista elegida.

- Pulsa la pieza y después su destino. En 3D, arrastra el escenario para girar la cámara o usa el control de inclinación.
- El botón de cámara restablece el ángulo. El botón de ampliación permite jugar con el tablero a pantalla completa. Pulsa Esc para salir.
- El modo 3D requiere WebGL 2 y carga sus recursos bajo demanda. Si el navegador no lo admite, se mantiene el tablero clásico. Se respeta la preferencia del dispositivo de reducir el movimiento.

Aprender contiene 20 lecciones y 30 turnos guiados. Ejercicios ofrece 1.140 posiciones con tres niveles de pista. El sistema acepta mates inmediatos alternativos y sigue la variante de Lichess en otros temas. La clasificación temática procede de la selección de origen. Una desviación sin evaluar no se califica como error.

Jugar usa Stockfish 18 Lite en un Worker local bajo demanda. Permite elegir nivel, color, deshacer, analizar la posición y descargar el PGN. Las partidas no sobreviven a la recarga. Las tablas se pueden reclamar en una posición ya alcanzada por triple repetición o 50 jugadas. El tablero detecta material insuficiente en los casos estándar de chess.js. No demuestra todas las posiciones muertas ni implementa reclamaciones anticipadas con jugada anunciada.

Progreso conserva estadísticas, lecciones y repasos en IndexedDB, por navegador y origen. Exporta una copia JSON si cambias de dispositivo u origen. Dos pestañas no fusionan los datos. Si una guarda sobre datos más recientes, se cancela la escritura y se muestra un aviso.

## Entrenador

En el navegador integrado compatible de ChatGPT, abre la academia y pide en tu conversación que lea la posición, revise una variante o marque casillas sin revelar la respuesta. En otros navegadores se puede copiar una instantánea del tablero. Los permisos, el acceso a herramientas y los límites dependen del entorno de la persona que abre la academia.

Las siete herramientas de [WebMCP](dist/mcp.js) identifican la posición que estás viendo y rechazan las acciones desactualizadas. El análisis y las jugadas automáticas por WebMCP se limitan al modo Jugar. La academia funciona con el motor local aunque no haya ChatGPT. No utiliza una API de modelos de pago.

> Prueba a pedirle a ChatGPT «Mira mi posición y ayúdame a encontrar la amenaza. Hazme una pregunta cada vez y comprueba la variante antes de explicarla».

## Procedencia

- [Stockfish.js 18.0.0 Lite](https://github.com/nmrugg/stockfish.js/tree/3f5d4d17bee569cbec41d5f6abed23717eb17c01) incluye las instrucciones de compilación y el código fuente del motor, distribuido bajo [GPL v3](dist/licenses/stockfish-gpl.txt). Los archivos `stockfish-18-lite-single.js` y `stockfish-18-lite-single.wasm` se incluyen con nombres abreviados en `dist/vendor/`.
- [chess.js 1.4.0](https://github.com/jhlywa/chess.js/tree/v1.4.0) proporciona las reglas y la notación de jugadas bajo [BSD de dos cláusulas](dist/licenses/chess-js.txt).
- Los ejercicios proceden de [Lichess](https://database.lichess.org/#puzzles) (CC0). Las piezas [cburnett](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) son obra de Colin M. L. Burnett (GPL v2 o posterior).
- [DM Sans](dist/fonts/dm-sans-OFL.txt) y [Fraunces](dist/fonts/fraunces-OFL.txt) se distribuyen bajo la SIL Open Font License.
- [Three.js r169](https://github.com/mrdoob/three.js/tree/r169) se incluye en el proyecto bajo la [licencia MIT](dist/licenses/three.txt). Los modelos de las seis piezas, las texturas y la iluminación se generan en el navegador.
