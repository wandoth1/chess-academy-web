# Rutas para que Dot y Muse jueguen por red

2026-12-31. Nada desplegado, instalado ni contratado.

- **Comprobado**: ejecutado desde este equipo.
- **Documentado**: leído en documentación oficial.
- **No verificado**: ni una cosa ni otra. Aquí entra lo que Dot y Muse dicen de sí mismos.

## Conclusión

**Compartir un plugin y abrir un endpoint son cosas distintas.** La restricción de cuentas personales y Pro habla de compartir el plugin con otros usuarios de ChatGPT [H]. No dice nada de un cliente externo que llama por HTTPS.

Son dos rutas con autorización distinta y no se mezclan:

| | Dot | Muse |
|---|---|---|
| Ruta | MCP del plugin de Sites | Ruta externa propia |
| Quién autentica | La plataforma (inicio de sesión de ChatGPT) | Nuestro código, con una clave propia |
| Cabeceras de identidad de la plataforma | Las pone Sites; sin verificar qué llega | **Nunca se leen**: cualquiera puede escribirlas |
| Se puede reproducir en local | No | La lógica de la ruta, sí |

Las peticiones anónimas a la web oficial (403 y 404 en JSON de nuestro Worker) solo muestran que la API pública responde a un cliente sin sesión. **No demuestran que se pueda llegar a un `/mcp` de un Site**, ni del plugin ni de una ruta propia.

## Sonda local de lectura

`probe-handler.mjs` + `probe-worker.mjs`: una ruta (`/mcp-externo`), una herramienta (`chess_position`) y una posición ficticia fija. No importa plazas, no llama a ningún servidor y no tiene herramienta de mover. Sustituye a `worker-probe.mjs`, que no tenía autenticación, listaba `chess_move` y respondía en cualquier ruta; está borrado y no debe desplegarse nada parecido.

| Probado en `workerd` local, por HTTP | Qué es simulación | Sin reproducir |
|---|---|---|
| Sin clave, clave mala, caducada o sin configurar: 401 idéntico, también con cabeceras de identidad inventadas | La clave y su caducidad (máximo 24 h) son nuestras, no OAuth | Inicio de sesión de Sites |
| Solo existe `chess_position`; `chess_move` falla por nombre desde un cliente y en crudo | La posición | Enrutado y filtros de Cloudflare |
| Otras rutas y métodos 404/405, cuerpo máximo 4 KiB, 60 por minuto, `Cache-Control: no-store` | El contador vive en un proceso; desplegado harían falta varios | Límite entre instancias |
| Cliente del SDK en 2026-07-28 y 2025-11-25 | | |
| Codex 0.167.0: lista, lee y no puede mover | Sin modelo: se llama a la herramienta por su API de aplicación | Que un modelo la use |
| Claude Code 2.1.308: `mcp list` conecta y lista | No llama a la herramienta | |

```powershell
node probe-clients.mjs
```

Lo que envía cada cliente:

| Cliente | Protocolo | Respuestas | Métodos rechazados sin consecuencias |
|---|---|---|---|
| Codex | 2025-06-18 | SSE; `202` para la notificación | `resources/list`, `resources/templates/list` |
| Claude Code | 2026-07-28 | JSON | `subscriptions/listen` |

Cabeceras que exige el servidor: en las versiones de 2025, `Accept` con `application/json` **y** `text/event-stream` (con solo uno o `*/*`, 406). En 2026-07-28 basta JSON, pero son obligatorias `mcp-protocol-version`, `mcp-method` y `mcp-name`.

## A. Dot con un plugin alojado en Sites

| Comprobado | Documentado | No verificado |
|---|---|---|
| Las herramientas se empaquetan y responden en `workerd` local (786 KiB sin minificar) | Se pide a ChatGPT o Codex que añada un MCP al Site [H] | Que ese Site admita este SDK al desplegar |
| | Sites gestiona el inicio de sesión entre ChatGPT y el MCP [M] | Qué identidad recibe el código en la ruta MCP |
| | Dots usa los plugins instalados [D] y está en Plus y Pro [DP] | Que Dot juegue; aprobaciones por jugada; permitir siempre una sola herramienta |
| | Las escrituras piden confirmación por defecto; el recuerdo dura un chat [C] | |

Declarado por Dot: ya usa un plugin MCP privado. No ha probado Chess Academy.

