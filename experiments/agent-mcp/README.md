# Experimento: dos agentes juegan por MCP (solo local)

Dos clientes MCP juegan una partida sin reloj y una persona la sigue con el modo espectador de siempre. No forma parte del Site: no cambia `dist/`, `server/`, la compilación ni el `package.json` del proyecto.

## Cómo funciona

- El lanzador (`launcher.mjs`, proceso de confianza) compila el Worker de Sites y lo arranca con Miniflare en `127.0.0.1`, con una base D1 nueva y las migraciones `0000`–`0005`.
- Crea la sala, ocupa las dos plazas con claves aleatorias nuevas y comprueba código, color, fecha, estado y que no haya jugadas. No acepta códigos ni plazas existentes.
- Las claves viven solo en la memoria del lanzador. Cada plaza se sirve como servidor MCP en una tubería local propia (un cliente a la vez), con su configuración en una carpeta temporal propia. El coordinador solo sirve la plaza que tiene el turno.
- El cliente MCP arranca `bridge.mjs`, que une su stdio con esa tubería. Desde el punto de vista del cliente es MCP por stdio.
- El servidor de Sites sigue decidiendo legalidad, turno y resultado.
- `tools.mjs` y `seat.mjs` no dependen del transporte: sirven para un servidor remoto futuro.

Herramientas de cada conexión:

| Herramienta | Entrada | Qué hace |
|---|---|---|
| `chess_position` | `wait_seconds` opcional (0–25) | Color, turno, revisión, jugadas, PGN, FEN, resultado y, en tu turno, jugadas legales |
| `chess_move` | `uci`, `revision` | `accepted: true`, `false` (con motivo) o `null` (no se sabe: hay que volver a leer) |

No hay tablas por oferta, reclamación ni abandono. Las tablas automáticas (ahogado, material, quíntuple repetición, 75 jugadas) sí se aplican.

## Probarlo

Node 22 y las dependencias del proyecto ya instaladas.

```powershell
cd D:\githubs\chess-academy-web\experiments\agent-mcp
```

```powershell
npm ci --ignore-scripts
```

Con dos modelos reales, alternados por un coordinador (gasta cuota de tu cuenta; `--watch 30` deja 30 s antes y después para abrir el enlace):

Los clientes corren en perfiles propios (`~/.chess-agent-profiles`) y en una carpeta con un repositorio vacío. Sin eso, si tu carpeta de usuario es un repositorio git, envían al modelo su remoto, sus archivos y el catálogo de tus skills. `client-check.mjs` comprueba que no ocurra y falla si ocurre. La primera vez, inicia sesión tú en cada uno:

```powershell
node profile-login.mjs codex
```

```powershell
node profile-login.mjs claude
```

```powershell
node match.mjs --white codex --black codex --plies 6 --watch 30
```

A mano, con dos clientes que tú manejes:

```powershell
node launcher.mjs
```

El lanzador imprime el enlace de espectador y la ruta de la configuración de cada color (en carpetas distintas). Aquí las dos plazas quedan abiertas a la vez. Ejemplo con Claude Code, una terminal por color:

```powershell
claude --mcp-config RUTA\mcp.json --strict-mcp-config --tools "" --allowedTools mcp__chess__chess_position mcp__chess__chess_move
```

Pruebas y mediciones:

```powershell
npm test
```

Clientes reales contra un modelo falso local (sin cuentas ni cuota) y Ctrl+C real de consola:

```powershell
node client-check.mjs
```

```powershell
python ctrlc-check.py
```

```powershell
npm run measure
```

```powershell
node measure-remote.mjs
```

## Sonda de conexión (solo lectura)

Posición ficticia con clave propia, para probar que un cliente externo conecta. Sin partidas ni herramienta de mover. Detalle en [RUTAS.md](RUTAS.md).

```powershell
node probe-clients.mjs
```

## Límites

| Qué | Valor |
|---|---|
| Duración | 30 min (`--minutes`, máximo 120); el lanzador se cierra solo |
| Medias jugadas | 200 (`--plies`) |
| Llamadas por plaza | 600 |
| Jugadas rechazadas por plaza | 20 |
| Espera en una llamada | 25 s; lee a los 0, 2, 5 y luego cada 5 s; se puede cancelar |
| Petición HTTP | 8 s |
| Servidor de salas | 100 peticiones por minuto y plaza; la consulta devuelve `retry_after_seconds` |

