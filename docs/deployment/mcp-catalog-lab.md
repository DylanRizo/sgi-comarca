# Laboratorio HTTPS de catálogo para ChatGPT

**Ensayo del 17 de diciembre de 2026.** Tras verificar el flujo por HTTPS local y la imagen [en Linux](https://github.com/DylanRizo/sgi-comarca/actions/runs/50156541542), se autorizó una única ventana de hasta una hora con la revisión `fc161fc`. Se usó un lector temporal exclusivo del ensayo y se interceptó el retorno OAuth en el cliente de prueba local. Las consultas reales desde ChatGPT del 16 de diciembre correspondieron a los túneles ya cerrados. Ver [resultados y alcance](../handoff/CURRENT_STATE.md).

**Primer cierre verificado.** El laboratorio quedó suspendido el 17 de diciembre a las 16:35:22 de Managua. La dirección asignada al servicio no ofrece el MCP mientras esté suspendido. La autorización de esa ventana terminó.

**Segunda ventana con autorización independiente.** Tras comprobar las cuotas, la revisión y el estado suspendido, la ventana comenzó a las 21:54:08 de Managua. Se rotó la credencial del lector y se reanudó el mismo servicio para una prueba directa desde ChatGPT. El consentimiento se hizo en el SGI del laboratorio y el canje se completó en ChatGPT. Ver [resultados de la prueba directa](../handoff/CURRENT_STATE.md).

**Cierre fuera de plazo.** El límite era el 17 de diciembre a las 22:54:08 de Managua. Render confirmó la suspensión el 18 a las 14:33:35. El último proceso se detuvo a las 22:41:48 del día 17, pero el recurso aún podía despertar. El complemento privado quedó sin permiso. Después de suspender se comprobó el bloqueo de MCP, OAuth e inicio de sesión. Ver la [cronología](../handoff/CURRENT_STATE.md#arranque-en-frío-y-suspensión-tardía-del-laboratorio).

## Corte de acceso y suspensión del servicio

El laboratorio exige un límite propio. La revisión `fc161fc` que quedó suspendida en Render carece de él. Mantenerla suspendida. La prueba de Linux de esa revisión no valida la corrección.

Para cada ensayo autorizado, fijar una sola vez `MCP_LAB_EXPIRES_AT` antes de iniciar la ventana. Usar el instante de cierre en UTC con formato `YYYY-MM-DDTHH:mm:ss.sssZ`. Incluir en el plazo la construcción, el despliegue y las pruebas. No recalcular el valor al reiniciar, rotar la clave o salir de la pausa.

- El contenedor valida la fecha antes de iniciar PostgreSQL. Se rechaza una fecha ausente, no canónica, vencida o a más de una hora. La aplicación la valida de nuevo antes de preparar el catálogo.
- Al vencer, el proceso del laboratorio termina y el script de arranque detiene PostgreSQL. La pasarela comprueba el reloj en cada solicitud y antes de entregar respuestas pendientes de la API o la sesión. Un arranque posterior con la fecha vencida no abre el acceso.
- **La suspensión administrativa es independiente.** El corte del proceso no cambia el estado de Render ni impide reintentos del proveedor. Antes de abrir otra ventana, verificar un mecanismo de suspensión que funcione aunque se interrumpa la sesión de trabajo. Si no está disponible, mantener el servicio suspendido. No proporcionar credenciales de administración de Render al contenedor.

## Alcance y destino del ensayo

Un servicio web Docker independiente, llamado `sgi-comarca-mcp-lab`, con el dominio HTTPS que [Render asigna al servicio](https://render.com/docs/web-services). El destino de OAuth siempre se deriva del origen verificado. Nunca se toma del nombre de host enviado por un cliente. No se cambia el DNS de La Comarca, la rama de staging, el Blueprint existente ni Neon.

El servicio aloja una instancia del mismo monolito NestJS, cuatro páginas ya compiladas de Next.js y una base PostgreSQL 18 desechable. Solo la entrada del laboratorio escucha en el puerto del proveedor. La API y PostgreSQL escuchan en loopback. Tanto el nombre de la base como su rol, el puerto, la versión y la ausencia de datos previos se verifican antes de crear los datos ficticios. La aplicación habitual no ejecuta este código al arrancar.

**Costo y disponibilidad.** El candidato es el [plan Free de Render](https://render.com/docs/free). Las 750 horas mensuales se comparten en cada espacio. Al agotarse, se suspenden sus servicios gratuitos. El servicio se duerme tras 15 minutos de inactividad. Una URL estable no garantiza respuesta inmediata. Hay que comprobar también el consumo de compilación y transferencia. Sin margen verificable o con riesgo para los servicios actuales, dejar el laboratorio apagado. No contratar capacidad, activar facturación ni enviar solicitudes automáticas para mantenerlo despierto.

## Controles previos

1. Confirmar el espacio, el presupuesto y el origen del código. Revisar los servicios existentes solo en lectura. La autorización del 17 de diciembre permite publicar únicamente el MCP, sus pruebas, esta documentación y la verificación de GitHub Actions en `codex/mcp-foundation`. No fusionar, mover `codex/staging-pilot` o reutilizar secretos del SGI.
2. Con Docker Linux y BuildKit disponibles, ejecutar desde la raíz de la revisión seleccionada.

```sh
docker build --platform linux/amd64 --file deploy/mcp-lab/Dockerfile --tag sgi-mcp-lab:verification .
```

3. Confirmar el éxito de la prueba integrada en `deploy/mcp-lab/check.mjs`. La construcción aplica las migraciones versionadas a un clúster nuevo y vacío dentro de la imagen de construcción. La plantilla final no contiene usuarios del SGI, datos del negocio ni contraseñas. La prueba crea una copia en memoria sin red externa, comprueba las páginas, el acceso, las cookies y la política de rutas, y descarta esa copia. Un fallo detiene la construcción. [MCP catalog lab](../../.github/workflows/mcp-lab.yml) automatiza esta comprobación en cada push de la rama del piloto. Repite la prueba sobre la imagen final en Linux, con 512 MiB, sistema de archivos de solo lectura y almacenamiento temporal. Verificar la ejecución de la revisión exacta antes de proponer un despliegue. El flujo no publica imágenes, abre puertos ni usa credenciales de despliegue.
4. Confirmar el servicio autorizado, la revisión exacta con el corte horario, el plan Free, la región, una sola instancia, despliegue automático desactivado, contexto en la raíz y archivo `deploy/mcp-lab/Dockerfile`. No conectar discos, grupos de variables, bases de otros entornos ni dominios existentes. No arrancar una revisión anterior para actualizarla. Verificar la suspensión independiente antes de iniciar la ventana.
5. Fijar `MCP_LAB_EXPIRES_AT` según el [límite aprobado](#corte-de-acceso-y-suspensión-del-servicio), `MCP_LAB_MODE=synthetic-only` y el secreto de ejecución `MCP_LAB_READER_HASH`. Este último debe ser un resumen Argon2id de una clave aleatoria exclusiva del ensayo, generado con `Argon2PasswordHasher` del proyecto. Guardar la clave temporal de forma segura hasta el cierre. No usar una contraseña del negocio ni pasarla por la línea de comandos, un chat o un registro de compilación. El contenedor genera su propia credencial interna de PostgreSQL y claves de sesión. No configurar `DATABASE_URL`, `API_PUBLIC_URL`, `WEB_ORIGINS` ni credenciales de Alexa o Marketplace.
6. El contenedor exige las [variables del proveedor](https://render.com/docs/environment-variables) y admite exclusivamente el dominio asignado con nombre `sgi-comarca-mcp-lab` y su eventual sufijo de Render. Esperar el estado activo y comprobar el origen real anunciado. Si cambia el dominio, repetir la verificación antes de reconectar. La dirección de conexión termina en `/api/v1/mcp/chatgpt`.
7. Verificar la aplicación desde fuera antes de habilitar una conexión. Un permiso de lectura de diez minutos no amplía la ventana del laboratorio.

## Ensayo con un origen temporal

La variante local para el ensayo del 18 requiere la autorización específica
de [ADR-026](../decisions/ADR-026-mcp.md). Solo se admite el origen HTTPS
exacto que entrega el túnel en `MCP_LAB_TUNNEL_ORIGIN` y `MCP_LAB_ORIGIN`,
sin variables de Render. El laboratorio solo escucha en loopback. Este modo
conserva el límite temporal, el catálogo sintético, el lector de prueba y
las mismas restricciones de rutas. Ningún servicio de staging interviene.

La ventana del 18 ya terminó. Para verificar el cierre en otra prueba
autorizada, usar **Mi cuenta** en la interfaz compilada para el laboratorio.
Revocar y cerrar sesión deben devolver 204. En este túnel, ambas peticiones
POST sin cuerpo devolvían 400. El cliente del laboratorio envía ahora
`{}` con el tipo de contenido JSON y conserva el encabezado CSRF.
La compilación habitual mantiene ambas peticiones sin cuerpo.
Confirmar un 401 al solicitar una nueva lectura con el permiso revocado.
Cerrar el túnel y comprobar desde fuera que ya no responden el catálogo,
el descubrimiento ni el inicio de sesión. Descartar la base y la clave.

## Prueba de reinicio en Linux

El flujo de GitHub Actions ejecuta `check.mjs --verify-restart` sobre la imagen final, sin acceso a la red exterior, con 512 MiB de memoria y 256 MiB de espacio temporal. Fija una hora de cierre a 60 segundos del inicio. Arranca el laboratorio, comprueba el acceso y lo detiene. Con la misma fecha de corte vuelve a arrancar con una base desechable, rechaza la sesión anterior, admite un inicio de sesión nuevo y exige autorización en el recurso de ChatGPT. Después espera sin tráfico hasta que el proceso sale solo. Comprueba que el puerto está cerrado y que la fecha vencida impide otro arranque.

Esta prueba no utiliza credenciales de Render ni ejecuta ChatGPT. La suspensión del proveedor y la reconexión desde ChatGPT requieren verificaciones independientes.

## Verificación sin credenciales

Ejecutar las consultas contra el origen exacto verificado, sin seguir redirecciones, sin cookies ni portadores. Para páginas privadas usar un cliente HTTP sin cabeceras de navegación.

| Solicitudes | Resultado |
| --- | --- |
| GET de `/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource/api/v1/mcp/chatgpt` | 200 con emisor, recurso y rutas del mismo origen |
| POST de `/api/v1/mcp/chatgpt` | 401 con desafío de autorización |
| POST vacío de `/api/v1/mcp/chatgpt/token` | 400 |
| GET de `/account`, `/account/chatgpt` y `/api/v1/auth/session` | 401 |
| GET de `/api/v1/health`, `/api/v1/users`, `/api/v1/inventory`, `/api/v1/sales`, `/api/v1/finances`, `/app` y `/account/change-password` | 404 |
| POST de `/api/v1/mcp` y `/api/v1/auth/activate` | 404 |

## Uso privado y cierre

- Abrir `/login` y comprobar el rótulo de ensayo antes de introducir la clave del lector `piloto`. Una navegación a la pantalla de consentimiento sin sesión redirige al formulario del mismo origen. Solo se admite el retorno a Mi cuenta o al consentimiento.
- Registrar el servidor privado en ChatGPT con OAuth. Verificar el cliente, el retorno fijo de ChatGPT, PKCE S256 y el único alcance `mcp.catalog.read`. Confirmar los cinco campos y los diez minutos de lectura. No publicar el complemento para otros usuarios.
- Consultar `MCP-1` y `MCP-10` con `get_stock`. Comparar con la [tabla del ensayo](../integrations/mcp.md). Revocar en Mi cuenta y solicitar una llamada nueva. Debe recibir 401 y no debe sumar una lectura. Rechazar la reconexión y cerrar la sesión.
- Para verificar la caducidad, abrir una autorización de prueba distinta y comprobar `data.connection.phase` en la respuesta de `GET /api/v1/mcp/chatgpt/status`. Debe indicar `connected`. Verificar la lista de herramientas antes del vencimiento y volver a consultar tras los diez minutos. El MCP debe responder 401 y el estado de la cuenta debe devolver `data.connection` nulo. Cerrar la sesión del lector y confirmar el rechazo de cualquier consulta posterior con esa sesión.
- Para evaluar un arranque en frío, cerrar la sesión y dejar el servicio sin tráfico durante más de 15 minutos. Medir el tiempo hasta recibir el documento JSON correcto del emisor. Un HTTP 200 con una pantalla de espera del proveedor no es una respuesta OAuth válida. Verificar otra vez las rutas, el catálogo y la revocación. Registrar por separado las mediciones de un cliente de prueba y las de ChatGPT.
- La pasarela no registra cuerpos, cadenas de consulta, cookies ni portadores. La API se ejecuta con registros silenciosos. El proveedor termina TLS y puede conservar metadatos de infraestructura. Revisar su política y acceso antes de activar. El evento interno conserva la herramienta, la página y el número de resultados. Los datos y eventos del laboratorio se pierden al recrear la instancia. Un reinicio invalida las autorizaciones.
- Reservar tiempo antes del límite para revocar, comprobar el bloqueo, cerrar la sesión y suspender únicamente el laboratorio. Verificar el evento `service_suspended` de Render, la hora, el estado y el bloqueo externo del MCP, el emisor y el inicio de sesión. Retirar la clave temporal. La inactividad y la salida del proceso no demuestran la suspensión. No eliminar una aplicación permanente, otro servicio ni ninguna base de staging como parte del cierre. La eliminación de registros en ChatGPT requiere autorización para los registros concretos.

## Límites

La URL del ensayo no habilita un catálogo real. Para un entorno operativo se necesita una decisión distinta sobre destino, permisos, auditoría persistente, revocación entre procesos y disponibilidad. El control de ventas, inventario, CRM, finanzas y bot queda fuera de este laboratorio.
