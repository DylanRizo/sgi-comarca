# Plan — CRM nativo (ADR-027)

> **Estado (2026-12-21):** CRM-0/CRM-1, CRM-2 y CRM-3 están en los PR borrador
> apilados #34, #35 y #36 (CI verde, con `main` fusionado después del MCP).
> CRM-4 está en su propio PR borrador, en la rama apilada
> `claude/crm-insights`. Ninguna migración se aplicó a un entorno persistente y el vínculo
> con ventas no está activado en ningún entorno. CRM-5 tiene dos ADR propuestos,
> sin código, en la rama apilada `claude/crm-channels`.

Evidencia local de CRM-1 (Node 24.13.0, PostgreSQL 18.4 en Docker local, bases
temporales): lint 9/9 (solo la advertencia previa de
`user-administration.controller.ts`), typecheck 13/13, unitarias 86 archivos /
458 pruebas, integración PostgreSQL 40 archivos / 435 pruebas (12 nuevas de
CRM), build 8/8 y Playwright `10-crm` 5/5, con revisión visual a 390 px en
claro y oscuro. La primera corrida completa de integración falló una vez en la
prueba de invitaciones concurrentes de `user-administration` (sonda de
`pg_locks` sin acotar a su base); pasó sola y en la corrida completa
siguiente. En la suite completa de Playwright, `01-authentication › logs in
with a valid credential on desktop` falla igual sobre `origin/main` sin cambios
en este contenedor: el indicador de desarrollo de Next.js cubre «Mi cuenta».

Evidencia local de CRM-2 (mismo entorno): lint 9/9 (la misma advertencia
previa), typecheck 13/13, unitarias 88 archivos / 466 pruebas, integración
PostgreSQL 41 archivos / 445 pruebas en la primera corrida completa (diez nuevas
de CRM-2), build 8/8 y Playwright completo 88/89: `10-crm` y `11-crm-pipeline`
10/10 —incluidos arrastre, «Mover a…» por teclado y 390 px en claro y oscuro— y
la misma falla previa de `01-authentication`.

Evidencia local de CRM-3 (mismo entorno): lint 9/9 (la misma advertencia
previa), typecheck 13/13, unitarias 89 archivos / 471 pruebas (incluido el hash
canónico de venta fijado sin cliente), integración PostgreSQL 42 archivos / 455
pruebas en la primera corrida completa —con todas las suites de ventas y
concurrencia, nueve casos nuevos de CRM-3 y su frontera HTTP—, build 8/8 y
Playwright completo 91/92: `12-crm-sales` 3/3 y la misma falla previa de
`01-authentication`. Revisión visual a 1366 y 390 px en claro y oscuro.

Evidencia local de CRM-4 (mismo entorno, sobre la pila ya fusionada con `main`):
lint 9/9 (la misma advertencia previa), typecheck 13/13, unitarias 94 archivos
/ 491 pruebas, integración PostgreSQL 44 archivos / 478 pruebas en la primera
corrida completa (incluida la suite del MCP), build 8/8 y Playwright completo
94/95: `13-crm-insights` 2/2 y la misma falla previa de `01-authentication`.
Una primera corrida completa reveló una carrera en `12-crm-sales`: el
localizador del buscador de la lista de espera también coincidía con los
botones de la lista. Se corrigió apuntando al buscador por su rol, y
`12-crm-sales` con `13-crm-insights` pasaron 15/15 en tres repeticiones.
Revisión visual a 1366 y 390 px en claro y oscuro.

Arquitectura, decisiones y pendientes: [ADR-027](../decisions/ADR-027-crm-native.md).
ADR-026 está reservado para el servidor MCP que se desarrolla en paralelo; este
plan no modifica ese módulo.

## Fases

