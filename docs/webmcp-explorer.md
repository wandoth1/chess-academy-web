# Consultar el Explorador con WebMCP

En un navegador y un asistente compatibles, la herramienta de lectura `chess_get_position` permite consultar el catálogo local. La página debe estar abierta. El asistente externo verá los resultados que solicite y que la academia autorice.

## Secuencia de consulta

1. Llama a `chess_get_position` con `{}`. Comprueba qué tablero indica `mode` y copia el valor de `version`.
2. Usa esa versión exacta en cada consulta de la tabla. Sustituye `V` por el valor recibido.
3. Si cambia la posición, se abre o se cierra el Explorador, vuelve a leer `{}`. Descarta los resultados de la vista anterior.

| Pregunta del alumno | Parámetros de `chess_get_position` |
|---|---|
| ¿Qué partidas de Morphy hay en la biblioteca? | `{"version":"V","explore":"library","query":"Morphy"}` |
| ¿Qué pasó en la partida de la Ópera? | `{"version":"V","explore":"game","query":"morphy-opera-1858"}` |
| ¿Qué plan tiene la apertura española? | `{"version":"V","explore":"openings","query":"C60"}` |
| ¿Qué se jugó aquí y qué lección puedo practicar? | `{"version":"V","explore":"position"}` |

En `library` puedes buscar por jugador, año, evento o título. Para consultar una partida concreta usa en `game` su `id`. En `openings` busca por nombre o código ECO. Las dos búsquedas aceptan hasta 80 caracteres y se pueden hacer sin `query`. Si faltan resultados, afina la búsqueda. La biblioteca devuelve hasta 24 partidas y las aperturas hasta 12 líneas.

## Interpretar los resultados

- `position` usa el tablero visible. No admite una FEN suministrada por el asistente. Las lecciones y ejercicios corresponden a esa posición. `step` comienza en 1 y las referencias a ejercicios omiten sus soluciones.
- Las jugadas están en UCI y SAN internacional. En una partida histórica, `ply` indica el número de medias jugadas anteriores al momento que se estudia. La jugada de la partida puede admitir otras alternativas buenas.
- Los recuentos se limitan a la biblioteca local. Se cuenta una vez cada partida, en la primera aparición de la posición con continuación. `white`, `draws` y `black` cuentan victorias blancas, tablas y victorias negras. Un recuento de cero identifica una línea del catálogo sin ejemplo en la muestra. Estas frecuencias no evalúan la calidad de una jugada.

## Límites

El catálogo está disponible en Progreso, al completar una actividad, en la posición inicial o al terminar una partida de entrenamiento y en las pestañas de aperturas y partidas del Explorador. Si la partida de entrenamiento ya comenzó, el alumno abre el Explorador desde la interfaz y decide si acepta la ayuda.

Mientras el Explorador está abierto, solo se puede leer su propia vista mediante `chess_get_position`. Durante la carga, al adivinar jugadas y en el recorrido inicial, se bloquean las nueve herramientas. La pestaña de adivinanzas sigue protegida después de revelar una jugada.

Las consultas de la biblioteca no juegan, no usan el motor, no cambian el perfil y no visitan los enlaces de las fuentes.

## Partidas con amigos

Mientras tengas una partida entre personas activa, quedan en pausa el Explorador, la evaluación de variantes del laboratorio y las nueve herramientas WebMCP. La pausa se mantiene aunque cambies de sección, recargues o abras otra pestaña del mismo sitio y perfil de navegador. Salir del tablero no termina la partida. Puedes seguir practicando lecciones y ejercicios por tu cuenta y jugar contra la máquina.

En la revisión de otra partida terminada puedes recorrer las jugadas, probar variantes en el tablero, dibujar y compartir la posición. El motor y WebMCP quedan en pausa para evitar que se reproduzca y analice allí una partida en curso. Cuando terminen todas tus partidas con amigos, vuelven a estar disponibles los análisis y las seis herramientas de estudio. La biblioteca queda fuera de esa revisión.

Abre **Mis partidas** para actualizar el estado. Si tu rival ya terminó la partida, se recupera la ayuda al salir de la lista, siempre que no quede otra partida activa. También puedes reanudarla para terminarla o abandonarla. Una invitación sin aceptar no bloquea el estudio fuera de su sala.

La academia recuerda en el dispositivo qué partidas siguen abiertas. Al solicitar ayuda con una plaza antigua sin comprobar o una invitación pendiente puede consultar la lista de salas una vez y reutilizar el resultado durante un minuto. No hay consultas periódicas para esta comprobación. Sin red se mantiene la última información disponible. Si cambia el estado en otro dispositivo y no hay una sala conectada, usa **Mis partidas** para actualizarlo.
