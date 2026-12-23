# ADR-026 — Consultas de catálogo desde agentes mediante MCP

Fecha inicial 2026-12-16. Piloto HTTPS de ChatGPT aprobado para ensayo aislado con datos sintéticos. El acceso a información operativa queda fuera del alcance.

> El acceso local con una llave fija por UUID fue reemplazado por
> [ADR-030](ADR-030-mcp-assistant-keys.md) (2026-12-23). El flujo de ChatGPT sigue vigente.

## Propósito

Un agente comercial necesita encontrar una variante, comprobar la cantidad disponible y saber si existe un precio que pueda comunicar. El primer caso se puede verificar con datos sintéticos y sin depender del CRM. El SGI conserva la autoridad sobre los saldos, la autorización y los efectos de cada operación.

## Diseño del piloto

- Un módulo NestJS recibe solicitudes MCP por Streamable HTTP en `POST /api/v1/mcp`. El servidor y su contexto duran una petición. Se usa el [SDK oficial de TypeScript](https://github.com/modelcontextprotocol/typescript-sdk) para validar y servir el protocolo. `@modelcontextprotocol/server` 2.5.0 y `@modelcontextprotocol/node` 2.1.2 implementan el servidor y la adaptación HTTP. Zod 4.6.7 valida los contratos. `@modelcontextprotocol/client` 2.5.0 solo se instala para pruebas.
- Se exige una llave local de catálogo exclusiva para este ensayo, seleccionada por UUID en la configuración del proceso. Debe cumplir [ADR-017](ADR-017-integration-keys-read-only.md), incluido el permiso efectivo `inventory.read` de su propietario. La llave conserva su acceso original al catálogo REST. La selección explícita limita el acceso al MCP. No se reutilizan secretos de Alexa o Marketplace.
- Una conexión corresponde a una llave. Quien posea la misma llave comparte identidad. El nombre declarado por el cliente o el mensaje del agente no identifican a una persona ni habilitan herramientas. El piloto no separa a varios asistentes que compartan credenciales.
- La ruta es privada. Los controles HTTP globales validan Host. Una guarda local exige una conexión directa desde la propia máquina, configuración local, entorno de desarrollo o prueba y ausencia de cookies y Origin. La guarda de integraciones verifica el portador, la vigencia, el usuario, su credencial y sus permisos en cada solicitud. Cada solicitud autorizada consume la cuota de ADR-017, incluido el descubrimiento.
- El adaptador solo utiliza el catálogo de integraciones, que delega en Inventario. El filtro de código exacto se aplica antes de paginar. Las proyecciones excluyen costos, bodegas, identificadores internos, descripciones, clientes, vínculos y notas. Un precio ausente, mixto o en revisión se devuelve como nulo con su motivo.
- Las lecturas actualizan el límite de solicitudes y, al consultar datos, el último uso y la auditoría técnica. Cada consulta de herramienta registra propietario, llave, fecha, nombre fijo de la herramienta, página y cantidad de resultados. Una falla de auditoría impide devolver productos. El texto de búsqueda, el portador, los argumentos y los resultados no se guardan en el evento.
- El módulo carece de herramientas de escritura, SQL libre, peticiones HTTP arbitrarias, acceso a otros dominios o control del bot. Sin cambios de esquema, permisos, concesiones ni rutas públicas.

## Decisión del 16 de diciembre de 2026 para ChatGPT

El responsable aprobó preparar las tres rutas públicas siguientes en código, desactivadas por defecto y sin desplegar. También aprobó el consentimiento desde una sesión del SGI, la revocación, hasta diez minutos de lectura y cinco campos de los productos disponibles. Son código, nombre, cantidad total, precio de venta y aviso de precio. Este alcance no autoriza nuevas rutas públicas en producción.

| Método y ruta con `PublicRoute` | Propósito |
| --- | --- |
| `GET /.well-known/oauth-protected-resource/api/v1/mcp/chatgpt` | Descubrimiento del recurso protegido y del emisor |
| `GET /.well-known/oauth-authorization-server` | Descubrimiento de la autorización, el intercambio y PKCE |
| `POST /api/v1/mcp/chatgpt/token` | Canje de un código con PKCE desde servidor, sin cookies |

La [guía oficial de autenticación de OpenAI](https://developers.openai.com/plugins/build/auth) y la [especificación de autorización MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization) orientan el contrato de prueba. ChatGPT es el primer cliente. Su [documento de cliente](https://chatgpt.com/oauth/client.json) se consulta en la dirección fija, sin redirecciones ni datos del SGI. Se verifica que admita el retorno estable, el código de autorización y el método público `none`. La respuesta de autorización incluye `iss` y devuelve el `state` del solicitante, incluso al rechazar. CIMD y PKCE no prueban por sí solos la identidad de red de quien presenta un token.

- `/account/chatgpt` requiere iniciar sesión. El usuario recibe una explicación visible y toma una decisión explícita. La API exige origen autorizado, sesión vigente, CSRF y permiso efectivo `inventory.read`. La aprobación reemplaza la conexión anterior del usuario. El rechazo deja cualquier conexión anterior intacta.
- El código de un uso caduca al minuto. El intercambio verifica cliente, retorno, recurso exacto y prueba PKCE S256. El servidor solo acepta el alcance `mcp.catalog.read`. El acceso opaco vence a los 600 segundos del canje. No hay renovación, registro dinámico ni credencial permanente. La sesión del usuario nunca se envía al asistente.
- La conexión se vincula al usuario y a su sesión original. Se comprueban la cuenta activa, la sesión y el permiso vigente en cada solicitud y antes de devolver resultados. Las llamadas MCP no renuevan la sesión del SGI. `Mi cuenta` permite revocar la conexión propia incluso cuando ya no se puede leer el inventario.
- `POST /api/v1/mcp/chatgpt` requiere portador OAuth. Solo anuncia las tres herramientas de catálogo. El prototipo local de `/api/v1/mcp` conserva su llave y sus restricciones. El nuevo flujo es independiente de las llaves, de Alexa y de Marketplace.
- Para un solo proceso de ensayo se mantienen resúmenes SHA-256 en memoria con límites de 100 conexiones y 60 solicitudes por minuto por conexión. Reiniciar el proceso invalida los códigos y accesos. El SGI registra decisiones, canje, revocación y consultas sin guardar credenciales, búsquedas ni resultados en la auditoría.

## Aprobación del piloto HTTPS aislado

Después de las pruebas locales, el responsable aprobó el despliegue de prueba por HTTPS con datos sintéticos y la comprobación de la conexión privada en ChatGPT. Se verificaron la opción «Agregar servidor MCP personalizado» con OAuth en la cuenta y los valores del documento público de cliente de ChatGPT. No se autorizó acceso a staging, producción ni datos del negocio. Esta decisión tampoco incluye publicar un complemento para otros usuarios, contratar infraestructura de pago o subir el repositorio.

El responsable autorizó por separado dos ventanas de Cloudflare Quick Tunnel de hasta 60 minutos cada una, sin costo y solo para el flujo de prueba con información ficticia. Cloudflare procesó el tráfico HTTPS. La pasarela temporal limitó el tráfico al recurso MCP de ChatGPT, su autorización y los recursos necesarios para la sesión sintética. El inicio de sesión exigió una prueba de un solo uso generada localmente. La base de datos y el resto de la API quedaron fuera. La primera ventana terminó automáticamente y la segunda se cerró al comprobar la revocación. Ambas autorizaciones se agotaron el 16 de diciembre de 2026.

## Continuidad del ensayo con un origen estable

El 17 de diciembre de 2026 el responsable autorizó avanzar con un origen HTTPS estable para el mismo catálogo ficticio. El [procedimiento de despliegue](../deployment/mcp-catalog-lab.md) propone un servicio aislado de una sola instancia, una base local desechable y un lector exclusivo del ensayo. Esta autorización conserva el alcance de lectura, consentimiento, caducidad y revocación.

Ese mismo día el responsable autorizó commit y push a la rama pública `codex/mcp-foundation` solo para el MCP, sus pruebas, documentación y verificación de la imagen en un ejecutor Linux estándar de GitHub Actions. También confirmó el espacio de Render para consultar los recursos y el margen gratuito.

## Ventana en Render del 17 de diciembre de 2026

Después de verificar la imagen y el margen de uso, el responsable aprobó un único ensayo de hasta una hora en Render. La autorización cubre crear y suspender exclusivamente `sgi-comarca-mcp-lab`, con una instancia gratuita, HTTPS del proveedor, despliegues automáticos desactivados y datos ficticios. La ventana incluye la construcción y termina como máximo a las 16:36:48 de Managua. Al cerrar, comprobar que el recurso deja de responder y retirar la clave temporal. No se autoriza reanudarlo pasado el plazo, publicar la imagen en un registro público, fusionar, cambiar otros servicios, adquirir capacidad de pago ni vincular datos operativos.

## Segunda ventana de Render y cliente real

El 17 de diciembre de 2026 el responsable autorizó otra ventana de hasta una hora en el mismo servicio gratuito de Render para probar el MCP directamente desde su ChatGPT con datos ficticios. El plazo comenzó a las 21:54:08 de Managua y termina como máximo a las 22:54:08. El registro privado se limita al catálogo del ensayo. Cada autorización de lectura caduca a los diez minutos y puede revocarse antes desde Mi cuenta. Continúan fuera del alcance el catálogo operativo, otros servicios, cualquier gasto y una conexión permanente. Al terminar se suspende el laboratorio.

La autorización se agotó el 17 a las 22:54:08. La [suspensión tardía](../handoff/CURRENT_STATE.md#arranque-en-frío-y-suspensión-tardía-del-laboratorio) del 18 fue un incumplimiento del plazo. No se concedió prórroga.

## Reconexión en un túnel temporal

El 18 de diciembre de 2026 el responsable autorizó una ventana adicional de
Cloudflare Quick Tunnel de hasta 60 minutos para comprobar la reconexión
desde ChatGPT. Solo se admite el catálogo ficticio del laboratorio y un
complemento privado temporal. El tiempo se cuenta desde el inicio del túnel.
El proceso local controla el cierre. Mantener Render suspendido y excluir
staging, las bases operativas y cualquier dato real.

La ventana se consumió el 18 de diciembre entre las 19:01:45 y las
19:22:09 de Managua. Se ordenó el cierre una vez comprobada la segunda
revocación. El [registro del ensayo](../handoff/CURRENT_STATE.md#reconexión-desde-chatgpt-con-un-túnel-temporal)
distingue el reinicio real del proceso local de la demora simulada.
Otra exposición requiere autorización específica.

## Preparación del piloto de inventario del 19 de diciembre de 2026

El responsable autorizó preparar el acceso de solo lectura al inventario
real. En esa primera fase se bloqueó producción y toda base externa. Se
implementaron controles locales para limitar OAuth a un lector identificado
y a códigos de producto concretos. Las tres herramientas del ensayo
completo siguen disponibles en el laboratorio sintético. Ver
[alcance y verificación](../integrations/mcp-inventory-pilot.md).

La autorización inicial de preparación local excluyó conexiones operativas,
concesiones, cambios en staging y publicación de servicios.

## Selección aprobada el 19 de diciembre de 2026

El responsable aprobó el piloto por código exacto para cinco variantes y
autorizó elegir automáticamente las primeras cinco activas con stock en
orden ascendente de código. Se aplicó el criterio una vez en una lectura
de staging el día 20, hora de Managua. El alcance se fija por código.
Queda excluido ampliar la lista, sustituir productos automáticamente o
permitir que ChatGPT explore el resto del catálogo.

## Lector de staging aprobado el 20 de diciembre de 2026

El responsable autorizó dar de alta un lector dedicado en staging y
concederle únicamente `inventory.read`. Se verificó el alta pendiente
de activación, sin roles y con esa única concesión directa. El límite de
cinco variantes se aplica en el MCP. El permiso del SGI permite leer el
inventario general desde una sesión interactiva. La autorización no cubre
emitir invitaciones, activar la cuenta ni compartir datos con ChatGPT.

En una decisión posterior del mismo día el responsable autorizó emitir
una invitación de activación para ese lector. Se verificó la emisión.
El titular define la contraseña y completa la activación en privado.
El acceso de ChatGPT al inventario real sigue pendiente de aprobación.

## Opción de staging en revisión

Se preparó localmente una [ventana limitada para staging](../integrations/mcp-inventory-pilot.md#condiciones-para-una-ventana-autorizada).
Permanece apagada por defecto. Esta propuesta técnica no autoriza
despliegues, aperturas, cambios de configuración ni entrega de datos.
El laboratorio continúa limitado a datos ficticios y PostgreSQL local.

## Decisiones posteriores

`REQUIRES_HUMAN_APPROVAL` para abrir otro túnel de terceros, publicar un dominio permanente, ampliar el despliegue o consultar datos reales. Antes de aceptar el consentimiento remoto hay que verificar el emisor y el retorno exactos que presenta ChatGPT, proteger las rutas contra abuso y revisar el manejo de registros en el proxy. Una instalación con varias réplicas necesitaría una estrategia compartida de caducidad y revocación. Producción permanece bloqueada.

La consulta de bodegas, alertas, analítica, CRM y finanzas necesita una revisión de permisos y proyecciones por herramienta. La preparación y ejecución de operaciones requiere una decisión independiente sobre aprobación humana autenticada, vinculación al contenido, caducidad, revalidación, idempotencia y auditoría. Cada cambio de staging requiere su propia autorización, verificación del destino y respaldo cuando corresponda.

Ver [guía y pruebas del piloto](../integrations/mcp.md).
