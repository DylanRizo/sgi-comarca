# Plan — CRM nativo (ADR-027)

> **Estado (2026-12-17):** CRM-0 y CRM-1 están en el PR borrador #34 (rama
> `claude/crm-foundation`, CI verde). CRM-2 está implementado localmente en la rama
> apilada `claude/crm-pipeline`, sin commit. Ninguna migración se aplicó a un
> entorno persistente. Las fases CRM-3 a CRM-5 esperan revisión.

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

Arquitectura, decisiones y pendientes: [ADR-027](../decisions/ADR-027-crm-native.md).
ADR-026 está reservado para el servidor MCP que se desarrolla en paralelo; este
plan no modifica ese módulo.

## Fases

| Fase | Contenido | Estado |
|---|---|---|
| CRM-0 | ADR-027 propuesto y este plan | Hecho |
| CRM-1 | Directorio: migración `crm_foundation`, permisos `crm.read` y `crm.manage` sin grants, catálogo de canales con dry-run, servicios, API, ficha y directorio web, pruebas | Implementado localmente |
| CRM-2 | Embudo Kanban (etapas, oportunidades, historial de etapas), interacciones, seguimientos, panel «Seguimientos de hoy» en inicio | Implementado localmente |
| CRM-3 | Activación (`sale_link_from`), vínculo atómico desde la creación de venta, vínculo manual de ventas posteriores a la activación, pestaña Compras, intereses y lista de espera, `crm.sales.link` | Pendiente |
| CRM-4 | Segmentos dinámicos y analítica comercial con cobertura de vínculo | Pendiente |
| CRM-5 | ADRs de integración con Marketplace y WhatsApp; sin código hasta aprobar | Pendiente |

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

## Propuesta visual de las fases siguientes

```
Ficha — Compras* (ventas vinculadas tras la activación) | Intereses y lista de espera
(*importes solo con finances.read)
```

## Gates de publicación

Cada paso requiere autorización explícita y su propia evidencia:

1. commits separados por fase, push y PR con CI verde;
2. respaldo privado de staging verificado por restauración completa;
3. migraciones `crm_foundation` y `crm_pipeline` y verificación de solo lectura;
4. `db:bootstrap` para crear `crm.read` y `crm.manage` (31 → 33 permisos);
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