| Fase | Contenido | Estado |
|---|---|---|
| CRM-0 | ADR-027 (aprobado el 2026-12-22 para CRM-1 a CRM-4) y este plan | Hecho |
| CRM-1 | Directorio: migración `crm_foundation`, permisos `crm.read` y `crm.manage` sin grants, catálogo de canales con dry-run, servicios, API, ficha y directorio web, pruebas | PR borrador #34 |
| CRM-2 | Embudo Kanban (etapas, oportunidades, historial de etapas), interacciones, seguimientos, panel «Seguimientos de hoy» en inicio | PR borrador #35 |
| CRM-3 | Activación (`sale_link_from`), vínculo atómico desde la creación de venta, vínculo manual de ventas posteriores a la activación, sección Compras, intereses y lista de espera, `crm.sales.link` | PR borrador #36 |
| CRM-4 | Segmentos guardados y compartidos, exportación CSV auditada con `crm.export`, analítica comercial con cobertura de vínculo | PR borrador |
| CRM-5 | [ADR-028](../decisions/ADR-028-marketplace-lead-inbox.md) (bandeja de Marketplace) y [ADR-029](../decisions/ADR-029-whatsapp-channel.md) (WhatsApp por etapas); sin código hasta aprobar | ADR propuestos |

## CRM-1 — superficie

API privada bajo `/api/v1/crm`; las mutaciones exigen CSRF e `Idempotency-Key`.

| Método y ruta | Permiso | Notas |
|---|---|---|
| `GET /crm/customers` | `crm.read` | `q`, `relationship`, `channelId`, `ownerUserId`, `locality`, `includeArchived`, `page`, `pageSize` |
| `GET /crm/customers/:id` | `crm.read` | Ficha con contactos activos |
| `POST /crm/customers` | `crm.manage` | 409 `CRM_POSSIBLE_DUPLICATE` con número y nombre de candidatos salvo `acknowledgeDuplicates` |
| `PATCH /crm/customers/:id` | `crm.manage` | `expectedVersion`; los contactos se envían como conjunto completo |
| `POST /crm/customers/:id/archive` | `crm.manage` | Motivo obligatorio |
| `POST /crm/customers/:id/restore` | `crm.manage` | — |
| `GET /crm/channels` | `crm.read` | Canales activos del catálogo |
| `GET /crm/assignable-users` | `crm.manage` | Solo identificador y nombre de usuarios activos |

Web: grupo de navegación **Comercial** con «Clientes» (`/crm`), visible con
`crm.read`; ficha en `/crm/customers/[id]`; diálogos para crear, editar y archivar.

Operador: `pnpm --filter @sgi/api crm:prepare-channels
--confirm-database=<base> --actor=<usuario>` prepara el catálogo de canales en
modo dry-run; solo `--commit` escribe, y exige un actor activo con `crm.manage`. Los valores
propuestos repiten los canales que ya ofrece el formulario de venta y siguen
sujetos a la decisión pendiente 3.

## CRM-2 — superficie

Mismas reglas de CSRF, `Idempotency-Key` y versión optimista. `crm.read` lee y
`crm.manage` registra; todo monto exige además `finances.read`.

| Método y ruta | Permiso | Notas |
|---|---|---|
| `GET /crm/pipeline/stages` | `crm.read` | Etapas activas en orden |
| `GET /crm/pipeline/board` | `crm.read` | `ownerUserId`, `customerId`, `q`; abiertas por antigüedad en la etapa, ganadas y perdidas de los últimos 30 días, hasta 100 tarjetas por columna, totales solo con `finances.read` |
| `GET /crm/opportunities` | `crm.read` | `customerId`, `status`, paginado |
| `GET /crm/opportunities/:id` | `crm.read` | Con historial de etapas |
| `POST /crm/opportunities` | `crm.manage` | En la primera etapa abierta salvo que se indique otra |
| `PATCH /crm/opportunities/:id` | `crm.manage` | Título, responsable, monto y cierre esperado; solo abiertas |
| `POST /crm/opportunities/:id/move` | `crm.manage` | Solo a otra etapa abierta |
| `POST /crm/opportunities/:id/win` · `/lose` | `crm.manage` | Definitivo; perder exige motivo |
| `GET` · `POST /crm/customers/:id/interactions` | `crm.read` · `crm.manage` | Línea de tiempo append-only |
| `GET /crm/follow-ups` | `crm.read` | `assigneeUserId`, `customerId`, `opportunityId`, `status` |
| `GET /crm/follow-ups/summary` | `crm.read` | Vencidos, hoy y próximos 7 días de quien consulta (Managua) |
| `POST` · `PATCH /crm/follow-ups[/:id]` | `crm.manage` | Crear, reprogramar, renombrar o reasignar mientras está pendiente |
| `POST /crm/follow-ups/:id/complete` · `/cancel` | `crm.manage` | Definitivo; nota opcional |

