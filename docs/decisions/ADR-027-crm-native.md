# ADR-027 — CRM nativo del SGI

## Estado

`PROPOSED` — `REQUIRES_HUMAN_APPROVAL`. Propuesta de arquitectura redactada el
2026-12-17 a pedido del propietario. El número ADR-026 queda reservado para el
servidor MCP que se desarrolla en paralelo; este documento no lo define.

El propietario decidió durante la planificación cuatro puntos que esta propuesta
incorpora (sección «Decisiones del propietario»). El resto de reglas de negocio
nuevas figura en «Decisiones pendientes» y no se implementa como si estuviera
aprobado.

Esta propuesta autoriza, por instrucción expresa, código, una migración
reproducible y pruebas locales sobre bases desechables en la rama
`claude/crm-foundation`. No autoriza commits, publicación, migraciones en
entornos persistentes, `db:bootstrap`, siembra de catálogos, asignación de
permisos ni despliegues: cada uno conserva su propio gate.

## Contexto

La venta se origina en conversaciones (Facebook Marketplace, WhatsApp, Instagram,
TikTok, atención presencial), pero el SGI no conserva quién compra ni qué pidió:

- `Sale` no tiene ningún campo de cliente. El canal es texto libre
  (`sales_channel_text`) y `sales_write_guard` (FASE 7A) congela los campos de
  negocio de la venta.
- El Bot de Marketplace (ADR-024) solo envía agregados de interesados por
  producto y excluye mensajes y contactos de compradores.
- No existe historial de interacciones, seguimientos ni demanda insatisfecha
  (lista de espera) que oriente compras y reposición.

`docs/project-brief.md` §7 y `docs/architecture/system-context.md` excluyen de V1
«CRM completo» y «WhatsApp Business API». Al aprobarse, esta decisión sustituye
parcialmente esa exclusión **solo para el CRM nativo descrito aquí**. WhatsApp
Business API, la captura automática de leads y cualquier ruta pública nueva
siguen fuera de alcance hasta su propio ADR.

## Decisiones del propietario (2026-12-17)

1. **Solo ventas nuevas.** Una venta puede vincularse a un cliente únicamente si
   es `OPERATIONAL` y fue creada después del instante de activación del CRM. Las
   ventas anteriores y las de `LEGACY_IMPORT` nunca reciben cliente. El sistema
   no sugiere ni empareja por nombre, teléfono, lugar de entrega ni texto libre.
2. **Ciclo de vida derivado.** Existe una sola ficha de contacto. Es «Cliente» si
   tiene al menos una venta vinculada activa y no cancelada; si no, «Prospecto».
   No hay un estado manual que pueda contradecir los datos. El avance comercial
   vive en las oportunidades del embudo.
3. **Visibilidad de equipo.** Quien tenga `crm.read` ve todo el directorio. Cada
   ficha puede tener un responsable para filtrar «Mis clientes».
4. **Primer tramo.** Este ADR y la fase CRM-1 (directorio) se implementan
   primero; las demás fases esperan revisión.

Además, por instrucción del encargo: no se otorgan permisos automáticamente.

## Decisión propuesta

### Módulo y límites

- Un módulo `crm` dentro del monolito modular (`apps/api/src/crm/`), con
  subcarpetas por responsabilidad: `domain/` (normalización, reglas puras,
  errores tipados), `application/` (servicios de comando y lectura) y `http/`
  (controladores delgados y DTO). Contratos en `packages/contracts/src/crm.ts`.
- El CRM es dueño exclusivo de sus tablas `crm_*`. No escribe inventario,
  ventas, pagos, finanzas ni auditoría ajena.
- Flujos transversales:
  - vincular una venta en su creación lo coordina `sales`, dueño del flujo,
    llamando dentro de su transacción a un escritor exportado por CRM (mismo
    patrón que `InventoryAdjustmentService.adjustInTransaction`);
  - la lista de espera consulta disponibilidad mediante la lectura de
    inventario; nunca reserva ni mueve stock.
- No se añaden colas, cron, Redis, servicios externos ni dependencias. Los
  recordatorios se muestran dentro de la aplicación.

### Servicios reutilizables desde MCP (contrato para ADR-026)

El MCP no forma parte de este ADR. Para que pueda reutilizar el CRM sin acceder a
tablas ni duplicar reglas:

- Los servicios de aplicación son clases sin dependencia de HTTP construidas con
  `DatabaseClient` y exportadas por `CrmModule`.
- Comandos: `metodo(actor: CrmActor, idempotencyKey, input)`, donde
  `CrmActor = { userId; via: 'WEB' | 'MCP' }`.