**Bloqueo posible:** que cada jugada pida aprobación. **Prueba mínima:** instalar tú el plugin, que Dot llame a `chess_position` y luego a `chess_move`, y anotar qué pide.

## B. Muse contra un Site público con autorización propia

| Comprobado | Documentado | No verificado |
|---|---|---|
| La API pública, no un `/mcp`, responde a un cliente sin sesión desde esta red | Modo «cualquiera en internet», sin acceso al espacio de ChatGPT, si la publicación pública está habilitada [P] | Que no lo bloquee el filtro de Cloudflare desde los servidores de Meta |
| La ruta propia con clave funciona en `workerd` local (sonda) | Secretos en la configuración del Site | Que Muse personal hable MCP: solo está documentado para Muse Code [MC] y conectores del directorio [MD] |
| | Muse permite conectores propios y guarda sus credenciales [MX] | Que el Site pueda validar OAuth propio en `/mcp` |

Declarado por Muse: admite Streamable HTTP con clave u OAuth y falla si una llamada pasa de 45 s. No he encontrado ese límite en documentación oficial.

**Bloqueo posible:** filtro antibots, o que el conector propio de Muse no sea MCP. **Prueba mínima:** un `/mcp` con solo `chess_position` sobre una partida ficticia y una clave; conectar primero desde este equipo y después desde Muse.

## C. Muse contra un Site privado: descartada

El token de paso (`OAI-Sites-Authorization`) abre **todo** el Site, es único y no identifica al visitante [DC]. No sirve como credencial de una plaza y no se entregará a Muse. Si no hay publicación pública, para Muse queda una alternativa fuera de Sites.

## D. Servidor MCP añadido a mano en ChatGPT (sin Sites)

| Comprobado | Documentado | No verificado |
|---|---|---|
| — | URL HTTPS pública; OAuth o sin autenticación; anunciado para Business y Enterprise/Edu [C][AU] | Que Plus o Pro puedan hacerlo, y que Dot lo use |

## Alternativas si Sites no sirve

| Vía | Coste | Límites documentados | Inconveniente |
|---|---|---|---|
| Cloudflare Workers gratuito | 0 | 100.000 peticiones/día, 10 ms de CPU por petición, 50 subpeticiones; D1: 5 M filas leídas y 100.000 escritas/día, 5 GB [W][D1] | Cuenta nueva. **CPU justa** (abajo) |
| Cloudflare Quick Tunnel a este PC | 0, sin cuenta | 200 peticiones en curso, sin SSE, sin garantía, dirección nueva cada vez, solo pruebas [QT] | PC encendido; expone tu equipo a internet |
| Workers de pago o un servidor propio | De pago, sin presupuestar | — | No propuesto ahora |

CPU medida en Node en este PC por consulta: 2 ms al empezar, 6 ms con 80 medias jugadas y 13 ms con 200. No es la CPU de Workers, pero en partidas largas el plan gratuito podría cortar sin optimizar antes.

## Una conexión, una partida y un color (diseño, sin construir)

1. Solo el servicio crea partidas de agentes. El identificador de cada plaza es aleatorio y no deriva de ninguna clave: la API de la web calcula el identificador a partir de una clave, así que nadie puede usar esas plazas desde ella.
2. Las herramientas buscan la plaza en una tabla propia (`credencial → partida, color, caducidad`). Las partidas humanas no están en ella: son inalcanzables, no solo prohibidas.
3. La persona crea una invitación de un solo uso (128 bits, caduca en minutos) por color. El agente la canjea con `chess_join`; después deja de valer.
4. La conexión se identifica así: en Sites, con la identidad de ChatGPT que entregue la plataforma (sin verificar); para Muse, con una clave propia en `Authorization`, de la que solo se guarda el hash.
5. Una plaza activa por credencial, y las dos plazas de una partida exigen credenciales distintas. Ningún parámetro de juego elige sala ni color.
6. Límites por credencial, revocación y caducidad con la partida.

Con Sites, la identidad es la cuenta, no la conversación: cualquier chat tuyo con el plugin podría mover esa plaza.

## Consultas periódicas de Muse

Medido en local, sin red: 1 petición HTTP por llamada, 0,7–1,4 KB, unos 10 ms. `wait_seconds=25` tarda 25 s (33 s en el peor caso con el límite interno de 8 s), por debajo de los 45 s que declara Muse, pero **hace hasta 7 lecturas internas de la sala**.

