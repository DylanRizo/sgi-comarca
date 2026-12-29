# Next gates — consolidación, baseline verde y primer conteo controlado

Updated: 2026-12-23.

## Bot Marketplace: pausa nocturna y consulta ligera — revisión y staging

Implementado y probado en local en `claude/focused-goldberg-75jf6v`.
REQUIRES_HUMAN_APPROVAL para fusionar y desplegar. Primero el SGI y después el bot,
con `sgi.monitor.check_minutes` en `30` hasta el 31 de diciembre y en `5` desde el
1 de enero. Medir después las CU-hora de Neon y las horas de Render de una semana.
Ver el [detalle](../integrations/marketplace-bot.md#ritmo-del-pulso-y-plan-gratuito-2026-12-23).

## Asistentes de terminal por MCP (ADR-030) — llaves definitivas

Encendido en staging y en uso desde Claude Code en la nube y el chat de Claude. Faltan
las llaves y la prueba de los clientes de terminal, paso 5 del
[orden de encendido](../integrations/mcp-assistants.md#encender-en-staging). Después,
decidir si se amplía el OAuth de ChatGPT: ni ChatGPT ni Gemini admiten una llave fija, y
Gemini limita los conectores propios a Estados Unidos.

Lectura financiera, bodegas y equipo
([ADR-031](../decisions/ADR-031-mcp-finance-read.md)) en uso en staging. Falta que el
propietario coteje bodegas, ventas por vendedor y movimientos con las pantallas del SGI.

Registro en Finanzas y Tesorería
([ADR-032](../decisions/ADR-032-mcp-finance-write.md)) desplegado en staging y apagado.
REQUIRES_HUMAN_APPROVAL por separado para encender `MCP_FINANCE_WRITE_ENABLED` y emitir la llave. Antes, liberar el rechazo de ajustes ([ADR-033](../decisions/ADR-033-treasury-adjustment-rejection.md)), implementado en local. REQUIRES_HUMAN_APPROVAL para fusionarlo, migrar con respaldo y desplegar API y web. Después del primer rechazo no se puede volver a una versión anterior de la API.

`get_restock_candidates` está en staging. Los clientes conectados antes pueden conservar
la lista anterior de herramientas hasta abrir otro chat o reconectar.

## MCP de catálogo — siguiente decisión

Las tres ventanas de túnel y las dos de Render de
[ADR-026](../decisions/ADR-026-mcp.md) terminaron. Se eliminaron los dos
primeros registros de túnel. El tercero quedó sin permiso y con el túnel
cerrado. El complemento privado de Render probó las tres herramientas.
ChatGPT completó la [reconexión y la segunda revocación](CURRENT_STATE.md#reconexión-desde-chatgpt-con-un-túnel-temporal)
con un reinicio local y una espera simulada de 43 segundos. El
[laboratorio de Render](../deployment/mcp-catalog-lab.md) está suspendido.
Ver el [incidente de cierre](CURRENT_STATE.md#arranque-en-frío-y-suspensión-tardía-del-laboratorio).

1. La [imagen de `31f5a4b`](https://github.com/DylanRizo/sgi-comarca/actions/runs/50403956340)
   pasó el reinicio y el corte absoluto en Linux. La revisión suspendida
   `fc161fc` carece de ese control. No reanudar esa versión.
2. Antes de otra ventana en Render, comprobar que la suspensión administrativa puede
   ejecutarse a tiempo aunque se interrumpa la sesión de trabajo. Solicitar
   autorización específica y verificar revisión, destino, cuotas compartidas
   con staging, hora de corte UTC y credencial nueva.
3. Si se requiere medir el arranque real de Render, usar otra ventana
   autorizada y datos ficticios. Medir por separado el descubrimiento,
   la autorización y la lectura. Evitar tráfico de mantenimiento.

Para el [piloto de lectura](../integrations/mcp-inventory-pilot.md) ya se
fijaron cinco códigos en una consulta de solo lectura a staging. No repetir
la selección para sustituir códigos. El titular activó el lector y se
verificó su único permiso, `inventory.read`. La invitación se consumió.
Las dos ventanas de cinco códigos terminaron. Se verificaron el bloqueo
por caducidad y la revocación anticipada. La siguiente revisión corresponde
al [catálogo disponible](../integrations/mcp-inventory-pilot.md#preparación-local-de-catálogo-disponible).
El responsable autorizó la fusión y el despliegue en staging con el MCP
apagado si pasa la validación completa. REQUIRES_HUMAN_APPROVAL para habilitar
el acceso operativo o compartir datos reales con ChatGPT. Confirmar la custodia,
revisar el alcance de la sesión interactiva, confirmar la fuente, verificar
ambas identidades y acordar la ventana de acceso.
La implementación local admite una ventana acotada solo en el destino de
staging. Producción sigue bloqueada. Mantener aislado el laboratorio.
Revisar la rama, la compatibilidad TLS y el retorno a la versión anterior
antes del despliegue. Verificar después el cierre de las rutas del MCP.
Mantener separadas las decisiones de CRM, Tesorería y control del bot.

## CRM nativo (ADR-027) — puesta en uso de CRM-1 a CRM-4 y revisión de CRM-5

CRM-1 a CRM-4 están fusionados y desplegados en staging. Ver la
[evidencia](../deployment/crm-pilot.md) y revalidar el entorno antes de otra
mutación.

1. Completar la revisión visual autenticada de las pantallas publicadas.
2. Resolver las decisiones pendientes de ADR-027, en especial la política de datos
   personales (5), antes de cargar fichas reales en cantidad.
3. Activar el vínculo con ventas (`crm:activate-sale-links`, decisión pendiente 4)
   solo con autorización aparte. El instante de activación no se puede mover.
4. Vigilar la cuota mensual de la base principal. La original se detuvo por agotarla.
5. Poner al día la base de contingencia (la original) cuando se renueve su cuota:
   requiere autorización, porque reemplaza sus datos por los de la principal. Hasta
   entonces no apuntar ninguna conexión a ella: le faltan los movimientos recientes y
   el CRM.
6. Aclarar el valor `new_value` de `daily_closing_status` que existe en staging y
   no en el repositorio.
7. Acordar con el MCP (ADR-026) qué acciones del CRM se permiten a un agente.
8. CRM-5: comprobar con un teléfono real la etapa A de WhatsApp
   ([ADR-029](../decisions/ADR-029-whatsapp-channel.md)), ya en staging. Decidir sobre el riesgo de automatización con Meta que ya tiene el bot antes de
   [ADR-028](../decisions/ADR-028-marketplace-lead-inbox.md) (bandeja de Marketplace
   sin datos del comprador). No implementar ADR-028 ni las etapas B y C de WhatsApp
   sin aprobación.

## Tesorería T1 — apertura operativa pendiente

El [PR #27](https://github.com/DylanRizo/sgi-comarca/pull/27) y su
[promoción #28](https://github.com/DylanRizo/sgi-comarca/pull/28) están fusionados
y T1 está desplegada en API/web. El gate autorizado completó la restauración
del respaldo privado, la migración y el catálogo de 31 permisos. Consulte la
[evidencia](../deployment/treasury-t1-pilot.md) y revalide el entorno antes de
otra mutación.

1. Completar la revisión visual autenticada de la pantalla publicada.
2. Acordar y autorizar los aprobadores independientes de ajustes.
3. Definir las cuentas, el cierre de corte y los saldos reales; autorizar la
   primera apertura y verificar su evidencia. La apertura usa la hora del cierre
   acordado en Managua.
4. Retomar T2: conciliación por cuenta y excepción del motorizado.

No se crearon cuentas ni saldos de ejemplo en staging. Las asignaciones de
aprobadores y la primera apertura conservan sus gates operativos separados.

## Marketplace remote schedule — pending release

1. Push the bot client and restart the worker while idle (it is compatible
   with the current staging API, which drops the new fields).
2. Merge `codex/adr-024-remote-schedule` after green CI, then advance
   `codex/staging-pilot` with the owner's explicit approval. No migration or
   environment change is required.
3. Verify in the owner's signed-in session: schedule visible, one schedule
   change, one move and the busy notice during a publication.

## Marketplace listing safeguards — deployed

PR #15 is merged and Render serves the verified commit `4e2487b` for both API
and web. The worker loaded the new listing marker after an idle restart and
verified SQLite checkpoint. Its live snapshot shows the marker on all 50
delivered rows. Chromium with local test data verified the listing buttons with
remote control enabled and disabled. Direct inspection in the owner's signed-in
staging session remains pending.

## Marketplace remote control — operational gate complete

The owner approved activating administrative actions and a listing-review test.
The compatible local client passed all 470 tests, including delivery duplication,
lost acknowledgment, expiry and interrupted-execution recovery. Local SGI lint,
types, all 408 unit tests, focused 16-case PostgreSQL integration and production
build pass. A fresh full checkpoint restored all 50 tables in PostgreSQL 18.7;
the local SQLite backup passed integrity verification.

The local control option and Render control flag are enabled. The existing API
commit `d59b328` was redeployed and verified. One real REQUEST_SCAN completed,
its local scan succeeded, and exactly one queued audit plus one result audit
were observed. Control/read projections match the existing administrative and
commercial permissions. Authenticated visual inspection of the enabled buttons
is the remaining UI check. Implementation and release-document changes remain
local and uncommitted.

## Marketplace monitor — consultation pilot complete

PR #13 is merged and both Render services are live at `d59b328`. The additive
migration passed the fresh full-backup/restore checkpoint, the local bot's
433 tests passed, and its real heartbeat reached the SGI. The staging branch
was advanced with the owner's explicit approval. Local release documentation
and bot-client changes remain uncommitted. Consult the latest
[current state](CURRENT_STATE.md) and
[release evidence](../deployment/marketplace-monitor-pilot.md) before continuing.

The remote-control gate was completed afterward, as recorded above. The owner
confirmed that the consultation panel was visible.

## Earlier migration gates

Este documento ordena los siguientes gates; no autoriza saltarse ninguno. PR #1
consolidó en `main` la línea desplegada hasta `b61e711`. Después la línea
`codex/staging-pilot` avanzó hasta `194fb3a` (pagos de ventas con su migración,
herencia de valoración en transferencias, atribución de vendedor, reactivación
de usuarios y otros arreglos). La rama `claude/consolidate-staging-into-main`
la vuelve a integrar a `main` mediante un PR con CI; hasta que se fusione,
`main` no representa lo desplegado.

## Gate 1 — consolidar la línea desplegada

1. revisar los 32 commits y las 11 migraciones existentes;
2. preservar los temporales locales sensibles y mantenerlos fuera de Git;
3. reconciliar `CURRENT_STATE.md`, este archivo y el roadmap;
4. comprobar que el diff contra `main` no contiene secretos, datos privados ni
   cambios legacy;
5. mantener cambios de consolidación separados de nuevas funcionalidades.

Estado: `COMPLETE`. La rama parte exactamente de `b61e711`; los temporales
ejecutables `*.tmp.mjs` y `*.tmp.mts` están ignorados sin eliminar archivos del
operador. El diff fue normalizado, revisado y mantenido separado de nuevas
funcionalidades.

## Gate 2 — baseline reproducible

Debe pasar desde un checkout limpio, con PostgreSQL local identificado
positivamente y sin apuntar a staging:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm db:validate
pnpm test:e2e
```

No se acepta como baseline verde una corrida completa roja aunque los casos
pasen en aislamiento. Primero se debe distinguir entre defecto de producto,
aislamiento de fixtures, paralelismo del runner y normalización CRLF; luego se
corrige la causa sin debilitar aserciones.

Estado: `COMPLETE` el 2026-09-17 desde el checkout aislado. Pasaron formato,
lint 9/9, typecheck 13/13, unitarias 291/291, integración PostgreSQL 349/349,
build 8/8, generación/validación Prisma y Playwright Chromium 54/54. Se
corrigieron el orden de compilación requerido por el typecheck limpio y la
invocación de pnpm del runner E2E en Windows. Staging no fue destino de prueba.

## Gate 3 — integrar a `main`

Estado: `COMPLETE` el 2026-09-17. PR #1 pasó CI remoto y fue fusionado mediante
merge commit `fa85292`, sin reescribir el historial desplegado.

Solo después del Gate 2:

1. publicar la rama de consolidación;
2. abrir un PR hacia `main` para activar CI;
3. revisar migraciones, RBAC, superficie pública y diff de secretos;
4. exigir CI verde y ausencia de hallazgos críticos o altos;
5. fusionar sin reescribir el historial desplegado;
6. confirmar que `main`, el commit desplegado y el handoff quedan trazables.

## Gate 4 — primer conteo físico formal en staging

Estado: `WAITING_FOR_PHYSICAL_OBSERVATION`. El preflight directo de solo
lectura del 2026-09-17 confirmó el target, las 11 migraciones, 119 productos,
91 saldos positivos, 267 unidades, cero saldos negativos, dos sesiones
históricas canceladas sin líneas y ninguna sesión abierta o pendiente. La
trazabilidad de las 267 unidades quedó reconciliada mediante recibos,
movimientos y auditoría. No se creó checkpoint ni sesión porque todavía no
existe una observación física fresca que pueda registrarse sin inventar un
dato de negocio.

Es el siguiente gate operacional seleccionado. No debe basarse en la fotografía
histórica de 144 productos y 357 saldos. La última evidencia registrada de Neon
contiene 28 productos y 20 saldos; ambos números deben revalidarse directamente
antes del gate.

Secuencia obligatoria:

1. verificar proyecto, región, rama, base, rol, PostgreSQL y migraciones;
2. reconciliar el import operativo de 28 variantes / 62 unidades mediante sus
   recibos, movimientos y auditoría, sin repetirlo;
3. comprobar que no existe otra sesión de conteo abierta o pendiente;
4. crear un checkpoint privado y verificarlo con `pg_restore --list`;
5. seleccionar una sola bodega y un alcance pequeño, registrando saldos antes;
6. crear, capturar, enviar y aprobar exactamente una sesión desde la UI;
7. verificar movimientos `ADJUSTMENT`, saldos, vínculos de líneas, auditoría e
   idempotencia; nunca editar el ledger manualmente;
8. crear y verificar el checkpoint posterior;
9. documentar evidencia sanitizada y detenerse. El gate no concede permiso
   general para conteos posteriores.

## Gate — desplegar la administración de accesos (ADR-020)

Estado: `VERSIONED_PENDING_CI_AND_DEPLOY`. El código vive en la rama
`claude/user-access-administration` con su PR hacia `main`.

1. exigir CI remoto verde, incluida la suite completa con `xlsx` real;
2. fusionar a `main` sin reescribir historial;
3. desplegar API y web a staging con el procedimiento aprobado; no hay
   migración ni `db:bootstrap` que ejecutar;
4. verificar de solo lectura health, readiness, `/settings` y que
   `GET /api/v1/permissions` responde 401 sin sesión;
5. no cambiar ningún rol ni excepción real en ese despliegue.

El primer cambio real de roles o excepciones en staging es una escritura
persistente y conserva su propio gate, con preflight y checkpoint. Antes del
próximo `db:bootstrap` en staging, revisar que la base cumple los invariantes
de ADR-020 (un solo ADMIN y permisos reservados solo en él).

## Gates posteriores independientes

- primera venta, confirmación y eventual cancelación controladas;
- primera entrada financiera manual;
- primer cierre diario;
- primera clave de integración para Marketplace y prueba del catálogo;
- unlink/relink final de Alexa tras el cambio de rotación;
- Waves 3+ del import legacy, después de resolver DEC-006, DEC-007, DEC-018 y
  DEC-026 y construir el importador correspondiente;
- FASE 11 de hardening: observabilidad, seguridad, carga moderada,
  backup/restore, RPO/RTO y runbooks;
- rehearsal, UAT y cutover de producción.

Cada escritura real conserva su autorización, preflight y checkpoint propios.
