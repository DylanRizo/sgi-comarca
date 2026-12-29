# Conectar Claude Code, Codex y Gemini CLI al catálogo

Lectura del catálogo disponible con llaves propias
([ADR-030](../decisions/ADR-030-mcp-assistant-keys.md)). Está encendido en
staging desde el 2026-12-23, en uso desde Claude Code en la nube y el chat de Claude.

## 1. Crear una llave por asistente

En **Integraciones → Nueva llave**, elegir **Asistente de IA**, poner el nombre
del asistente y la caducidad. La llave se muestra una sola vez. No pegarla en un
chat ni en un archivo del repositorio.

Para consultar también ventas, gastos, ganancias, dinero disponible y cierres, elegir
**Asistente con finanzas** ([ADR-031](../decisions/ADR-031-mcp-finance-read.md)). Esa llave
incluye el catálogo. Usarla solo donde esos datos deban verse.

**Asistente que registra finanzas** ([ADR-032](../decisions/ADR-032-mcp-finance-write.md))
además registra a nombre del dueño, y lo registrado no se puede borrar. Caduca en 30 días
como máximo. Usarla solo en un cliente que pida aprobar cada registro, nunca en uno
configurado para permitir siempre.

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

**Claude Code en la nube (también desde el celular).** Guardar la llave como secreto de
red del entorno para `api-sgi.lacomarcanic.com`, con encabezado `Authorization` y prefijo
`Bearer`. El proxy la agrega a cada petición: no hay que leerla ni escribirla en ningún
archivo. La sesión consulta el MCP por HTTP, sin instalar un cliente:

```bash
curl -s -X POST https://api-sgi.lacomarcanic.com/api/v1/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_products","arguments":{"query":"falda"}}}'
```

**Chat de Claude (web y app).** No necesita OAuth. En `claude.ai/customize/connectors`,
**Add custom connector** con la URL del MCP, **Sign-in method: API key** y **Send as:
Authorization: Bearer**. Activarlo en cada chat desde **+ → Conectores**. Para cambiar la
llave hay que quitar el conector y agregarlo de nuevo
([documentación](https://claude.com/docs/connectors/custom/add-unlisted)).

## 3. Usarlo

Ejemplos: «¿Cuánto queda de la variante X?», «Busca camisetas verdes
disponibles», «¿Qué debería reponer primero?». Las herramientas y sus límites están en la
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

## Liberación apagada — 2026-12-23

El propietario autorizó los pasos 1 y 2. No se autorizó encender ni emitir llaves.

- **Destino:** la base creada el 2026-12-22, identificada por su contenido y no por el
  nombre del proyecto en Neon.
- **Copia de retorno:** rama `checkpoint-pre-mcp-keys-2026-12-23`, con los mismos
  conteos y las mismas llaves que la principal. Vive en el mismo proyecto de Neon: no
  es un respaldo externo.
- **Migración:** en una transacción, con la huella SHA-256 del archivo comprobada y
  registrada. Las ventas, productos, movimientos, unidades y llaves quedaron iguales.
  No se ensayó antes en otra rama de Neon; sí en local con llaves previas.
- **Despliegue:** API a las 05:36 UTC y web a las 05:45 UTC, en `721157c`. `health` y
  `ready` en 200, rutas privadas en 401, páginas principales en 200, `POST /api/v1/mcp`
  en 404 y ningún error de la API en los minutos posteriores a su despliegue.
- **Bot de Marketplace:** sincronizó a las 06:04 UTC contra la API nueva, en su hora
  prevista, y el pulso avanzó en la base.
- **CI:** una prueba que compara tiempos de inicio de sesión falló en una de las dos
  ejecuciones del mismo commit (940 ms, límite 500) y pasó al repetirla.
- **Control de destino:** el código desplegado no reconocía la base principal. Se
  corrigió en #57 y se desplegó en la API con #58 (`0316415`, 06:23 UTC), todavía apagado.

## Encendido — 2026-12-23

El propietario autorizó el paso 3. `MCP_KEYS_ENABLED` se agregó en la API a las 06:34 UTC
y quedó activa a las 06:36 UTC, sin cambiar otras variables.

- `POST /api/v1/mcp` responde 401 sin llave y con una llave inventada, y 403 con `Origin`
  o cookies. Esto confirma que la conexión configurada cumple el control de destino.
- Ninguna de las 7 llaves existentes tiene `mcp.catalog.read`. El acceso de ChatGPT sigue
  en 404. `health` y `ready` en 200 y ningún error en los registros.
- **Prueba con llave (paso 4):** el propietario emitió una llave de un día y la guardó
  como secreto de red de su entorno de Claude Code en la nube, sin pasar por el chat. El
  catálogo completo coincidió con la base en número de productos y unidades. El
  propietario cotejó código, cantidad y precio de tres productos con la pantalla.
- **Revocación:** 401 en la primera petición posterior, unos segundos después. Las otras
  7 llaves no cambiaron.
- **Llave definitiva de la nube (paso 5, parcial):** el propietario emitió «Claude nube»,
  vigente hasta el 2027-03-23, y la guardó como secreto de red. Leyó el catálogo completo.
  Dos intentos anteriores con el mismo nombre quedaron revocados sin usarse.
- **Conector de Claude:** el propietario lo agregó con la llave «Claude chat». Conectó con
  200 y una consulta de existencias devolvió el dato esperado. El último uso de una llave
  solo cambia al consultar productos, no al conectarse.
- Pendiente: las consultas de «Claude nube» se hicieron con peticiones HTTP directas; falta
  emitir las llaves de los clientes de terminal y probar con datos reales los clientes Claude Code, Codex y Gemini CLI.
