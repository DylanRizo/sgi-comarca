# ADR-027 — CRM nativo del SGI

## Estado

`ACCEPTED` por el propietario el 2026-12-22 para CRM-1 a CRM-4. Redactado el
2026-12-17. El servidor MCP se define en [ADR-026](ADR-026-mcp.md), no aquí.

Las reglas que el propietario decidió están en «Decisiones del propietario». Las
de «Decisiones pendientes» que no se marcan como resueltas siguen abiertas: la
aprobación no las resuelve.

El mismo día autorizó fusionar CRM-1 a CRM-4, migrar la base de staging, declarar
los cuatro permisos `crm.*` sin asignarlos, sembrar los catálogos iniciales de
canales y etapas, y desplegar API y web en staging. **No autorizó** activar el
vínculo con ventas, que sigue apagado, ni producción. La asignación de permisos la
hace el propietario desde el panel de accesos.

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
«CRM completo» y «WhatsApp Business API». Esta decisión sustituye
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

Decisiones del 2026-12-21, para CRM-4:

5. **Segmentos guardados y compartidos.** Los ve todo el equipo con `crm.read`
   y los mantiene quien tiene `crm.manage`. Se recalculan en cada consulta con
   filtros de una lista cerrada.
6. **Analítica con `crm.read` y permisos por cifra.** Las cifras de ventas
   vinculadas exigen además `sales.read` y los montos `finances.read`; sin
   ellos el dato se oculta, nunca se muestra en cero.
7. **Exportación CSV de un segmento** con un permiso propio, `crm.export`, sin
   grant, y auditada.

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

**CRM-3 — vínculo con ventas, intereses y lista de espera**
(`20261219120000_crm_sales_link`)

| Tabla | Propósito | Reglas clave |
|---|---|---|
| `crm_settings` | Activación del vínculo con ventas | Una sola fila (`id = 1`); `sale_link_from` y quién activó; inmutable y sin borrado |
| `crm_sale_links` | Venta ↔ ficha (y, opcionalmente, una de sus oportunidades) | Una relación activa por venta (índice único parcial); origen `SALE_CREATION` o `MANUAL` (nota obligatoria); nunca se reescribe: solo se revoca una vez, con motivo; trigger de inserción que exige venta `OPERATIONAL` creada desde `sale_link_from` y oportunidad de la misma ficha |
| `crm_product_interests` | Interés en un producto o puesto en su lista de espera | Tipo `INTEREST` o `WAITLIST`; estado `ACTIVE`, `NOTIFIED`, `FULFILLED`, `CANCELLED` (los dos últimos definitivos); cantidad `NUMERIC(18,4)` > 0 opcional; variante ≤ 160; identidad inmutable; `version` optimista; sin borrado |

**CRM-4 — segmentos y analítica** (`20261221120000_crm_segments`)

| Tabla | Propósito | Reglas clave |
|---|---|---|
| `crm_segments` | Segmento guardado del equipo | Nombre único sin distinguir mayúsculas entre los activos; `filters` JSONB validado por la aplicación contra la lista cerrada, `filter_version` 1; identidad inmutable; `version` optimista; archivado definitivo; sin borrado. No guarda miembros |

La analítica no tiene tablas: son lecturas agregadas.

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
| `crm.export` | Exportar a CSV las fichas de un segmento, auditado | CRM-4 |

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

- **Activación**: `crm_settings.sale_link_from` lo fija una sola vez el comando
  `pnpm --filter @sgi/api crm:activate-sale-links` (dry-run por defecto;
  `--commit`, `--actor` con `crm.sales.link` y `--confirm-database`), con el
  reloj de su propia transacción y un evento `crm.sale_links_activated`. Antes
  de eso no se vincula ninguna venta (`CRM_SALE_LINKS_NOT_ACTIVE`); después, el
  instante no cambia nunca.
- **Al registrar la venta**: `CreateSaleRequest` acepta `crmCustomerId` (y
  `crmOpportunityId`, solo junto a él). Exige `crm.sales.link`; sin ese permiso
  la venta se rechaza entera (`SALES_PERMISSION_DENIED`). `CreateSaleService`
  valida la ficha antes de bloquear inventario y escribe el vínculo en la misma
  transacción que la venta: cualquier rechazo del CRM (no activado, ficha
  archivada o inexistente, oportunidad ajena) anula la venta completa con
  `SALE_CUSTOMER_LINK_INVALID` (422). Si el campo se omite, la forma canónica y
  el hash de idempotencia son idénticos a los anteriores (prueba fijada); con
  el campo, el cliente forma parte de la intención y reutilizar la clave sin él
  es `IDEMPOTENCY_KEY_REUSED`.
