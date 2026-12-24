# ADR-030 — Llaves para asistentes de IA en la terminal

## Estado

`ACCEPTED_FOR_IMPLEMENTATION`. El 2026-12-23 el propietario eligió empezar por
Claude Code, Codex y Gemini CLI con una llave por asistente y dejar las apps web
para una fase posterior. Autoriza código, migración reproducible y pruebas
locales.

El mismo día autorizó fusionar, migrar y desplegar en staging con el acceso apagado,
y después encender `MCP_KEYS_ENABLED`. `REQUIRES_HUMAN_APPROVAL` para emitir llaves reales. Producción sigue bloqueada.

## Contexto

[ADR-026](ADR-026-mcp.md) dejó dos accesos de ensayo. El de ChatGPT dura diez
minutos dentro de ventanas de una hora. El local aceptaba una sola llave, elegida
por UUID en la configuración, y solo desde la misma máquina. Ninguno sirve para
el trabajo diario.

Los tres clientes de terminal envían una cabecera `Authorization` a un servidor
MCP remoto, así que no necesitan OAuth ni rutas públicas nuevas.

## Decisión

- Se añade el uso `mcp.catalog.read` a las llaves de
  [ADR-017](ADR-017-integration-keys-read-only.md). Conservan lo demás: secreto
  visible una vez, solo SHA-256 en la base, caducidad de 1 a 90 días, revocación
  inmediata, 60 peticiones por minuto e invalidación si el dueño pierde
  `inventory.read`, se desactiva o cambia su contraseña.
- **Cada llave tiene un solo uso.** La de asistente recibe 403 en
  `GET /integrations/catalog` y en la sincronización del bot. Las llaves del
  publicador y del bot reciben 403 en el MCP. La base impone la regla.
- Se emite una llave por asistente desde **Integraciones**. Así cada uno tiene su
  límite, su auditoría y su revocación. El nombre es una etiqueta: quien posea la
  llave actúa con ella.
- `POST /api/v1/mcp` acepta cualquier llave vigente de ese uso. Sustituye al modo
  de UUID único, y `MCP_LOCAL_CATALOG_KEY_ID` deja de existir. Otros métodos
  responden 405 con `Allow: POST`, que los clientes interpretan como «sin flujo
  de eventos».
- Las herramientas y los cinco campos son los de ADR-026: código, nombre, cantidad
  total, precio de venta y aviso de precio. Sin costos, bodegas, clientes ni
  finanzas, y sin escritura.
- `MCP_KEYS_ENABLED` está apagado por defecto y exige además
  `INTEGRATION_KEYS_ENABLED`. Solo abre en dos destinos: esta máquina con base y
  API en loopback, o el servicio de staging cuando coinciden el origen de Render,
  el origen público, el rol, la base y TLS `verify-full`. En cualquier otro caso
  la ruta responde 404. Se admiten la base principal del piloto y la de
  contingencia, cada una con su propio rol. Si staging cambia de base, hay que
  actualizar `staging-target.ts` o el acceso quedará cerrado.
- Se rechazan `Origin` y cookies: no es una ruta para navegadores.

## Cambio respecto de ADR-026

El acceso de ChatGPT conserva ventana, lector único y duración. Las llaves de
asistente **no usan ventana**: leen todo el catálogo disponible hasta su
caducidad o revocación. Es la diferencia que el propietario debe aceptar al
autorizar staging. ChatGPT ya no exige la ausencia del UUID local, porque ese
ajuste se eliminó.

## Datos persistentes

La migración `20261223120000_mcp_catalog_keys` solo reemplaza la restricción
`integration_keys_purpose_check`. No cambia filas, tablas ni permisos. Las llaves
existentes siguen siendo válidas. El código anterior responde 403 a una llave de
asistente, así que se puede volver a la versión previa sin revertir la migración.

## Productos por reponer — 2026-12-24

El propietario aprobó una cuarta herramienta de solo lectura para las llaves de
asistente, `get_restock_candidates`, con las unidades vendidas por producto.

- Devuelve código, nombre, estado, cantidad total, mínimo y unidades vendidas en 30
  días. Sin importes, costos, clientes, vendedores ni bodegas.
- Estados: `OUT` tuvo existencias y se agotó, `LOW` está en su mínimo o por debajo y
  `NEVER_STOCKED` nunca tuvo saldo. Este último solo aparece si se pide.
- Las unidades exigen que el dueño de la llave tenga `sales.read`, revisado en cada
  consulta. Sin ese permiso el campo es nulo y las ventas no influyen en el orden.
- Cuenta ventas completadas por fecha de negocio, 30 días de Managua incluido hoy, igual
  que la analítica. Primero salen las más vendidas y luego las de menor cantidad.
- Compara el total de todas las bodegas con el mínimo del producto. El tablero compara
  cada bodega por separado, así que sus números pueden diferir.
- Las llaves ya emitidas la reciben al desplegar. **ChatGPT no**: conserva las tres
  herramientas y los cinco campos de ADR-026.

Sin migraciones, permisos ni variables nuevas.

## Consecuencias

- Los datos consultados llegan al proveedor de cada asistente (Anthropic, OpenAI
  o Google) según las condiciones de la cuenta usada.
- Una llave filtrada permite leer cantidades, precios de venta y unidades vendidas en
  30 días hasta revocarla.
  Se guarda en una variable de entorno, nunca en un archivo del repositorio.
- Las apps web de Claude, ChatGPT y Gemini necesitan OAuth para varios clientes y
  conexiones persistentes. Requieren otra decisión.
  Actualización del 2026-12-23: el conector propio de Claude admite una llave fija y ya
  funciona con este acceso. ChatGPT y Gemini están por comprobar.

Ver la [guía de conexión](../integrations/mcp-assistants.md).
