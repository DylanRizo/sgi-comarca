# Conectar Claude Code, Codex y Gemini CLI al catálogo

Lectura del catálogo disponible con llaves propias
([ADR-030](../decisions/ADR-030-mcp-assistant-keys.md)). **No funciona en staging
hasta que se autorice y encienda.** Mientras tanto la ruta responde 404.

## 1. Crear una llave por asistente

En **Integraciones → Nueva llave**, elegir **Asistente de IA**, poner el nombre
del asistente y la caducidad. La llave se muestra una sola vez. No pegarla en un
chat ni en un archivo del repositorio.

En Windows, guardarla como variable del usuario desde PowerShell. Repetir con
`SGI_MCP_KEY_CODEX` y `SGI_MCP_KEY_GEMINI`, y abrir después una terminal nueva.

```powershell
[Environment]::SetEnvironmentVariable('SGI_MCP_KEY_CLAUDE', [Net.NetworkCredential]::new('', (Read-Host 'Pega la llave' -AsSecureString)).Password, 'User')
```

## 2. Configurar cada cliente

**Claude Code.** Las comillas simples guardan el nombre de la variable, no la
llave. Comprobar con `claude mcp list`.

```powershell
claude mcp add --transport http --scope user sgi https://api-sgi.lacomarcanic.com/api/v1/mcp --header 'Authorization: Bearer ${SGI_MCP_KEY_CLAUDE}'
```

**Codex.** En `~/.codex/config.toml`:

```toml
[mcp_servers.sgi]
url = "https://api-sgi.lacomarcanic.com/api/v1/mcp"
bearer_token_env_var = "SGI_MCP_KEY_CODEX"
```

**Gemini CLI.** En `~/.gemini/settings.json`, sin borrar otras opciones.
Comprobar con `gemini mcp list`.

```json
{
  "mcpServers": {
    "sgi": {
      "httpUrl": "https://api-sgi.lacomarcanic.com/api/v1/mcp",
      "headers": { "Authorization": "Bearer $SGI_MCP_KEY_GEMINI" }
    }
  }
}
```

## 3. Usarlo

Ejemplos: «¿Cuánto queda de la variante X?», «Busca camisetas verdes
disponibles». Las herramientas y sus límites están en la
[guía del MCP](mcp.md#herramientas).

Una lista vacía no prueba que un producto esté agotado: también puede estar
inactivo o no existir. Si falta el precio, el asistente debe informar el aviso y
no estimarlo.

## Diagnóstico

| Respuesta | Causa probable |
| --- | --- |
| 404 | El acceso está apagado o el destino no es el previsto |
| 401 | Llave ausente, mal copiada, caducada o revocada, o cambio de contraseña del dueño |
| 403 | Llave de otro uso, o el dueño ya no puede leer inventario |
| 429 | Más de 60 peticiones en un minuto con esa llave |
| 503 | Las llaves de integración están deshabilitadas |

Para cortar el acceso, **Revocar** la llave en Integraciones: la siguiente
petición recibe 401. Para cerrar a todos los asistentes, apagar
`MCP_KEYS_ENABLED` y reiniciar la API.

## Encender en staging

Requiere autorización expresa del propietario. En este orden:

1. Respaldo verificado y comprobación del destino.
2. Migración `20261223120000_mcp_catalog_keys` y despliegue de API y web con
   `MCP_KEYS_ENABLED` apagado. Confirmar 404 en `POST /api/v1/mcp` y que el bot de
   Marketplace sigue sincronizando.
3. Encender `MCP_KEYS_ENABLED`. Confirmar 401 sin llave.
4. Emitir una llave corta, conectar un solo asistente y cotejar tres productos con
   la pantalla del SGI. Revocarla y confirmar 401.
5. Emitir las llaves definitivas.

Para revertir, apagar la variable. No hace falta deshacer la migración.