Web: «Embudo» (`/crm/pipeline`) con arrastre nativo y formulario «Mover a…» por
teclado en cada tarjeta, y selector de etapa en pantallas angostas;
«Seguimientos» (`/crm/follow-ups`) agrupado en Vencidos, Hoy, Próximos 7 días y
Más adelante; en la ficha, secciones Oportunidades, Seguimientos pendientes y
Actividad; panel «Seguimientos de hoy» en el inicio para quien tiene `crm.read`.

Operador: `pnpm --filter @sgi/api crm:prepare-stages
--confirm-database=<base> --actor=<usuario>` prepara en dry-run las etapas
propuestas (Nuevo, Contactado, Interesado, Negociación, Ganado y Perdido), sujetas
a la decisión pendiente 3; solo `--commit` escribe.

## CRM-3 — superficie

Mismas reglas de CSRF, `Idempotency-Key`, versión optimista y auditoría.

| Método y ruta | Permiso | Notas |
|---|---|---|
| `POST /sales` (`crmCustomerId`, `crmOpportunityId`) | `sales.create` + `crm.sales.link` | Vínculo atómico con la venta; cualquier rechazo del CRM anula la venta (`SALE_CUSTOMER_LINK_INVALID`); sin el campo, la solicitud y su hash no cambian |
| `GET /crm/sale-links/settings` | `crm.read` | Si el vínculo está activo y desde cuándo |
| `GET /crm/sales/:id/link` | `crm.read` + `sales.read` | Vínculo activo, revocados y si se puede vincular ahora |
| `POST /crm/sales/:id/link` | `crm.sales.link` + `sales.read` | Venta operativa, posterior a la activación, no anulada y sin vínculo; nota obligatoria |
| `POST /crm/sales/:id/link/revoke` | `crm.sales.link` + `sales.read` | Motivo obligatorio; la venta puede volver a vincularse |
| `GET /crm/customers/:id/sales` | `crm.read` + `sales.read` | Compras y resumen; totales solo con `finances.read` |
| `GET` · `POST /crm/interests` | `crm.read` · `crm.manage` | Filtros `customerId`, `productId`, `kind`, `status`, `open`; sin reserva de inventario |
| `POST /crm/interests/:id/notify` · `/fulfill` · `/cancel` | `crm.manage` | Avisar (repetible) mientras está abierto; atendido y cancelado son definitivos |
| `GET /crm/waitlist` | `crm.read` | Productos con lista de espera abierta por antigüedad, hasta 100; disponibilidad solo con `inventory.read` |
| `GET /crm/products` | `crm.manage` | Selector: identificador, código y nombre de productos activos |

Web: en «Registrar venta», un bloque «Cliente (opcional)» visible solo para
quien tiene `crm.read` y `crm.sales.link` una vez activado el vínculo; en el
detalle de venta, el panel «Cliente del CRM» (vincular, revocar e historial);
en la ficha, las secciones «Compras» (con `sales.read`) y «Productos anotados»;
y la página «Lista de espera» (`/crm/waitlist`) en el grupo Comercial.