- **Después de la venta**: una venta operativa posterior a la activación, no
  anulada y sin vínculo activo se vincula de forma explícita con nota
  obligatoria (`crm.sales.link` + `sales.read`), y se revoca con motivo. La
  revocación conserva la fila y la venta puede volver a vincularse. Ventas
  importadas o anteriores a la activación: `CRM_SALE_NOT_LINKABLE`; nunca hay
  emparejamiento automático. La base de datos repite estas reglas en sus
  triggers, para cualquier escritor.
- **Relación derivada**: una ficha es «Cliente» mientras tenga un vínculo activo
  con una venta no anulada; revocar el vínculo o anular la venta la devuelve a
  «Prospecto». No se almacena.
- **Compras de la ficha**: lista las ventas vinculadas y un resumen (compras no
  anuladas, anuladas, primera y última fecha). Exige `crm.read` y `sales.read`;
  los totales, además, `finances.read`. Las ventas vinculables son operativas y,
  por tanto, en NIO.
- **Detalle de venta**: muestra su ficha, el origen del vínculo y los vínculos
  revocados; el módulo de ventas solo monta el panel, sin cambiar su lectura.
- **Intereses y lista de espera**: anotar exige `crm.manage` sobre una ficha
  activa y un producto activo; no reserva ni mueve inventario. Una ficha no
  repite el mismo producto, tipo y variante abiertos (`CRM_INTEREST_DUPLICATE`).
  El puesto es el orden de llegada entre las entradas abiertas (`ACTIVE` y
  `NOTIFIED`) de la lista de espera de ese producto. Una persona registra el
  aviso, la atención o la cancelación; nada cambia solo al llegar stock. La
  disponibilidad que se muestra es la suma de saldos en bodegas activas, solo
  informativa y solo con `inventory.read`.
- **Archivado**: los productos anotados abiertos también son trabajo abierto
  (`CRM_CUSTOMER_HAS_OPEN_WORK`).
- **Dependencia entre módulos**: ventas usa `CrmSaleLinkWriter` del CRM dentro
  de su transacción; el CRM no escribe en tablas de ventas. Es la única
  dependencia nueva y no cambia ninguna regla de venta existente.

### Segmentos y analítica (CRM-4)

- **Filtros (versión 1, lista cerrada)**: relación, canales de origen,
  responsable (o sin responsable), localidad, oportunidad abierta (y etapa),
  mínimo de compras, compró en los últimos N días, sin comprar hace más de N
  días, producto anotado (y solo lista de espera), sin interacciones en N días
  y ficha creada en los últimos N días. Se combinan con «y»; las fichas
  archivadas nunca entran. Una clave desconocida, un tipo erróneo o un valor
  fuera de rango (días 1–730, compras 1–1000, hasta 20 canales) se rechaza; no
  se descarta en silencio. Guardar un filtro de compras exige `sales.read`
  (`CRM_SEGMENT_FILTER_FORBIDDEN`), porque revela fechas de venta; consultar
  los miembros no muestra ningún dato de venta.
- **Evaluación**: el filtro se construye desde la lista cerrada; los de compras
  resuelven antes sus fichas con una consulta agregada y parametrizada sobre
  vínculos activos con ventas no anuladas, por día de Managua.
- **Directorio**: `segmentId` limita el directorio a los miembros y se combina
  con los demás filtros.
- **Exportación**: `crm.read` y `crm.export`. Columnas: número, nombre, tipo,
  relación, canal, responsable, localidad y contactos primarios (teléfono,
  WhatsApp y correo); nunca notas ni datos de ventas. Protección contra
  fórmulas de hoja de cálculo, `Cache-Control: no-store` y máximo 5 000 filas:
  por encima se rechaza (`CRM_EXPORT_TOO_LARGE`), no se trunca. Antes de enviar
  se audita `crm.segment.exported` con el segmento, su versión, el número de
  filas y las columnas, sin ningún valor personal.