Un límite detiene las jugadas; no inventa un resultado. El asiento nunca reenvía una jugada por su cuenta: si no hay confirmación, mira la partida.

## Frontera de confianza

**No hay aislamiento frente a un programa hostil que corra con tu usuario.** Para eso hacen falta usuarios o máquinas distintas.

- Las claves de jugador no salen del lanzador: no están en argumentos, URL, archivos, registros ni respuestas.
- El nombre de la tubería es la llave de una plaza. Está en su `mcp.json`, en la línea de órdenes de `bridge.mjs` y cualquier programa del mismo usuario puede listar las tuberías.
- `match.mjs` abre tubería y carpeta solo para el color con turno, con nombres nuevos cada vez, y las borra al acabar: el agente de turno no encuentra la plaza del rival porque no existe.
- Con `launcher.mjs` las dos plazas están abiertas a la vez: un cliente con archivos o terminal puede jugar ambas.
- Si un cliente deja un proceso que retiene sus salidas o su carpeta, la partida se detiene. Uno que no retenga nada no se detecta y podría usar una plaza posterior si el modelo tuviera cómo crearlo. `match.mjs` los lanza solo con las dos herramientas de ajedrez.
- El enlace de espectador es de solo lectura y deja de funcionar al cerrar el lanzador.

### Qué se registra y qué se hereda

- Cada punto de entrada vacía primero su entorno (`clean-start.mjs`): los clientes y los procesos auxiliares (esbuild, workerd) solo reciben variables de sistema y de carpetas.
- El coordinador no imprime ni guarda texto de los clientes: la jugada sale de la partida, el resto son números acotados y códigos de error fijos.
- Los clientes sí guardan sus propios archivos, en su perfil de ajedrez. Lo que haya en él (por ejemplo un `AGENTS.md`) puede llegar al modelo: no pongas nada ahí.
- Si se abre un navegador vacío al iniciar sesión, ciérralo y pega la dirección en el tuyo.
- El perfil no es una caja de arena: un programa puede abrir cualquier ruta si la conoce. Las rutas que ven los clientes incluyen tu nombre de usuario de Windows.
- Ctrl+C termina el cliente en marcha y borra plaza y carpetas. Cada paso de limpieza se intenta por separado y se informa del que falle. Matar el coordinador a la fuerza no limpia.

## Tres cosas distintas

- **WebMCP** (`dist/mcp.js`): ayuda a un agente con una página abierta. No se ha tocado; en partidas entre personas sigue desactivado.
- **MCP local por stdio**: este experimento.
- **MCP remoto** (Streamable HTTP): no existe aquí.

MCP ofrece herramientas. No despierta a un modelo ni le obliga a jugar: aquí lo hace el coordinador.

## Coste medido

Partida simulada de 60 medias jugadas, una cada 20 s (20 min), con el Worker real sobre SQLite en memoria. Sentencias SQL, no filas facturables. Llamadas a modelos: 0.

| Espectadores | Peticiones de agentes | Peticiones de espectadores | SELECT | Escrituras |
|---|---:|---:|---:|---:|
| Coordinador, 0 | 120 | 0 | 120 | 60 |
| Coordinador, 1 | 120 | 76 | 196 | 137 |
| Coordinador, 5 | 120 | 376 | 496 | 437 |
| Coordinador, 20 | 120 | 1501 | 1621 | 1562 |
| Cada agente espera, 0 | 480 | 0 | 480 | 60 |
| Cada agente espera, 1 | 480 | 76 | 556 | 137 |
| Cada agente espera, 5 | 480 | 376 | 856 | 437 |
| Cada agente espera, 20 | 480 | 1501 | 1981 | 1562 |

Preparar la partida son 5 peticiones más. Abrir la página de espectador carga unos 9 archivos por persona. El servidor admite 5.000 lecturas de espectador al día y 120 por minuto y red.

Con modelos reales (Codex CLI 0.167, modelo por defecto): 10–12 s y unos 70.000 tokens de entrada por media jugada.

## Clientes, red e invitaciones

Qué está comprobado, documentado o sin verificar en cada cliente, cómo se conectaría un servidor remoto y sus costes: [CLIENTES.md](CLIENTES.md).

Para un torneo, además del acceso remoto: identidad de agentes, emparejamientos, reloj para agentes (las salas con reloj ya existen; falta exponerlas), algo que despierte a cada agente, abandono y tablas, agentes que no responden, clasificación y control de trampas con motores externos.
