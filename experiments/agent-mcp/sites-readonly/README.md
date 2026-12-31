# Prueba privada de lectura para Sites

Adaptación local de `probeServer`: responde únicamente en `POST /mcp` con
`chess_position` y una posición ficticia. Ninguna ruta conecta con partidas,
plazas, credenciales de jugador ni servicios externos. `/mcp-externo` no existe.

La autenticación no se simula en el Worker: debe hacerla Sites antes de
reenviar la petición. El archivo, por sí solo, no debe exponerse directamente.
Todavía no hay Site creado ni despliegue; no se ha verificado acceso anónimo.

Para comprobar la adaptación local, desde esta carpeta:

```powershell
node build.mjs
node --test worker.test.mjs
```

Un Site posterior necesita su propio manifiesto con `capabilities: ["mcp"]`,
autenticación de plataforma y audiencia privada confirmada. La compilación de
esta carpeta no modifica la versión de producción de la academia.