Operador: `pnpm --filter @sgi/api crm:activate-sale-links
--confirm-database=<base> --actor=<usuario>` informa en dry-run; solo
`--commit` fija `sale_link_from` con el reloj de la base, una sola vez, y exige
un actor activo con `crm.sales.link` (decisión pendiente 4).

## CRM-4 — superficie

Mismas reglas de CSRF, `Idempotency-Key`, versión optimista y auditoría.

| Método y ruta | Permiso | Notas |
|---|---|---|
| `GET /crm/segments` | `crm.read` | Activos (o también archivados), con número de miembros y nombres de lo que filtran |
| `GET /crm/segments/:id` | `crm.read` | — |
| `POST /crm/segments` | `crm.manage` | Filtros de la lista cerrada; los de compras exigen `sales.read` |
| `PATCH /crm/segments/:id` | `crm.manage` | `expectedVersion`; `filters` reemplaza el conjunto |
| `POST /crm/segments/:id/archive` | `crm.manage` | Definitivo |
| `GET /crm/segments/:id/export` | `crm.read` + `crm.export` | CSV con contactos primarios, máximo 5 000 filas, auditado |
| `GET /crm/customers?segmentId=` | `crm.read` | Directorio limitado a los miembros |
| `GET /crm/analytics?from&to[&segmentId]` | `crm.read` | Ventas con `sales.read`, montos con `finances.read`; hasta 366 días de Managua |

Web: «Segmentos» (`/crm/segments`), con «Ver fichas», «Exportar CSV» (solo con
`crm.export`), editar y archivar; selector «Segmento» en el directorio; y
«Analítica comercial» (`/crm/analytics`), con cartera, embudo, actividad,
ventas vinculadas con su cobertura y demanda. Ambas entradas están en el grupo
Comercial.

## CRM-5 — alcance propuesto

Solo documentos. Cada fila necesita su aprobación antes de escribir código.

| Tramo | Depende de |
|---|---|
| WhatsApp, etapa A: «Abrir en WhatsApp» en la ficha | Aprobar la etapa A y la regla de código de país |
| Bandeja de Marketplace | Decidir sobre el riesgo de automatización con Meta y comprobar que el bot puede dar una referencia estable por chat |
| WhatsApp, etapa B: recibir y responder | Necesidad medida, vía de coexistencia, costo, API siempre activa, revisión legal y ruta pública |
| WhatsApp, etapa C: plantillas con consentimiento | Etapa B estable y política de consentimiento |

Orden recomendado: la etapa A, porque no necesita migración, ruta pública ni
gasto, y permite medir si hace falta lo demás.

## Gates de publicación

Cada paso requiere autorización explícita y su propia evidencia:

1. commits separados por fase, push y PR con CI verde;
2. respaldo privado de staging verificado por restauración completa;
3. migraciones `crm_foundation`, `crm_pipeline`, `crm_sales_link` y
   `crm_segments` y verificación de solo lectura;
4. `db:bootstrap` para crear `crm.read`, `crm.manage`, `crm.sales.link` y
   `crm.export` (31 → 35 permisos);
5. siembra de los catálogos de canales y etapas tras revisar sus dry-run;
6. asignación de permisos a personas desde el panel de accesos;
7. despliegue de API y después web; smoke y revisión visual autenticada;
8. en CRM-3, fijar `sale_link_from` con su comando auditado.

## Coordinación con el MCP

- El MCP reutiliza los servicios exportados por `CrmModule` con
  `CrmActor.via = 'MCP'`; no accede a tablas `crm_*`.
- Archivos compartidos con riesgo de conflicto: `apps/api/src/app.module.ts`,
  `packages/database/src/bootstrap/manifest.ts` y los conteos exactos de
  permisos, tablas y triggers en pruebas, `admin-recovery.service.ts`, el
  importador legacy, la navegación web y los documentos de handoff. Quien fusione
  en segundo lugar recalcula los conteos.
