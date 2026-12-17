# Plan — CRM nativo (ADR-027)

> **Estado (2026-12-17):** CRM-0 y CRM-1 implementados localmente en la rama
> `claude/crm-foundation`, sin commit ni publicación. Ninguna migración se aplicó a
> un entorno persistente. Las fases CRM-2 a CRM-5 esperan revisión.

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

Arquitectura, decisiones y pendientes: [ADR-027](../decisions/ADR-027-crm-native.md).
ADR-026 está reservado para el servidor MCP que se desarrolla en paralelo; este
plan no modifica ese módulo.

## Fases

| Fase | Contenido | Estado |
|---|---|---|
| CRM-0 | ADR-027 propuesto y este plan | Hecho |
| CRM-1 | Directorio: migración `crm_foundation`, permisos `crm.read` y `crm.manage` sin grants, catálogo de canales con dry-run, servicios, API, ficha y directorio web, pruebas | Implementado localmente |
| CRM-2 | Embudo Kanban (etapas, oportunidades, historial de etapas), interacciones, seguimientos, tarjeta «Seguimientos de hoy» en inicio | Pendiente |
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

## Propuesta visual de las fases siguientes

```
/crm/pipeline — Kanban
| Nuevo (4) | Contactado (6) | Interesado (3) | Negociación (2) | Ganado | Perdido |
Tarjeta: cliente · título · C$ estimado* · días en etapa · responsable · seguimiento vencido
Mover: arrastre nativo y menú «Mover a…» por teclado; en móvil, selector de etapa.

/crm/follow-ups — Vencidos · Hoy · Próximos 7 días · Más adelante
Ficha — pestañas Resumen | Actividad | Oportunidades | Compras* | Intereses
(*importes solo con finances.read)
```

## Gates de publicación

Cada paso requiere autorización explícita y su propia evidencia:

1. commits separados por fase, push y PR con CI verde;
2. respaldo privado de staging verificado por restauración completa;
3. migración `crm_foundation` y verificación de solo lectura;
4. `db:bootstrap` para crear `crm.read` y `crm.manage` (31 → 33 permisos);
5. siembra del catálogo de canales tras revisar su dry-run;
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