- Cada comando, dentro de una sola transacción: revalida usuario `ACTIVE`
  activado y permiso efectivo (DENY prevalece), reclama su clave de idempotencia,
  escribe sus filas, registra `crm_commands` y un `audit_logs` con `via` en la
  metadata. Repetir clave y contenido devuelve el resultado previo; repetir la
  clave con otro contenido responde `CRM_IDEMPOTENCY_KEY_REUSED`.
- Lecturas paginadas y acotadas con la misma proyección que la web; el MCP no
  obtiene campos adicionales.
- Errores tipados `CrmError` con código estable; la traducción a HTTP está solo
  en el controlador.
- Qué acciones puede ejecutar un agente sin confirmación humana se decide en
  ADR-026 (decisión pendiente 10).

### Modelo de datos

Migraciones aditivas; ninguna tabla existente cambia. UUID, `timestamptz` en UTC,
dinero `NUMERIC(18,2)`, cantidades `NUMERIC(18,4)`, claves foráneas `RESTRICT`,
sin borrado físico.

**CRM-1 — directorio**

| Tabla | Propósito | Reglas clave |
|---|---|---|
| `crm_commands` | Registro idempotente de cada comando | Único (actor, operación, hash de clave); inmutable; `result` guarda solo identificadores y versión |
| `crm_channels` | Catálogo de canales de origen | Código único; activo/inactivo; se siembra con comando dry-run |
| `crm_customers` | Ficha de contacto | Número `CLI-000000001` por secuencia; tipo persona/negocio; nombre no vacío; responsable y canal opcionales; localidad (no dirección); notas ≤ 4 000; `version` optimista; archivado coherente |
| `crm_contact_points` | Teléfono, WhatsApp, correo y redes | Valor normalizado (teléfono solo dígitos, sin inferir país; correo y usuario en minúsculas); un primario activo por tipo; retiro sin borrado |

**CRM-2 — embudo, interacciones y seguimientos**
(`20261218120000_crm_pipeline`)

| Tabla | Propósito | Reglas clave |
|---|---|---|
| `crm_pipeline_stages` | Catálogo de etapas | Código y resultado (`OPEN`, `WON`, `LOST`) inmutables; se siembra con comando dry-run |
| `crm_opportunities` | Posible venta en el embudo | Número `OPO-000000001`; el estado siempre es el resultado de su etapa; ganada o perdida es definitiva; motivo obligatorio al perder; monto `NUMERIC(18,2)` opcional en NIO; `version` optimista |
| `crm_opportunity_stage_changes` | Historial de etapas | Append-only; cada fila debe coincidir con la etapa vigente de la oportunidad |
| `crm_interactions` | Línea de tiempo comercial | Append-only; una nota es siempre interna y el resto entrante o saliente; no se registra más de cinco minutos en el futuro; `recorded_via` (`WEB`, `MCP`, `INTEGRATION`); `external_ref` único por tipo; una corrección es una nota nueva que apunta a la original |
| `crm_follow_ups` | Recordatorio asignado a una persona | Pendiente, completado o cancelado; cerrado es definitivo; pertenece a una ficha y, opcionalmente, a una de sus oportunidades |

**Fases siguientes** (diseño, sin migración todavía): `crm_settings` (instante
de activación, inmutable una vez fijado), `crm_sale_links` (una relación activa
por venta; trigger que exige venta operativa posterior a la activación),
`crm_product_interests` (interés o lista de espera FIFO, sin reserva) y
`crm_segments` (filtros dinámicos en allowlist).

### Reglas aplicadas en CRM-2

- **Montos**: el monto estimado y los totales por etapa se muestran y se
  registran solo con `finances.read`; sin ese permiso la API devuelve `null` y
  rechaza escribirlos (`CRM_MONEY_PERMISSION_DENIED`).
- **Archivado**: una ficha con oportunidades abiertas o seguimientos pendientes
  no se archiva (`CRM_CUSTOMER_HAS_OPEN_WORK`), para no dejar trabajo huérfano.
  Una ficha archivada no recibe oportunidades, interacciones ni seguimientos.
- **Tablero**: las etapas abiertas muestran sus oportunidades por antigüedad en
  la etapa (lo que más espera, primero), hasta 100 por columna; ganada y perdida
  muestran los cierres de los últimos 30 días. No hay orden manual dentro de una
  columna.
- **Mover**: solo entre etapas abiertas; ganar y perder son acciones propias.
  Arrastrar una tarjeta y el formulario «Mover a…» usan el mismo comando.
- **Seguimientos**: solo dentro del SGI (página, ficha e inicio); no se envían
  mensajes. El resumen de la persona cuenta vencidos, para hoy y próximos siete
  días por día calendario de `America/Managua`.
- No se añaden permisos: `crm.read` lee y `crm.manage` registra.

