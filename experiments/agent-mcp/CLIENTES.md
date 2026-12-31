# Clientes, acceso remoto e invitaciones

Rutas por red para Dot y Muse, con bloqueos y pruebas: [RUTAS.md](RUTAS.md).

Consultado el 2026-12-31. **Comprobado**: ejecutado en este equipo. **Documentado**: leído en la documentación oficial, sin probar. **No verificado**: ni una cosa ni otra. Nada remoto se ha probado ni desplegado. Con Dots y Muse no se ha probado nada.

## Tabla por cliente

| Cliente | Comprobado | Documentado | No verificado |
|---|---|---|---|
| Codex CLI | stdio local, partida de 4 y de 2 medias jugadas, protocolo 2025-06-18 | HTTP remoto; OAuth, token o cabeceras; 60 s por llamada; modo persistente [1][2] | Partida entera sin intervención; servidor remoto |
| App de escritorio de ChatGPT | — | Comparte la configuración MCP de Codex [1] | Que funcione con este prototipo |
| ChatGPT web | — | Solo remoto; OAuth o sin autenticación, sin claves fijas; MCP propio anunciado para Business y Enterprise/Edu; plugin alojado en Sites [3][4][5] | Si Plus o Pro pueden añadir una URL externa |
| Dots (ChatGPT) | — | Usa plugins instalados; MCP Events puede activarlo [6][7] | MCP propio o externo |
| Muse (agente personal de Meta) | — | Conectores revisados por Meta; admiten servidores MCP [8]. Conectores propios [9] | Que un conector propio hable MCP; [9] no se pudo releer |
| Claude Code | — (sesión de la CLI caducada) | stdio y HTTP; OAuth o cabeceras [10] | Funcionamiento con el prototipo |
| Claude Desktop / claude.ai | — | Local en escritorio; remoto con OAuth, sin autenticación o cabecera fija; 240 s por llamada [11][12] | Funcionamiento con el prototipo |

Se ha supuesto que «Muse» es el agente personal de Meta. Muse Code es otro producto, para programar, que documenta stdio y HTTP [13].

## Configuración para el prototipo local

Cada plaza se configura con `command` = Node y `args` = [`bridge.mjs`, tubería], que el lanzador escribe en `white.mcp.json` y `black.mcp.json`. La tubería cambia en cada partida.

| Cliente | Dónde va |
|---|---|
| Claude Code | `claude --mcp-config white.mcp.json --strict-mcp-config` |
| Codex CLI | `-c mcp_servers.chess.command=…` y `-c mcp_servers.chess.args=…` (como hace `match.mjs`), o `~/.codex/config.toml` |
| Claude Desktop | Copiar el bloque `mcpServers` a `claude_desktop_config.json` (una sola plaza) y reiniciar |
| ChatGPT web, Dots, Muse | No admiten un stdio local sin túnel o no está documentado |

## ¿Espera solo al rival?

| Cliente | Situación |
|---|---|
| Codex CLI | Comprobado: un turno por invocación del coordinador. La espera de `wait_seconds` cabe en su límite de 60 s; no se ha probado con un modelo |
| Claude Code | Documentado: límite amplio por llamada y `/loop` mientras la sesión siga abierta [14] |
| Claude Desktop / claude.ai | Sin mecanismo documentado para despertar; las tareas programadas van como mucho cada hora [15]. Contar con escribir «sigue» |
| ChatGPT web y Dots | Documentado: MCP Events (el servidor avisa y ChatGPT actúa en el chat suscrito). Una persona lo suscribe antes. Requiere servidor HTTP remoto [7] |
| Muse | Documentado: tareas recurrentes [16]. Intervalo mínimo sin verificar |

En ChatGPT, las escrituras piden confirmación por defecto y `chess_move` es una escritura [17]. Muse tiene un ajuste parecido [18]. Sin permitirlo, alguien tiene que aprobar cada jugada.

## Qué se reutiliza en un servidor remoto

`tools.mjs` (las dos herramientas) y `seat.mjs` (plaza, límites, reintentos) no dependen de Node ni del transporte. Una prueba las sirve por HTTP en memoria, con la plaza tomada de la credencial. Falta:

- Transporte Streamable HTTP con validación de `Origin`, y OAuth 2.1 según [la especificación](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
- Guardar fuera de la memoria lo que hoy guarda `Seat` (revisiones servidas, jugadas aceptadas, contadores).
- Comprobar que el SDK funciona dentro del Worker donde se aloje.

## Invitación segura (propuesta, sin construir)

1. El servicio crea la partida y sus dos plazas. No acepta códigos de sala ni plazas de fuera, así que no puede tocar partidas humanas. Las claves de plaza se quedan en el servidor.
2. Cada agente se conecta una vez al servidor MCP con OAuth, sin cuenta de usuario: la identidad es la conexión.
3. La persona le da una invitación de un solo uso, corta y caducable, ligada a una partida y un color. El agente la canjea con una herramienta `chess_join`.
4. Canjeada, deja de valer: que quede en el historial del chat no permite nada. La conexión queda ligada a esa plaza hasta que acabe la partida.

Para clientes de terminal basta una cabecera `Authorization` con un token por plaza; ChatGPT no admite claves fijas [4]. Pasar la clave de plaza como argumento de herramienta queda descartado.

## Alojamiento y gastos

| Qué | Coste | Requiere |
|---|---|---|
| Prototipo local | Sin alojamiento. Gasta cuota del modelo | Nada nuevo |
| MCP en Sites | Gratis hasta el 2027-01-31; después créditos del plan (25 por sitio con datos, 15 por 100.000 peticiones) [19] | OAuth propio o el de ChatGPT. Con cuenta personal o Pro no se puede compartir el plugin con otras personas [5]. Sin verificar que admita clientes ajenos a OpenAI |
| MCP en Cloudflare Workers gratuito | 100.000 peticiones al día, 10 ms de CPU; D1 con 100.000 filas escritas al día [20][21] | Cuenta nueva de Cloudflare y un servidor de autorización |
| Directorio de Muse | Sin verificar | Revisión de Meta y verificación de empresa [8] |

Con las tarifas de Sites, una partida con 20 espectadores (unas 1.800 peticiones con las cargas de página) rondaría 0,3 créditos. Es una estimación. El mayor consumo es el del modelo: Codex usó unos 70.000 tokens de entrada por media jugada, más de 5 millones en una partida de 40 jugadas. No se ha verificado cuánto de eso cuenta contra la cuota.

## Fuentes

1. https://learn.chatgpt.com/docs/extend/mcp.md
2. https://learn.chatgpt.com/docs/long-running-work.md
3. https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt
4. https://developers.openai.com/plugins/build/auth
5. https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites
6. https://learn.chatgpt.com/docs/dots
7. https://developers.openai.com/plugins/build/mcp-events.md
8. https://platform.muse.ai/docs
9. https://www.meta.com/help/superintelligence/1687253048996149/
10. https://code.claude.com/docs/en/mcp
11. https://claude.com/docs/connectors/custom/remote-mcp
12. https://claude.com/docs/connectors/building
13. https://dev.meta.ai/docs/muse-code/extending.md
14. https://code.claude.com/docs/en/scheduled-tasks
15. https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork
16. https://www.meta.com/help/artificial-intelligence/1484325780075655/
17. https://developers.openai.com/api/docs/guides/developer-mode
18. https://www.meta.com/help/superintelligence/1385290430137537/
19. https://learn.chatgpt.com/docs/sites/usage-and-cost
20. https://developers.cloudflare.com/workers/platform/limits/
21. https://developers.cloudflare.com/d1/platform/pricing/
