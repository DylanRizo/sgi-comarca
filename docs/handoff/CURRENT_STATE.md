# SGI La Comarca — Current State

Updated: 2026-12-23.

## Bot Marketplace: pausa nocturna y consulta ligera — implementado en local, 23 de diciembre de 2026

El bot deja de llamar al SGI de 23:00 a 8:00 (hora de Nicaragua), envía el pulso
completo cada 30 minutos y entre medias hace una consulta que la API responde de
memoria, sin despertar a Neon. Está en `claude/focused-goldberg-75jf6v`, sin fusionar
ni desplegar, y necesita también el cliente nuevo del repositorio del bot. No hay
migración ni permisos nuevos. Ver el
[ritmo y el orden de despliegue](../integrations/marketplace-bot.md#ritmo-del-pulso-y-plan-gratuito-2026-12-23)
y la enmienda de
[ADR-024](../decisions/ADR-024-marketplace-bot-monitoring-and-control.md).

Con PostgreSQL 18.4 desechable y datos ficticios pasaron lint (una advertencia
previa), tipos, compilación, 527 pruebas unitarias, 486 de integración y los 5 casos
de Playwright de `08-integrations`, con el control del bot encendido y apagado. El
cliente nuevo del bot se probó contra la API local: diez consultas ligeras seguidas
no generaron ninguna transacción en PostgreSQL y un pulso completo generó 58. No se
midió en staging el ahorro real.

## MCP para asistentes de terminal — encendido en staging, 23 de diciembre de 2026

[ADR-030](../decisions/ADR-030-mcp-assistant-keys.md) da a Claude Code, Codex y
Gemini CLI una llave propia de solo lectura para `POST /api/v1/mcp`. Está encendido en
staging (`MCP_KEYS_ENABLED`): API y web en `8d4f8f9`, con la migración aplicada. Rechaza las peticiones sin llave válida. Una llave de un día leyó el catálogo
real, coincidió con el SGI y se revocó con 401 inmediato. Hay dos llaves de asistente
activas: «Claude nube» y «Claude chat», esta para el conector de Claude, que admite una
llave fija y no necesitó OAuth. Falta probar los clientes de terminal con datos reales.
Ver la
[evidencia](../integrations/mcp-assistants.md#encendido--2026-12-23).

El 2026-12-24 el propietario aprobó `get_restock_candidates`, que lista agotados y pocas
existencias con unidades vendidas en 30 días. Está en staging desde ese día (#62 y
#63): API y web en `8d4f8f9`. Los 107 productos que devuelve coincidieron con la base en
código, estado, cantidad y unidades. No cambia la base ni el acceso de ChatGPT. Pasaron tipos, lint,
compilación, 531 pruebas unitarias y 487 de integración. No se corrió Playwright. Ver
[ADR-030](../decisions/ADR-030-mcp-assistant-keys.md#productos-por-reponer--2026-12-24).

El 2026-12-24 el propietario pidió lectura financiera y autorizó llevarla a staging.
[ADR-031](../decisions/ADR-031-mcp-finance-read.md) añade una llave aparte con resumen
financiero, dinero disponible y cierres. La copia
`checkpoint-pre-mcp-finance-2026-12-24` y la migración `20261224120000_mcp_finance_keys`
se aplicaron ese día sin cambiar datos (23 migraciones). API y web se desplegaron el
2026-12-26 UTC en `8e09c74` (#64 y #65). Una llave de catálogo no ve las herramientas
nuevas. El propietario emitió la llave «Claude finanzas», reconectó Claude y confirmó
que ventas, ingresos y ganancia bruta de diciembre coinciden con la analítica del SGI.
Tesorería y cierres aún no se cotejaron desde el asistente.

El 2026-12-27 el propietario pidió ver existencias por bodega, ventas por vendedor y
movimientos por persona. Está en staging desde el 2026-12-28 UTC (#66 y #67), con la misma
llave de finanzas y sin migraciones: API y web en `e857f03`. Una llave de catálogo no ve
las herramientas nuevas. Falta cotejar sus respuestas con el SGI.

El 2026-12-28 el propietario aprobó [ADR-032](../decisions/ADR-032-mcp-finance-write.md):
una llave aparte para registrar en Finanzas y Tesorería con vista previa, referencia única y
origen en la auditoría. Está en staging desde el 2026-12-29 UTC (#68 y #69), API y web en
`870ffc9`, con la escritura encendida (`MCP_FINANCE_WRITE_ENABLED`) desde el 2026-12-30 UTC y aún sin ninguna llave de registro. La
copia `checkpoint-pre-mcp-finance-write-2026-12-29` y la migración
`20261229120000_mcp_finance_write_keys` se aplicaron sin cambiar datos (24 migraciones). Las
llaves previas no ven las herramientas nuevas. Pasaron 539 pruebas unitarias, 504 de
integración y las 17 de Playwright de Finanzas e Integraciones, con datos ficticios. Las tres categorías nuevas se crearon en staging ese día, en una transacción SQL con las comprobaciones, el candado y la auditoría del comando: el catálogo tiene 15. La apertura real de Tesorería ya está
registrada.

El 2026-12-29 el propietario aprobó
[ADR-033](../decisions/ADR-033-treasury-adjustment-rejection.md): una solicitud de ajuste
puede rechazarla otro socio o retirarla quien la pidió, en la web y con motivo. Está en
staging desde ese día (#70 y #71), API y web en `b5e586d`. La copia
`checkpoint-pre-treasury-rejection-2026-12-29` y las migraciones `20261229180000` y
`20261229180100` se aplicaron sin cambiar datos (26 migraciones). Pasaron 539 pruebas
unitarias, 505 de integración y las 13 de Playwright de Finanzas, con datos ficticios. Tras
el primer rechazo o retiro no se puede volver a una versión anterior de la API. Ese día el
propietario autorizó una única excepción: retirar por SQL una solicitud repetida suya, con
las mismas comprobaciones y marcada en la auditoría. Por eso ya no se puede volver atrás.

Para las llaves, con PostgreSQL 18.4 desechable y datos ficticios pasaron tipos, lint (una
advertencia previa), compilación, 499 pruebas unitarias, 485 de integración y los
casos de Playwright de ajustes, integraciones, adaptación a pantallas y diálogos.
La migración se aplicó también sobre una base con llaves previas de catálogo y de
bot, que se conservaron.

Se conectaron los clientes reales Claude Code 2.1.356, Codex 0.180.0 y Gemini CLI
0.74.1 a la API local, cada uno con su llave. Codex ejecutó `get_stock` y la
auditoría lo atribuyó a su llave. Claude y Gemini comprobaron la conexión, sin
ejecutar consultas porque eso requiere una cuenta con sesión iniciada. Ninguna
llave apareció en los registros. Falta probarlos contra staging. Ver la
[guía de conexión](../integrations/mcp-assistants.md).

## MCP de catálogo — preparación de lectura de inventario

### Piloto cerrado y revocación verificada — 21 de diciembre de 2026

La versión de cinco códigos se desplegó en staging con el MCP apagado.
Después de probar la conexión de lectura se configuró TLS con
`verify-full`. En la primera ventana coincidieron las cinco consultas
con el SGI. Se comprobó la caducidad del permiso y el bloqueo después del
corte. En la segunda ventana la auditoría registró conexión, una lectura
y revocación en menos de un minuto. La misma consulta recibió un error de
autorización antes de cerrar la sesión. Se apagó el MCP y se retiraron
los tres parámetros privados del servicio. Verificar siempre el estado
actual antes de operar.

El [catálogo disponible](../integrations/mcp-inventory-pilot.md#preparación-local-de-catálogo-disponible)
se preparó con el MCP apagado. Pasaron lint, tipos, compilación, 458 pruebas
unitarias, 440 de integración con PostgreSQL 18 local aislado y la prueba
Playwright de consentimiento y revocación con intercambio simulado.
El responsable autorizó la publicación del código y, si pasa la validación
completa, la fusión y el despliegue en staging con el MCP apagado. No se
autorizó ampliar el acceso ni abrir una nueva ventana.

### Ventana de lectura en revisión — 20 de diciembre de 2026

Se preparó la [configuración acotada de staging](../integrations/mcp-inventory-pilot.md#condiciones-para-una-ventana-autorizada)
en la API. Exige el servicio de staging, una base y un host verificados,
los orígenes previstos y cinco códigos distintos. El consentimiento solo se
acepta desde la web principal. El límite técnico de una hora no autoriza
ninguna ventana. Los permisos de hasta diez minutos se acortan al tiempo
restante. El cierre bloquea también las respuestas pendientes de auditoría.

Pasaron 457 pruebas unitarias y 17 de integración del MCP contra PostgreSQL
18 local, incluidas las verificaciones de vencimiento y reinicio. Pasaron
tipos, compilación y lint, con una advertencia previa. El ensayo usó una
configuración de destino simulada con un cliente local y datos ficticios.
Queda verificar en privado la compatibilidad de la configuración desplegada.
No se cambió staging, no se habilitó producción ni se compartió inventario
con ChatGPT durante esta etapa.

### Activación verificada en staging — 20 de diciembre de 2026

Tras la confirmación del titular, una lectura en staging verificó una
cuenta activa con credencial vigente, sin roles y con una sola concesión
directa de `inventory.read`. La única invitación se consumió dentro del
plazo y no queda ninguna válida. El actor, el usuario y la hora de
`AUTH_ACTIVATION_SUCCEEDED` coinciden con la activación. Se comprobó el
formato del identificador que exige OAuth sin publicarlo. Los accesos
de las demás cuentas conservaron la huella anterior.

Pasaron 24 pruebas locales de permisos, administración de usuarios,
protocolo y catálogo. La comprobación no consultó saldos. La cuenta
activa permite iniciar sesión en el SGI. El MCP sigue desconectado.
Ver la [propuesta para staging](../integrations/mcp-inventory-pilot.md#propuesta-para-staging).

### Invitación del lector en staging — 20 de diciembre de 2026

Tras autorización específica se emitió una invitación desde el panel
del SGI. Se abrió el formulario para el titular y se cerró la sesión
administrativa. La lectura posterior confirmó una invitación vigente de
un solo uso por 24 horas, un evento `ADMIN_INVITATION_CREATED` con el
administrador correspondiente y ninguna invitación reemplazada.
El lector seguía pendiente de activación, sin credenciales ni sesiones,
con solo `inventory.read`. Los accesos de las demás cuentas no cambiaron.
El enlace queda fuera de la documentación. Comprobar de nuevo el estado
antes de continuar. ChatGPT sigue desconectado del inventario real.

### Alta del lector en staging — 20 de diciembre de 2026

El responsable autorizó crear una cuenta dedicada con lectura de inventario.
Se verificó el destino y se guardó un respaldo privado fuera de Git.
La restauración de prueba en PostgreSQL 18.3 requirió omitir 53 sentencias
de configuración de columna `pg_attver` de la versión 18.7 únicamente en
el SQL temporal. Se restauraron 54 tablas y se verificó la huella de los
datos de acceso. El respaldo original se conserva intacto.

El panel invita a usuarios existentes. Tras ensayar el alta y su reversión
en la copia aislada, se creó el lector en una transacción serializable en
staging. Se registró `MCP_READER_PROVISIONED` con el operador técnico en
los metadatos. Desde el panel de administración se concedió únicamente
`inventory.read`. Se verificó el actor administrador del evento
`ADMIN_USER_PERMISSIONS_CHANGED` y se cerró la sesión administrativa.

La comprobación posterior de solo lectura confirmó una cuenta en
`PENDING_ACTIVATION`, sin roles, con una sola concesión directa, sin
credenciales, invitaciones ni sesiones. Se verificaron ambos eventos y
la huella de usuarios, roles y permisos de las demás cuentas. La evidencia
se conserva en privado. Siguen pendientes la activación y la conexión
operativa a ChatGPT. Ver [próximos pasos](NEXT_PHASE.md).

### Selección de solo lectura previa al alta del 20 de diciembre

Se corroboró que los servicios web y API de staging apuntaban a
`codex/staging-pilot` y que el laboratorio seguía suspendido. En Neon se
verificaron el proyecto y la rama principal previstos. La consulta usó
una conexión con verificación TLS del servidor, la base y el rol esperados,
PostgreSQL 18 y una transacción `REPEATABLE READ READ ONLY` con reversión
al terminar. Se observaron 17 migraciones terminadas y ninguna fallida
pendiente. Se comprobó actividad de inventario sin extraer el historial.
Este control no certifica la vigencia física del saldo.

Se fijaron cinco códigos según [el criterio aprobado](../integrations/mcp-inventory-pilot.md).
El archivo está cifrado para el usuario local de Windows, ignorado por Git
y ausente del laboratorio. No se exportaron nombres, cantidades ni precios.
El modo exacto rechaza más de cinco códigos. No se halló un lector activo
elegible. Durante esa selección no se modificó staging.

Se verificó la selección cifrada con la compilación local, el cliente MCP
en memoria y una fuente de datos simulada. Las cinco consultas autorizadas
llegaron al simulador. Un sexto código ajeno quedó fuera y una configuración
de seis se rechazó. Solo se anunció `get_stock`. No se consultaron saldos
reales mediante el MCP. Pasaron 456 pruebas unitarias, 16 de integración
del MCP con PostgreSQL local, tipos, lint (una advertencia previa) y build.

### Preparación local del 19 de diciembre

El 19 de diciembre de 2026 se preparó en `codex/mcp-foundation` el
[piloto de inventario](../integrations/mcp-inventory-pilot.md).
La verificación del alcance se hizo en la máquina local, con el SDK de MCP,
PostgreSQL 18 desechable y el cliente OAuth de ChatGPT simulado. Los ensayos
anteriores desde la interfaz de ChatGPT usaron el catálogo ficticio completo.
No se consultó ni se compartió información operativa.

El servidor OAuth exige un lector seleccionado por UUID, sesión válida,
credencial vigente y solo `inventory.read` como permiso efectivo. Una lista
explícita de códigos limita el descubrimiento y las llamadas a `get_stock`.
En ausencia de selección válida, el piloto queda desactivado. El modo
`synthetic-all` requiere el entorno de prueba. El cliente por llave local
continúa separado. El laboratorio genera su propio lector y catálogo.

Pasaron 16 pruebas de integración MCP. Se comprobó que otro lector con
idénticos permisos no puede conectar, que un permiso de ajuste invalida
el acceso y que el token no se recupera al retirar ese permiso. Un código
fuera de la selección y uno desconocido devuelven resultados vacíos.
Se comprobó el registro de las lecturas sin códigos ni resultados. En el
ensayo completo se compararon saldos y movimientos antes y después de las
tres lecturas y el intento de invocar una herramienta de ajuste inexistente.
Pasaron también los cuatro casos de integraciones de Chromium. La
verificación local final incluyó 456 pruebas unitarias, 13 tareas de tipos,
9 de lint (una advertencia previa en la API), 8 de compilación y Prettier.
Se detuvieron y retiraron las bases desechables. Estos cambios son locales,
posteriores a la imagen Linux verificada de `31f5a4b`.

### Antecedentes del catálogo sintético

La rama `codex/mcp-foundation` parte de `main` en `6ef834d`. La decisión
[ADR-026](../decisions/ADR-026-mcp.md) incorpora un módulo NestJS de consulta
para listar productos disponibles, buscar por nombre o código y consultar una
variante exacta. Usa una llave local de catálogo seleccionada explícitamente,
valida permisos por solicitud y audita las consultas. Se conserva la separación
entre las llaves de catálogo y las de sincronización de Marketplace.

La [guía del piloto](../integrations/mcp.md) incluye el ensayo con el cliente
oficial y datos sintéticos. En esta rama se aprobó preparar la conexión OAuth
de ChatGPT por diez minutos con consentimiento y revocación en Mi cuenta.
Los dos documentos de descubrimiento y el canje de código están desactivados
por defecto y bloqueados en producción. Sin cambios de esquema ni concesiones.
El ensayo terminó con los túneles cerrados y el acceso revocado. El piloto
sigue deshabilitado en staging y producción.
Los registros de despliegue siguientes son históricos.

Verificación inicial, antes de OAuth, del 16 de diciembre de 2026 en Windows con Node 24.13.0
y pnpm 11.18.0. Pasaron lint (9 tareas, una advertencia preexistente en
`user-administration.controller.ts`), tipos (13 tareas), las 446 pruebas
unitarias, las 429 pruebas de integración (incluidos los 6 casos HTTP del
MCP), la compilación (8 tareas), la validación de Prisma y los 3 casos
Chromium de `08-integrations`. El ensayo usó PostgreSQL 18 nativo temporal
en loopback porque Docker Desktop no inició. El entorno de contenedor queda
por verificar en CI. La ejecución de integración usó un trabajador, 120 s
para preparación y 90 s por caso. Se verificó también la instalación con
el archivo de bloqueo congelado.

Verificación del flujo de ChatGPT en el mismo entorno aislado. Pasaron las
448 pruebas unitarias y las 434 de integración en PostgreSQL 18, incluidas
11 de MCP. Se verificó la expiración con reloj simulado, el canje de un
solo uso con solicitudes simultáneas y el bloqueo ante revocación, cierre
de sesión y pérdida de permiso. El documento del cliente y el retorno
externo se simularon. El cliente oficial de MCP consultó datos sintéticos.
Pasaron las cuatro pruebas Chromium de `08-integrations`, las nueve tareas
de lint con la advertencia preexistente, las trece de tipos y las ocho de
compilación. La prueba de navegador verificó también el retorno después
del inicio de sesión, el rechazo de parámetros duplicados, la autorización
explícita y la revocación desde Mi cuenta.
El banco de integración emitió avisos de obsolescencia sobre consultas
concurrentes con `pg`. No se modificaron las migraciones.

Ensayo HTTPS posterior del 16 de diciembre de 2026. La cuenta de ChatGPT
mostró la opción de agregar un servidor MCP personalizado con OAuth. La
instancia aislada del SGI se ejecutó en loopback con un certificado temporal
validado por el cliente de prueba, las 17 migraciones existentes, un lector
sintético con `inventory.read` y tres productos ficticios. Esta vez la API
consultó directamente el documento de cliente de ChatGPT. El cliente de
ensayo interceptó el retorno OAuth en la máquina local. En esa fase no hubo
consultas desde ChatGPT.

Se verificaron las tres herramientas, el canje de un solo uso y las
restricciones de rutas. `MCP-1` devolvió `3.75` y `MIXED`, `MCP-10`
devolvió `5` y `300.00`, y la consulta de `MCP-0` sin saldo devolvió una
lista vacía. Hubo tres eventos de lectura. Después de revocar se comprobó
un 401 y se cerró la sesión sintética.

Ensayo desde ChatGPT del 16 de diciembre de 2026. Se autorizaron dos
ventanas independientes de hasta 60 minutos con Cloudflare Quick Tunnel.
En la primera se adaptó el consentimiento a la preferencia opcional de idioma
`ui_locales`. El canje funcionó, pero el descubrimiento de herramientas
devolvió 400. El túnel se cerró automáticamente a las 18:02 de Managua.

En la segunda ventana se preservaron las cabeceras `Mcp-Method` y `Mcp-Name`.
Pasaron 11 comprobaciones externas de las rutas. ChatGPT completó OAuth con
PKCE, obtuvo la lista de herramientas e hizo dos llamadas a `get_stock`.
Las cantidades y los precios coincidieron con el ensayo local de `MCP-1`
y `MCP-10`. La auditoría pasó de tres lecturas a cinco. Tras revocar en
Mi cuenta, la tercera llamada recibió 401, ChatGPT solicitó reconexión y
el contador siguió en cinco. Se rechazó la reconexión, se cerró la sesión
sintética y se detuvo el túnel a las 22:01. No quedaron sesiones activas.
Se retiraron la base desechable, las credenciales y el software temporal del
ensayo. Con aprobación del responsable se eliminaron ambos registros de
prueba y sus conexiones. La búsqueda de SGI en los complementos instalados
quedó sin resultados.

La verificación posterior pasó los 12 casos de integración de MCP en
PostgreSQL 18, incluida la regresión para la versión `2026-07-28`, y los
cuatro casos Chromium de `08-integrations` con el idioma opcional. Pasaron
también las 448 pruebas unitarias, las 9 tareas de lint con la misma
advertencia previa, las 13 de tipos y las 8 de compilación. La última
ejecución de integración se centró en MCP. Los 434 casos de la suite
completa corresponden a la ejecución anterior a la nueva regresión.

### Laboratorio para un origen estable — 17 de diciembre de 2026

El [procedimiento del laboratorio](../deployment/mcp-catalog-lab.md)
describe el arranque separado en `apps/api/src/mcp/lab` y el empaquetado de
`deploy/mcp-lab`. Utiliza el monolito, las migraciones existentes, una
base desechable y un lector ficticio. El arranque normal del SGI no importa
la entrada del ensayo. El modo de prueba de la web requiere una compilación
explícita y el servicio rechaza una web sin el rótulo de ensayo.

El ensayo local por HTTPS pasó 16 comprobaciones de rutas. Chromium inició
sesión con el lector de prueba y abrió el consentimiento. Un cliente de
prueba interceptó localmente el retorno OAuth, realizó el canje con PKCE
y consultó `MCP-1` y `MCP-10` durante la autorización de diez minutos.
Tras revocar, la siguiente solicitud devolvió 401. Quedaron dos consultas
auditadas y cero sesiones activas tras cerrar sesión. Se rechazó la carga
repetida de datos ficticios sin cambiar los recuentos. La prueba del día
17 no registró otra aplicación en ChatGPT.

La verificación general del 17 de diciembre pasó las 450 pruebas unitarias
y las 435 de integración en PostgreSQL 18, los cuatro casos de Chromium de
`08-integrations`, las 9 tareas de lint (una advertencia previa), las 13
de tipos y las 8 de compilación. Se verificó que el formulario de acceso
de la compilación habitual no muestra el rótulo del laboratorio. Pasaron
la revisión de formato y las comprobaciones de sintaxis de los scripts.

Se publicó el piloto en `codex/mcp-foundation`. Tras corregir los permisos
de la copia de PostgreSQL y la detección de OpenSSL, la [verificación en
Linux](https://github.com/DylanRizo/sgi-comarca/actions/runs/50156541542)
pasó para `fc161fc`, incluida una ejecución sin red, con 512 MiB y una
base desechable. La rama de staging siguió asociada a sus dos servicios.

Con la aprobación posterior de una ventana de una hora, se creó un único
servicio de ensayo gratuito en Virginia con despliegues automáticos
desactivados. La ventana comenzó a las 15:36:48 de Managua. La revisión
`fc161fc` quedó activa a las 15:40:53. Pasaron 16 comprobaciones HTTPS.
El cliente de prueba utilizó Chromium y capturó localmente el retorno
OAuth. Se verificaron las tres herramientas de lectura, el filtro por
existencias, el aviso de precios distintos y el rechazo 401 tras revocar.
Se cerró la sesión del lector. La prueba de Render no añadió un complemento
a ChatGPT ni utilizó el SGI operativo.

La repetición con reloj real confirmó la autorización a los 9 minutos y
30 segundos. A los 10 minutos y 6 segundos una llamada nueva a `get_stock`
recibió 401 y `data.connection` era nulo en el estado de la cuenta. El
cierre devolvió 204 y una nueva lectura de la sesión recibió 401.

Después de más de 16 minutos sin tráfico, el primer descubrimiento OAuth
respondió con metadatos válidos y HTTP 200 en 42,8 segundos. Render registró
un segundo arranque. Pasaron de nuevo las 16 comprobaciones, la consulta
de existencias, la revocación y el cierre. Se retiró la clave local de
prueba. La latencia registrada corresponde a un solo arranque en frío.

Se confirmó la suspensión a las 16:35:22 de Managua, tras 58 minutos y
34 segundos desde el inicio de la ventana. El recurso MCP, el documento
del emisor y la página de acceso devolvieron HTTP 503 desde fuera. Quedó
el servicio de prueba suspendido, sin despliegue automático. Los dos
servicios de staging conservaron su rama y su estado activo. La autorización
de esta ventana quedó agotada.

### Segunda ventana de Render — ChatGPT como cliente

El 17 de diciembre la ventana comenzó a las 21:54:08 de Managua con
aprobación por un máximo de una hora. Render registró la reanudación
a las 21:54:10. La revisión `fc161fc` con credencial
rotada pasó las 16 comprobaciones externas. Se registró en ChatGPT el
complemento privado **SGI Comarca Render** con OAuth. Se verificaron el
cliente, el retorno, el recurso exacto, el único alcance de catálogo y PKCE
S256. Mi cuenta mostró el permiso con vencimiento a las 22:08:39.

En un chat temporal nuevo se seleccionó ese complemento. Los mensajes no
incluían los saldos ni los precios esperados. Las dos filas coincidieron
con los cinco campos del [catálogo de prueba](../integrations/mcp.md).
El listado dio `MCP-1` y `MCP-10`, la búsqueda «verde» dio solo `MCP-10`
y `MCP-0` no devolvió resultados. Antes del vencimiento se revocó el acceso.
Una nueva consulta provocó una solicitud de reconexión. Se rechazó y
ChatGPT indicó que no pudo ejecutar la lectura. El SGI confirmó el estado
revocado y se cerró la sesión. Esta evidencia procede de ambas interfaces.
Los registros de solicitudes de Render no permitieron confirmar un código
HTTP ni contar llamadas individuales de ChatGPT.

### Arranque en frío y suspensión tardía del laboratorio

Todas las horas corresponden a Managua. Tras rotar la clave de prueba y
repetir los 16 controles, el proceso dejó de ejecutarse a las 22:21:20
del 17 de diciembre. Al pedir la reconexión en ChatGPT a las 22:25:58
apareció la página de espera de Render. La aplicación registró el catálogo
listo a las 22:26:40, unos 42 segundos después. No se confirmó un nuevo
consentimiento ni una lectura desde ChatGPT después de esa espera.

**Se excedió la ventana autorizada.** El plazo venció el 17 a las 22:54:08.
El cierre dependía de la continuidad de la sesión de trabajo. Render registró
`service_suspended` el 18 a las 14:33:35, con 15 h 39 min 27 s de retraso.
La última salida del proceso figura a las 22:41:48 del día 17. No aparecen
otros arranques, registros de aplicación ni muestras de CPU o memoria
entre el vencimiento y la suspensión. El recurso dormido podía reactivarse
ante una petición. No hay registros HTTP suficientes para excluir tráfico.

Se comprobó desde fuera que el MCP, los metadatos del emisor y el acceso
devolvían 503. Se retiró la clave local temporal. El complemento privado
**SGI Comarca Render** se conserva con el permiso revocado. El laboratorio
quedó suspendido y sin despliegue automático. Los dos servicios de staging
conservaron su plan, rama y estado. No se habilitaron datos operativos.

### Corrección del límite de acceso — 18 de diciembre de 2026

La pasarela y el arranque del [laboratorio](../deployment/mcp-catalog-lab.md)
exigen un corte absoluto en UTC mediante `MCP_LAB_EXPIRES_AT`. Las pruebas
cubren configuración inválida, límite de una hora, reinicio, solicitudes al
vencer y respuestas demoradas. Este cambio no altera el SGI operativo.

Se ejecutó el proceso compilado en loopback con PostgreSQL 18 temporal, las
17 migraciones y páginas HTML mínimas para aislar el control de tiempo. Se
fijó el corte a 30 segundos. Una consulta sin autorización recibió 401 y
el proceso salió sin más tráfico. El cliente observó la salida 233 ms
después del instante de corte. Se rechazó la conexión al puerto y el
reinicio con la misma fecha vencida. Es una medición local de una ejecución.

Pasaron `pnpm lint` (9 tareas, una advertencia previa en la API),
`pnpm typecheck` (13), `pnpm test` (452 casos), `pnpm test:integration`
(435 casos con un trabajador y PostgreSQL 18.3 nativo en loopback),
`pnpm test:e2e 08-integrations --project=chromium` (4 casos) y
`pnpm build` (8 tareas). Se verificaron también Prettier en los archivos
de TypeScript y JavaScript modificados, la sintaxis de `start.sh` y
`check.mjs` y la limpieza de las bases temporales. Docker no estaba
disponible en Windows. El [trabajo Linux](https://github.com/DylanRizo/sgi-comarca/actions/runs/50403956340)
verificó la imagen de `31f5a4b` el 18 de diciembre. En el contenedor final
sin red pública se comprobó el rechazo de la cookie anterior al reinicio,
el ingreso con una sesión nueva, la exigencia de autorización MCP y la
salida en reposo con la misma fecha de corte. El puerto dejó de escuchar
y la fecha vencida impidió un nuevo arranque. El servicio de Render sigue
suspendido en `fc161fc`. El trabajo no publicó la imagen ni usó credenciales
del proveedor.

### Ensayo de reconexión local — 18 de diciembre de 2026

Se compiló la interfaz exclusiva del laboratorio y se verificó el cambio
entre dos procesos con bases desechables distintas en PostgreSQL 18.
El cliente local usó OAuth con PKCE y el documento público de ChatGPT.
Se interceptó el retorno en memoria. La primera llamada a `get_stock` de
`MCP-10` devolvió la fila esperada. El proceso siguiente rechazó la cookie
y el token anteriores con 401. Tras iniciar otra sesión, consentir y canjear
otro código, se recuperó la misma fila. Se revocó y se comprobó otro 401.
Esta prueba usó un cliente de ensayo en la máquina local.

### Reconexión desde ChatGPT con un túnel temporal

El 18 de diciembre de 2026 se probó la interfaz de ChatGPT con un
complemento privado y un catálogo ficticio aislado. El túnel de Cloudflare
duró de 19:01:45 a 19:22:09, hora de Managua. Se programó un corte local a
los 54 minutos y se ordenó el cierre anticipado tras completar el ensayo.

1. Con el primer consentimiento, `get_stock` devolvió `MCP-1`, Camiseta de
   prueba azul, cantidad 3.75, precio nulo y aviso `MIXED`. Los POST sin
   cuerpo de revocación y cierre de sesión devolvieron 400 en el túnel.
   Se repitieron con JSON vacío desde un cliente de prueba con el mismo
   lector, se obtuvo 204 en ambos y se comprobó la ausencia del permiso.
   La consulta de `MCP-10` recibió 401 y ChatGPT ofreció reconectar.
2. Se detuvo el proceso y se preparó una base desechable nueva.
   El botón **Reconectar** inició la espera a las 19:17:27. El proceso
   quedó listo en 25,5 segundos. El supervisor demoró la respuesta hasta
   completar 43,009 segundos para simular la espera observada en Render.
   ChatGPT completó el flujo con una sesión nueva, consentimiento y canje
   de código. El servidor registró una lectura correcta a las 19:18:59.
3. Al volver del consentimiento el chat temporal estaba vacío. Se repitió
   la consulta para comprobar el resultado visible. ChatGPT devolvió
   `MCP-10`, Camiseta de prueba verde, cantidad 5, precio 300.00 y aviso
   nulo. En **Mi cuenta**, con la interfaz corregida del laboratorio,
   se revocó el permiso a las 19:21:11 y se cerró sesión a las 19:21:18.
   Ambas operaciones devolvieron 204. A las 19:21:39, otra solicitud de
   `MCP-1` dio 401 y ChatGPT pidió reconectar. Se rechazó la reconexión.
4. Tras detener el túnel, el recurso MCP, el descubrimiento del servidor
   OAuth y el inicio de sesión devolvieron 530 desde fuera. Se detuvieron
   los procesos, se descartó PostgreSQL y se retiró la clave temporal.
   Render permaneció suspendido. No se probó el reinicio del proveedor.

Tras el ajuste pasaron las 12 pruebas de integración MCP sobre PostgreSQL
18 local y las cuatro pruebas de integraciones en Chromium. El 19 se
verificaron ambos modos del cliente HTTP dentro de las 454 pruebas
unitarias. Pasaron Prettier, lint (una advertencia previa en la API),
tipos y compilación normal. El HTML generado para el ingreso mostró la
pantalla habitual, sin el aviso del laboratorio. El ensayo no habilita
el SGI real.

## CRM nativo (ADR-027) — CRM-1 a CRM-4 en staging

Desde el 2026-12-22, CRM-1 a CRM-4 están fusionados en `main` (#34, #35, #36 y
#42) y desplegados en staging con la promoción
[#46](https://github.com/DylanRizo/sgi-comarca/pull/46). Las correcciones posteriores
del ingreso (#47) y del cambio de contraseña (#49) también están en staging: API y
web en `bd04efc`. Desde el 2026-12-23 la web está en `721157c` (#55) y la API
en `0316415` (#58).
La base principal del piloto tiene 22 migraciones, 35 permisos, 66 tablas y 81
triggers. Ver la [evidencia](../deployment/crm-pilot.md).

Por decisión del propietario, la base creada el 2026-12-22 es la principal y la
original queda de contingencia, todavía desactualizada y sin el CRM.

Las cuatro personas del equipo tienen los cuatro permisos `crm.*`. Los canales y las
etapas están sembrados. No hay fichas y el vínculo con ventas no está activado.
Falta la revisión visual autenticada. Staging tiene además un valor `new_value` en
`daily_closing_status` que no viene del repositorio; no se tocó.

Los párrafos siguientes describen cada fase tal como se preparó, antes de esta
liberación.

La rama `claude/crm-foundation` (worktree aislado desde `origin/main` `6ef834d`)
contiene la propuesta [ADR-027](../decisions/ADR-027-crm-native.md), el
[plan por fases](../plans/crm-native.md) y la fase CRM-1: migración aditiva
`20261217120000_crm_foundation` (cuatro tablas `crm_*`, dos funciones y seis
triggers), permisos `crm.read` y `crm.manage` declarados **sin grants**,
comando de catálogo de canales con dry-run, servicios de aplicación
reutilizables por MCP, API `/api/v1/crm` y directorio/ficha web. ADR-026 queda
reservado al servidor MCP que se desarrolla en paralelo; este trabajo no lo
toca. No hubo commit, push, migración en un entorno persistente, bootstrap,
siembra ni despliegue. El manifiesto pasa de 31 a 33 permisos y staging sigue
con 31 hasta su propio gate.

CRM-0/CRM-1 se publicaron después en el PR borrador
[#34](https://github.com/DylanRizo/sgi-comarca/pull/34) con CI verde. CRM-2
(embudo Kanban, interacciones y seguimientos) está en el PR borrador apilado
[#35](https://github.com/DylanRizo/sgi-comarca/pull/35), también con CI verde:
migración aditiva `20261218120000_crm_pipeline` (cinco tablas, cinco funciones
y diez triggers), sin permisos nuevos, montos solo con `finances.read`,
archivado bloqueado con trabajo abierto y comando de etapas con dry-run.

CRM-3 (vínculo con ventas, intereses y lista de espera) está en el PR borrador
apilado [#36](https://github.com/DylanRizo/sgi-comarca/pull/36), con CI verde:
migración aditiva
`20261219120000_crm_sales_link` (tres tablas, tres funciones y seis triggers;
el inventario pasa a 65 tablas y 79 triggers), permiso `crm.sales.link`
declarado **sin grants** (33 → 34), comando de activación con dry-run, vínculo
atómico opcional al registrar una venta (`CreateSaleService`; sin el campo, el
hash de idempotencia no cambia), vínculo manual y revocable de ventas nuevas,
relación «Cliente»/«Prospecto» derivada de vínculos activos con ventas no
anuladas, compras en la ficha, intereses y lista de espera FIFO sin reserva de
inventario. Nunca se vinculan ventas importadas ni anteriores a la activación.
Nada se aplicó en staging y el vínculo no está activado en ningún entorno. El
2026-12-21 se fusionó `main` (MCP, PR #38) en la pila sin conflictos de
conteos: el MCP no añadió permisos, tablas ni triggers.

CRM-4 (segmentos y analítica comercial) vive en la rama apilada
`claude/crm-insights`, en su PR borrador: migración aditiva
`20261221120000_crm_segments` (una tabla, una función y dos triggers; el
inventario pasa a 66 tablas y 81 triggers) y permiso `crm.export` declarado
**sin grants** (34 → 35). Incluye segmentos guardados y compartidos sobre una
lista cerrada de filtros, el directorio filtrado por segmento, la exportación
CSV auditada (contactos primarios, sin notas ni ventas, máximo 5 000 filas) y
la analítica comercial con `crm.read`, donde las cifras de ventas exigen
`sales.read` y los montos `finances.read`, con la cobertura de vínculo visible.

CRM-5 (Marketplace y WhatsApp): el propietario aprobó el 2026-12-22 la etapa A de
[ADR-029](../decisions/ADR-029-whatsapp-channel.md), «Abrir en WhatsApp» en la
ficha. Está en `main` (#52) y en staging desde el 2026-12-23 (#53). Las etapas B y C y
[ADR-028](../decisions/ADR-028-marketplace-lead-inbox.md) siguen `PROPOSED`: no hay
migración, permiso, ruta pública, cuenta de Meta ni cambio en el bot. Las
reglas y costos de Meta se consultaron el 2026-12-22 y deben revalidarse antes de
implementar.

## Integration flake — login equivalence counted, not timed, 2026-12-23

`authentication-services.integration.spec.ts` › "uses one public authentication
error and equivalent Argon2 verification across invalid categories" compared the
wall-clock spread of six logins with 500 ms and failed on a loaded GitHub runner
(940 ms, run 51255904120, commit `3eabb2b`). That threshold did not protect the
property either: with the dummy verification removed from `LoginService`, the old
test still passed.

The test now records the operations the login service asks of the real Argon2
hasher. Each invalid category must perform exactly one verification, with the
same variant, version, parameters, salt size and digest size as a real
credential, and no hashing. Removing the dummy verification (for every category,
or only for a missing user or a revoked credential), using a malformed or cheaper
dummy hash, or hashing during login each make it fail. No product code changed.

## Integration flake — invitation lock probe scoped, 2026-12-17

A full `pnpm test:integration` run once failed
`user-administration.integration.spec.ts` › "returns one explicit conflict for
overlapping invitation generation" with HTTP 500 instead of 409, plus an
unhandled Prisma `P2028` from the test's blocker transaction (default 5 s
timeout). The file alone and a full rerun passed. The test waits until the
first invitation command holds its advisory lock before sending the
conflicting one, but it polled `pg_locks` across the whole cluster. Advisory
locks held by suites running in parallel in other temporary databases (for
example the suite-long `pg_advisory_xact_lock(3200203)` in `last-admin-policy`,
`authentication-services` and `admin-recovery`) could end that wait early. The
second request could then take the invitation lock first and queue behind the
blocker's row lock until both transactions expired.

The probe now counts only advisory locks in the suite's own database
(`pg_locks.database` equal to `current_database()`). No product code, timeout,
poll window or assertion changed. A direct check confirmed that a lock held in
another database satisfies the old probe and not the new one.

Local evidence against the Docker Compose `postgres:18.4-alpine` container with
Node 24, using temporary databases only (none left behind): the file alone
12/12; five runs together with the three lock-holding suites, 36/36 each; two
consecutive full integration runs, 38 files / 423 tests each, with no unhandled
error; unit 83 files / 442 tests; lint 9/9 with only the known unused-disable
warning; typecheck 13/13; build 8/8. Five targeted runs with the unmodified
probe also passed, so this evidence shows the mechanism and the absence of
regressions rather than a reproduced failure. Nothing was committed, deployed
or run against staging.

## Tesorería T1 — liberada en staging

El módulo T1 de [ADR-025](../decisions/ADR-025-treasury.md) incorpora la
migración aditiva, las cuentas por moneda, los saldos de apertura vinculados a
un cierre, el historial inmutable y la vista de Tesorería desde Finanzas. La
contabilización de un cobro selecciona el recibo existente y asigna sus
partidas a cuentas. Un asiento manual se vincula a su cuenta mediante su
identificador original. La vista indica cuántos recibos y asientos esperan
vinculación. Las compras con tarjeta quedan registradas para su
vinculación con inventario en T3.

El manifiesto da `treasury.read` y `treasury.manage` al rol FINANCE.
`treasury.adjustments.approve` es un permiso de asignación directa en el
piloto. El propietario autorizó la migración y la actualización del catálogo:
staging tiene 17 migraciones completas y 31 permisos. Las asignaciones de
aprobadores y la primera apertura siguen pendientes de sus gates operativos.
No se crearon cuentas, aperturas ni movimientos reales de Tesorería.
La conciliación por cuenta y la excepción del motorizado pertenecen a T2.

La liquidación parcial de deuda USD distribuye el valor en libros pendiente
en proporción al principal liquidado y conserva el remanente para el último
pago. La apertura USD usa una base en NIO documentada por Finanzas. El saldo
de tarjeta y su diferencial conservan evidencia por moneda e importe.

El [PR #27](https://github.com/DylanRizo/sgi-comarca/pull/27) y la
[promoción #28](https://github.com/DylanRizo/sgi-comarca/pull/28) están fusionados.
API y web sirven `e8d7dc8f5614f0663d0fae65c29f0c6abeebe0df`, cuyo árbol coincide
con el candidato validado. El [CI de la promoción](https://github.com/DylanRizo/sgi-comarca/actions/runs/48585908693)
pasó lint, tipos, 442 pruebas unitarias, 423 de integración PostgreSQL y build.
Las [12 pruebas Playwright de Finanzas](https://github.com/DylanRizo/sgi-comarca/actions/runs/48483273188)
pasaron sobre el mismo código funcional. Se verificaron la restauración del
respaldo privado, la preservación de los datos de negocio, los estados `live`
y las respuestas HTTP. La comprobación visual autenticada del entorno publicado
sigue pendiente por un fallo de inicialización de la herramienta de navegador.
Véase la [evidencia de liberación](../deployment/treasury-t1-pilot.md).

## Marketplace remote schedule — implemented locally, 2026-11-18

Branch `codex/adr-024-remote-schedule` adds `SET_SCHEDULE`, the queue actions
`move` and `publish_now`, account names with spaces for account commands and
the optional `schedule` snapshot block (ADR-024 amendment of 2026-11-18). No
migration is required. Local evidence: API, web and contracts typecheck, lint
and Prettier on the changed files, all 422 unit tests, and the Chromium case
`08-integrations` with remote control enabled and disabled. The compatible bot
client passes its 498 tests. Nothing has been deployed; staging still serves
`4e2487b`.

## Marketplace listing safeguards — PR #15 deployed to staging, 2026-11-17

PR #15 carries the original #14 commit and the follow-up that hides actions
for exact twins, unknown listing states and snapshots awaiting a duplicate
check. The merge commit `4e2487b6de90357702398e7569230b3a1ad9a9b0` matches the
tested PR tree, passed its own CI and is live on both Render staging services.
The API accepted a real heartbeat from the restarted local worker and stored
the duplicate marker on all 50 rows. Read-only verification found 16 applied
migrations, none pending, and 28 permissions. See the
[deployment evidence](../deployment/marketplace-monitor-pilot.md#listing-safeguards--2026-11-17).

## Marketplace remote actions — enabled and verified, 2026-11-17

After viewing the consultation panel, the owner requested executable actions.
The local client now implements all 13 ADR-024 command adapters through the
existing bot services. A receipt and payload fingerprint are committed to local
SQLite settings before an effect begins. Terminal results survive lost responses
and are acknowledged after a valid SGI response. Repeated IDs reuse the result;
expired commands are rejected. Interrupted effects are reported for local-state
verification before another request. The worker's existing process lock keeps
command execution in its normal single-worker entry point.

All 470 bot tests pass, including 37 new command cases. The SGI's focused
three command-validation units and 16 real local PostgreSQL integration cases
pass. All 408 SGI unit tests, local lint, types and production build also pass.
Activation uses the deployed API/web implementation at `d59b328`, with the same
16-migration schema and 28-permission catalog. The bot modules, tests,
distribution manifest and configuration example are local uncommitted changes.

A fresh full Neon backup restored successfully with all 50 source table
fingerprints matching. Restoring first into PostgreSQL 18.4 exposed the newer
server's `pg_attver` metadata. The successful isolated restore used PostgreSQL
18.7, matching Neon, with the complete unmodified archive. The local SQLite
backup passed its integrity check and the preceding bot configuration was saved
privately.

The owner explicitly approved activating administrative control and testing a
request to review listings. The local `sgi.monitor.control_enabled` option and
Render's `MARKETPLACE_BOT_CONTROL_ENABLED` are true. The worker was restarted
while idle and advertises `monitor-control-1`. The API was redeployed at the
same exact commit and verified live and ready. Its other environment values
matched the pre-change configuration.

One `REQUEST_SCAN` was queued through the versioned application service with a
persisted private request ID for safe retries. The bot recorded one durable
receipt, completed the request and acknowledged the SGI response. The local
listing scan subsequently reported success. The SGI command is COMPLETED with
exactly one queued audit and one result audit. Read-only permission projection
checks verified control for the administrative account and consultation for
the other three active accounts. Unauthenticated monitor reads return 401.
Authenticated visual inspection of the enabled buttons remains pending; the
owner confirmed the earlier consultation panel was visible. See the
[control release evidence](../deployment/marketplace-monitor-pilot.md#remote-control-activation--2026-11-17).

## Marketplace monitor — PR #13 deployed to staging, 2026-11-17

PR #13 passed CI on its third attempt after GitHub's account restriction was
resolved. The candidate `a27e5d6` was merged as
`d59b328798e58d3792860f3d5cd4b3487e4c5908`; the merged tree equals the tested
candidate and its own CI passed. Both runs passed lint, types, unit tests,
PostgreSQL integration tests and production build. The earlier candidate also
passed its three focused Chromium integration cases.

Fresh read-only verification identified the intended Neon main branch,
PostgreSQL 18, 15 finished migrations, no unfinished migration and 28 permissions.
A new private full custom-format backup was restored into an isolated local
PostgreSQL container. Source and restore SHA-256 fingerprints matched for all
48 tables, including authentication and the migration ledger. The unchanged
checkpoint was verified again immediately before the write.

Only `20261113180000_marketplace_bot_monitor` was applied. The target now has
16 finished migrations and none pending or unfinished. All 47 pre-existing
application tables retained their data, projecting out the new nullable
integration-key binding when comparing fingerprints. The two new monitor
tables and instance-key bindings initially contained no rows. No bootstrap or
permission grant was needed.

Render API was deployed first, verified live and ready, then web was deployed
at the same exact merged commit. The owner explicitly approved advancing
`codex/staging-pilot`; its normal fast-forward to `d59b328` is complete. Health,
readiness, login and the monitor page respond successfully. The private monitor
API returns 401 without a session. The remote-control environment flag is
absent, so the deployed configuration keeps its approved false default.

The monitor client was adapted to the current local bot, including its
Windows/Mac secret-store abstraction, current lead-report shape and distribution
manifest. All 433 bot tests passed after including the new module in that
manifest. Google API dependencies emit an existing Python 3.10 support warning.
The changes in the local bot repository remain uncommitted.

One installation-bound `marketplace-bot.sync` key was created through the
versioned application service, with its audit event, and stored encrypted for
the Windows account running the worker. The selected lifetime is 90 days,
expiring on 2027-02-15. The existing catalog credential retains its own scope.
The worker was restarted after confirming no running queue/listing action or
unresolved publishing intent. The SGI received a real commercial snapshot from
the restarted worker, subsequent heartbeats continued, and the command table
remains empty. Read-only application projections were verified for all four
authorized active users with an ONLINE instance and control disabled. This pilot uses the
consultation protocol without requesting commands.

The live authenticated browser view has not been visually inspected. The
verified route, live heartbeat and passing browser tests are separate evidence.
Private backup manifests, deployment IDs, fingerprints and credentials remain
outside version control. See [the release procedure](../deployment/marketplace-monitor-pilot.md).

## Product specifications — PR #11 deployed to staging, 2026-10-21

The owner requested reviewing, correcting, implementing and deploying PR #11
(`4f41b4d`, fork branch `feat/adr-023-product-enrichment`) over the documented
main baseline `a0c2aa6`. Its original CI was green but it lacked PostgreSQL and
browser coverage for the new fields. Local branch is
`codex/review-product-enrichment`; there are no unrelated working-tree changes.

The review strengthens the photo link from an HTTP-prefix regex to a shared
HTTPS Drive-folder policy, supports explicit clearing and omitted-value
preservation, and removes unsafe draft links. The editor now obtains a private
server-computed capability instead of guessing ADMIN from `users.roles.manage`.
Readonly fields are omitted on save, while the backend independently enforces
both effective product-management and specifications-management permissions.
The owner approved initially granting the new delegable capability to ADMIN and
Luden, with later delegation/revocation through the existing access panel. The
28-permission manifest, unchanged nine reserved administrative capabilities and
separate live provisioning are documented in ADR-023. The owner separately
authorized the additive migration with a new private backup verified by full
restore, plus the staging permission catalog/ADMIN/Luden changes with audit.
Those separately approved operational gates are now complete, as recorded below.

The first 33 focused unit cases passed. An initial contracts build failed because
the universal package intentionally excludes DOM/Node globals; the shared URL
policy now accepts the caller's standard URL constructor without widening those
types or adding dependencies. PostgreSQL and browser cases have been added for
permissions, clearing, stale edits, idempotency, first receipts, escaped text and
mobile themes. Lint (9 tasks), typecheck (13 tasks), all 405 unit tests and the
complete 421-test PostgreSQL suite (37 files) passed. The RBAC change required
aligning exact bootstrap/session expectations, the temporary import-database
catalog count and the deliberately independent break-glass authorization matrix.
Recovery's seven cases and the complete final suite pass without loosening the
unique-ADMIN or nine reserved-capability invariants. An earlier failed recovery
test left temporary fixture assignments that caused a downstream suite failure;
correcting its catalog restored the full baseline. One interrupted local test
database was positively identified by this run's PID and removed while idle;
no operational database was touched. Production build passed all eight tasks.
Chromium passed all 18 selected Inventory, Products/Receipts, Counts, Settings
and Stock-retry tests together. New mobile light/dark screenshots were visually
reviewed at 390px with escaped multiline text, long-word wrapping and no
horizontal overflow. The first browser run hit Next's separate route-announcer
alert; test locators were scoped to the main content rather than weakening the
assertions, and the complete selected run passed. The lost-response/refused-retry
case proves one product, one first receipt balance and one movement with the same
key/payload across three attempts. No real product was edited for those tests.
Docker was initially stopped and was started for local-only PostgreSQL validation.
The review was published in two separate commits: `beabacd` for specifications,
validation and delegable access, and `05d513e` for uncertain stock-request recovery.
Both were pushed normally to the existing fork branch. PR #11 passed all remote
CI steps and was merged as `24978808c09278bfb619cdd05dfc7a99cd489f88`;
its tree is identical to the tested PR head. The merged commit also passed CI.
The local branch remains `codex/review-product-enrichment` and includes the merge
by fast-forward. No unrelated change or legacy source was modified.

Fresh direct read-only Neon preflight confirmed 14 completed migrations, exactly
the approved pending migration, 51 triggers, 47 application tables and 27
permissions. Ten Neon branches remained untouched. Two fresh private full
custom-format backups were verified by complete isolated local restoration;
each matched all 48 source tables, including authentication and the migration
ledger, using an exported consistent snapshot. Header, TOC and copied SHA-256
were checked. The first migration attempt stopped **before any write** because
an automatic `INTEGRATION_CATALOG_READ` changed audit/key-usage/rate-limit state
after the checkpoint. Read-only diagnosis confirmed no business-data change.
A second fresh verified backup passed the unchanged strict comparison; neither
the safety guard nor historical data was altered to get past it. Only the local
temporary restore databases and container archive copies were removed; the
private backups and operational evidence remain outside Git.

Only `20261020160000_product_enrichment_specs` was applied. Verification confirmed
15 completed migrations, none pending or unfinished, the same 51 triggers and
47 application tables, unchanged pre-existing data, and three nullable columns
with no defaults and all values NULL. The versioned `runBootstrap` command then
created exactly one permission, one ADMIN role grant and one audit event; users,
roles, credentials and personal assignments were unchanged. A separate approved
`UserAccessService.replaceOverrides` operation added only Luden's new GRANT and
one administrative audit event while preserving every other override. Initial
effective access was verified true for Dylan/Luden and false for Jean/Samantha.
No new administrator, financial permission or identity bypass was introduced.

Render API was deployed first at `2497880` and confirmed live with health and
readiness 200 before the ordinary fast-forward of `codex/staging-pilot`. Web
auto-deploy did not start, so an explicit exact-commit deployment was used. Both
services are live at `24978808c09278bfb619cdd05dfc7a99cd489f88`. Deployment IDs,
backup metadata and full fingerprints are private operational evidence, not Git
artifacts. A final direct read-only comparison against the post-grant baseline
found no additional changes in any table. Login returns 200; unauthenticated
GET specifications-access and POST products with the allowed Origin return
401 `SESSION_INVALID`. No real product, stock, sale or payment was changed to test
the release, and no connection string was persisted in a file or parent shell.

The browser reloaded the published site successfully but remained at login.
The owner was asked to sign in; authenticated live form inspection remains
pending, not a claimed successful visual check. The complete synthetic local
form/detail flows and 390px light/dark evidence passed as described above.
Next user check: Products → Editar ficha → Medidas, materiales y fotos.
See [the release procedure](../deployment/product-specifications.md).
Documentation-only commits may move main beyond this functional baseline;
they do not represent another deployment or require an exact HEAD match.

## Hybrid payments — PR #10 deployed to staging, 2026-10-19

The owner requested reviewing, correcting, implementing and deploying PR #10.
Its original commit `b20fceb` was a proposal/contracts-only change over the
documented release and failed CI Typecheck: an optional method was passed to
the old string-only payment service. The working implementation keeps the
unique full receipt and adds immutable `SalePaymentPart` allocations instead
of removing the uniqueness that ADR-021 depends on. ADR-022 records that
technical correction, exact full settlement, legacy hash compatibility and
the unchanged recognition/permission rules.

The API validates an exclusive request mode and exact positive split totals;
the database prevents incomplete or late/mutable allocations. Closing previews
use the recorded or reassigned receipt and count each sale once. The responsive
web payment panel shows the remaining amount and freezes payload/key after
an uncertain response. Existing receipts and the concrete previous correction
are not rewritten or replayed. No dependency or public route is added.

Local quality gates passed: Prisma validation/generation, lint (nine tasks),
typecheck (thirteen tasks), 373 unit tests in 74 files, 409 PostgreSQL integration
tests in 36 files and the production build (eight tasks). The existing unused
ESLint directive warning in user administration is unchanged. The initial strict
optional-property type error in audit metadata was fixed without weakening types.
The schema tests verify all 47 tables and 51 triggers on isolated local databases;
new cases cover concurrency, exact sums, rollback, immutable/late allocations,
HTTP authorization/CSRF and ADR-021 reassignment of the original hybrid receipt.

Chromium passed all 26 Sales/Finances tests, including keyboard confirmation at
390px, light/dark screenshots without horizontal overflow, visible breakdown,
and a committed payment with a lost response followed by a refused retry and
safe replay. No real sale/payment was created to test this feature.
Fresh read-only staging preflight confirmed
13 applied migrations, 47 triggers, 27 permissions and exactly the pending
`20261019160000_sale_payment_parts`; no staging write had occurred at that preflight.
Implementation commit `a27efac9929f12f76ee7f92055059b04920d0ff6` was published
to the existing PR's fork branch with maintainer editing enabled. All GitHub CI
steps passed, and PR #10 was merged as
`ceb86c2e56ee72b12a7f7da9102dad8a2b5b03a4`. The merged tree is identical to the
tested PR head. The local branch is `codex/review-split-payments`.

The owner explicitly approved this migration and a fresh private backup verified
by restore. Fresh preflight confirmed the direct Neon main/database/role target,
the 13 original migrations and the single approved pending migration. Neon still
had ten branches; none was deleted or modified for the checkpoint. A new full
custom-format PostgreSQL backup was created outside Git using verified TLS and
a read-only source connection. Its header, table of contents and copied-file
checksum passed. A full restore into a uniquely named local temporary database
matched all 36 protected-table fingerprints. That temporary database and the
container archive copy were removed; the private backup remains recoverable.

Only `20261019160000_sale_payment_parts` was applied. Immediate verification
confirmed 14 finished migrations, none unfinished, 51 triggers, zero payment
parts and unchanged fingerprints for all 46 pre-existing data tables. The
permission catalog remains at 27; no bootstrap, RBAC change or historical data
write ran. The process destination was not persisted into a file or environment.

Render API was deployed first at `ceb86c2`, then verified live before advancing
`codex/staging-pilot` by ordinary fast-forward to the same SHA. The automatic web
deployment did not start, so an exact-commit CLI deployment was used. Both API
and web are live at `ceb86c2e56ee72b12a7f7da9102dad8a2b5b03a4`; documentation-only
commits on main are not additional functional deployments. Login, health and
readiness return 200, while unauthenticated sales returns 401. An initial smoke
assertion incorrectly expected 401 for a POST without Origin: the versioned
origin guard correctly returns 403. Repeating the explicit cases passed with
403 `REQUEST_VERIFICATION_FAILED` without Origin and 401 `SESSION_INVALID` with
the allowed web Origin; no application/security change was needed.

Post-deployment direct read-only verification passed all 17 protected-table
fingerprints against the post-migration snapshot, with no real payment parts.
No real sale/payment was created for deployment testing, and the previous
paid-duplicate correction was not replayed. Private operational evidence and
the backup stay outside Git. After the owner renewed the session, the browser
successfully loaded authenticated sales. The combined Completed + Pending filter
confirmed no eligible sale on which to open the live payment panel. No paid sale
was changed and no fake sale was created just to expose the form. The panel's
complete flow and 390px light/dark coverage are verified by the 26 passing local
Chromium cases; an authenticated live panel inspection remains unavailable until
an actual eligible sale exists. Private browser evidence records that distinction.
See [the procedure](../deployment/split-payments.md).

## Financial UI and paid-duplicate correction — deployed, 2026-10-19

The owner explicitly authorized publishing the financial correction and the
paid-duplicate feature in separate commits, applying the migration, deploying
API/web and executing the concrete correction after checkpoint and fresh checks.
Finance commit `fc15299` and sales commit `93e65d3` were published separately and
merged through PR #9 as `47eb82f25380fc163a9e3f0854040d72486df955`.
Both the PR and integrated commit passed GitHub CI. The integrated tree was
verified identical to the locally tested feature tree. Fresh pre-commit
PostgreSQL runs also passed: eight financial-catalog tests and 29 sale/schema
tests. The earlier complete local gates are recorded below.

Fresh direct read-only staging checks confirmed the intended Neon main branch,
database, role, applied migrations and the requested sale pair. A strict checksum
check initially stopped on Windows line endings; comparing LF/CRLF variants
confirmed identical migration content, without editing historical migrations.
The first checkpoint CLI attempt exited `3221226505`; a read-only check confirmed
that no branch was created. The retry returned `ERROR: branches limit exceeded`.
No schema/business write preceded an independently verified checkpoint.

The owner then explicitly approved private PostgreSQL backups instead of deleting
any Neon branch. Separate pre-schema and pre-correction custom-format backups
were created outside Git with verified TLS and a read-only source connection.
Each was fully restored into a uniquely named temporary local database, and all
36 protected table fingerprints matched the source. Archive headers, table of
contents and copied-file checksums were also verified. The temporary restore
databases and container copies were removed; the private backups remain outside
the repository. No existing Neon branch was removed or overwritten.

Only `20261019040000_duplicate_sale_correction` was applied. Verification found
13 finished migrations, none unfinished, 47 non-internal triggers and unchanged
fingerprints for all 46 checked data tables. No bootstrap or RBAC grant ran.
Render API was deployed and checked before web, both at functional baseline
`47eb82f`. The staging branch points to that baseline. The advertised automatic
deploy did not start after the ordinary push, so exact-commit CLI deployments
were used. Health/readiness returned 200 with the database up; the new private
routes returned 401 without a session.

After renewed pair/authorization checks and the second verified backup, the
owner-approved correction was executed once through Dylan's authenticated web
session. Direct read-only verification confirmed the source cancelled, the
replacement paid through the unchanged original payment, the exact stock
restoration, one new cancellation movement and two actor-attributed audit events.
All 29 protected/non-target fingerprints remained unchanged. Both linked sale
pages showed the correction. The deployed finance form loaded six expense
categories and active responsible names; it was closed without creating an entry.
Real identifiers, amounts, snapshots, screenshots and backups remain private and
outside Git. Do not replay the correction or restore over later activity.

The previously pending independent cleanup check is also resolved: neither of
the two named E2E databases remained after Docker was reopened. No unrelated
temporary database was deleted. After a paid correction, do not roll back blindly
to the old API, which cannot interpret reassigned payments; use the operator
procedure and an explicitly approved incident recovery if needed.

## Paid duplicate correction — pre-release implementation/validation record

The owner approved voiding a mistaken paid duplicate whose correct sale already
exists, restoring only the mistaken stock and reassigning the single existing
payment without collecting again. ADR-021 records the bounded rule. Migration
`20261019040000_duplicate_sale_correction` adds nullable immutable-document links
and database coherence guards; no grant, bootstrap or historical data rewrite
is included. The private command requires active ADMIN plus effective
`sales.cancel`. Existing unpaid/in-transit cancellation is unchanged.

API and web resolve the original payment through the correction, show both linked
sales and require review, reason and physical-stock confirmation. Daily closing
creation and correction serialize by business date; a date with any existing
closing cannot be corrected. The local gates below are complete; no staging
correction had run at that point. Publication, migration, deployment
and the concrete correction were separately gated and have since completed as
recorded above; see the
[operator procedure](../deployment/duplicate-sale-correction.md). The pending
financial UI/catalog fix below was preserved as separate work before publication.

Final local verification: lint passed 9/9 packages (the existing unused-disable
warning remains), typecheck passed 13/13 tasks, Prisma validation passed, and
unit tests passed 334/334 across 71 files. The first complete PostgreSQL run
was 398/399 across 35 files: the only failure was the schema test's exact
44-trigger inventory, which needed the three new named correction guards.
Its exact expectation and the two new function names were updated, and the
complete rerun passed 399/399 tests across all 35 suites (one worker, temporary
local databases only). Earlier new-test fixtures were corrected to normalize
codes and revoke the active grant before testing DENY, without relaxing any
database, permission or lifecycle assertion. The first combined Chromium
sales/finances run was 22/24: the paid-duplicate mobile flow passed with stock
and single-payment assertions, but the lost-response test used an ambiguous
alert locator (Next also exposes a route announcer), and the DENY fixture
attempted to insert an exception over an active direct grant. The locator is
now scoped to the correction region, and the fixture revokes the previous
exception before inserting DENY in one transaction. No assertions were removed.
The complete browser rerun passed 24/24 Chromium sales/finances tests, including
lost response followed by CSRF refusal and exact replay. The 390px correction
review passed a horizontal-overflow assertion and was visually inspected in
light/dark screenshots. Final lint passed 9/9, typecheck passed 13/13 and the
production build passed 8/8 after the fixture and scoped-presentation fixes.
The first post-browser typecheck found a duplicated tail in the disposable
Next development route declaration `.next/dev/types/link.d.ts`. Only that
generated cache file was removed, official `next typegen` regenerated route
types, and the complete typecheck/build then passed without disabling checks
or changing TypeScript configuration. The tracked `next-env.d.ts` baseline
import was preserved; generated artifacts are not part of the functional diff.
The focused changed-source privacy scan and `git diff --check` passed. No
commit, push, migration in staging, permission grant or real-sale change was
included in those local gates. Publication and the operational result are
recorded in the newer release section above.

After the successful browser runners and build finished, an extra read-only
check for the two named E2E databases could not connect: Docker Desktop's Linux
engine pipe was unavailable, and no Docker Desktop/backend process was present.
The runners had already completed their awaited teardown with exit code 0, but
that independent cleanup recheck remains unconfirmed. Start Docker again before
future local PostgreSQL/browser runs; do not delete older unrelated temporary
databases or restart an external service to work around this local condition.

## Financial catalog correction — pre-release record, 2026-10-18

A direct read-only staging check found zero financial categories and zero
manual entries, explaining the empty required expense-category selector.
The focused correction adds an explicit, dry-run-first operator command for
the legacy financial vocabulary (nine categories), audited/idempotent creation,
empty/error/retry states in the entry dialog, and a finance-protected minimal
responsible-name directory. No migration or permission grant is needed. See
[the catalog procedure](../deployment/financial-catalogs.md). Catalog preparation
was separately authorized and completed below; the API/web improvements remain
local and unpublished at that point; their deployment is recorded above.

Local verification passed lint (9/9 packages; the pre-existing unused-disable
warning remains), typecheck (13/13 tasks), 332 unit tests across 71 files,
29 focused PostgreSQL tests across the catalog/entry/read suites, the complete
11-test Chromium finances/closings suite (including a 390px mobile expense),
and the production build (8/8 tasks). The PostgreSQL and browser runners used
temporary local databases only. The full repository PostgreSQL suite was not
rerun for this focused correction. The first parallel quality attempts were
interrupted for low available memory; the successful unit run used one worker.
Browser test selectors and the Strict Mode outage simulation were corrected
before the final green suite; assertions were not removed.

The owner then explicitly authorized preparing only the nine financial
categories. A fresh read-only check verified the Neon staging project's direct
main-branch destination, all twelve finished migrations, an active finance
actor, an empty catalog and a nine-category dry-run with no writes. Checkpoint
`checkpoint-pre-financial-catalogs-2026-10-18` was created from main and verified
`ready`, without compute. The first creation attempt returned exit code 1 and
created no branch; a read-only branch check confirmed that before the same
checkpoint step was successfully repeated. No business write preceded it.

The tested operator command then created exactly nine active categories
(six EXPENSE, three INCOME) and nine actor-attributed audit events. Read-only
verification preserved all 35 protected non-target table fingerprints and all
historical audit rows; a repeat dry-run returned no planned changes and nine
unchanged categories. Financial entries remain at zero. Private preflight,
checkpoint and verification evidence stays outside Git. No real expense,
inventory change, permission grant, migration, commit, push or deployment is
included. Preparing the catalog unblocks the currently deployed form after
reopening it; publishing the named-responsible UI requires the new API first
and then the web under a separate publication/deployment request.

This document is the repository handoff snapshot. Code, migrations, and tests
remain authoritative. Revalidate external operational state before acting on it.

## Consolidation into `main` — 2026-10-03

`main` had last absorbed the deployed line at `b61e711` through PR #1
(2026-09-17). The deployed line then advanced to `194fb3a` with sale payment
recording (ADR-018, migration `20260926120000_sale_payment_recording`,
permission `sales.record_payment`), transfer valuation inheritance (ADR-019),
seller attribution, user reactivation, Alexa lookup improvements, mobile
inventory UX and a mobile theme-control fix. Branch
`claude/consolidate-staging-into-main` starts from `codex/consolidate-staging`
(`c0696ec`, documentation-only over `194fb3a`) and merges `main` without
rewriting either history. The only conflicts were documentation; no
functional file needed a manual resolution. It adds no business rule,
migration, RBAC grant or staging mutation of its own.

## Sale payment recording — deployed to staging, 2026-09-27

The owner approved an explicit payment workflow after observing completed sales
listed as pending. The versioned implementation records payment for operational
sales that are `COMPLETED` and `PENDING`; delivery confirmation and payment
remain separate transitions. The immutable `sale_payments` document stores the
exact sale total and currency, server timestamp, method and responsible user.
The status transition is protected by database triggers, actor-scoped
idempotency and the explicit `sales.record_payment` permission granted to the
`SALES` role. Cancelled sales are presented as `No aplica` without rewriting
their historical payment status. Partial payments, reversals, refunds and any
change to financial-recognition rules remain outside this decision; see ADR-018.

Functional commits `4c98fd0` (mobile theme control) and `15a57fc` (sale payment
recording) were merged with the already deployed transfer-valuation fix in
`194fb3aa6484efe4ad341e84f841210a66689bae`. Both
`codex/consolidate-staging` and `codex/staging-pilot` were pushed to that exact
commit before deployment.

Before the staging write, Neon project `sgi-comarca-staging` and its direct
non-pooled `main` connection were positively verified. Checkpoint branch
`checkpoint-pre-sale-payments-2026-09-27` was created from `main` and reached
`ready`. Migration `20260926120000_sale_payment_recording` was the only pending
migration and applied successfully. The idempotent bootstrap created one
permission and one role grant; the staging manifest now has 27 permissions,
Dylan remains active, and the follow-up diagnostic reported zero unfinished
migrations. The connection environment variable and clipboard were cleared
afterward.

Render's advertised automatic deploy did not start after the ordinary push, so
both services were deployed explicitly by exact commit. API deployment
`dep-dast0fvpn0mc739u1j00` and web deployment
`dep-dast0gojo6nc73da03eg` reached `live` on `194fb3a`. Public read-only smoke
checks returned HTTP 200 from API health, API readiness with `database: up`, and
the web login page.

Pre-merge verification passed Prisma generation and validation, lint (with the
pre-existing unused-disable warning), typecheck, 68 unit files / 304 tests, 32
PostgreSQL integration files / 354 tests, the 9-test Chromium sales flow and the
production build. After merging the independently verified transfer-valuation
fix, the combined tree passed lint, typecheck, 69 unit files / 311 tests, five
focused PostgreSQL integration files / 77 tests, and the production build. The
separate preceding mobile theme-control commit changes
`apps/web/app/globals.css`,
`apps/web/components/layout/authenticated-shell.tsx` and
`apps/web/e2e/90-responsive.e2e.ts`; the responsive Chromium gate passed 9/9.

## Consolidation snapshot — 2026-09-27

The deployable line is `codex/staging-pilot`, not `main`. The functional state
of `codex/staging-pilot` and `codex/consolidate-staging` is exact merge commit
`194fb3aa6484efe4ad341e84f841210a66689bae`; a later documentation-only commit
may legitimately move the consolidation branch without changing the deployed
application baseline.

The latest direct staging evidence confirms 12 finished migrations through
`20260926120000_sale_payment_recording`, zero unfinished migrations, 27
permissions, 14 units, one product group and Dylan active. Older product,
balance, role and user counts elsewhere in this document are historical and
must be revalidated before relying on them for an operational write.

## Consolidation snapshot — 2026-09-17 (historical)

Superseded by the 2026-09-27 snapshot above and by the 2026-10-03 consolidation
below; kept because it records the first merge of the deployed line into `main`.

The repository baseline is `main` at merge commit `fa85292`, produced by PR
[#1](https://github.com/DylanRizo/sgi-comarca/pull/1). The externally deployed
runtime remains `codex/staging-pilot` at `b61e711`; the commits after that
deployed SHA add only repository hygiene, source normalization,
cross-workspace typecheck ordering and a Windows-safe E2E launcher. No
business rule, migration, RBAC grant or staging mutation is part of the
consolidation delta.

Public read-only checks on 2026-09-17 returned HTTP 200 for API health, API
readiness, and the web login page. This confirms public availability only and
was followed by a direct read-only database fingerprint.

The latest direct evidence identifies Neon database `sgi_comarca_staging`,
role `sgi_staging_owner`, PostgreSQL 18.6 in a read-only transaction, with 11
finished migrations, zero unfinished migrations, 6 roles, 4 users, 26
permissions and 26 active role grants. Operational inventory has advanced
since the 2026-09-13 snapshot: staging now has 119 products, 91 balances, all
91 positive, 267 total units and zero negative balances. The ledger has 91
`RECEIPT` movements totalling +268 and one `ADJUSTMENT` of -1.

The staging line contains the completed FASE 9 and FASE 10 work already present
on `main`, plus the operational products/receipts/count-correction release,
administration, Alexa account linking and refresh-token hardening, the
counted-product workbook importer, read-only integration keys, seller
attribution, transfer valuation inheritance, mobile inventory UX, mobile theme
control and explicit sale payments.

`main` carries this line once the 2026-10-03 consolidation pull request is
merged. CI runs on pull requests and pushes to `main`, not on ordinary pushes to
`codex/staging-pilot`, so that pull request's CI is the cross-platform gate for
the combined tree. Its local verification and limits are recorded in its
description.

Operational follow-ups remain separately gated: the first formal physical
count, first sale, first financial entry, first closing, first Marketplace key
issuance, and the final Alexa unlink/relink after the refresh lifecycle fix.
Waves 3+ of the legacy import remain unimplemented and blocked by the open
legacy decisions. No older section of this document authorizes any of those
writes.

The 2026-09-17 count preflight found two historical count sessions, both
cancelled, both with zero lines, and no `OPEN` or `PENDING_APPROVAL` session.
Four active users can capture counts and only Dylan can approve one. The
database is structurally ready for the first formal count, but no fresh
physical observation was available to the operator. System quantities and the
historical workbook must not be presented as a new physical observation. No
count session, backup, adjustment or other staging write was created during
this preflight; the private pre-write checkpoint remains immediately before
the first authorized write after a real observation is supplied.

## User access administration (versioned; not deployed)

On 2026-10-02 the owner approved completing Phase A of the
[administration panel plan](../plans/admin-settings-panel.md) and the two
decisions recorded in
[ADR-020](../decisions/ADR-020-user-access-administration.md): once a database
is in use the panel, not the manifest, owns people's roles and exceptions; and
the panel applies conservative limits (no assigning or removing `ADMIN`,
administrator-only permissions granted only to the ADMIN, and the ADMIN never
denied `users.read` or `users.roles.manage`).

The change adds `PUT /api/v1/users/:id/roles`, `PUT /api/v1/users/:id/permissions`
(both `users.roles.manage`, complete-set replacement, idempotent),
`GET /api/v1/permissions` (`users.read`) and the "Editar acceso" dialog in
`/settings`. It also changes the deployed `POST /api/v1/users/:id/reactivate`
(`14fcb20`): instead of answering 409 when the account cannot sign in again,
reactivation returns it to `PENDING_ACTIVATION` so it can receive a new
invitation; an account that kept its credential and activation still returns
to `ACTIVE`. Every effective change revokes or inserts
rows (never deletes) and writes one audit event inside a `Serializable`
transaction that locks the ADMIN role and the target user. No migration and no
new permission: the manifest keeps the deployed 27 permissions and 27 role
grants.

**Operational consequence:** on a live database `db:bootstrap` no longer
compares or creates per-person roles and direct grants. It validates the exact
catalog, exactly one ADMIN, and that administrator-only direct grants belong
only to that ADMIN. `auth:recover-admin` validates the same instead of the four
pinned role profiles. Granting a newly added permission to a person in staging
is now done from the panel, not by bootstrap.

Local verification on 2026-10-03, after reconciling with the consolidated
deployed line (27 permissions), with the limits of this environment stated:
API, database and contracts typecheck and lint (only the pre-existing
unused-disable warning), 252 unit tests in those packages, and PostgreSQL
integration 358/358 across 30 files, including `user-access.integration.spec.ts`
and the updated bootstrap and admin-recovery specs. The legacy-importer and
legacy-profiler packages could not load because this sandbox's network policy
blocks `cdn.sheetjs.com`, from which `xlsx` is installed. The web typecheck,
production build and complete Playwright suite ran in a temporary copy where
only `xlsx` was replaced by a local stub: 57/58 passed, the single failure being
the workbook-import case that calls `xlsx` itself. Remote CI with the real
dependency is the gate for those areas. Nothing was deployed and staging was
not touched.

## Transfer valuation inheritance — 2026-09-26

A transfer created the destination balance with `NULL` price and cost and only
added quantity. With real stock this made the integration catalog report the
whole product as `priceIssue = MISSING`, so the Marketplace publisher withheld
it, and ADR-009 rejected sales from the destination for missing cost. The
verified case was a wristband transfer from Casa Dylan to Casa Jean; eight
products were affected on 2026-09-26.

The owner approved the inheritance rule recorded in
[ADR-019](../decisions/ADR-019-transfer-valuation-inheritance.md). The fix was
implemented as `dc3b7ea`, merged into the consolidated release, and is now live
in both Render services at `194fb3a`. It has no migration, RBAC or contract
change. The already affected balances are being completed manually by the owner
in Inventario > Valoraciones; no data correction is part of this change and any
such correction remains a separate gate.

## Sale seller attribution deployment — 2026-09-22

The owner reported that operational sales created from the web application did
not identify the authenticated user as seller in either the sale detail or
sales analytics, and authorized the fix, commit, push and staging deployment.
Functional commit `7fd2e4d` now defaults a new operational sale to its
authenticated creator unless another active seller is supplied explicitly.
Existing operational rows with a null seller resolve their audited creator on
reads, analytics and closing previews without rewriting history; legacy-import
rows do not inherit a technical importer.

Local verification passed typecheck, lint, 301 unit tests, 47 focused
PostgreSQL integration tests, the seven-test Chromium sales flow and the
production build. All 15 changed files passed focused Prettier validation,
`git diff --check` and a staged secret scan. Repository-wide `format:check`
continues to report 172 pre-existing files outside this change.

Both deployment branches were pushed to exact commit
`7fd2e4d8bd393c22e61c5c95d1dc1a0b9d81489c`. Render API deployment
`dep-dapkeogu01pc73cv36lg` and web deployment
`dep-dapkep8u01pc73cv3a4g` reached `live` on that commit. Read-only HTTPS smoke
checks returned API `status: ok`, readiness `status: ready` with
`database: up`, and HTTP 200 for the web login page. This release added no
migration, RBAC change or staging database mutation.

## Alexa guided product lookup deployment — 2026-09-18 to 2026-09-20

The owner authorized committing, pushing and deploying the first conversational
recognition improvement for inventory queries. Functional commit `93aa537`
adds a guided `consultar existencias` flow that asks for the product before the
warehouse, ranks product tokens independently of spoken order, accepts bounded
near matches and common spoken colour/size variants, and preserves
clarification whenever candidates tie instead of guessing. The real catalog
continues to come from the SGI API and is not embedded in Git.

Local verification passed the Alexa adapter suite (including the new catalog
resolution coverage), the Alexa-hosted bridge tests, the complete unit suite
(68 files / 298 tests), the complete PostgreSQL integration suite (32 files /
349 tests), lint (9/9 tasks, with the pre-existing unused-disable warning),
typecheck (8/8 tasks), build (8/8 tasks), Prisma validation, focused Prettier
validation, the staged secret scan and `git diff --check`. No browser test was
required because this change does not alter a web interface.

Render deployment `dep-damq2mbncjis73ce5bmg` made exact commit `93aa537` live
on the staging API. Read-only smoke checks returned HTTP 200 from both
`GET /api/v1/health` and `GET /api/v1/ready`; readiness reported `status: ready`
and `database: up`. The web service was intentionally not redeployed because no
web code changed. No migration, RBAC grant, operational inventory write or
Alexa-hosted Lambda-code change was part of this deployment.

On 2026-09-20 the Development interaction model for Spanish (Mexico) was
uploaded through SMAPI and all four Amazon build steps succeeded: quick language
model, full language model, dialog model and name-free interaction. A read-back
matched the versioned model byte-for-byte after canonical JSON normalization
(`sha256 d0ca4e7e2cbb5368f172cef3b95874bafd761817ce1f27241f44a4cfb70fb49b`),
including the bare `consultar existencias` utterance. Account linking was not
changed, so already linked Alexa accounts do not need to be linked again.

The live Render control-plane check reported automatic deploy enabled for both
services even though the versioned `render.yaml` declares it disabled. No
configuration was changed silently; the API was deployed explicitly by commit
after the ordinary push did not create a webhook deploy. Reconcile this drift
before relying on automatic staging deploys.

## Alexa long-product query deployment — 2026-09-17

The owner authorized publishing and deploying the Alexa query fix after loading
most of the operational product catalog into the SGI. Commit `8bf570d` improves
long inventory utterances without embedding the real catalog in Git: it
collapses an exactly repeated product phrase, removes a spoken `bodega` or
`almacen` prefix before warehouse lookup, normalizes final spoken size letters
such as `eme` to `M`, adds representative synthetic long-product samples and
adds the approved short warehouse names as synonyms. Ambiguous catalog matches
still elicit clarification instead of guessing.

Local verification passed the 14 Alexa adapter tests, 5 Alexa-hosted bridge
tests, the complete unit suite (67 files / 293 tests), the complete PostgreSQL
integration suite (32 files / 349 tests), lint (9/9 tasks, with the existing
unused-disable warning), typecheck (8/8 tasks), build (8/8 tasks), Prisma
validation, JSON parsing and `git diff --check`. The three changed Alexa files
passed focused Prettier validation. The repository-wide `format:check` remains
red on 184 pre-existing working-tree paths and was not "fixed" by mixing a mass
format rewrite into this bug fix.

Render deployment `dep-dam46kvcgkoc7389d700` made `8bf570d` live on the staging
API. A subsequent read-only request to `GET /api/v1/ready` returned HTTP 200,
`status: ready` and `database: up` at `2026-09-17T19:49:02.307Z`. The Alexa
Developer Console saved and successfully built Development model version 3 for
Spanish (MX) at 2026-09-17 13:48 America/Managua, with zero model errors and
zero warnings. The Lambda bridge, account-linking configuration, RBAC, schema,
operational database and inventory data were not changed by this deployment.

## Read-only integration keys (deployed and enabled; first key not recorded)

On 2026-09-12 the owner approved connecting the Facebook Marketplace bot to the
SGI through a revocable read-only integration key, publishing only stocked
products at the SGI sale price and withholding products whose price is mixed
across warehouses, flagged for review or missing. The design is recorded in
[ADR-017](../decisions/ADR-017-integration-keys-read-only.md) and the operator
guide in [the Marketplace bot integration](../integrations/marketplace-bot.md).

The branch `codex/integration-keys-marketplace` (from `codex/staging-pilot`)
adds migration `20260912120000_integration_keys` with tables
`integration_keys` and `integration_rate_limit_windows`, the ADMIN-only
permission `integrations.manage` (26 permissions in the bootstrap manifest),
hash-only 43-character keys shown once with a mandatory expiry of at most 90
days, owner-bound revalidation of `inventory.read` on every request, a
persistent per-minute limit, `GET /api/v1/integrations/catalog` projecting only
code, name, description, total stocked quantity, sale price and price issue (never
cost), key management endpoints and the `/settings/integrations` page. Everything
is gated by `INTEGRATION_KEYS_ENABLED`, off by default.

Local verification passed lint (9/9 tasks, only the existing unused disable
warning), typecheck (8/8), build (8/8), Prisma schema validation, the 14
integration-key PostgreSQL tests, the updated schema and bootstrap counts, and
the focused Chromium settings and integrations suites (5/5). In the full
sequential run on this Windows machine, the legacy-profiler golden test fails
only because `core.autocrlf` rewrites its fixture to CRLF, and three unit files,
the inventory-count lifecycle hook and the persistent-commit TOCTOU case failed
under load but pass when run on their own.

The owner authorized committing and pushing the branch on 2026-09-13 as commit
`0084137`, without merging it into `codex/staging-pilot`.

On 2026-09-13 the owner authorized the staging preflight and then the migration
with its bootstrap. The owner ran both scripts locally so the Neon connection
string never left their terminal. The migration was first rehearsed on a local
restore of the pre-migration backup, where it applied only the new migration
and the bootstrap created exactly one permission, one role grant and one audit
record. On staging, the target was positively verified in a read-only session
as database `sgi_comarca_staging`, role `sgi_staging_owner`, PostgreSQL 18.6,
with 10 finished migrations, zero unfinished, the Alexa migration as the latest,
no integration tables, 25 permissions, 25 active role grants, 6 roles, 4 users,
28 products and 20 inventory balances, all 20 stocked.

`pnpm db:migrate:deploy` applied only `20260912120000_integration_keys`, and
`pnpm db:bootstrap` created only `integrations.manage`, its active `ADMIN`
grant and one audit record. The read-only verification afterwards found 11
finished migrations, zero unfinished, both integration tables present and
empty, 26 permissions and 26 active grants, with roles, users, products and
balances unchanged. Private custom-format checkpoints, verified with
`pg_restore --list` and kept out of Git under `backups/`:

| Checkpoint | File | Size | Archive entries | SHA-256 |
|---|---|---:|---:|---|
| Pre-migration | `sgi_comarca_staging_pre_integration_keys_20260913T194421Z.dump` | 256,861 bytes | 415 | `4908743e196d4605959f3b7db1751b8c2fd5a39265a94d270ed1059b34e1ca02` |
| Post-migration | `sgi_comarca_staging_post_integration_keys_20260913T194601Z.dump` | 262,075 bytes | 425 | `f846716789a71af2343c23ba91453bec4160aad2e75741a07841c1623f9ffcdb` |

After the migration the API still returned 200 for health and for readiness
with the database `up`.

The owner then authorized deploying the code and enabling the flag. The branch
was fast-forwarded into `codex/staging-pilot` at `6400449`. Because both Render
services keep `autoDeployTrigger: 'off'`, the deploys were triggered manually for
that exact commit: API `dep-dajfvd3m8hqs73859p90` and web
`dep-dajg0cojo6nc73dnmdhg`, both `live`. With the flag still off, the API
returned 200 for health and readiness, 401 for the catalog without a key, 503
for a well-formed but unknown key, 401 for key management without a session,
and `cache-control: no-store` on the catalog. The web returned 200 for `/login`
and for `/settings/integrations`.

The owner set `INTEGRATION_KEYS_ENABLED=true` on `sgi-comarca-api-staging` from
the Render dashboard, which deployed `dep-dajgrs6k1f9s73djm2mg` on the same
commit (`live`). Afterwards the unknown well-formed key returned 401 instead of
503, while health, readiness, the keyless catalog and key management kept
their expected responses. As of the last recorded check on 2026-09-13, no
integration key existed yet. The first issuance must be revalidated before it
is attempted, shown once, and stored only in the Marketplace bot panel.

## Alexa real-read integration (deployed and account linked)

The owner approved the bounded architecture on 2026-09-09 and explicitly
authorized its staging preflight, migration and deployment on 2026-09-10. The
private Alexa-hosted bridge, OAuth 2.0 Authorization Code + PKCE account
linking, hash-only revocable tokens, 30-request/minute persistent limit,
dedicated bearer authorization, safe inventory/sales projections,
consent/revocation UI, schema migration and tests are versioned on
`codex/staging-pilot` through commit `fd22f30`. The synthetic POC remains
available as local adapter fixtures.

Final local verification passed lint (9/9 tasks, with only the existing unused
disable warning), typecheck (8/8 tasks), 65 files / 282 unit tests, 31 files /
335 PostgreSQL integration tests, build (8/8 tasks), Prisma schema validation
and the focused Chromium account-linking flow. The browser test found and fixed
a real consent defect: the initial form read `FormData(form)` without its
submitter, so both buttons sent `approved: false`; the final implementation
derives the decision from the actual submit button and the regression test
asserts `approved: true` for `Vincular Alexa`. The E2E harness now also builds
`@sgi/contracts` before starting the API so a clean run cannot consume a stale
runtime export.

The staging target was revalidated directly before mutation as database
`sgi_comarca_staging`, role `sgi_staging_owner`, PostgreSQL 18.6, with nine
finished migrations, zero unfinished migrations and no Alexa tables. A private
custom-format pre-migration backup was created and verified with
`pg_restore --list`. `pnpm db:migrate:deploy` then applied only
`20260909120000_alexa_account_linking`. A second verified checkpoint was taken
before the separately approved administration bootstrap; that bootstrap added
only permissions `users.read` and `users.roles.manage`, their two active ADMIN
role grants and one audit record. It created no user, credential, invitation,
warehouse or business row.

The final private post-bootstrap checkpoint is
`sgi_comarca_staging_post_alexa_admin_bootstrap_20260910T195112Z.dump`
(233,822 bytes, SHA-256
`dbb4c010e6b638bec25a5fea2bffe6aab7c1021ceb3c8c2d898a37e18201a3dd`),
with 437 archive entries accepted by `pg_restore --list`. The post-operation
read-only check found ten finished migrations, zero unfinished migrations,
four empty Alexa tables, 25 permissions, 25 active role-permission rows, both
expected ADMIN grants, and still zero products, inventory balances, inventory
movements and sales. Subsequent owner login activity accounts for one active
session and the latest authentication audit record; it is not a deployment
mutation.

Render API and web deploys for `fd22f30` both reached `live`. HTTPS checks
returned 200 for API health, API readiness with database `up`, the web root and
`/alexa/link`. Both services track `codex/staging-pilot` and automatic deploys
were explicitly enabled after the successful manual smoke gate.

The Alexa-specific Render configuration, Amazon account-linking configuration
and Alexa-hosted bridge were subsequently deployed through the approved staging
procedure. On 2026-09-10 the owner completed the consent flow from the Alexa
mobile application and received Amazon's account-linked confirmation. The skill
can therefore use the linked SGI identity for its bounded read-only inventory
and in-transit sales queries. This is an operational snapshot; revalidate the
link and the intended staging target before relying on it. Continue to use the
[real connection guide](../integrations/alexa-real-integration.md) for changes;
do not expose the generated client secret or copy sessions between
environments.

On 2026-09-12 the owner reported repeated account-link prompts and authorized
the bounded renewal fix. The implementation now follows Amazon's token-lifetime
and rotation guidance: one-hour access tokens, rotating 180-day refresh tokens
and a non-extending 60-second reuse grace for a just-rotated refresh token.
Only the technical `ROTATED` reason receives grace; explicit unlinking,
reauthorization, credential changes/revocation and disabled users remain
immediate invalidation boundaries. This change requires no schema migration or
RBAC change. Commit `1fb6b716ea0e77d67df8fdceee8bd4c19d93d3fc` was deployed
to the staging API as Render deployment `dep-dainmnojo6nc73fle2v0`; it reached
`live` and `GET /api/v1/ready` returned `200` with the database `up`. The full
integration gate passed 31 files and 335 tests. One final unlink/relink in the
Alexa app remains an owner action so Alexa replaces the tokens issued under the
old lifecycle.

## Counted-product workbook import (deployed; operational evidence to reconcile)

The private Products area now includes `/products/import`, a focused importer
for the initial physical-count workbook. It reads the workbook locally in the
browser, validates its expected headers and values, ignores catalog rows without
a warehouse count and computes stock from the warehouse physical-count columns
instead of trusting a potentially stale footer total. The preview must be
reviewed before starting the mutation.

The importer reuses the existing protected product and stock-receipt APIs, CSRF
protection, backend authorization, immutable inventory movements and
transactional initial receipts. It requires the existing product-management,
stock-receipt and valuation permissions. Deterministic idempotency keys make an
exact-file retry safe: the same workbook cannot add its opening stock twice.
Rows with an explicit zero count create the product without fabricating an
inventory movement. Missing unit and product-group values use the documented
SGI defaults `UNIDADES` and `GENERAL`.

The owner's source workbook was preserved outside Git and passed the production
parser with 28 counted variants, 19 with positive stock, 9 with zero stock and
62 total physical units. Its displayed footer says 56, but three counted rows
sum to the six-unit difference; the importer correctly uses the physical
warehouse cells.

The 2026-09-17 read-only reconciliation closes the earlier evidence gap without
repeating an import. On 2026-09-11 staging created 28 products and 20 receipt
items totalling 64 units: 19 initial-workbook receipts account for the 62
physical units and one separately documented missing item added 2 units. The
subsequent audited manual adjustment of -1 left 63 units. On 2026-09-16 a
second operational workbook run created 91 products and 71 positive receipts
totalling 204 units. Current lineage is therefore 119 products, 91 receipts
totalling 268 units, one -1 adjustment and a final balance of 267 units. Audit
counts match 119 `product.created`, 91 `stock.received` and one
`inventory.adjusted` event. This explains current staging state but is not a
fresh physical count and does not authorize another import.

## Free staging pilot (Render + Neon)

On 2026-09-03 the owner approved the bounded free staging pilot documented in
[ADR-013](../decisions/ADR-013-free-staging-pilot.md). An isolated Neon project
named `sgi-comarca-staging` was created in `aws-us-east-1` with PostgreSQL 18.
The direct read-only fingerprint confirmed database `sgi_comarca_staging`, role
`sgi_staging_owner`, one default branch named `main`, zero public tables and no
`_prisma_migrations` table. No connection string, credential or private ID was
written to the repository.

On 2026-09-04 the owner explicitly authorized the schema-only gate. The target
was revalidated by project, region, PostgreSQL major, branch, database and role;
the schema was still empty and all six previous Neon operations were finished.
The branch `checkpoint-empty-2026-09-04` was created from `main` without its own
compute. `pnpm db:migrate:deploy` then applied the seven versioned migrations to
`main`. Direct verification found 35 public tables, seven finished migration
rows, zero unfinished migrations, zero active Neon operations, and zero rows in
the inspected bootstrap and operational tables.

The owner then explicitly authorized the structural-bootstrap gate. After a
second positive target check, the branch
`checkpoint-pre-bootstrap-2026-09-04` was created from `main` without its own
compute. Two bootstrap attempts reached Prisma's default five-second
interactive-transaction timeout and rolled back completely. The focused fix
sets the bootstrap transaction timeout to 30 seconds while preserving
`Serializable` isolation; formatting, database-package lint/typecheck and the
7/7 bootstrap integration cases passed before the retry. The corrected
`pnpm db:bootstrap` run created exactly 6 roles, 20 permissions, 4 pending
users, 3 active warehouses, 11 active user-role grants, 20 active
role-permission grants, 2 active direct user grants and 1 bootstrap audit log.
Direct verification found no revoked grants, password credentials, sessions,
invitations, products, inventory balances or movements, sales, financial
entries, closings or inventory-count sessions, and no active Neon operation.

The owner explicitly authorized the Git publication gate on 2026-09-04. Branch
`codex/staging-pilot` was created from `main` at `37e97e4`; the bootstrap
timeout fix, reviewed UI polish, and Render/Neon pilot configuration were kept
in separate auditable commits and published only to that branch. Validation
passed Prisma schema validation, lint 8/8, typecheck 7/7, unit tests 61 files /
249 tests, integration tests 29 files / 318 tests, build 7/7 and Playwright
42/42. Every file in the gate passes an explicit Prettier check, `git diff
--check` and the secret scan. The repository-wide `pnpm format:check` remains
red on 223 pre-existing files outside this gate, including the untracked
`.agents/` plugin cache; those files were not reformatted or committed.

The owner explicitly authorized the Render-services gate on 2026-09-04. The
official Render CLI validated the manifest after removing the Free-tier-only
unsupported shutdown-delay setting and declaring the Git repository. Because
the dashboard browser was unavailable, the two manifest-equivalent services
were created directly with the CLI instead of attaching a Blueprint. Both use
the Free plan in Virginia, track `codex/staging-pilot` with automatic deploys
off, and deploy commit `3425351`; no Render database or paid resource exists.
The API uses the pooled Neon connection as a Render secret, and both HMAC
secrets were generated locally in memory and transmitted only to Render.

The initial web build exposed a clean-checkout defect: it did not generate the
Prisma client before Next.js typechecking. Adding `pnpm db:generate` to the web
build command fixed the deploy. Both services are now `live`; read-only HTTPS
checks returned 200 for API health, API readiness and the web login page. No
migration, bootstrap, import, invitation or business mutation ran from Render.
This remains a time-bound external snapshot, not permanent live truth. The full
HTTPS/cookie/cold-start smoke gate and every activation or data gate remain
separately controlled in the
[pilot runbook](../deployment/render-neon-staging-pilot.md).

The owner then approved two staging-only custom domains. Hostinger CNAMEs now
map `sgi.lacomarcanic.com` to the Render web service and
`api-sgi.lacomarcanic.com` to the Render API service; the root domain, `www`,
mail and the existing store were not changed. Render reports both domains as
verified. Both services deployed commit `5a668ae`; HTTPS health, readiness and
login returned 200, the web bundle references only the custom API origin, CORS
accepts the custom web origin with credentials, and the session cookie retains
its host-only, Secure, HttpOnly, SameSite=Lax and root-path attributes. The
`onrender.com` domains remain enabled as an operational fallback. See
[ADR-014](../decisions/ADR-014-staging-custom-domains.md).

The first requests after more than 15 minutes without test traffic returned 200
in 839 ms for API readiness and 383 ms for the login page. Both deployments
remained `live`, and the post-request log review found no secret values. This is
one observation, not an availability guarantee for the Free tier.

The owner explicitly authorized the initial private ADMIN invitation on
2026-09-04. A pre-mutation check confirmed one pending assigned ADMIN, no active
ADMIN, credentials, sessions or invitations, the exact approved authorization
matrix and no active Neon operation. The branch
`checkpoint-pre-initial-admin-2026-09-04` was created from `main` without its
own compute. One CLI attempt exited before producing a token and left no partial
write; after a fresh read-only matrix check, the interactive CLI created the
initial invitation at 18:13:52 UTC, expiring at 18:13:52 UTC on 2026-09-05. The
post-check found exactly one valid invitation, one pending and zero active
ADMINs, no credential or session, one matching audit event and no active Neon
operation. The raw token was delivered only through the private channel and is
not stored in the repository. Account activation and login/logout verification
remain pending.

## Historical Git state before the staging-pilot line

The current repository HEAD is always determined dynamically. This document
never records an authoritative "current" HEAD of its own, because any commit
that updates the handoff would immediately invalidate such a field.

- Repository: `DylanRizo/sgi-comarca`.
- Pilot deployment branch: `codex/staging-pilot`, based on `main` at `37e97e4`.
- Branch: `main`, except the FASE 9 work below, which lives on
  `migration/09-reports` and is not yet merged into `main`.
- Expected working tree before starting work: clean.
- Committed FASE 9B.1 physical count application and REST API on
  `migration/09-reports`; resolve its hash dynamically with `git log`.
- Committed FASE 9A schema/RBAC fixes (break-glass authorization matrix,
  legacy importer, migration column reference) on `migration/09-reports`:
  `b55aef9`.
- Committed FASE 9A physical count schema and RBAC foundation on
  `migration/09-reports`: `2671d5d`.
- Committed FASE 8C UI and its e2e suite, closing FASE 8 end to end:
  `1e304cf`.
- Committed FASE 8B application/API closure: `6090001`.
- Committed FASE 8B.1–8B.4 implementation baseline, including the transactional
  closing read fix: `a0b9cf64a11bbbc885a71dd0396f6db11310ad3c`.
- Committed FASE 7C implementation and initial E2E baseline:
  `fb21e2277b491a69fa41448246797bf4323f2be3`.
- Committed FASE 7B implementation baseline:
  `b75adfd102fcedfa60f26c37414de7c692478d75`.
- Functional baseline at FASE 7A completion:
  `e7eca53889a3554dea609be055fea2d38dfdd02f`.
- Previous functional baseline at FASE 6 completion:
  `07c00472e28a55b9706cff4514c96000a1799a85`.
- Initial cross-agent handoff commit:
  `e47b6ba87492fe991ce7cf63e17f0420e68a50a5`.

A newer documentation-only commit does not invalidate the functional baseline.
A newer commit touching code, schema, migrations, tests, or configuration does
require verification before acting.

Always resolve the real state with:

```bash
git status
git branch --show-current
git rev-parse HEAD
git rev-parse origin/main
git log -5 --oneline
```

Then confirm that every commit added after the functional baseline is either
documentation-only or an understood functional change already reflected in this
file.

## Phase history

| Phase | Versioned result |
|---|---|
| 0 | Legacy functional/data audit completed. |
| 1 | Project brief, target architecture, traceability, and ADR baseline completed. |
| 2 | Reproducible pnpm/Turborepo monorepo foundation completed. |
| 3A | Structural PostgreSQL/Prisma model and bootstrap foundation completed. |
| 3B | Authentication, sessions, authorization, user administration API, and auth UI complete. |
| 3C | Deterministic, read-only XLSX profiler complete. |
| 4 | Importer framework and guarded commit engine completed; Waves 1–2 were committed and verified in staging. The overall phase remains `IN_PROGRESS` because Waves 3+ have not started. |
| 5A | Product/inventory read model and API complete. |
| 5B | Product/inventory UI complete. |
| 5C | Audited transactional inventory adjustments complete; the first controlled staging adjustment passed. |
| 6A | Transfer RBAC and persistent transfer/ledger foundation complete. |
| 6B | Movement history API/UI and transfer API/UI complete. |
| 6 gate | The first controlled staging transfer was authorized, executed exactly once from the UI, and verified on 2026-08-23. `FIRST_STAGING_TRANSFER_PASS`. |
| 6 regression | Concurrent shared-session renewal defect fixed and validated. `PHASE_6_CONCURRENCY_FIX_PASS`. |
| 6 | Transfer foundation, movement history, transfer API/UI, operational gate, and post-gate concurrency regression are complete. `PHASE_6_COMPLETE`. |
| 7A | Sales schema foundation and the `sales.read` role grant completed. This includes structural integrity for operational sales; it does not include the sales application/API, UI, legacy import, or any staging deployment. `PHASE_7A_SCHEMA_COMPLETE`. |
| 7B | Sales application layer and REST API complete in blocks 7B.1–7B.4: contracts and pure domain, read endpoints, transactional creation, and lifecycle. PostgreSQL integration, the plan §14 concurrency matrix, E2E regression, static checks and build passed locally on 2026-08-28. A money-scale defect on the read surface was found by that run and fixed. The owner reviewed the diff and evidence and declared the phase closed on 2026-08-28. This closes the versioned implementation only; no staging deployment, sales UI, or legacy import is included. `PHASE_7B_COMPLETE`. |
| 7C | Sales UI complete in blocks 7C.1–7C.4: list and detail, multi-line and multi-warehouse creation, in-transit confirmation, total cancellation, and Playwright coverage of the critical flows. Verification on 2026-08-28 passed 24/24 Chromium E2E tests plus the full integration and quality baseline, and found a defect that hid the public sales error codes behind a generic response; it was fixed. The owner reviewed the diff and evidence and declared the phase closed on 2026-08-28. This closes the versioned implementation only; nothing was deployed and staging was never touched. `PHASE_7C_COMPLETE`. |
| 8A | Finances and daily closings schema foundation complete: financial categories and entries, daily closings and their reopening history, with the ADR-010 rules enforced by CHECK constraints and triggers. A persisted entry is always manual, the closing formula excludes expenses, the applied tolerance is recorded per closing, and figures and history are immutable. Verified on 2026-08-29 against the local Docker Compose PostgreSQL: migration applies cleanly and 213/213 integration tests pass. Not deployed; staging was verified untouched. `PHASE_8A_SCHEMA_COMPLETE`. |
| 8B | Contracts and pure finance domain, read API, manual financial entries, and daily closing creation/reopening are implemented and closed in blocks 8B.1-8B.5. The 8B.5 closure verification ran directly against the local PostgreSQL on 2026-08-29: 55 files / 194 unit tests, 25 files / 244 integration tests, 24/24 Chromium E2E, lint 8/8, typecheck 7/7, build 7/7, format and Prisma schema clean, an in-memory OpenAPI check (36 total paths, 6 finance/closing, none public), and a manual security review with no findings. The local staging database was reconfirmed untouched: still at the 6A migration, no FASE 8A tables, sales/sale_items present since 3A with zero rows. `PHASE_8B_COMPLETE`. |
| 8C | Finances and daily closings UI complete in Spanish over the closed FASE 8B API: a merged finance list (manual entries plus sale income derived at read time, never a persisted or editable entry), category/type/date filters, period totals, manual entry creation, closing list/detail with frozen figures and reopening history, closing creation, and a reopen action gated by permission and by closing status. Verified directly on 2026-08-29: 58 files / 203 unit tests, 32/32 Chromium E2E (24 regression plus 8 new), lint 8/8, typecheck 7/7, build 7/7, format clean, and a manual security review with no findings. Building it exposed and fixed a real cross-suite E2E ordering bug (an exact product count in 02-inventory.e2e.ts depended on file discovery order rather than an explicit one) and a cross-module 403-message bug naming the wrong permission. Not deployed; nothing was written to staging. `PHASE_8C_COMPLETE`. This closes FASE 8 end to end: schema, application/API, and UI. `PHASE_8_COMPLETE`. |
| 9A | Physical inventory count schema and RBAC foundation complete on `migration/09-reports` (not yet merged into `main`): `InventoryCountSession` (lifecycle `OPEN → PENDING_APPROVAL → APPROVED`, or `CANCELLED` from either non-terminal state, with separate creator/approver/canceller actors and actor-scoped idempotency), `InventoryCountSessionWarehouse` (explicit session scope, so a missing line is distinguishable from a warehouse never meant to be counted, per AT-AUD-02), and `InventoryCountLine` (expected/counted/difference, linked immutably to the generated adjustment via a unique `adjustment_movement_id`). The session never writes stock itself; a deferred constraint trigger requires the linked movement to be an `ADJUSTMENT` matching the line's product, warehouse, and magnitude, so the FASE 5C atomic adjustment path remains the only stock-writing route. Named to avoid colliding with the existing `InventoryAuditService` (audit log), per the plan's §6. RBAC adds `inventory.audit.create`, `inventory.audit.approve`, `reports.read`, and `analytics.read` as direct grants to the sole admin only; no role grants any of the four, preserving the still-open role-grant decision in the FASE 9 plan. No API and no UI. Commit `2671d5d` added the foundation; commit `b55aef9` fixed a break-glass authorization-matrix gap (it was checking only `sales.cancel` as the lone direct grant and ignoring the four new ones), a legacy-importer reference, and a migration column reference, and added full integration coverage. Verified directly against PostgreSQL 18.4 on 2026-08-30: lint 8/8, typecheck 7/7, unit 58 files/204 tests, integration 26 files/262 tests, build 7/7, `format:check` and `db:validate` clean. Not deployed; staging remains on the FASE 7A/8A migration. `PHASE_9A_SCHEMA_COMPLETE`. |
| 9B.1 | Physical count application and REST API complete on `migration/09-reports` (not yet merged into `main`): the `inventory-counts` module implements session creation, count capture, submission, approval and cancellation over the closed 9A schema. Approval delegates every stock change to the FASE 5C atomic adjustment path inside one transaction, so no second stock-writing route exists; it refuses the whole approval when a balance moved since the count (`INVENTORY_COUNT_BALANCE_CHANGED`) rather than recomputing against the new balance, and reports uncounted in-scope products as `pendingItems` instead of assuming zero (AT-AUD-02). Approving requires `inventory.audit.approve` and `inventory.adjust` on the same actor; reads and cancellation accept either audit capability, since 9A defined no read permission. `RequirePermission` gained additive any-of support (a single code still stores plain string metadata). No migration and no RBAC change were needed. See ["Historical FASE 9B.1 closure snapshot"](#historical-fase-9b1-closure-snapshot). Verified directly against PostgreSQL 18.4 on 2026-08-30. Not deployed; no UI (that is 9C). `PHASE_9B_1_COMPLETE`. |

## Historical FASE 9B.1 closure snapshot

The following records the state when 9B.1 first closed. The module, its later
UI, schema and RBAC have since reached the deployed staging line; the historical
verification details are retained here without rewriting that earlier gate.

- `POST /api/v1/inventory/counts` creates an `OPEN` session declaring its
  warehouse scope, guarded by `inventory.audit.create`, with a mandatory
  `Idempotency-Key` hashed under the creator's scope exactly as transfers do.
- `POST /api/v1/inventory/counts/:id/lines` captures one count. The expected
  quantity is the balance at capture time (zero when no balance row exists)
  and the difference is computed by the application, because the schema stores
  it rather than generating it. Capture is idempotent on the natural key
  `(session, product, warehouse)` behind an advisory lock; recapturing the same
  quantity replays, a different quantity is refused — a captured line is
  immutable, and correcting a miscount means cancelling the session.
- `POST /api/v1/inventory/counts/:id/submit` moves `OPEN → PENDING_APPROVAL`
  and refuses an empty session, which could never be approved.
- `POST /api/v1/inventory/counts/:id/approve` requires
  `inventory.audit.approve` **and** `inventory.adjust` on the same actor,
  because it delegates every adjustment to the FASE 5C atomic path. In one
  transaction it locks the session, locks every affected balance in a single
  ordered statement, verifies each still equals the line's stored expected
  quantity, produces one `ADJUSTMENT` per differing line, links each movement
  to its line, marks the session `APPROVED`, and appends one audit event.
- `POST /api/v1/inventory/counts/:id/cancel` accepts either capability: the
  capture side may abandon any non-terminal session, and an approver may stop
  a submitted one — the schema has no `REJECTED` state, so cancellation is the
  only terminal stop.
- Reads accept either `inventory.audit.create` or `inventory.audit.approve`,
  since 9A defined no read permission and a pure approver must be able to
  review what it approves. `RequirePermission` now accepts several codes
  meaning "any of them"; a single code still stores plain string metadata, so
  every pre-existing route and its boundary specs are unchanged.

Two rules carry the weight and are covered by tests:

- **Balance drift refuses the whole approval.** The schema only checks the
  adjustment against the stored difference, never against the live balance, so
  if stock moved between counting and approval the counted quantity is no
  longer physical truth. The service rejects with
  `INVENTORY_COUNT_BALANCE_CHANGED` instead of silently landing on a different
  number. There is no partial approval.
- **A missing count is never a zero.** Products holding a balance inside the
  declared scope with no captured line are reported as `pendingItems` and never
  adjusted, per AT-AUD-02.

Line immutability is an application invariant, not a schema one: 9A has no
`BEFORE UPDATE` trigger on `inventory_count_lines`, so the service issues no
UPDATE against a line other than the one-time adjustment link, and the suite
covers it.

`InventoryAdjustmentService.adjustInTransaction` became public for this;
nothing about its locking, validation, audit event or signature changed.
| 9B.2 | Reports complete on `migration/09-reports` (unmerged): inventory, movements, sales, and finances, each server-paginated, filterable, and exportable to CSV. Two rules are enforced in the controller rather than left to the reader. Reporting is a capability, not an access grant: every route additionally requires the domain's own read permission, so `reports.read` alone discloses nothing. And monetary columns additionally require `finances.read`, keeping the FASE 9 separation of financial reading intact; when absent the columns are emitted as null rather than dropped, so a CSV keeps one stable shape regardless of who exports it. No report selects `unitCostSnapshot`, an idempotency or request hash, a delivery place, or legacy free text, and a test asserts their absence across all four reports. Stock value is computed on exact scaled integers, never floating point. CSV quotes any value containing a delimiter, quote, or newline and prefixes anything a spreadsheet would evaluate as a formula, since product names and entry descriptions are operator-supplied. Exports carry exactly the requested page, so a report can never become an unbounded ledger scan. No migration and no RBAC change: the existing indexes on `business_date`, `(type, occurred_at)`, `(product_id, warehouse_id, occurred_at)` and their peers already back every filter. Verified directly against PostgreSQL 18.4 on 2026-08-30: lint 8/8, typecheck 7/7, unit 60 files/224 tests, integration 12/12 for the new spec, build 7/7, format and `db:validate` clean. `PHASE_9B_2_COMPLETE`. |
| 9B.3 | Analytics complete on `migration/09-reports` (unmerged): inventory KPIs (distinct products, stock-outs, cost/price review alerts, total value) and sales analytics (volume by day/week/month, top products, per-seller totals, gross profit and margin). Same two rules as 9B.2: analytics never widens access, so each route also requires its domain's read permission, and every monetary figure additionally requires `finances.read`. Margin follows DEC-015 rather than averaging silently. A cost that is absent, or zero — which the data uses as a review flag — excludes its line from **both** sides of the subtraction, because counting it as free stock would inflate profit, and dividing full revenue by partial cost would report a margin no line earned. Every response carries a `marginCoverage` (covered/excluded/total lines and ratio), and a period with no trustworthy cost reports a null margin rather than zero, since unknown is not the same as none. Inventory valuation applies the identical rule and reports its own coverage. All ratios and money use exact integer arithmetic. Sales aggregation is capped at 366 days and restricted to `COMPLETED` sales, backed by the existing `(status, business_date)` index. Analytics keeps the shared quantity helper's trimmed decimals, unlike reports which pin the scale, because a dashboard reads better with `15` than `15.0000`. No migration and no RBAC change. Verified directly against PostgreSQL 18.4 on 2026-08-30: lint 8/8, typecheck 7/7, unit 61 files/236 tests, integration 11/11 for the new spec, build 7/7, format and `db:validate` clean. `PHASE_9B_3_COMPLETE`. |
| 9C | FASE 9 interface complete on `migration/09-reports` (unmerged), closing FASE 9 end to end. Three surfaces: the physical count flow (session list and creation declaring its warehouse scope, count capture, submit, approve, cancel), the four reports with date filters and CSV export, and a sales analytics view. The operational home replaced the session-diagnostics screen: stock health, stock-outs and cost-review alerts now lead, with session facts and permissions kept below for support. Coverage always travels with the figure it qualifies — a margin computed over half the lines renders its covered/total count beside it — and money never renders when the API returns null, so an actor without `finances.read` sees no monetary column anywhere. `globals.css` became a token system (colour, radius, shadow, motion, type) with OS-driven dark mode and transitions honouring `prefers-reduced-motion`; because it is written against the class names the pages already used, every earlier screen was restyled without a rename, and the Playwright suite still selects on the same hooks. Building it exposed two real regressions of its own: dashboard shortcuts duplicated the always-visible header navigation, giving two links one accessible name, and an earlier draft dropped the permissions list the FASE 3B suite asserts on. Both were fixed rather than worked around in the tests. Verified directly on 2026-08-31: lint 8/8, typecheck 7/7, unit 61 files/236 tests, build 7/7, and 32/32 Chromium E2E. Nothing deployed; staging untouched. `PHASE_9C_COMPLETE`, `PHASE_9_COMPLETE`. |

## Historical phase milestone before staging-pilot consolidation

- `PHASE_6_COMPLETE`
- `PHASE_7A_SCHEMA_COMPLETE`
- `PHASE_7B_COMPLETE`
- `PHASE_7C_COMPLETE`
- `PHASE_8A_SCHEMA_COMPLETE`
- `PHASE_8B_COMPLETE`
- `PHASE_8C_COMPLETE`
- `PHASE_8_COMPLETE`
- `PHASE_9A_SCHEMA_COMPLETE` (on `migration/09-reports`, not yet merged into
  `main`)
- `PHASE_9B_1_COMPLETE` (on `migration/09-reports`, not yet merged into `main`)
- `FIRST_STAGING_IMPORT_COMMITTED`
- `FIRST_STAGING_INVENTORY_ADJUSTMENT_PASS`
- `FIRST_STAGING_TRANSFER_PASS`
- `PHASE_6_CONCURRENCY_FIX_PASS`
- `STAGING_PHASE_7A_8A_SCHEMA_APPLIED`
- `STAGING_PHASE_9_SCHEMA_RBAC_APPLIED`
- `FIRST_STAGING_INVENTORY_COUNT_NOT_AUTHORIZED`
- `FIRST_STAGING_SALE_NOT_AUTHORIZED`
- `FIRST_STAGING_FINANCIAL_ENTRY_NOT_AUTHORIZED`
- `FIRST_STAGING_CLOSING_NOT_AUTHORIZED`
- `WAVES_3_PLUS_NOT_STARTED`

The first staging transfer gate is closed and passed. That authorization covered
exactly one transfer; it is not general authorization to use transfers in
staging. Further staging writes remain gate-controlled and require explicit
authorization. FASE 7A and 8A are complete in the versioned repository, and
on 2026-08-30 the owner authorized applying their migrations and
bootstrap/RBAC change to staging; see
["FASE 7A/8A schema deployed to staging"](#fase-7a8a-schema-deployed-to-staging--2026-08-30)
below. That deployment covers schema and RBAC only — no staging sale,
financial entry, or closing is authorized. FASE 7B and FASE 7C are closed in
the versioned repository and verified locally; neither is deployed and
neither touched staging. FASE 8 (schema, application/API, and UI — blocks 8A
through 8C) is closed end to end in the versioned repository, verified
directly against local PostgreSQL; only its 8A schema and RBAC are deployed
to staging, and 8B/8C remain undeployed. No closed phase, and no schema
deployment, authorizes an operational write. The next gate is described in
[NEXT_PHASE.md](NEXT_PHASE.md); that document authorizes neither
implementation nor an operational write.

## Core capabilities recorded at the FASE 8/9 closure

Read capabilities implemented:

- products and product detail;
- units and warehouses;
- inventory balances and warehouse/product views;
- product/warehouse valuations;
- inventory movement history and movement detail, with filters and pagination.

Write capabilities implemented:

- audited atomic inventory adjustment;
- atomic inventory transfer API and UI with persistent idempotency.

Structural sales capabilities implemented:

- persistent sales origin, operational numbering, actor-scoped idempotency,
  lifecycle, immutability, monetary checks, and sale-item/ledger coherence;
- `sales.read` in the bootstrap/RBAC manifest, granted only through `SALES`.

Sales application capabilities implemented by FASE 7B, versioned only:

- `GET /api/v1/sales` and `GET /api/v1/sales/:id` guarded by `sales.read`,
  which never select or emit `unitCostSnapshot`, hashes, delivery place, or
  legacy free text;
- `POST /api/v1/sales` guarded by `sales.create`: one transaction, deterministic
  locking in `(product_id, warehouse_id)` order, ADR-009 price/cost resolution
  from the locked balance, server-side money, one coherent `SALE` movement per
  line, actor-scoped idempotency, and one sanitized audit event;
- `POST /api/v1/sales/:id/confirm-in-transit` guarded by
  `sales.confirm_in_transit`, which changes only fulfillment and never touches
  inventory or payment;
- `POST /api/v1/sales/:id/cancel` guarded by `sales.cancel`, total only,
  restoring each original balance exactly once.

This code was validated on 2026-08-28 against temporary PostgreSQL databases,
including lifecycle, shared-stock concurrency with adjustments/transfers and
the existing E2E regression. A closed phase is not authorization to create,
confirm, cancel, import, or expose a real sale. See
[phase-7b-completion-report.md](../reviews/phase-7b-completion-report.md).

Sales UI capabilities completed by FASE 7C:

- paginated list and detail views guarded by `sales.read`, without cost or
  margin exposure;
- multi-line and multi-warehouse sale creation with canonical server totals,
  idempotency, validation feedback, and double-submit prevention;
- in-transit confirmation and total cancellation with explicit confirmation,
  permission-aware controls, and lifecycle feedback;
- critical Chromium coverage for stock deduction/restoration, lifecycle,
  missing cost, insufficient stock, direct `DENY`, and hidden create controls.

This UI is versioned and locally verified only. It was not deployed to staging
and no real sale was created, confirmed, or cancelled.

Finance and closing capabilities implemented through FASE 8B.4, versioned
only:

- merged, paginated finance reads derive completed-sale income at query time;
  persisted `FinancialEntry` rows remain manual and immutable;
- manual income/expense creation validates the active category and responsible
  user, persists actor-scoped SHA-256 idempotency hashes, and appends one
  sanitized audit event in the same transaction;
- daily closing creation freezes completed sales for the civil business date,
  reports in-transit sales separately, applies the recorded tolerance, and
  never changes sales or inventory;
- reopening follows accepted DEC-025: configurable 30-day default window,
  reason/actor/time history, later closings do not block an earlier reopening,
  and a reopened closing is never reclosed. The reopening document is inserted
  before the only allowed `CLOSED → REOPENED` update.

These paths were verified against PostgreSQL and its unmodified FASE 8A
constraints/triggers, closed by the 8B.5 verification on 2026-08-29. See
[phase-8b-completion-report.md](../reviews/phase-8b-completion-report.md).

Finance and closing UI capabilities completed by FASE 8C:

- a merged finance list and period totals guarded by `finances.read`, with
  category/type/date filters; a `SALE` line never renders as editable or
  deletable, and cost is never shown, matching what the API exposes;
- manual entry creation guarded by `finances.manual.create`, with
  idempotency and double-submit prevention;
- closing list and detail guarded by `closings.read`, showing frozen figures
  and the full reopening history;
- closing creation guarded by `closings.create`; reopening guarded by
  `closings.reopen`, visible only while the closing is still `CLOSED`, with a
  mandatory reason.

Verified on 2026-08-29 with 32/32 Chromium E2E (24 regression plus 8 new).
See [phase-8c-completion-report.md](../reviews/phase-8c-completion-report.md).
This closes FASE 8 end to end. No sales UI, finance UI, or closing was
deployed to staging, and no real entry, sale, or closing was created there.

The transfer write path is implemented, tested, and validated end to end in
staging by exactly one authorized transfer on 2026-08-23. Each further real
staging transfer still requires its own explicit human authorization.

## Current inventory schema

- `Product` belongs optionally to a `Unit`.
- `Warehouse` is an explicit catalog.
- `InventoryBalance` is unique by product and warehouse and cannot become
  negative through approved commands.
- `ProductWarehouseValuation` preserves warehouse-specific price/cost evidence.
- `InventoryMovement` is the append-only stock ledger.
- `InventoryTransfer` is the immutable transfer document and idempotency scope.
- `InventoryTransferItem` links a product and positive quantity to a transfer.

The broader schema also contains authentication, audit, sales, legacy source,
import batch, raw legacy record, and reconciliation models. FASE 7A hardens the
sales schema, FASE 7B provides the application/API, and FASE 7C provides the
UI. None of those repository capabilities means staging
deployment or legacy sales import occurred.

## Inventory-count schema

- `InventoryCountSession` is the audit session document: lifecycle
  `OPEN → PENDING_APPROVAL → APPROVED`, or `CANCELLED` from either
  non-terminal state, with separate creator, approver, and canceller actors
  and an actor-scoped idempotency hash.
- `InventoryCountSessionWarehouse` declares which warehouses a session
  covers, so a line that is simply missing is distinguishable from a
  warehouse the session never intended to count.
- `InventoryCountLine` carries expected quantity, counted quantity, and the
  difference, and links immutably to the generated adjustment through a
  unique `adjustment_movement_id`. It never writes stock itself: a deferred
  constraint trigger requires the linked movement to be an `ADJUSTMENT`
  matching the line's product, warehouse, and magnitude, so the FASE 5C
  atomic adjustment path stays the only stock-writing route.
- Named `InventoryCountSession`/`InventoryCountLine` rather than reusing
  "audit" to avoid colliding with the pre-existing `InventoryAuditService`,
  which writes `AuditLog` rows and is unrelated to physical counting.
- RBAC: `inventory.audit.create`, `reports.read`, and `analytics.read` are role
  grants in the approved matrix; `inventory.audit.approve` remains a direct
  grant to Dylan and additionally requires `inventory.adjust` at approval.
- The API and UI implement creation, immutable capture, correction while open,
  submission, approval and cancellation. The migration and grants are present
  in Neon staging; the first formal staging count remains an independent gate.

## Historical Docker staging snapshot — 2026-08-23

This is non-secret operational evidence verified read-only on 2026-08-23,
immediately after the FASE 6 transfer gate. It is not a substitute for a fresh
read-only preflight:

| Entity or fact | Count/state |
|---|---:|
| `Product` | 144 |
| `InventoryBalance` | 357 |
| `ProductWarehouseValuation` | 357 |
| `InventoryMovement` | 3 |
| `InventoryTransfer` | 1 |
| `InventoryTransferItem` | 1 |
| `TRANSFER_OUT` | 1 |
| `TRANSFER_IN` | 1 |
| `ReconciliationIssue` | 189 |
| `ImportBatch` | one, `COMMITTED` |

The only real post-import inventory mutations are the controlled `ADJUSTMENT`
validated in FASE 5C and the single controlled transfer validated by the FASE 6
gate. Consolidated product stock was invariant across the transfer, no balance
row was created, and no valuation was created, copied, or modified.

These counts (products, balances, valuations, movements, transfers, transfer
items, reconciliation issues, import batches) remained unchanged through the
2026-08-30 FASE 7/8 schema deployment below; they are the invariant this gate
was checked against, not merely historical evidence.

## FASE 7A/8A schema deployed to staging — 2026-08-30

The owner authorized deploying the FASE 7A and 8A migrations and the
`sales.read` bootstrap/RBAC change to staging. This deploys schema and
permissions only. It does not create any sale, financial entry, or daily
closing, and `FIRST_STAGING_SALE_NOT_AUTHORIZED` remains in force.

Target was positively verified before any write: container
`sgi-comarca-postgres-1` (`postgres:18.4-alpine`, healthy), database
`sgi_comarca_staging` on `localhost:5433`, latest migration
`20260820170000_phase_6a_transfer_foundation`, and the exact RBAC baseline
(6 roles, 15 permissions, 14 active role_permissions, 4 users with the
manifest's exact display names/roles, 1 direct grant, 3 warehouses) matching
`packages/database/src/bootstrap/manifest.ts` in every field except the
still-missing `sales.read` permission and its `SALES` grant.

Checkpoints (custom-format `pg_dump`, verified restorable with
`pg_restore --list`, not committed — `backups/` stays out of Git):

| Checkpoint | File | Size | SHA-256 |
|---|---|---:|---|
| Pre-deploy | `backups/phase-7-8-staging-deploy/staging/sgi_comarca_staging_pre_phase7_8_deploy_20260830T004324Z.dump` | 530,289 bytes | `cd8152b60828d6171f1f8de41df143394d82407b54895832180daa1bc00fbcf0` |
| Post-deploy | `backups/phase-7-8-staging-deploy/staging/sgi_comarca_staging_post_phase7_8_deploy_20260830T004535Z.dump` | 581,483 bytes | `1c1d17890a80621a3c96f9cf853c07c00ce4c1e2a4d078b95e6b80affab0fc39` |

`prisma migrate deploy` applied `20260826232758_phase_7a_sales_foundation`
and `20260829144239_phase_8a_finances_closings_foundation` in order; both are
now recorded in `_prisma_migrations`. `runBootstrap` then ran against the
same target and, exactly as predicted from the pre-deploy diff, created only
one `Permission` (`sales.read`), one `RolePermission`
(`SALES → sales.read`), and one `SYSTEM_BOOTSTRAP_APPLIED` audit log row —
zero roles, users, warehouses, user roles, or user permissions were touched.

Read-only verification after both steps: all pre-existing counts identical
to the pre-deploy snapshot (products 144, balances 357, valuations 357,
movements 3, transfers 1, transfer items 1, reconciliation issues 189, import
batches 1, users 4, roles 6, warehouses 3); `sales`, `sale_items`,
`sale_cancellations`, `in_transit_confirmations`, `financial_categories`,
`financial_entries`, `daily_closings`, and `daily_closing_reopenings` all at
0 rows; the FASE 7A/8A triggers (`sales_write_guard`,
`sale_items_operational_guard`, `financial_entries_write_guard`,
`daily_closings_write_guard`, and the rest) present and active; permissions
now 16, active role_permissions now 15, with `SALES → sales.read` confirmed
present.

`STAGING_PHASE_7A_MIGRATION_NOT_AUTHORIZED` and its FASE 8A equivalent are
retired: the schema and RBAC are deployed. `FIRST_STAGING_SALE_NOT_AUTHORIZED`
remains: no application server was pointed at staging during this gate, and
no sale, entry, or closing was created, confirmed, cancelled, or reopened
there. Each of those remains its own future gate.

## FASE 9 schema and RBAC deployed to staging — 2026-09-01

The owner authorized deploying the FASE 9A migration and the FASE 9 RBAC
grants to staging. This deploys schema and permissions only. No physical
count, sale, financial entry, or closing was created, and
`FIRST_STAGING_INVENTORY_COUNT_NOT_AUTHORIZED` is now in force.

Target was positively verified before any write: container
`sgi-comarca-postgres-1` (`postgres:18.4-alpine`), database
`sgi_comarca_staging` on `localhost:5433`, latest migration
`20260829144239_phase_8a_finances_closings_foundation`, no
`inventory_count%` table present, and the exact RBAC baseline (6 roles, 16
permissions, 15 active role_permissions, 1 direct grant, 4 users, 11 active
user roles). Every invariant count matched the record from the FASE 7A/8A
deployment.

Checkpoints (custom-format `pg_dump`, verified restorable with
`pg_restore --list`, not committed — `backups/` stays out of Git):

| Checkpoint | File | Size | SHA-256 |
|---|---|---:|---|
| Pre-deploy | `backups/phase-9-staging-deploy/staging/sgi_comarca_staging_pre_phase9_deploy_20260901T044417Z.dump` | 581,483 bytes | `608be904884bce5967a095fc04ac9853076d1a804255a0808cda59565807fb51` |
| Post-deploy | `backups/phase-9-staging-deploy/staging/sgi_comarca_staging_post_phase9_deploy_20260901T051726Z.dump` | 606,884 bytes | `8dabba8ca2f7144fa9c99e2bc1b84689e9775cc15bc29e1153f6455fc5a339c6` |

**The first bootstrap attempt failed, and the failure was correct.**
`runBootstrap` takes a stricter path once a database holds credentials or
sessions, and that path required the live direct grants to match the manifest
exactly. FASE 9 had added `inventory.audit.approve` as the first new direct
grant since this database was seeded, so the run aborted — before it could
create the permission that grant refers to, which meant no ordering of steps
could satisfy it. The transaction rolled back cleanly: RBAC stayed at
16/15/1 and every invariant count was unchanged. The migration, applied in a
separate step beforehand, remained applied. Commit `1bddb33` fixed the
baseline check to reject unexpected grants while tolerating ones the manifest
newly declares, which the main body then creates additively under its own
guards. Two tests cover both directions.

`prisma migrate deploy` then applied
`20260830181934_phase_9a_inventory_count_foundation`; seven migrations are
now recorded. `runBootstrap` created exactly what the pre-deploy diff
predicted: 4 permissions (`inventory.audit.create`,
`inventory.audit.approve`, `reports.read`, `analytics.read`), 5
role_permissions (`INVENTORY_MANAGER` → audit.create, reports.read,
analytics.read; `SALES` → reports.read, analytics.read), 1 user_permission
(`dylan` → `inventory.audit.approve`), and one `SYSTEM_BOOTSTRAP_APPLIED`
audit row recording 10 mutations. Zero roles, users, warehouses, or user
roles were touched.

Read-only verification after both steps: all pre-existing counts identical
to the pre-deploy snapshot (products 144, balances 357, valuations 357,
movements 3, transfers 1, transfer items 1, reconciliation issues 189,
import batches 1, users 4, roles 6, warehouses 3, active user roles 11);
`inventory_count_sessions`, `inventory_count_session_warehouses`, and
`inventory_count_lines` present with 7 active triggers and 0 rows; `sales`,
`financial_entries`, and `daily_closings` still at 0; permissions now 20,
active role_permissions 20, direct grants 2.

No application server was pointed at staging during this gate. The first
real physical count there remains its own future gate.

## First staging transfer evidence

The FASE 6 gate executed exactly one operational transfer of quantity 1 between
two approved warehouses from the UI and verified it read-only against
PostgreSQL:

- one `InventoryTransfer` and one `InventoryTransferItem` were created;
- one `TRANSFER_OUT` with delta -1 and one `TRANSFER_IN` with delta +1 were
  linked to the same transfer item;
- exactly two balances changed: origin decreased by 1 and destination increased
  by 1; consolidated product stock remained unchanged and no balance was
  negative;
- the ledger contained three rows after the gate: the existing FASE 5C
  `ADJUSTMENT`, one `TRANSFER_OUT`, and one `TRANSFER_IN`;
- exactly one `inventory.transferred` audit event contained sanitized metadata;
- no valuation was created, copied, or modified;
- the original idempotency key was not persisted, no second transfer was
  executed, and legacy data was unchanged.

Idempotency was reverified read-only through the persisted hashes and the
active unique, check, and immutability constraints. No replay request was
issued against staging; replay behavior remains covered by the
integration/concurrency suites.

## Current RBAC manifest

- The deployed manifest contains 27 permissions, 27 role grants and 2 direct
  grants. The 2026-09-27 staging bootstrap created the 27th permission
  (`sales.record_payment`) and its `SALES` grant, and the follow-up diagnostic
  reported 27 permissions.
- `ADMIN` grants the four original account-management capabilities plus
  `users.read`, `users.roles.manage`, and `integrations.manage`; it remains an
  explicit role rather than a superuser bypass.
- `products.manage` and `stock-receipts.create` belong to
  `INVENTORY_MANAGER`; `inventory.valuation.manage` belongs to `FINANCE`.
- `inventory.read → INVENTORY_MANAGER`.
- `inventory.adjust → INVENTORY_MANAGER`.
- `transfers.create → INVENTORY_MANAGER`.
- `sales.read → SALES`, exclusively; `ADMIN`, `FINANCE`,
  `INVENTORY_MANAGER`, `PARTNER`, and `READ_ONLY` do not receive it.
- `sales.record_payment → SALES` (ADR-018); a direct `DENY` still prevails.
- `sales.cancel` remains one direct grant only to Dylan; no role grants it.
- `inventory.audit.create → INVENTORY_MANAGER`, so anyone managing inventory
  may capture a physical count.
- `reports.read` and `analytics.read → INVENTORY_MANAGER` and `SALES`. This is
  safe by construction rather than by trust: every report and KPI additionally
  requires its domain's own read permission, and every monetary column
  requires `finances.read`, which neither role carries.
- `inventory.audit.approve` remains one direct grant to Dylan; no role grants
  it. Approving a count writes stock through the FASE 5C adjustment path, so
  whoever counted a warehouse cannot approve their own count into the ledger.
- `FINANCE` receives exactly `finances.read`, `finances.manual.create`,
  `closings.read`, `closings.create`, and `closings.reopen` through its role.
- `ADMIN` is not a superuser and has no permission bypass.
- An active direct `DENY` overrides direct and role grants.
- Authentication and active-user state remain prerequisites for every private
  capability.

The full matrix is in
[authorization-matrix.md](../architecture/authorization-matrix.md).

## Current migrations

On the deployed staging line, in order:

1. `20260804044231_phase_3a_initial_structure`;
2. `20260804164613_phase_3b_authentication_models`;
3. `20260806042328_phase_3b_user_permission_effect`;
4. `20260820170000_phase_6a_transfer_foundation`;
5. `20260826232758_phase_7a_sales_foundation`;
6. `20260829144239_phase_8a_finances_closings_foundation`;
7. `20260830181934_phase_9a_inventory_count_foundation`;
8. `20260905041000_operational_products_receipts`;
9. `20260905062000_inventory_count_corrections`;
10. `20260909120000_alexa_account_linking`;
11. `20260912120000_integration_keys`.

## Current transfer architecture

- A successful transfer creates one `InventoryTransfer`, one item for the
  current single-product API, and exactly one `TRANSFER_OUT` plus one
  `TRANSFER_IN` linked to the same `transferItemId`.
- PostgreSQL deferred constraints require a complete, coherent OUT/IN pair and
  immutable transfer history.
- One transaction updates both balances, creates the document/item and ledger,
  and appends exactly one `inventory.transferred` audit event.
- Locks are acquired deterministically; the destination balance may be created
  at zero atomically when absent.
- `Idempotency-Key` is mandatory. The original key is never persisted; its
  SHA-256 and a canonical request hash are stored under actor scope.
- Same actor/key/payload replays the committed result without a second stock
  change or audit event. Reusing the key with another payload returns HTTP 409.
- Consolidated product stock is invariant across a transfer.
- A transfer never creates, copies, or modifies a `ProductWarehouseValuation`.
- Under ADR-019 a destination balance whose cost or price is `NULL` inherits
  the locked origin's value and review flag, each side independently; existing
  destination values are never overwritten and a `NULL` origin stays `NULL`.
  `inventory.transferred` records the inherited values.

See [ADR-019](../decisions/ADR-019-transfer-valuation-inheritance.md),
[transaction-design.md](../architecture/transaction-design.md) and
[phase-6a-transfer-foundation.md](../database/phase-6a-transfer-foundation.md).

## Current sales architecture

- `SaleOrigin` has exactly `OPERATIONAL` and `LEGACY_IMPORT`. `origin` is
  required and has no Prisma or PostgreSQL default, so every writer must state
  intent explicitly.
- Operational `saleNumber` values come from
  `operational_sale_number_seq`, a `BIGINT` sequence from 1 through 999999999
  with `NO CYCLE`, formatted as `VTA-000000001`. The client must never provide
  an operational number, and no writer may derive it with `MAX + 1`. Sequence
  gaps are accepted.
- `createdByUserId` is physically nullable for future legacy preservation but
  required by CHECK for `OPERATIONAL`; its user FK uses `ON DELETE RESTRICT ON
  UPDATE RESTRICT`.
- Creation, cancellation, and in-transit confirmation persist only a lowercase
  SHA-256 idempotency-key hash and a canonical request hash, each scoped by its
  actor. The original idempotency key is never persisted.
- Constraints, partial unique indexes, functions, immediate guards, and
  deferred constraint triggers protect immutable business fields, lifecycle,
  terminal documents, and ledger coherence. A deferred trigger rejects an
  operational sale without at least one `SaleItem` at commit.
- Every operational line requires exactly one coherent `SALE` movement. A sale
  without cancellation requires zero `SALE_CANCELLATION` movements; a cancelled
  operational sale requires exactly one coherent `SALE_CANCELLATION` per line.
- Header money and present item snapshots cannot be negative. Operational item
  snapshots are mandatory; legacy snapshots may remain null but cannot be
  negative when present.

See [phase-7a-sales-foundation.md](../database/phase-7a-sales-foundation.md),
[transaction-design.md](../architecture/transaction-design.md), and
[APPROVED_DECISIONS.md](APPROVED_DECISIONS.md).

## Backups and external state

Operational checkpoints exist conceptually for pre/post first import, pre/post
first adjustment, pre/post FASE 6A schema deployment, and pre/post the first
staging transfer. The FASE 6 gate produced a new pre-transfer and post-transfer
custom-format checkpoint with PostgreSQL 18.4, each recorded with its size and
SHA-256 and each verified with `pg_restore --list`; earlier checkpoints were
preserved and nothing was restored. Backups are private, not stored in Git, and
will not be present on a new clone. Their existence, integrity, tooling
version, and restore evidence must be revalidated before a gate that relies on
them.

The real staging database, environment secrets, private XLSX source, profiler
evidence, importer reports, and operational backups are deliberately absent
from Git.

## Legacy state

- All 1,069 legacy `Movimientos` rows remain unimported.
- The 25 legacy rows historically classified as transfers remain unimported.
- Legacy sales remain deferred; no new mapping may be inferred from transfer
  implementation.
- Waves 3+ have not started.

## Resolved issue after the first transfer gate

Concurrent HTTP requests sharing one session could renew `last_seen_at` out of
order, violate PostgreSQL check constraint `23514`, and intermittently return
HTTP 500. Commit `07c00472e28a55b9706cff4514c96000a1799a85`
(`fix(auth): renew a shared session monotonically`) resolved the race by using
`GREATEST` for monotonic renewal while `LEAST` continues to bound the idle
expiry by the absolute expiry. Revocation, RBAC, and absolute-expiry behavior
were not relaxed.

Fresh regression evidence: 20/20 focused repetitions, 400 concurrent HTTP
responses, zero HTTP 500 responses, and 149/149 integration/concurrency tests.
`PHASE_6_CONCURRENCY_FIX_PASS`.

## Last green baseline

Revalidated on 2026-09-17 from the isolated
`codex/consolidate-staging-pr` checkout, derived directly from deployed commit
`b61e711`: repository-wide formatting passed; lint passed 9/9 packages with
only the pre-existing unused-disable warning in the user-administration
controller; typecheck passed 13/13 tasks; unit tests passed 67 files / 291
tests; PostgreSQL integration tests passed 32 files / 349 tests; production
build passed 8/8 tasks; Prisma generation and schema validation passed; and
the complete Chromium Playwright suite passed 54/54 tests across authentication,
inventory, stock operations, counts, sales, finances, settings, integrations,
responsive layouts and accessibility. The runners used temporary local
databases only, and the final catalog check found no remaining `sgi_e2e_*`
database. Staging was not a test target and received no write.

That gate exposed and fixed two clean-checkout infrastructure defects without
relaxing assertions: the workspace typecheck graph now builds dependency
artifacts before consumers, and the E2E launcher invokes pnpm reliably through
`cmd.exe` on Windows without forcing pnpm's CI installation behavior into the
local database process. Stable LF attributes also prevent Windows checkout
normalization from changing golden fixtures. PR #1 passed remote CI and merged
this validated history into `main` as `fa85292`.

Revalidated on 2026-08-30 on `migration/09-reports` (unmerged into `main`) at
the FASE 9B.1 closure, run directly against the same local PostgreSQL: lint
8/8 tasks, typecheck 7/7 tasks, unit 59 files / 207 tests, build 7/7 tasks,
`format:check` and `db:validate` clean. The new
`inventory-count-lifecycle.integration.spec.ts` passes 18/18 on its own,
covering the balance-drift refusal, approval idempotency, concurrent double
approval, line immutability, `pendingItems`, and RBAC denial for both audit
capabilities. Extending `RequirePermission` to accept several codes was made
additive precisely so the four existing HTTP-boundary specs that assert on its
metadata keep passing unchanged; they do. No Playwright E2E was needed: 9B.1
adds no UI. Staging was not touched.

The full integration run was **279/280 across 27 files, not a clean sweep**:
`sales-concurrency.integration.spec.ts > serializes a sale with cancellation
of another sale on the same pairs` failed once with `SALE_CONCURRENCY_CONFLICT`
under parallel suite load, then passed 9/9 when its file was run in isolation.
This is the same pre-existing flake recorded at the 8B.5 closure below, and it
is a transaction-serialization conflict inside `CreateSaleService`, unrelated
to authorization or to the count module. It is nonetheless **more likely now
than before**: 9B.1 adds a 27th spec file, raising parallel contention on the
shared PostgreSQL container. Treat a green run as requiring either isolation of
that file or a rerun, and consider constraining integration concurrency a
candidate for the technical-debt list rather than assuming it will stay rare.

Earlier the same day, after committing the FASE 9A schema/RBAC fixes
(`b55aef9`), run directly
against the local Docker Compose PostgreSQL (`sgi-comarca-postgres-1`,
`postgres:18.4-alpine`): lint 8/8 tasks, typecheck 7/7 tasks, unit 58 files /
204 tests, integration 26 files / 262 tests (up from 25/244 at the 8B.5
baseline below, by one new spec file covering the FASE 9A count schema plus
the updated bootstrap/schema/authentication specs), build 7/7 tasks,
`format:check` clean, and `db:validate` clean. No Playwright E2E run was
needed: FASE 9A is schema and RBAC only, with no API or UI surface to
exercise yet. Staging was not touched.

Revalidated on 2026-08-29 at the 8C closure, run directly: 58 files / 203
unit tests, and 32/32 Chromium E2E tests (24 regression plus 8 new
finances/closings flows) passed. Lint 8/8, typecheck 7/7, build 7/7, and
`format:check` passed. Building 8C exposed and fixed two real bugs: an
02-inventory.e2e.ts product-count assertion that only held because file
discovery happened to run it before any suite left a permanent sale-linked
product behind (fixed by numbering every spec file 01-04 and documenting the
requirement in playwright.config.ts, instead of relying on alphabetical
order), and a shared 403 message that named `inventory.read` even for sales
and finances denials. See
[phase-8c-completion-report.md](../reviews/phase-8c-completion-report.md).

Earlier the same day, at the 8B.5 closure, run directly (not by a
sub-agent report): 55 files / 194 unit tests, 25 files / 244 PostgreSQL
integration tests, and 24/24 Chromium E2E tests passed. Lint passed 8/8 tasks,
typecheck and build each passed 7/7 tasks, `format:check` and `db:validate`
passed. An in-memory OpenAPI check (SwaggerModule.createDocument, never
`.setup`, no route mounted) found 36 total paths including the 6 finance/
closing ones, all private. A manual security pass over the finance module
found no critical or high issue: exact RBAC per route, raw SQL with constant
text and user values only as positional parameters, sanitized audit metadata,
strict DTO whitelisting. See
[phase-8b-completion-report.md](../reviews/phase-8b-completion-report.md).

Earlier the same day, after verifying FASE 8B.3 and 8B.4: 55 files / 194
unit tests, 25 files / 243 PostgreSQL integration and concurrency tests, and
24/24 Chromium E2E tests passed. Lint passed 8/8 tasks, typecheck and build each
passed 7/7 tasks, and the repository passed `format:check`. The focused mutation
evidence was 12/12 for manual financial entries and 9/9 for the daily-closing
lifecycle.

The first full integration attempt exposed two differences and was not counted
as green: the new 8B.3 immutability assertion expected raw SQLSTATE `55000`
instead of Prisma's `P2010` wrapper, and one historical sales-concurrency case
returned its typed conflict under parallel suite load. The assertion now checks
both `P2010` and nested `originalCode = 55000`; the unchanged sales spec then
passed 9/9 in isolation, and the complete rerun passed 243/243. No sales service
or database integrity rule changed.

Previously revalidated on 2026-08-28 at FASE 7C closure: 53 files / 175
unit tests, 21 files / 195 PostgreSQL integration and concurrency tests, and
24/24 Chromium E2E tests passed. Format, lint (8/8 tasks), typecheck (7/7 tasks)
and build (7/7 tasks) also passed. The E2E total comprises the existing 17
regressions plus 7 sales UI flows.

Integration and E2E used only temporary local databases created and dropped by
their runners against the positively verified container
`sgi-comarca-postgres-1` (`postgres:18.4-alpine`) on `localhost:5433`. The
development target was positively identified as `sgi_comarca_dev` / `sgi_dev`.
The E2E run ended with zero sessions to terminate and `DROP DATABASE`; a final
catalog query found no `sgi_e2e_*`, `sgi_phase8b3_*`, or `sgi_phase8b4_*`
database. Staging was never a test target. Its safeguard revalidation was
read-only. FASE 7A and 8A were later migrated there on 2026-08-30 (see
["FASE 7A/8A schema deployed to staging"](#fase-7a8a-schema-deployed-to-staging--2026-08-30)),
and no real staging sale, financial entry, or closing is authorized.

The prior evidence gap after `d982477` is closed by this run. The E2E runner
needed two retries before executing tests because cold local API startup twice
exceeded its 60-second health timeout; both aborted runs dropped their temporary
databases. A warm diagnostic start confirmed the API health endpoint, and the
subsequent complete run passed. This is an environmental startup-time risk, not
a test failure or authorization to change the runner silently.

## Historical-document caveats

Some versioned documents intentionally preserve earlier snapshots:

- the FASE 3B completion report has the RBAC counts and grants as they existed
  before `inventory.read` and the FASE 6A transfer grant;
- portions of the FASE 4 readiness documents and roadmap predate the approved
  first persistent staging import;
- the 2026-10-02 documentation reconciliation updated `README.md`,
  `authorization-matrix.md`, `module-boundaries.md`, `system-context.md`,
  `api-conventions.md` and the roadmap against the code (26-permission
  manifest, implemented endpoints, Render/Neon staging, public repository). The
  FASE 3B/4/6/7 reviews and `APPROVED_DECISIONS.md` keep their historical
  wording on purpose;
- documents written before the FASE 6 closeout may still describe the first
  staging transfer as pending, unauthorized, or never executed, or FASE 6 as
  merely a completion candidate;
- the FASE 7 planning review and approval-time wording in
  `APPROVED_DECISIONS.md` may still describe the FASE 7A implementation or
  `sales.read` bootstrap change as future. They preserve their earlier decision
  context; the implementation status is now established by the versioned
  migration, Prisma schema, bootstrap manifest, tests, and this handoff.

Do not rewrite those historical decisions as if later state always existed. For
current RBAC, transfer and FASE 7A implementation, repository exposure, and
operational milestones, follow the authority order in `AGENTS.md` and verify
code/tests plus this handoff. These known documentation lags are not
authorization to modify functionality or external state.