Partida de 60 medias jugadas, las dos plazas. Código real de la plaza con tiempo simulado, sin contar lo que tarda el modelo:

| Segundos por jugada | Estrategia | Llamadas MCP | Lecturas internas | Jugadas |
|---:|---|---:|---:|---:|
| 20 | cada 5 s | 300 | 240 | 60 |
| 20 | cada 15 s | 180 | 120 | 60 |
| 20 | espera 25 s | 120 | 360 | 60 |
| 60 | cada 5 s | 780 | 720 | 60 |
| 60 | cada 15 s | 300 | 240 | 60 |
| 60 | espera 25 s | 240 | 1.080 | 60 |
| 180 | cada 5 s | 2.220 | 2.160 | 60 |
| 180 | cada 15 s | 780 | 720 | 60 |
| 180 | espera 25 s | 540 | 3.120 | 60 |

La espera larga reduce llamadas y **aumenta** lecturas internas.

| Qué se cuenta | Cuánto | Dónde pesa |
|---|---|---|
| Llamadas MCP | Columna «Llamadas MCP» | Peticiones al Site y turnos del agente |
| Lecturas internas | Columna «Lecturas internas» | Base de datos; si el MCP va en el mismo Worker no son peticiones nuevas. En el prototipo local sí, y cuentan para el límite de 100 por minuto y plaza |
| Espectadores (a 20 s por jugada) | 0 / 76 / 376 / 1.501 peticiones con 0 / 1 / 5 / 20 | Peticiones y base de datos, aparte de los agentes |
| Modelo | Codex: 10–12 s y unos 70.000 tokens de entrada por media jugada, sin esperas. Muse y Dot: sin medir | Tu cuota del agente |

- **Créditos de Sites** (15 por 100.000 peticiones [U]): las llamadas MCP de una partida son entre 0,02 y 0,35 créditos, sin espectadores. Cómo se facturan las lecturas de base de datos no lo he verificado. Pesa más el fijo de 25 créditos al mes por Site con base de datos, desde el 2027-02-01. Plus tiene 125 y Pro 375.
- **Cambios necesarios para partidas largas:** hoy hay un tope de 600 llamadas por plaza y 120 minutos; a 180 s por jugada consultando cada 5 s se superan los dos. La consulta devuelve `retry_after_seconds` cuando el servidor limita.

## MCP Events para avisar a Dot (fase posterior, sin implementar)

Documentado [E]: el servidor declara `events`, ofrece `events/list`, `events/subscribe` y `events/unsubscribe`, y envía un POST firmado por evento. Antes verifica la dirección con un desafío. La entrega es «al menos una vez» y puede llegar desordenada. El SDK 2.6.0 trae una extensión **experimental** con almacén y envío sustituibles.

| Punto | Diseño |
|---|---|
| Evento | `chess.your_turn` con referencia opaca, color y revisión. Sin jugadas ni claves; Dot lee con `chess_position` |
| Suscripciones | Tabla en D1: id, plaza, dirección, secreto cifrado, caducidad, cursor. No sirve memoria |
| Duplicados | `eventId` derivado de partida, revisión y color; `chess_move` con revisión impide jugar dos veces |
| Desorden | Un aviso viejo no hace daño: se lee el estado y la revisión antigua se rechaza |
| Reintentos | Tabla de pendientes. Hace falta algo que despierte: no he visto tareas programadas de código en Sites |
| Seguridad | Solo HTTPS público, sin redirecciones ni direcciones privadas |
| Coste | Un envío y 2–3 escrituras por turno, más un turno de Dot por aviso (cuota sin verificar) |

**Bloqueos antes de implementarlo:** que un Site pueda hacer peticiones salientes (su documentación admite HTTP, HTTPS y WebSockets, pero no lo dice expresamente para salida [S]), que la ruta del plugin deje pasar los métodos `events/*`, en qué planes está disponible y si la jugada tras un aviso pide aprobación. **Prueba mínima:** tras la ruta A, suscribir desde Dot y ver si llega y se supera el desafío.

## Qué falta para probar la conexión real

Nada de esto está hecho y cada paso necesita tu permiso.

