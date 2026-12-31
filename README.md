# Chess Academy

[Abrir la academia](https://chess-academy-lab.wandoth.chatgpt.site/) · [Open in English](https://chess-academy-lab.wandoth.chatgpt.site/?lang=en)

Aprende ajedrez en español o inglés con **300 lecciones**, **1.140 ejercicios de Lichess** y **nueve niveles de juego**. Elige el tablero clásico en 2D, el tablero 3D o el castillo 3D inmersivo. Puedes jugar con un amigo, revisar juntos una partida y practicar con posiciones de tus propias partidas.

En **Aprender → Temario** hay seis niveles de 50 lecciones. Puedes acceder directamente a cualquiera de ellos, buscar por número, título o tema y ver qué te queda por hacer. El Elo es orientativo. Completar un nivel no otorga una puntuación oficial.

| Lecciones | Elo orientativo | Nivel |
|---|---|---|
| 1–50 | 0–600 | Desde cero |
| 51–100 | 600–800 | Primeras partidas |
| 101–150 | 800–1000 | Táctica y finales |
| 151–200 | 1000–1200 | Planes y defensa |
| 201–250 | 1200–1500 | Cálculo y estrategia |
| 251–300 | 1500–1800 | Juego de competición |

El [origen del material y los criterios del curso](curriculum/README.md) incluyen los diagramas seleccionados y las comprobaciones necesarias para cambiar una lección.

La web es independiente de [Chess Academy Rust](https://github.com/wandoth1/chess-academy-rust). Los rivales y el análisis se ejecutan en el navegador. La academia funciona sin cuentas ni claves de API. Las herramientas WebMCP son opcionales. La edición de Sites incluye partidas con amigos por código y conserva el progreso de estudio en el dispositivo.

La primera vez, la academia se abre en español si el idioma principal del navegador es el español, en cualquiera de sus variantes. Para los demás idiomas se abre en inglés. El botón **EN / ES** cambia el idioma del tablero, el temario, los ejercicios y el entrenador. La elección se guarda localmente cuando el navegador lo permite y tiene prioridad sobre la detección automática. Los enlaces con `?lang=es` o `?lang=en` permiten abrir un idioma concreto sin cambiar la preferencia guardada. Ambas versiones comparten el progreso.

## Ejecutar y probar

Con Git y Node.js 22 instalados, abre una terminal y ejecuta estos comandos.

```sh
git clone https://github.com/wandoth1/chess-academy-web.git
cd chess-academy-web
npm start
```

Abre [la vista previa local](http://127.0.0.1:4179/). Escribe `stop` y pulsa Intro en la consola para terminar. Puedes elegir otro puerto con `node preview.mjs 4191`. No hace falta instalar paquetes ni compilar.

### Música y ambiente

Pulsa la nota musical, elige **Castillo medieval**, **Monasterio**, **Concentración** o **Sala del rey** y pulsa **Reproducir**. Las tres partituras y el paisaje sonoro se generan en el navegador. El control de volumen es independiente del sonido de las jugadas. El navegador recuerda ambiente y volumen, inicia cada visita en silencio y suspende la música cuando la pestaña queda oculta. La música se incluye en la descarga para jugar sin conexión.

### Revisión de partidas con amigos

Al abrir tu propia invitación, la academia indica tu color y te permite volver a la sala para compartir el enlace. Para probar ambos lados del tablero en un ordenador, abre el enlace en otro perfil de navegador. Las pestañas del mismo perfil comparten plaza.

Al terminar con un resultado, elige **Analizar mi partida** para estudiar en privado. Para ver el mismo tablero, ambos jugadores eligen **Revisar juntos** en el resultado o en la copia de su historial mientras la partida esté disponible en el servidor. El código por sí solo no concede acceso. También puedes pedir una **Revancha**.

1. Selecciona una jugada para ver la posición que dejó o elige **Momentos destacados** para ver hasta tres ejemplos. Tienen prioridad los mates, las promociones, las capturas y los jaques. Esta selección puede dejar fuera errores importantes.
2. **Análisis completo** recorre las decisiones de ambos colores en tu dispositivo. Puedes cancelarlo. Comprueba los mates en una por las reglas del tablero y pide una segunda comparación a Stockfish antes de señalar otros errores. Indica cuántas decisiones pudo valorar y muestra hasta doce ejemplos. En equipos lentos puede haber cálculos inconclusos. **Buscar retos con Stockfish** sigue disponible por separado.
3. Prueba una variante de hasta 24 medias jugadas y pulsa **Analizar posición** para ver una sugerencia. Puedes marcar ocho casillas y dibujar ocho flechas. **Deshacer** recupera los dibujos de la posición anterior si están disponibles. **Volver a la partida** vuelve al inicio de la variante. En la revisión conjunta solo se muestran los cambios confirmados. Si coinciden dos cambios, se conserva el primero confirmado y el otro jugador recibe un aviso.
4. La estrella guarda en el navegador hasta ocho diagramas por partida y 64 en total. Abrir un favorito en la revisión conjunta comparte ese diagrama. **Seguir a solas** desconecta el tablero y permite explorar sin enviar cambios. Al volver a unirte se carga el diagrama compartido. El resultado, el PGN y la puntuación se mantienen.
5. Si la sesión se reinicia o caduca, revisa el aviso junto al tablero. El navegador permite recuperar diagramas compartidos confirmados de hasta 24 partidas durante siete días, si dispone de almacenamiento. **Abrir a solas** recupera la copia en privado. Solo **Compartir esta copia** sustituye el diagrama de los dos. Si se pierde la confirmación de una edición, el navegador consulta el estado y evita repetirla por su cuenta.

El estudio utiliza un tablero 2D con las piezas clásicas. Al salir vuelves a la vista que tenías. Las seis herramientas WebMCP de posición, variantes, estudio, marcas y análisis se habilitan al abrir explícitamente una revisión terminada en un entorno compatible si ya no quedan partidas activas con amigos. El asistente no mueve piezas ni consulta el perfil en la revisión. Cada jugador ve sus propias recomendaciones de Stockfish y marcas del asistente. Si tienes otra partida activa, puedes recorrer la partida terminada, probar jugadas a mano y compartir dibujos. El motor de la revisión y la evaluación de variantes libres permanecen en pausa.

**Tráfico y conservación.** El estudio individual no abre un canal. En Node y en la simulación de Durable Objects los cambios llegan por WebSocket sin sondeo de la aplicación. El servidor descarta el diagrama cuando sale la última conexión. En la simulación de Sites, D1 guarda un único diagrama por partida hasta 15 minutos desde la última edición de cualquiera de los jugadores o hasta que caduque la sala. El servidor distingue sesiones incluso si coinciden la versión y el tablero. El acceso caduca aunque queden datos pendientes de limpieza. Al iniciar un diagrama se retiran hasta 24 caducados. Eliminar una sala también elimina su diagrama.

En la simulación de Sites, el navegador pregunta por el diagrama a los tres segundos. Cuando el servidor admite agrupar lecturas, comprueba los cambios hasta cinco veces con intervalos de 4,5 segundos. Responde al primer cambio o al finalizar la espera. Una edición interrumpe la espera. Después se espacian las consultas hasta 20 segundos, se pausan tras tres minutos sin cambios y se desconectan al ocultar la pestaña. Las lecturas no prolongan la vigencia del diagrama. Ambos jugadores deben abrir la revisión.

### Partidas con amigos en Sites

En **Jugar → Con un amigo**, crea una partida y comparte el enlace o el código de seis caracteres. El rival elige **Unirme** desde su propio navegador. Mientras se juega contra otra persona se desactivan el entrenador, Stockfish y las nueve herramientas WebMCP. Al terminar puedes elegir **Analizar mi partida** o **Revisar juntos**.

Si dejas una partida activa, el Explorador y las nueve herramientas siguen en pausa al cambiar de sección o de pestaña dentro del mismo perfil y origen. Puedes practicar lecciones y ejercicios. Si tu rival terminó la partida mientras estabas fuera, abre **Mis partidas** para actualizarla. El índice local guarda códigos, estados, revisiones y fechas. No incluye jugadas ni claves. Para una plaza antigua sin comprobar o una invitación pendiente, solicitar ayuda puede requerir una consulta al listado. Se reutiliza el resultado durante un minuto. Sin red se conserva el último estado conocido. Este control no detecta la ayuda que se use en otro perfil o dispositivo.

Vuelve a **Mis partidas** para continuar en otro momento. Antes de borrar datos, descarga la copia privada de tu acceso. Con ella puedes recuperar las partidas vigentes en otro dispositivo usando la misma web. El archivo otorga acceso a todas tus plazas. Comparte únicamente la invitación.

El servidor guarda las jugadas, el resultado, los tiempos y un identificador derivado de cada clave. No recibe tu perfil de entrenamiento ni los nombres que pongas a las partidas. Los plazos de acceso figuran en **Guardado y caducidad**. Al crear nuevas partidas, Sites retira hasta 24 filas caducadas. Una fila puede seguir almacenada hasta que haya actividad, aunque el servidor ya deniegue el acceso.

El WebSocket de cada pestaña visible envía acciones con su revisión. Un cambio se confirma en D1 solo si la revisión y la partida coinciden. El rival puede estar en otro servidor. Por eso se consulta la revisión por el mismo canal, primero a los tres segundos y después con intervalos más largos. La comprobación se pausa a los cinco minutos sin cambios. Al ocultar la pestaña se cierra el canal. Si se agotan los intentos de conexión, usa **Actualizar** en modo manual. Una jugada sin confirmar exige recargar el estado antes de continuar. Si el abandono queda sin confirmar, el aviso se mantiene al actualizar. Comprueba la posición antes de volver a intentarlo.

Para probar la versión compilada de Sites con D1 local, usa `npm ci --ignore-scripts` y `npm run rooms:sites -- 4476`. Abre [el servidor de prueba](http://127.0.0.1:4476/) en dos perfiles de navegador. Escribe `stop` para salir. Sus datos se guardan por puerto bajo `outputs/`. El comando `npm run build:sites` genera las carpetas independientes `client` y `server` en un directorio nuevo. El paquete necesita el enlace D1 `DB` y las migraciones de `drizzle/` en orden, de `0000_chess.sql` a `0005_spectator_daily.sql`. En una base existente aplica solo las pendientes. El simulador lo hace al arrancar. Las dos últimas migraciones guardan las huellas de los enlaces de observación y el contador diario. El ajedrez y WebMCP funcionan sin un servidor MCP externo.

#### Partidas con reloj

Al crear la partida se elige **Sin reloj** (por defecto) o 3+0, 3+2, 5+0, 5+3, 10+0 y 10+5: minutos por jugador y segundos añadidos tras cada jugada aceptada. Quien se une ve el ritmo al entrar.

- La primera jugada de cada jugador no gasta tiempo, pero suma el incremento.
- Tras la primera jugada de las negras, el reloj blanco arranca cuando el servidor entrega esa posición a las blancas o, como máximo, un minuto después.
- Cada primera jugada tiene un plazo de 5 minutos, contado desde que entra el rival (blancas) o desde la primera jugada de las blancas (negras). Si no llega, la partida se cierra **sin resultado**: nadie gana ni pierde.
- En los turnos siguientes arranca cuando el rival recibe la jugada o, como máximo, tres segundos después. Quien retrasara a propósito la entrega y mirase la posición por otra vía («Mis partidas», un enlace de espectador) ganaría hasta esos tres segundos, o hasta un minuto en el segundo turno de las blancas.
- Con un reloj en marcha, la página no se rinde al perder la conexión ni se pausa por inactividad. Si la red no deja pasar WebSocket, consulta por HTTP cada pocos segundos. Si el servidor rechaza una consulta, reintenta a los pocos segundos, o cuando este lo pida con `Retry-After`. Mientras se espera rival la sala tampoco se pausa antes de una hora, y al recargar se abre directamente el tablero. Cuando hay tiempo en juego, «Contra la máquina», las secciones y la portada piden confirmación; desde «Mis partidas» se puede abrir otra sin aviso, y la anterior sigue con su reloj.
- El servidor mide el tiempo. Cerrar, recargar, perder la conexión o cambiar la hora del dispositivo no detiene ni reinicia el reloj.
- Una jugada que llega en el instante del vencimiento o después no cuenta. Las lecturas esperan segundo y medio más para que gane una jugada recibida a tiempo.
- No hay tarea programada: la bandera se comprueba al leer o escribir la partida.
- Sin tiempo se pierde, salvo que el rival no pueda dar mate con ninguna serie de jugadas legales. Se comprueban el material, las murallas de peones que los reyes no pueden cruzar y las capturas forzosas cercanas. No se detectan todas las posiciones muertas: ciertas fortalezas con otras piezas se puntúan como derrota.

No es un modo torneo: faltan las reclamaciones de tablas con jugada anunciada, la penalización por reclamación incorrecta, el arbitraje y la detección completa de posiciones muertas. El simulador de Durable Objects no admite relojes.

Las salas anteriores siguen sin reloj y D1 no necesita otra migración: el reloj va dentro de los datos de la partida. Una pestaña abierta con la versión anterior no puede unirse a una partida con reloj: muestra un error de conexión hasta que se recarga. El servidor local añade una columna a su base SQLite sin tocar las partidas.

Frente a una partida sin reloj, las peticiones HTTP casi no cambian, pero hay más mensajes: la escucha se cierra a los 8 segundos para detectar pronto un canal mudo. El servidor también hace más consultas: quien espera revisa D1 cada dos segundos y cada entrega de posición añade una escritura. En la simulación de 60 medias jugadas cada 20 segundos se pasa de 324 a 571 mensajes WebSocket, de 505 a 929 consultas SELECT y de 76 a 135 escrituras. Los espectadores consultan cada 10 segundos (unas 121 peticiones en 20 minutos, frente a 81 sin reloj), así que el límite diario de 5.000 lecturas alcanza para unas 41 visitas de ese tipo.

#### Seguimiento del uso

Consulta las [estadísticas de Sites](https://learn.chatgpt.com/docs/sites/managing-a-site) para visitas y visitantes únicos. En la tabla privada `chess_daily`, cada fila UTC cuenta las invitaciones creadas (`created`), partidas que consiguieron rival (`started`) y partidas terminadas (`finished`). Un resultado de hoy puede corresponder a una invitación anterior. Dos plazas por partida no equivalen a dos visitantes únicos. La aplicación no abre un endpoint de estadísticas público.

Cada día UTC se pueden crear hasta 12 invitaciones por identidad de jugador, 80 por red y 500 en total. Solo cuentan las creadas correctamente. Agotar el cupo permite seguir entrando con códigos existentes, jugando y revisando. Se mantiene la protección independiente frente a ráfagas. El servidor agrupa IPv6 por /64 y guarda identificadores diarios, sin guardar la IP en los contadores. Si falta la dirección facilitada por el alojamiento, se comparte un único cupo de red. Conviene verificar ese encabezado antes de abrir las invitaciones al público.

Ejecuta `node sites-usage.mjs --players 1000` para estimar dos meses de actividad distintos con el [baremo de Sites](https://learn.chatgpt.com/docs/sites/usage-and-cost). Puedes añadir los créditos de otros sitios como último argumento. La estimación reserva 25 créditos por el sitio con almacenamiento, 150 por GiB al mes y 15 por 100.000 peticiones. Revisa las tarifas y el consumo real antes de tomar decisiones. Los cupos de invitaciones no garantizan un límite de gasto.

| Supuesto con 1.000 jugadores | Peticiones incluidas las aperturas WS | Mensajes en ambos sentidos | Créditos sin mensajes | Solo entrantes | Todos |
|---|---:|---:|---:|---:|---:|
| Central | 38.150 | 345.050 | 30,76 | 61,61 | 82,52 |
| Actividad alta y sin caché | 103.550 | 1.474.000 | 41,51 | 173,21 | 262,61 |

Las tres últimas columnas simulan distintas formas de contar los mensajes. Su tarifa no está confirmada. La bolsa de 125 créditos de Plus o 375 de Pro se comparte con los demás sitios. Los indicadores `review` y `reviewIfAllMessagesCount` avisan al 75 %.

- El caso central supone cuatro visitas por persona, una fría, una descarga de la biblioteca y del motor, dos participaciones en partidas, un 25 % de revisiones, un 10 % de reconexiones y siete días de conservación. Se estiman 1.163 bytes por partida. Sustituye la estimación por el tamaño medido de toda la base cuando lo tengas.
- El caso de actividad alta supone cuatro visitas frías, dos cargas de biblioteca y motor, el doble de partidas y de mensajes por partida y revisión, un 50 % de revisiones, una reconexión por partida y 90 días de conservación. Ambos casos incluyen un 5 % de descargas sin conexión. No incluyen otros sitios, el tráfico de otras funciones opcionales ni picos de reintentos.
- La prueba local `node --test tests/sites-traffic.test.mjs` ejecuta ambos protocolos sobre SQLite en memoria con reloj simulado. Tras un minuto de espera, compara 60 medias jugadas en 20 minutos y 15 ediciones en cinco minutos. La referencia usa intervalos uniformes de 20 segundos. Con la agrupación se envían 193 mensajes al servidor y 131 a los clientes durante la partida, y 49 y 32 durante la revisión. Cambiar el ritmo altera esas cifras. La prueba también alterna intervalos de 17,5 y 22,5 segundos para comprobar que se reciben los cambios sin duplicar escrituras. Se cuentan consultas SELECT, no filas leídas ni cargos. Una reconexión se estima aparte en ocho mensajes.

Para introducir cifras propias sigue disponible `node sites-usage.mjs 30000 15000 0.1 0 0 17 3750 24000`. Los argumentos son visitas totales, partidas, GiB de base, peticiones extra, créditos de otros sitios, peticiones por visita fría, revisiones conjuntas y visitas con caché. Siguen reconexiones, cargas de motor, descargas sin conexión, peticiones por descarga (71 estimadas incluidas redirecciones), pico diario de invitaciones, cargas de biblioteca, revalidaciones del motor, recargas con el modo sin conexión activo, comprobaciones de plazas y peticiones adicionales de WebMCP. Cada recarga del modo sin conexión sustituye una visita fría y reserva dos peticiones de actualización. No la cuentes además como visita con caché. Una biblioteca ya descargada se reutiliza. Cuenta cuatro peticiones para su primera carga desde la interfaz o WebMCP y suma únicamente los módulos adicionales al usar ambas vías.

La función `estimate` también acepta `spectatorVisits`, `spectatorPolls`, `spectatorLoadRequests` y `spectatorLinks`. Por defecto estima 81 consultas por visita de espectador de 20 minutos con actividad continua y 10 peticiones de carga inicial. No incluyas esas visitas de nuevo en `visits`. Existe un límite compartido de 5.000 consultas válidas de espectadores al día UTC; no es un límite de gasto para todo el sitio. Las consultas admitidas actualizan además el contador diario de D1.

### Jugar con un amigo en este equipo

Con Node.js 22.19 o posterior, ejecuta `npm ci --ignore-scripts` una vez y luego `npm run multiplayer -- 4460`. El servidor escucha únicamente en este ordenador. El modo con amigos no aparece en la edición estática ni requiere servicios externos.

1. Abre [el primer tablero](http://127.0.0.1:4460/) y entra en **Jugar → Con un amigo**. Elige blancas, negras o azar y crea el código.
2. Usa **Copiar enlace** o abre [el segundo tablero](http://localhost:4460/). El enlace rellena el código, pero la plaza solo se ocupa al pulsar **Unirme**. También se puede escribir el código a mano. Las dos direcciones mantienen plazas independientes incluso en el mismo navegador.
3. Para hacer una pausa, cierra la pestaña o vuelve a **Contra la máquina**. **Abandonar** termina la partida. Si al rival solo le queda el rey, se registran tablas. Puedes dejar varias partidas abiertas y retomarlas desde **Con un amigo → Partidas activas**. Vuelve con el perfil, la dirección y el puerto que usaste al entrar.
4. Si recargas, cambias de idioma o regresas a **Jugar** en la misma pestaña, se intenta recuperar la última partida activa. Elegir **Contra la máquina** desactiva ese retorno. Los nombres de las partidas se guardan en este navegador durante 90 días desde su edición. **Revancha** prepara otra invitación con los colores cambiados.
5. Una vez que ambos han movido, puedes ofrecer tablas mientras esperas la respuesta del rival. Este puede aceptar, rechazar o seguir jugando. Tras siete días esperando al rival puedes cerrar la partida sin adjudicar una victoria. El indicador de presencia refleja la conexión del otro tablero, no cuánto tiempo lleva ausente el jugador.
6. Mientras juegas contra una persona se desactivan las ayudas del entrenador, Stockfish y WebMCP. Tras un resultado confirmado puedes revisar tus decisiones con el motor local si hiciste alguna jugada.

Cada jugada confirmada se guarda en `outputs/rooms/rooms.sqlite`. Puedes parar el servidor escribiendo `stop` y volver a iniciarlo. El navegador guarda por separado una clave privada para recuperar tus plazas. Si borras sus datos o cierras una sesión privada, el código de invitación por sí solo no permite ocupar tu plaza anterior. Las copias del progreso de entrenamiento no incluyen esta clave ni las partidas con amigos. Descarga el PGN desde el tablero si quieres guardar la partida aparte.

En **Guardar o recuperar mi acceso** puedes descargar un archivo privado para recuperar tus plazas en el mismo servidor y puerto. **Contiene tu clave sin cifrar. Quien tenga el archivo podrá jugar en tu nombre.** No lo envíes al rival. La restauración sustituye el acceso de ese navegador y recarga la página. Guarda antes la identidad actual si quieres recuperarla. El archivo no contiene el historial ni restaura partidas borradas del servidor.

#### Guardado y caducidad

El servidor valida las jugadas y conserva la posición común. El navegador guarda en IndexedDB una copia por partida y plaza. Puedes revisar el historial local y descargar el PGN aunque la partida haya caducado en el servidor. Una copia local es de solo lectura. Para seguir jugando con un amigo necesitas conexión con el servidor.

- Una invitación libre dura 24 horas. Las canceladas se retiran al cabo de una hora. Cada jugador puede tener hasta 20 partidas sin terminar, incluidas hasta 5 invitaciones abiertas.
- Las partidas activas se conservan 90 días desde que se une el rival o se confirma el último movimiento. Consultar el tablero o la lista no renueva ese plazo.
- Si el rival termina mientras estás fuera, abre **Resultados pendientes** al volver. El navegador confirma la recepción después de guardar. El servidor conserva la partida terminada hasta 90 días. Cuando ambos jugadores han confirmado, se conserva hasta que hayan pasado siete días desde el final y un día desde el segundo acuse, con el mismo límite de 90 días.
- Los plazos se aplican al leer y escribir. El servidor de Node depura las filas caducadas en lotes de 16 al arrancar y cada día. Para pruebas separadas puedes usar otra carpeta mediante `CHESS_ROOMS_DIR`. El argumento `--service` permite que el proceso siga atendiendo al cerrarse la entrada estándar.
- La posición y las repeticiones necesarias para resolver las tablas se guardan junto a las jugadas. Las partidas antiguas o con un resumen dañado se reconstruyen a partir del historial legal en la primera lectura. Las siguientes jugadas se validan desde el último estado confirmado.
- Al migrar desde la primera base de datos, que no tenía caducidad, las partidas activas que ya llevaban 90 días sin jugar pasan a **Cerrada por inactividad**. Ambos jugadores pueden recuperar las jugadas desde los resultados pendientes. Se aplican los plazos de una partida terminada desde el cierre, sin inventar un resultado ni renovar el plazo al reiniciar.

#### Sincronización

Cada tablero visible envía y recibe las jugadas por WebSocket. El servidor valida el turno, la revisión y la legalidad antes de confirmar. Si se pierde la respuesta, el cliente comprueba el estado al reconectar y evita enviar dos veces la acción. Ocultar la pestaña o salir de la partida cierra el canal. Pulsa **Actualizar** en el listado para consultar otros tableros.

En el servidor Node, los mensajes de mantenimiento no consultan SQLite. Si el canal no abre, el cliente puede usar HTTP local con consultas cada vez menos frecuentes durante un máximo de cinco minutos sin cambios. Escribe `stats` en la consola para ver los contadores de la API. La prueba `node --test tests/rooms-traffic.test.mjs` usa dos clientes y una base temporal sin tiempos de reflexión. Para 80 medias jugadas y un abandono verifica 2 GET, 4 POST (crear, unirse y dos acuses), 2 aperturas WebSocket y 81 acciones con sus confirmaciones.

#### Simulación local de Workers

Ejecuta `npm run rooms:edge -- 4471` y abre [el simulador](http://127.0.0.1:4471/). Escribe `stop` para salir. Miniflare guarda los datos por puerto en `outputs/edge-local-4471/`. Esta simulación usa otra base y otras plazas. Solo admite direcciones locales y no necesita cuenta de alojamiento, credenciales ni servicios remotos.

Cada partida tiene su propio Durable Object con almacenamiento SQLite, conexiones que pueden hibernar y una alarma para la caducidad y los saludos pendientes. Un índice por jugador permite recuperar sus plazas y limita la consulta a 32 referencias entre partidas y resultados pendientes. Las jugadas no actualizan ese índice. Tras cortes del canal hay hasta tres reintentos espaciados antes de pausar, con un presupuesto menor si el canal nunca llega a abrirse. No hay consultas periódicas de respaldo en este simulador.

- `npm run test:edge` comprueba la conexión, las dos plazas, las tablas, el mate del pastor, la hibernación forzada y la recuperación tras reiniciar.
- `node test-rooms-load.mjs 200` simula 200 partidas y 400 conexiones directamente contra los objetos de partida. Verifica 26 segundos de reposo y cuatro medias jugadas por sala en tandas de seis. Excluye la admisión HTTP, los índices por jugador y los archivos estáticos.

Estas pruebas miden tráfico local de la variante Durable Objects. Para la variante D1 de Sites, `npm run test:sites` prueba el paquete compilado y `node test-sites-load.mjs 50` simula 50 partidas concurrentes con 200 medias jugadas. Termina diez de ellas y comprueba 300 ediciones en revisión conjunta. El conjunto abre 120 conexiones. La prueba de `tests/sites-usage.test.mjs` usa un reloj simulado para contar las comprobaciones durante 20 minutos con 80 medias jugadas. Ninguna de estas pruebas se conecta al alojamiento.

### Pruebas

Para las pruebas del servidor instala primero las dependencias con `npm ci --ignore-scripts`.

- `npm test` comprueba las reglas, el contenido, el control de la partida, el guardado, el entrenamiento, los tableros, Stockfish WASM y la interfaz WebMCP con un navegador simulado. Incluye la verificación de lecciones con Stockfish y la coherencia de los recursos sin conexión.
- `npm run test:perft` compara chess.js con Stockfish en diez posiciones y coteja las listas completas de movimientos legales en los 3.149 turnos del alumno.
- `npm run test:lessons` contrasta las 761 respuestas de las 300 lecciones con Stockfish local, incluidas las alternativas. Compara desde la perspectiva del alumno. Avisa si una respuesta convierte una posición equilibrada en una inferior o si la valoración cae mucho en una posición disputada. En «Cuenta el intercambio» exige que ambos pasos se mantengan cerca de la igualdad.
- `npm run test:deep` busca mates forzados en dos contra todas las defensas, comprueba los mates alternativos e incluye las dos comparaciones anteriores.

Al modificar una lección, reproduce cada paso en el tablero y comprueba también las defensas, las pistas y la conclusión. Añade una prueba de la afirmación que cambió y ejecuta `npm run test:lessons`. Tras revisar el contenido, actualiza la huella del nivel en `courseRevisions` de `test-content.mjs`. Las 47 lecciones originales también tienen huellas individuales en `lessonRevisions` y `englishRevisions`. La huella señala cambios pendientes de revisión. La veracidad del texto sigue requiriendo criterio ajedrecístico y las evaluaciones del motor son aproximadas.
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
2. **Aprender** empieza con diez lecciones desde cero. El temario completo incluye 755 turnos guiados. Antes de practicar se explican la promoción y las tablas. Cada lección terminada enlaza tres ejercicios para aplicar una habilidad relacionada. Puedes pulsar origen y destino, arrastrar piezas en 2D y 3D o recorrer el tablero con las flechas y pulsar Intro o espacio. Si el intento no se acepta, se señala la casilla y se explica si el movimiento incumple una regla o si es legal pero la lección pide otra jugada. Puedes repetir el paso sin gastar pistas. Si una jugada equivocada permite mate inmediato, la lección muestra una respuesta que lo demuestra.
3. **Ejercicios** permite elegir tema y dificultad. En **Aprender**, con la selección automática, los cuatro primeros ejercicios se centran en mate en una y los cuatro siguientes en piezas sin defensa. Hay tres pistas progresivas. Se aceptan todos los mates inmediatos. En los demás temas se sigue una variante de referencia de Lichess. Si el motor confirma una alternativa equivalente, se acepta y se termina el ejercicio en ese punto. El rival no repite una respuesta prevista para una jugada distinta. Las etiquetas temáticas proceden de la selección original.
4. **Progreso** abre **Tu entrenamiento de hoy**. Si tienes ejercicios o retos personales pendientes, **Repasar ahora** abre el más atrasado. La fecha del próximo repaso se muestra en tu hora local. También puedes continuar tu actividad o empezar la primera lección que te falte.

**Sesión de hoy** da prioridad a un reto de tu partida si lo hay. También propone una lección, dos ejercicios con prioridad para los repasos y tres turnos contra un rival. Si no quedan repasos y ya completaste la iniciación, puede ofrecer la misma idea del día anterior en otro tablero. El plan se renueva con la fecha local. Puedes omitirlo y elegir cualquier actividad.

**Pantalla completa** oculta los paneles y solicita al navegador que oculte sus barras. Si el navegador no lo permite, el tablero ocupa el espacio de la pestaña. También puedes marcar **Jugar en pantalla completa** al crear una partida. Para volver pulsa **Salir** o **Esc**. La lupa **Ampliar tablero** conserva los mandos de la vista.

Puedes alternar entre **2D clásico**, **3D** y **3D inmersivo** en cualquier momento. En 3D, al coger una pieza propia se levanta y aparecen sus destinos legales. Arrástrala y suéltala en uno de ellos para jugar. Mientras la sujetas, puedes girarla con la rueda del ratón o deslizando un segundo dedo sobre el tablero. Suéltala fuera de los destinos legales o pulsa Esc para cancelar. Para girar la cámara, arrastra desde una casilla vacía o desde el fondo. **Ver piezas** permite bajar la cámara y girar en torno al tablero con los movimientos de las piezas desactivados. En posiciones con piezas altas puede ser necesario pulsar el lateral visible de una casilla o subir la cámara. Pulsa la flecha circular junto a **Ver piezas** para recuperar el ángulo inicial y Esc para salir del tablero ampliado. En **Aspecto y sonido** puedes elegir Clásico, Nogal o Alabastro, bajar la calidad para equipos modestos y activar el sonido. Tus preferencias se guardan en este navegador. Las animaciones respetan la preferencia del dispositivo de reducir el movimiento.

En las partidas en **3D** y **3D inmersivo**, a la izquierda quedan las piezas que has capturado y a la derecha las que has perdido, vistas desde la orientación inicial de la cámara. Siguen la jugada que seleccionas en el historial.

Pulsa el **icono de cámara** para descargar una imagen PNG del tablero en cualquiera de las tres vistas, también a pantalla completa. En 3D se conserva el encuadre actual. En 2D se guarda un diagrama de 1280 × 1280 píxeles. La imagen se genera en tu dispositivo y excluye los controles y los datos de la sala.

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

### Aperturas y maestros

En **Jugar**, **Aprender** y **Entrenador** se abre una biblioteca bilingüe con tablero independiente. En **Progreso** hay accesos directos a las tres secciones. Al abrir la biblioteca desde una partida en marcha contra el motor, la academia pide permiso antes de marcarla como asistida. La biblioteca queda fuera del tablero multijugador. Las búsquedas y los movimientos funcionan en el dispositivo, sin cuentas, modelos adicionales ni llamadas a servicios de ajedrez.

- **Aperturas** incluye 64 líneas, sus códigos ECO y un plan breve. Las posiciones se enlazan por distribución de piezas, turno, enroques y captura al paso legal. Los resultados cuentan la primera continuación por partida de la muestra local. Una variante con cero ejemplos puede ser válida. El catálogo de referencia es [Lichess chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- **Partidas históricas** permite recorrer 14 partidas y consultar sus fuentes. En **Juega como un maestro** hay 54 decisiones para comparar con lo que se jugó, sin cambiar el nivel ni los repasos.
- Tras jugar contra el motor, el entrenador busca en el curso y los ejercicios las posiciones de la partida. La revisión da prioridad a las decisiones señaladas por Stockfish. Los ejercicios vinculados se abren en práctica libre. Los enlaces a actividades de varios pasos indican el paso coincidente para que puedas empezar desde el principio.

Al cambiar lecciones, ejercicios, partidas o aperturas, ejecuta `npm run prepare:explorer` y luego `npm run prepare:offline`. El índice se genera con chess.js y se carga bajo demanda. `npm run check:explorer` comprueba que la edición coincide con sus fuentes.

### WebMCP

La herramienta `chess_get_position` admite [consultas a la biblioteca](docs/webmcp-explorer.md). Con el explorador abierto el agente solo puede consultar el tablero de estudio y los catálogos. La ayuda queda suspendida al intentar adivinar una jugada.

Un agente externo compatible puede consultar el tablero mientras la página está abierta. La academia no utiliza una API de IA de pago.

Las [nueve herramientas de WebMCP](dist/mcp.js) leen el tablero o el resumen de progreso, comprueban variantes legales, estudian una jugada sin ejecutarla, marcan casillas, muestran pistas, juegan durante el turno del alumno y permiten analizar una posición o una variante con el motor local. Las acciones usan la versión de la posición y rechazan solicitudes obsoletas. El alumno confirma cada pista, movimiento o análisis de una partida en curso solicitado por el agente. La petición caduca a los 15 segundos. Los ejercicios y las lecciones pendientes no admiten consultas de variantes. La IA puede equivocarse incluso cuando la secuencia es legal.

## Guardado, repasos y límites

Al abrir la academia se recupera la partida de **Jugar**. Si le toca al rival, responde automáticamente. Al cambiar de idioma conservas la sección abierta. **Aprender** y **Ejercicios** recuperan el paso, la orientación y las pistas de cada actividad pendiente sin volver a puntuar las jugadas. Se guardan hasta tres actividades interrumpidas. Los retos de partida se vuelven a verificar con el motor antes de mostrar las pistas. Las copias antiguas sin marcador conservan su progreso.

El nivel empieza en 800 puntos y se ajusta según la dificultad. Solo puntúa el primer intento de un ejercicio nuevo en **Evaluar**, con todos los temas y dificultad automática. En **Aprender**, las pistas, los ejercicios temáticos y los repasos no cambian ese nivel. El progreso por tema permite ver lo que has sabido resolver de nuevo sin ayuda. Completar tras explorar una variante legal sin evaluar mantiene el nivel. En evaluación, una pista, un mate fallado, permitir mate en una o una alternativa claramente inferior en dos búsquedas de Stockfish pueden restar puntos una vez por intento. Las estimaciones dudosas quedan neutrales. Tras una ayuda, un fallo o un reintento, el repaso llega en 10 minutos. Los aciertos a la primera espacian los repasos a 1, 3 y 7 días. La práctica libre no adelanta el calendario.

IndexedDB conserva el progreso, los retos y la última partida por navegador y origen. La copia incluye las preferencias de idioma, vista, acabado, calidad y sonido. Usa **Progreso → Exportar** antes de cambiar de dispositivo, borrar datos o cambiar de dominio. **Restaurar** comprueba la copia y avisa si hay registros dañados o retirados. Dos pestañas no fusionan los datos. Si hay un conflicto se detiene el guardado para que puedas exportar tu sesión. Una recarga sin almacenamiento disponible pierde los cambios locales.

**Progreso → Preparar sin conexión** descarga los recursos del sitio, incluido Stockfish, y solicita almacenamiento persistente si el navegador lo permite. Abre de nuevo la misma dirección para practicar sin red. Si aparece el aviso de actualización, recarga al terminar tu actividad. Una copia antigua bloqueada por una redirección puede necesitar dos aperturas con red para recuperarse. No borres los datos del sitio. Si faltan recursos, vuelve a pulsar el botón con conexión. La conservación de la caché depende del navegador y la copia de progreso sigue siendo necesaria.

Las tablas se pueden reclamar en una posición ya alcanzada por triple repetición o 50 jugadas. La quíntuple repetición y las 75 jugadas producen tablas automáticas, con prioridad para el mate. Se reconocen los casos estándar de material insuficiente de chess.js. Quedan fuera las reclamaciones anticipadas con jugada anunciada (que en el reglamento también valen como oferta de tablas), la penalización por reclamación incorrecta y la detección exhaustiva de todas las posiciones muertas. Las reclamaciones solo se ofrecen cuando son válidas.

## Procedencia

Consulta el [aviso sobre el material original](LICENSE) y los [créditos de terceros](dist/credits.html).

- [Stockfish.js 18.0.0 Lite](https://github.com/nmrugg/stockfish.js/tree/3f5d4d17bee569cbec41d5f6abed23717eb17c01) incluye las instrucciones de compilación y el código fuente del motor, distribuido bajo [GPL v3](dist/licenses/stockfish-gpl.txt). Los archivos `stockfish-18-lite-single.js` y `stockfish-18-lite-single.wasm` se incluyen con nombres abreviados en `dist/vendor/`.
- [chess.js 1.4.0](https://github.com/jhlywa/chess.js/tree/v1.4.0) proporciona las reglas y la notación de jugadas bajo [BSD de dos cláusulas](dist/licenses/chess-js.txt).
- Los ejercicios proceden de [Lichess](https://database.lichess.org/#puzzles) (CC0). Las piezas [cburnett](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) son obra de Colin M. L. Burnett (GPL v2 o posterior).
- [DM Sans](dist/fonts/dm-sans-OFL.txt) y [Fraunces](dist/fonts/fraunces-OFL.txt) se distribuyen bajo la SIL Open Font License.
- [Three.js r169](https://github.com/mrdoob/three.js/tree/r169) se incluye en el proyecto bajo la [licencia MIT](dist/licenses/three.txt). Los modelos de las seis piezas, las texturas y la iluminación se generan en el navegador.