- **Analítica**: rango de días de Managua de hasta 366, opcionalmente limitado a
  un segmento.
  - Cartera: fichas activas, clientes, prospectos, nuevas, y conversión por
    canal de origen.
  - Embudo: creadas, ganadas, perdidas, tasa de cierre (ganadas sobre
    cerradas en el periodo), días promedio hasta ganar y abiertas por etapa;
    el monto estimado exige `finances.read`.
  - Actividad: interacciones por tipo, seguimientos completados, porcentaje a
    tiempo (completado antes de su vencimiento) y vencidos ahora.
  - Ventas vinculadas (`sales.read`): ventas completadas vinculadas, clientes
    que compraron, nuevos (primera compra en el periodo) y que repiten, y la
    cobertura de vínculo sobre todas las ventas operativas completadas
    creadas desde la activación, igual que `marginCoverage`. Ingresos, ingreso
    medio por cliente e ingresos por canal exigen `finances.read`. Sin
    activación, la sección lo indica en lugar de mostrar ceros.
  - Demanda: intereses y lugares en lista de espera abiertos y los diez
    productos con más demanda.

### Integraciones futuras

CRM-5 las desarrolla en dos ADR propuestos el 2026-12-22, sin código:

- Marketplace: [ADR-028](ADR-028-marketplace-lead-inbox.md), una bandeja de
  interesados sin datos del comprador, revisada por una persona; nunca crea
  fichas automáticamente.
- WhatsApp: [ADR-029](ADR-029-whatsapp-channel.md), por etapas. Empieza por el
  enlace `wa.me`; la API oficial exigiría una ruta pública nueva, sujeta a
  aprobación.

`external_ref` y `recorded_via` preparan la deduplicación y la trazabilidad.
`crm_interactions` es inmutable, así que los mensajes con plazo de conservación
necesitarían tablas propias.

## Consecuencias

- El directorio y el embudo quedan en PostgreSQL con las mismas garantías del
  resto del SGI: autorización en backend, auditoría, idempotencia y sin borrado.
- La analítica comercial dependerá de la cobertura de ventas vinculadas; cada
  cifra mostrará esa cobertura, igual que `marginCoverage`.
- El catálogo de permisos crece de 31 a 33 en CRM-1, a 34 en CRM-3 y a 35 en
  CRM-4. Staging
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
   system-context (resuelto el 2026-12-22: aprobado para CRM-1 a CRM-4).
2. A quién asignar `crm.*` y si algún rol los recibe en el manifiesto.
3. Valores iniciales de canales y etapas del embudo (resuelto el 2026-12-22: los
   catálogos propuestos en los comandos de preparación). Los motivos de pérdida
   siguen como texto libre.
4. Instante de activación (`sale_link_from`). El 2026-12-22 el propietario decidió
   no activarlo todavía.
5. Política de datos personales: retención, anonimización a solicitud,
   consentimiento para WhatsApp y exclusión de la dirección completa. ADR-029
   reúne las preguntas sobre la Ley 787 que debe responder un abogado; alcanzan a
   todo el directorio, que hoy archiva pero no suprime.
6. Duplicados: aviso confirmable (implementado así en CRM-1) o bloqueo; fusión
   de fichas en una fase posterior.
7. Si vincular una venta marca la oportunidad como ganada (implementado:
   manual; el vínculo no cambia la oportunidad).
8. Exportar listas con datos personales (resuelto el 2026-12-21: decisión 7,
   con `crm.export` y auditoría).
9. Enlace «Abrir en WhatsApp» (`wa.me`) en la ficha: el propietario lo eligió el
   2026-12-22 como primera etapa (resuelto ese día: etapa A de ADR-029 aprobada;
   ocho dígitos son un número de Nicaragua).
10. Acciones CRM que un agente puede ejecutar vía MCP sin confirmación humana.
11. Si una oportunidad perdida puede reabrirse (hoy no: el cierre es definitivo
    y se crea una nueva).
12. Recordatorios fuera del SGI (correo, WhatsApp o notificaciones), que
    necesitarían infraestructura y su propio ADR. ADR-029 no los incluye.
13. Que los productos anotados abiertos bloqueen el archivado (implementado así,
    por coherencia con la regla de trabajo abierto de CRM-2).
14. Si el formulario de venta debe permitir elegir también la oportunidad (la
    API ya lo acepta; la interfaz de CRM-3 solo pide la ficha).
15. Si la lista de espera debe avisar a una persona cuando un producto con
    clientes en espera recibe stock (hoy solo muestra la disponibilidad).
16. Columnas de la exportación (implementado: identificación, relación, canal,
    responsable, localidad y contactos primarios; sin notas ni ventas) y su
    máximo de 5 000 filas.
17. Definiciones de la analítica: tasa de cierre como ganadas sobre ganadas y
    perdidas del periodo, «a tiempo» como completado antes del vencimiento e
    ingresos solo de ventas completadas.
18. Si hace falta un permiso de lectura de analítica distinto de `crm.read`
    (hoy no: decisión 6).

## Fases y gates

Véase [el plan del CRM](../plans/crm-native.md).