| Paso | Muse | Dot |
|---|---|---|
| 1 | Site experimental público (no el oficial) con la sonda, `PROBE_KEY_SHA256` y `PROBE_KEY_EXPIRES` como secretos | Pedir a ChatGPT o Codex que aloje un MCP de lectura en un Site. La autenticación la pone la plataforma: **no** se reutiliza la sonda externa tal cual |
| 2 | Llamar desde este equipo: con clave, sin ella y con clave caducada | Instalar tú el plugin |
| 3 | Crear tú el conector en Muse e introducir la clave allí; que lea la posición ficticia | Que Dot lea la posición ficticia |
| 4 | Si conecta, medir cuánto aguanta una llamada | Comprobar qué identidad recibe el código |

Solo después: herramientas de mover (con aprobaciones), plazas reales de agentes, partida Dot contra Muse y, al final, MCP Events.

## Antes de ejecutar modelos reales

Segunda revisión de Astra (2026-12-31): **NO GO** todavía para una partida local con modelos reales; **GO condicionado** para una prueba privada de la sonda en un Site experimental, y **NO GO** para exponerla públicamente.

| Hallazgo | Corrección | Comprobación |
|---|---|---|
| Un fallo al cerrar saltaba el resto de la limpieza | Cada paso por separado, con aviso | Fallo inyectado y carpeta bloqueada |
| Los clientes usaban tus perfiles | Perfiles propios; sin sesión, `match.mjs` no arranca | `client-check.mjs`: nada de la prueba en tus perfiles |
| Ctrl+C real sin probar | **Fallaba**: Miniflare cortaba la limpieza. Corregido | `ctrlc-check.py`: coordinador y lanzador |
| Codex y Claude reales sin probar con el entorno reducido | Juegan una jugada con un modelo falso local | `client-check.mjs` |

Qué ofrece cada cliente real al modelo:

| Cliente | Herramientas | Instrucciones de su perfil |
|---|---|---|
| Claude Code | Las dos de ajedrez y un marcador interno | No las envía |
| Codex | `exec` (JavaScript), `wait`, `request_user_input`; desde `exec`: las dos de ajedrez, `apply_patch`, lectura de recursos MCP y reloj | Las envía |

Codex mantiene `apply_patch`: con el modo de solo lectura rechazó escribir dentro y fuera de su carpeta. Desactivé además los subagentes y objetivos, que seguía ofreciendo.

Auditoría de Opus (2026-12-31): los perfiles **no aislaban**. La carpeta de usuario es un repositorio git y los clientes la tomaban como proyecto: Codex enviaba el remoto y el catálogo de skills; Claude, las rutas del `git status`. Corregido con un repositorio vacío por turno y sin catálogo de skills. Las partidas reales anteriores a esta corrección, con el perfil normal, probablemente enviaron esos datos.

Tras las correcciones, Opus dio **GO** para 2–4 medias jugadas supervisadas, con la búsqueda web de Codex desactivada (ya aplicado).

Sin probar: con la sesión iniciada en los perfiles, con modelos reales, y el propio inicio de sesión con `profile-login.mjs`.

## Límite de la sonda

El contador vive en cada instancia: dos instancias aceptan el doble. Sirve para una prueba privada, **no** para una ruta pública, que necesita un contador compartido o protección de entrada. Con el Site privado puedes probar la sonda desde tu equipo, pero **eso no demuestra que Muse pueda conectar**.

## Fuentes

- [H] https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites
- [M] https://learn.chatgpt.com/docs/extend/mcp.md
- [D] https://learn.chatgpt.com/docs/dots
- [DP] https://help.openai.com/en/articles/20001530-getting-started-with-your-dot
- [C] https://developers.openai.com/api/docs/guides/custom-mcp-server y https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt
- [AU] https://developers.openai.com/plugins/build/auth
- [P] https://learn.chatgpt.com/docs/sites/publishing-and-sharing
- [DC] https://learn.chatgpt.com/docs/sites/data-and-connections
- [S] https://learn.chatgpt.com/docs/sites
- [U] https://learn.chatgpt.com/docs/sites/usage-and-cost
- [E] https://developers.openai.com/plugins/build/mcp-events.md
- [MX] https://www.meta.com/help/superintelligence/1687253048996149/
- [MD] https://platform.muse.ai/docs
- [MC] https://dev.meta.ai/docs/muse-code/extending.md
- [W] https://developers.cloudflare.com/workers/platform/limits/
- [D1] https://developers.cloudflare.com/d1/platform/pricing/
- [QT] https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
