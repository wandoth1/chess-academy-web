# Curso de Chess Academy

El temario tiene 300 lecciones bilingües de acceso libre. Empieza por reconocer jugadas legales, pasa a identificar amenazas y llega a calcular variantes de hasta cinco turnos del alumno. Los seis rangos de Elo orientan al elegir ejercicios. No se ha calibrado el curso con resultados de alumnos ni se obtiene una clasificación oficial al terminar.

| Nivel | Elo orientativo | Lecciones conservadas | Aperturas y estrategia nuevas | Casos comentados nuevos |
|---|---|---:|---:|---:|
| Desde cero | 0–600 | 29 | 4 | 17 |
| Primeras partidas | 600–800 | 11 | 8 | 31 |
| Táctica y finales | 800–1000 | 7 | 12 | 31 |
| Planes y defensa | 1000–1200 | 0 | 16 | 34 |
| Cálculo y estrategia | 1200–1500 | 0 | 16 | 34 |
| Juego de competición | 1500–1800 | 0 | 16 | 34 |

## Origen del material

- Las 47 lecciones anteriores permanecen en [lessons.js](../dist/lessons.js) y [lessons-en.js](../dist/lessons-en.js). Las partidas, los marcadores y los registros de lecciones completadas usan identificadores estables. El número de una lección en el índice puede cambiar al ampliar el curso.
- En [plans.mjs](plans.mjs) se escriben los planes didácticos en español e inglés. La preparación de la posición se reproduce desde el tablero inicial con notación SAN o se proporciona un diagrama FEN. Dos lecciones de apertura pueden empezar en la misma posición para estudiar planes distintos.
- [positions.csv](positions.csv) contiene una selección de 181 posiciones y variantes del [banco de problemas de Lichess](https://database.lichess.org/#puzzles), publicado bajo CC0. Cada fila conserva identificador, FEN anterior al movimiento rival, jugadas UCI, valoración del problema y enlace a la partida. Se aplica el primer movimiento antes de mostrar el diagrama. Para consultar el original se añade el identificador a `https://lichess.org/training/`. La dificultad de un problema en Lichess y el Elo de un jugador son medidas distintas.
- [cases.txt](cases.txt) asocia a cada identificador un título y una conclusión propios en los dos idiomas. [methods.txt](methods.txt) reúne las pautas para abordar cada tipo de posición. Las preguntas, las pistas y las explicaciones de cada paso combinan datos del tablero, la línea de estudio y los motivos que reconoce el entrenador. Las respuestas automáticas representan una continuación de ejemplo. Puede haber alternativas buenas.
- [practice.mjs](practice.mjs) elige tres posiciones de la colección separada de 1.140 ejercicios para practicar un aspecto relacionado con cada lección nueva. Comprueba el tipo de jugada o el tema del ejercicio, busca una dificultad próxima al tramo y reparte las repeticiones. La práctica guiada no modifica la puntuación del alumno.

Las posiciones y los textos se sirven con la aplicación. No hay peticiones a Lichess ni a servicios de IA para cargar una lección.

## Preparar y comprobar

1. Edita el material del curso conservando los identificadores. Ejecuta `npm run prepare:course` para regenerar [course-data.js](../dist/course-data.js). El proceso trabaja con los archivos del repositorio.
2. Reproduce las jugadas y las alternativas antes de dar por buena una explicación. Verifica qué casillas están atacadas justo en el momento descrito y si el rival tiene más de una respuesta. Añade pruebas sobre la posición si cambia una afirmación.
3. Revisa las diferencias en español e inglés y actualiza la huella de cada tramo revisado en [test-content.mjs](../test-content.mjs). La huella usa SHA-256 sobre el JSON de las parejas de lecciones del nivel en orden español e inglés. El generador no modifica estas referencias.
4. Ejecuta `npm run prepare:offline`, `npm test` y `npm run test:perft`. Se comprueban, entre otros aspectos, la correspondencia con los originales, los mates inmediatos, la reanudación, los textos bilingües y las jugadas del alumno con Stockfish local. Las búsquedas de evaluación tienen un límite de dos millones de nodos y otro de tiempo. El motor no certifica por sí solo las explicaciones escritas.