### Permisos

| Código | Alcance | Fase |
|---|---|---|
| `crm.read` | Consultar directorio, fichas, embudo, seguimientos e intereses | CRM-1 |
| `crm.manage` | Crear, editar, archivar y restaurar fichas; registrar actividad comercial | CRM-1 |
| `crm.sales.link` | Vincular y revocar ventas; exige además `sales.read` | CRM-3 |

Se declaran en el catálogo **sin grant de rol ni directo**, como
`treasury.adjustments.approve`. No son exclusivos del ADMIN: se delegan desde el
panel de ADR-020 después de su gate. Todo importe que muestre el CRM exige además
`finances.read`.

### Datos personales

- Fixtures, documentación y capturas usan solo datos sintéticos.
- `audit_logs` registra qué campos cambiaron y sus identificadores, no los valores
  personales (nombre, contactos, notas). `crm_commands.result` tampoco los guarda.
- No se guarda la dirección completa; solo una localidad para segmentar
  (decisión pendiente 5).
- Archivar oculta la ficha sin borrarla. La anonimización a solicitud requiere
  la política pendiente.

### Vínculo con ventas (CRM-3)

- `crm_settings.sale_link_from` se fija una sola vez mediante un comando auditado
  durante el gate de activación; antes de eso no se puede vincular ninguna venta.
- El formulario de venta acepta opcionalmente un cliente. `CreateSaleService`
  escribe el vínculo en la misma transacción que la venta; si el campo se omite,
  el hash canónico de la solicitud no cambia.
- Una venta posterior a la activación creada sin cliente puede vincularse luego
  de forma explícita, con nota, auditada y revocable. Nunca se vinculan ventas
  anteriores.

### Integraciones futuras

- Marketplace: enmienda de ADR-024 para una bandeja de leads revisada por una
  persona; nunca crea fichas automáticamente.
- WhatsApp Business: ADR propio con consentimiento por punto de contacto,
  plantillas y un webhook que sería una ruta pública nueva sujeta a aprobación.
  `external_ref` y `recorded_via` preparan la deduplicación y la trazabilidad.

## Consecuencias

- El directorio y el embudo quedan en PostgreSQL con las mismas garantías del
  resto del SGI: autorización en backend, auditoría, idempotencia y sin borrado.
- La analítica comercial dependerá de la cobertura de ventas vinculadas; cada
  cifra mostrará esa cobertura, igual que `marginCoverage`.
- El catálogo de permisos crece de 31 a 33 en CRM-1 y a 34 en CRM-3. Staging
  necesita migración, `db:bootstrap` y asignaciones explícitas.
- La creación de ventas se modifica en CRM-3; exige la suite completa de ventas,
  concurrencia y Playwright.

## Alternativas descartadas

- **Columna `customer_id` en `sales`**: obliga a alterar `sales_write_guard` y
  mezcla el ciclo de vida comercial con el documento inmutable de venta.
- **Estado de ciclo de vida manual**: puede contradecir las ventas vinculadas.
- **Emparejar ventas históricas por texto**: fabricaría asociaciones sin
  evidencia, contra la decisión 1.
- **CRM externo (SaaS)**: duplica identidades, exporta datos personales y añade
  infraestructura y costo fuera del presupuesto.
- **Librería de arrastrar y soltar para el Kanban**: se usa arrastre nativo con
  un menú accesible «Mover a…» por teclado.

## Decisiones pendientes (`REQUIRES_HUMAN_APPROVAL`)

1. Aprobar este ADR y la sustitución parcial de project-brief §7 y
   system-context.
2. A quién asignar `crm.*` y si algún rol los recibe en el manifiesto.
3. Valores iniciales de canales, etapas del embudo y motivos de pérdida.
4. Instante de activación (`sale_link_from`).
5. Política de datos personales: retención, anonimización a solicitud,
   consentimiento para WhatsApp y exclusión de la dirección completa.
6. Duplicados: aviso confirmable (implementado así en CRM-1) o bloqueo; fusión
   de fichas en una fase posterior.
7. Si vincular una venta marca la oportunidad como ganada (propuesta: manual).
8. Exportar listas con datos personales (propuesta: fuera de este alcance).
9. Enlace «Abrir en WhatsApp» (`wa.me`) en la ficha.
10. Acciones CRM que un agente puede ejecutar vía MCP sin confirmación humana.
11. Si una oportunidad perdida puede reabrirse (hoy no: el cierre es definitivo
    y se crea una nueva).
12. Recordatorios fuera del SGI (correo, WhatsApp o notificaciones), que
    necesitarían infraestructura y su propio ADR.

## Fases y gates

Véase [el plan del CRM](../plans/crm-native.md).
