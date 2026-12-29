# Convenciones de API REST

## CRM nativo — directorio de clientes (ADR-027, CRM-1)

- Rutas privadas bajo `/api/v1/crm`; las mutaciones exigen CSRF e
  `Idempotency-Key` (registro idempotente en `crm_commands`, con alcance por
  actor y operación).
- `GET /crm/customers` (`crm.read`): `q` (nombre, contacto o `CLI-…`, sin
  distinguir mayúsculas ni tildes), `relationship`, `channelId`, `ownerUserId`,
  `locality`, `includeArchived`, `page`, `pageSize` ≤ 100.
- `GET /crm/customers/:id`, `GET /crm/channels` (`crm.read`);
  `GET /crm/assignable-users` (`crm.manage`, solo id y nombre).
- `POST /crm/customers`, `PATCH /crm/customers/:id` (con `expectedVersion`),
  `POST /crm/customers/:id/archive` (con motivo) y `/restore` (`crm.manage`).
- `relationship` se deriva de ventas vinculadas (CRM-3): `CUSTOMER` con un
  vínculo activo a una venta no anulada; si no, `PROSPECT`. Los contactos
  guardados no cambian de valor: se retiran y se agregan nuevos.
- Errores: `CRM_POSSIBLE_DUPLICATE` (409, `details` con número, nombre, estado
  y tipos de contacto coincidentes; se confirma con `acknowledgeDuplicates`),
  `CRM_STALE_UPDATE` (409), `CRM_CUSTOMER_ARCHIVED` (409),
  `CRM_REFERENCE_INVALID` y `CRM_CONTACT_POINT_IMMUTABLE` (422),
  `CRM_CUSTOMER_NOT_FOUND` (404) y `CRM_IDEMPOTENCY_KEY_*`.
- La auditoría registra nombres de campos, conteos y el canal (`WEB` o `MCP`),
  nunca valores personales.

## CRM nativo — embudo, interacciones y seguimientos (ADR-027, CRM-2)

- Mismo prefijo, CSRF, `Idempotency-Key` y versión optimista que CRM-1;
  `crm.read` consulta y `crm.manage` registra. Ningún permiso nuevo.
- `GET /crm/pipeline/stages` y `GET /crm/pipeline/board` (`ownerUserId`,
  `customerId`, `q`): columnas por etapa activa con `totalItems`, hasta 100
  tarjetas, `truncated` y `estimatedTotal`; ganadas y perdidas solo de los
  últimos 30 días. `amountsVisible` indica si el lector tiene `finances.read`;
  sin él, montos y totales son `null`.
- Oportunidades: `GET /crm/opportunities[/:id]`, `POST /crm/opportunities`,
  `PATCH /crm/opportunities/:id`, `POST …/:id/move` (solo etapas abiertas),
  `POST …/:id/win` y `POST …/:id/lose` (motivo obligatorio). Cerrar es
  definitivo; el detalle incluye el historial de etapas.
- Interacciones: `GET` y `POST /crm/customers/:id/interactions`; append-only,
  una nota es interna y el resto entrante o saliente; `occurredAt` por defecto
  ahora y no más de cinco minutos en el futuro; `recordedVia` registra `WEB` o
  `MCP`.
- Seguimientos: `GET /crm/follow-ups`, `GET /crm/follow-ups/summary` (vencidos,
  hoy y próximos 7 días de quien consulta, por día de `America/Managua`),
  `POST /crm/follow-ups`, `PATCH /crm/follow-ups/:id` y
  `POST …/:id/complete` o `…/cancel` (definitivos).
- Archivar una ficha con oportunidades abiertas, seguimientos pendientes o
  (desde CRM-3) productos anotados abiertos responde 409
  `CRM_CUSTOMER_HAS_OPEN_WORK`.
- Errores nuevos: `CRM_OPPORTUNITY_NOT_FOUND` y `CRM_FOLLOW_UP_NOT_FOUND` (404),
  `CRM_OPPORTUNITY_CLOSED` y `CRM_FOLLOW_UP_CLOSED` (409), `CRM_STAGE_INVALID` y
  `CRM_INTERACTION_NOT_FOUND` (422), `CRM_MONEY_PERMISSION_DENIED` (403).
- La auditoría guarda tipo, sentido, identificadores y códigos de etapa; nunca
  el resumen de una interacción ni montos.

## CRM nativo — vínculo con ventas, intereses y lista de espera (ADR-027, CRM-3)

- `POST /sales` acepta `crmCustomerId` y, solo junto a él, `crmOpportunityId`.
  Exige además `crm.sales.link`; el vínculo se escribe en la misma transacción
  y cualquier rechazo del CRM anula la venta con 422
  `SALE_CUSTOMER_LINK_INVALID`. Sin esos campos, la forma canónica y el hash de
  idempotencia no cambian.
- `GET /crm/sale-links/settings` (`crm.read`): `{ active, saleLinkFrom }`.
- `GET /crm/sales/:id/link` (`crm.read` + `sales.read`), `POST
  /crm/sales/:id/link` (nota obligatoria) y `POST …/link/revoke` (motivo
  obligatorio) (`crm.sales.link` + `sales.read`). Solo ventas operativas,
  posteriores a la activación y no anuladas.
- `GET /crm/customers/:id/sales` (`crm.read` + `sales.read`): compras y resumen;
  `total` y `totalAmount` son `null` sin `finances.read`.
- Intereses: `GET /crm/interests` (`customerId`, `productId`, `kind`, `status`,
  `open`), `POST /crm/interests` y `POST /crm/interests/:id/notify`,
  `…/fulfill`, `…/cancel` (`crm.manage`, con `expectedVersion`).
  `GET /crm/waitlist` (`crm.read`) y `GET /crm/products?q=` (`crm.manage`, solo
  id, código y nombre de productos activos). `availableQuantity` es `null` sin
  `inventory.read`; nada reserva inventario.
- Errores nuevos: `CRM_SALE_LINKS_NOT_ACTIVE`, `CRM_SALE_ALREADY_LINKED`,
  `CRM_INTEREST_CLOSED` y `CRM_INTEREST_DUPLICATE` (409); `CRM_SALE_NOT_FOUND`,
  `CRM_SALE_LINK_NOT_FOUND` y `CRM_INTEREST_NOT_FOUND` (404);
  `CRM_SALE_NOT_LINKABLE` y `CRM_PRODUCT_NOT_FOUND` (422).

## CRM nativo — segmentos, exportación y analítica (ADR-027, CRM-4)

- Segmentos: `GET /crm/segments[?includeArchived=true]` y `GET /crm/segments/:id`
  (`crm.read`); `POST /crm/segments`, `PATCH /crm/segments/:id` (con
  `expectedVersion`) y `POST …/:id/archive` (`crm.manage`). `filters` solo
  admite la lista cerrada de la versión 1; cualquier otra clave o valor fuera
  de rango responde 400 `CRM_REQUEST_INVALID`. Los filtros de compras exigen
  `sales.read` (403 `CRM_SEGMENT_FILTER_FORBIDDEN`).
- `GET /crm/customers?segmentId=` limita el directorio a los miembros.
- `GET /crm/segments/:id/export` (`crm.read` + `crm.export`) responde
  `text/csv` adjunto con `Cache-Control: no-store`; más de 5 000 filas es 422
  `CRM_EXPORT_TOO_LARGE`. Cada exportación se audita sin valores personales.
- `GET /crm/analytics?from&to[&segmentId]` (`crm.read`): días de negocio de
  Managua, como máximo 366 (`CRM_RANGE_INVALID`, `CRM_RANGE_TOO_WIDE`).
  `salesState` es `HIDDEN` sin `sales.read`, `NOT_ACTIVE` sin activación o
  `VISIBLE`; los montos son `null` sin `finances.read`.
- Errores nuevos: `CRM_SEGMENT_NOT_FOUND` (404), `CRM_SEGMENT_ARCHIVED` y
  `CRM_SEGMENT_NAME_TAKEN` (409), `CRM_SEGMENT_FILTER_FORBIDDEN` (403),
  `CRM_EXPORT_TOO_LARGE` (422), `CRM_RANGE_INVALID` y `CRM_RANGE_TOO_WIDE` (400).

## Especificaciones técnicas, medidas, materiales y fotos en catálogo (ADR-023)

- `GET /api/v1/products/:id` y `GET /api/v1/inventory/products/:id`: consulta privada autenticada (`inventory.read`).
  - La respuesta de `product` (`ProductDetail`) expone:
    - `materialsDescription: string | null`: descripción de composición textil/física.
    - `measurementChart: string | null`: guía o tabla de medidas libre para el SKU.
    - `photosUrl: string | null`: enlace HTTPS a una carpeta de Google Drive; no archivo adjunto ni acceso concedido automáticamente.
- `GET /api/v1/products/specifications-access`: privado, `products.manage`;
  devuelve `{ canEditSpecifications: boolean }` desde la misma política del servidor.
- `POST /api/v1/products` y `PATCH /api/v1/products/:id`: privado, CSRF, `Idempotency-Key`, `products.manage`.
  - Permite enviar opcionalmente `materialsDescription`, `measurementChart` y `photosUrl`.
  - Cambiar estos campos exige además `products.specifications.manage` efectivo, delegable desde el panel de accesos. Los grants iniciales son ADMIN y Luden; el servidor no comprueba nombres para autorizar. Sin capacidad responde HTTP 403 `STOCK_PERMISSION_DENIED`.
  - Modificar otros atributos del producto (nombre, categoría, unidad, stock mínimo) sin alterar las especificaciones técnicas está permitido para cualquier operador con `products.manage`.
  - Omitir una especificación conserva su valor; `null` o texto vacío lo elimina explícitamente con autorización. Materiales y medidas admiten 4.000 y 8.000 caracteres, respectivamente; URL, 1.024. El enlace exige host exacto, HTTPS y ruta de carpeta de Drive, sin credenciales.
  - `ADMIN` no evita un `DENY` de cualquiera de los dos permisos. La lista paginada y las proyecciones externas no se amplían con estos textos/enlaces.

## Registro de pagos divididos / pagos mixtos (ADR-022)

- `POST /api/v1/sales/:id/payment`: privado, CSRF, `Idempotency-Key`, `sales.record_payment`.
  Cuerpo (retrocompatible):
  - Pago único: `{ paymentMethodText: 'Efectivo' }`
  - Pago dividido / mixto:
    ```json
    {
      "splitPayments": [
        { "methodText": "Efectivo", "amount": "400.00" },
        { "methodText": "Tarjeta", "amount": "600.00" }
      ]
    }
    ```
- La suma de los montos debe ser exactamente igual a `sale.total`. Si difiere, responde con HTTP 400 `SALE_SPLIT_PAYMENT_SUM_MISMATCH`.
- Montos menores o iguales a cero o con más de dos decimales responden con HTTP 400 `SALE_PAYMENT_AMOUNT_INVALID`.
- Las modalidades son excluyentes: enviar ambas o ninguna devuelve HTTP 400.
- El detalle (`SaleView`) conserva `payment` como recibo total único y añade
  `payments` para sus partidas; los pagos anteriores devuelven una sola línea.
  La corrección de duplicados reasigna el recibo y todas sus partidas intactas.
- En Finanzas, `closing-preview` desglosa cada pago individual a `cash` o `digital` en vez de asignar la venta completa a un solo rubro.

## Corrección de una venta duplicada pagada (ADR-021)

- `GET /api/v1/sales/by-number/:saleNumber`: detalle privado, `sales.read`.
- `POST /api/v1/sales/:id/void-duplicate`: privado, CSRF, `Idempotency-Key`,
  `sales.cancel` efectivo y ADMIN activo. Cuerpo:
  `{ replacementSaleNumber, reason, stockReturned: true }`.
- Añade `duplicateCorrection` al detalle/lista, con los dos documentos, actor,
  fecha y motivo. La venta correcta resuelve el mismo pago original sin copiarlo.
- `SALE_DUPLICATE_TARGET_INVALID` y `SALE_DAY_ALREADY_CLOSED` son conflictos
  HTTP 409. La cancelación anterior conserva contrato y elegibilidad.

## Base y recursos

- Prefijo: `/api/v1`.
- JSON UTF-8 y contratos públicos validados. Swagger/OpenAPI HTTP no está
  montado hasta que exista una puerta autenticada aprobada.
- Recursos en plural y nombres de código en inglés.
- Controladores delgados; comandos delegados a servicios de aplicación.
- Fechas/hora de API en ISO 8601 UTC; fechas de negocio locales como `YYYY-MM-DD` cuando representen un día Managua.
- Dinero y cantidades se serializan como strings decimales, nunca `float` JSON.

## Respuesta

Éxito individual:

```json
{"data":{"id":"uuid"},"meta":{"requestId":"uuid"}}
```

Listado:

```json
{"data":{"items":[],"pagination":{"page":1,"pageSize":25,"totalItems":0,"totalPages":0}},"meta":{"requestId":"uuid"}}
```

Error:

```json
{"error":{"code":"INSUFFICIENT_STOCK","message":"Stock insuficiente.","details":[],"requestId":"uuid"}}
```

Los mensajes son seguros y localizables; el cliente decide el texto final en español usando `code` cuando corresponda.

## Paginación, filtros y orden

- `page` inicia en 1; `pageSize` tiene máximo documentado por recurso.
- `sort` solo acepta campos incluidos en allowlist.
- Filtros repetibles y tipados: fechas, estado, producto, almacén, vendedor, canal.
- La API devuelve `total` cuando sea razonable; exportaciones tienen límites independientes.
- Búsqueda/autocompletado usa `q` normalizado y `limit` acotado.

## Idempotencia y concurrencia

El diseño objetivo de mutaciones críticas requiere `Idempotency-Key`:

- entradas, ajustes, transferencias;
- crear, confirmar y cancelar ventas;
- movimientos financieros;
- crear/reabrir cierres;
- aprobar/aplicar auditorías;
- importaciones commit.

La clave no se almacena en claro. Reusar una clave con payload distinto produce
`409 IDEMPOTENCY_KEY_REUSED`. FASE 6B utiliza el fundamento persistente de
transferencias: hash de clave + request hash con scope por actor en
`inventory_transfers`, y reclama cada intención mediante advisory lock
transaccional antes de comprobar o crear el documento. El ajuste de FASE 5C continúa sin
aceptar una clave que no puede honrar; su UI bloquea doble envío y no reintenta
automáticamente.

Actualizaciones ordinarias usan versionado optimista (`version`/ETag) cuando un conflicto de edición sea posible. Stock usa bloqueo pesimista dentro de transacción.

## Endpoints implementados en FASE 3B

Todas las rutas usan el prefijo `/api/v1`. La superficie pública vigente es
health, ready, activación, login y `POST /api/v1/alexa/oauth/token` (ver
"Integración Alexa de solo lectura" más abajo).

| Módulo | Endpoint | Acceso |
|---|---|---|
| health | `GET /api/v1/health`, `GET /api/v1/ready` | Público explícito |
| auth | `POST /api/v1/auth/activate`, `POST /api/v1/auth/login` | Público explícito, Origin requerido |
| auth | `GET /api/v1/auth/session`, `GET /api/v1/auth/csrf` | Sesión vigente |
| auth | `POST /api/v1/auth/logout`, `POST /api/v1/auth/change-password`, `POST /api/v1/auth/sessions/revoke-all` | Sesión, Origin y CSRF |
| users | `POST /api/v1/users/:id/invitations` | `users.invitations.create` |
| users | `POST /api/v1/users/:id/credentials/revoke` | `users.credentials.revoke` |
| users | `POST /api/v1/users/:id/sessions/revoke` | `users.sessions.revoke` |
| users | `POST /api/v1/users/:id/deactivate` | `users.status.manage` |
| users | `POST /api/v1/users/:id/reactivate` | `users.status.manage` |

Las respuestas sensibles usan `Cache-Control: no-store`. La invitación
administrativa devuelve exclusivamente el token de un uso después del commit;
los otros comandos administrativos devuelven `204`.

## Endpoints read-only implementados en FASE 5A

Todos requieren sesión vigente y el permiso exacto `inventory.read`. Un DENY
directo continúa prevaleciendo; `ADMIN` e `inventory.adjust` no constituyen
bypass. Son consultas sin CSRF porque usan `GET`, devuelven
`Cache-Control: no-store` y no escriben entidades de negocio.

| Recurso | Endpoint | Parámetros |
|---|---|---|
| Productos | `GET /api/v1/products` | `page`, `pageSize` (máximo 100), `search`, `active` |
| Producto | `GET /api/v1/products/:id` | UUID de producto |
| Unidades | `GET /api/v1/units` | `page`, `pageSize`, `search`, `active` |
| Unidad | `GET /api/v1/units/:id` | UUID de unidad |
| Almacenes | `GET /api/v1/warehouses` | `page`, `pageSize`, `search`, `active` |
| Almacén | `GET /api/v1/warehouses/:id` | UUID de almacén |
| Inventario consolidado | `GET /api/v1/inventory` | `page`, `pageSize`, `search`, `active`, `warehouseId`, `availableOnly` |
| Inventario de producto | `GET /api/v1/inventory/products/:productId` | UUID; `warehouseId` opcional |
| Inventario de almacén | `GET /api/v1/inventory/warehouses/:warehouseId` | UUID más los filtros del listado consolidado |

El orden de productos es código/ID y el de catálogos es nombre/ID. Cantidades,
precios y costos son strings decimales. Cada balance incluye las valoraciones
históricas existentes para su par producto–almacén; si no existe valoración,
la colección `valuations` queda vacía. No se fabrica `observedAt`, no se expone
`LegacyRecord` ni `ReconciliationIssue` y el stock total es una suma derivada,
no persistida.

## Mutación de inventario implementada en FASE 5C

| Recurso | Endpoint | Acceso | Resultado |
|---|---|---|---|
| Ajuste manual | `POST /api/v1/inventory/adjustments` | Sesión, Origin, CSRF y `inventory.adjust` | `201`, movimiento y saldos anterior/nuevo |

El body contiene UUID de producto y almacén, `quantityDelta` decimal firmado y
`reason` obligatorio. El servicio vuelve a autorizar dentro de la transacción,
bloquea el balance con `SELECT ... FOR UPDATE`, impide cero y saldo negativo y
crea exactamente un `InventoryMovement` `ADJUSTMENT`, la actualización del
balance y un `AuditLog` `inventory.adjusted`. Un DENY directo prevalece y
`ADMIN`, `inventory.read` o `inventory.adjust` por separado no conceden otros
permisos. La respuesta usa `Cache-Control: no-store`.

## Movimientos y transferencias implementados en FASE 6B

| Recurso | Endpoint | Acceso | Resultado |
|---|---|---|---|
| Historial | `GET /api/v1/inventory/movements` | `inventory.read` | Paginación y filtros por producto, almacén, tipo, origen, actor y fechas |
| Movimiento | `GET /api/v1/inventory/movements/:id` | `inventory.read` | Movimiento con actor y correlación de transferencia cuando exista |
| Transferencia | `POST /api/v1/inventory/transfers` | Origin, sesión, CSRF, `transfers.create` e `Idempotency-Key` | Documento, ítem, balances anterior/nuevo y pareja OUT/IN |

El historial ordena `occurredAt DESC, id DESC`, no expone `LegacyRecord` y
distingue `ADJUSTMENT`, `TRANSFER_OUT` y `TRANSFER_IN`. La transferencia exige
una clave visible ASCII de 16–128 caracteres y un motivo no vacío de hasta 500
caracteres. Errores de DTO/clave son `400`, recursos ausentes `404`, falta de
sesión/permiso `401/403`, y stock insuficiente, conflicto concurrente o clave
reutilizada son `409`.

La clave original nunca se persiste ni registra. Misma clave, actor y payload
canónico devuelve la transferencia existente sin nuevo stock, ledger o
auditoría; payload distinto devuelve `IDEMPOTENCY_KEY_REUSED`. Cada transferencia
crea exactamente un `AuditLog` `inventory.transferred` y no crea ni copia
`ProductWarehouseValuation`. Cuando el balance destino no tiene costo o precio,
hereda los del origen con su flag de revisión, sin sobrescribir valores
existentes (ADR-019); el contrato de respuesta no cambia.

## Integración Alexa de solo lectura

| Endpoint | Acceso | Resultado |
|---|---|---|
| `POST /api/v1/alexa/oauth/authorize` | Sesión, Origin y CSRF | Redirect validado con código de un uso o denegación |
| `POST /api/v1/alexa/oauth/token` | Público explícito, Host y cliente OAuth | Access/refresh tokens opacos; formato OAuth sin wrapper |
| `GET /api/v1/alexa/oauth/status` | Sesión | Estado y scopes del vínculo |
| `POST /api/v1/alexa/oauth/revoke` | Sesión, Origin y CSRF | `204`; revoca vínculo y tokens |
| `POST /api/v1/alexa/requests` | Bearer Alexa, Host, permisos y rate limit | `ApiSuccess<AlexaResponseEnvelope>` |

El token endpoint acepta `application/x-www-form-urlencoded` o JSON porque
Alexa envía credenciales servidor-a-servidor. Es la única excepción al wrapper
normal de éxito/error. El recurso de voz solo acepta `es-MX`, tipos de request
permitidos y los slots `producto`, `bodega` y `numeroVenta` con tamaños
acotados. No hay endpoints Alexa de escritura.

## Endpoints de dominio implementados después de FASE 6B

Todos exigen sesión vigente, Origin y CSRF en mutaciones, y el permiso indicado.
Las mutaciones críticas usan `Idempotency-Key` con hash por actor.

| Módulo | Endpoint | Permiso |
|---|---|---|
| products | `POST /products`, `PATCH /products/:id` | `products.manage` |
| product-groups | `GET /product-groups` / `POST /product-groups` | `inventory.read` / `products.manage` |
| stock-receipts | `POST /stock-receipts` | `stock-receipts.create` |
| stock-receipts | `GET /stock-receipts`, `GET /stock-receipts/:id` | `inventory.read` |
| valuations | `GET /inventory/valuations`, `GET /inventory/valuations/pending`, `POST /inventory/valuations/:id` | `inventory.valuation.manage` |
| sales | `GET /sales`, `GET /sales/:id` | `sales.read` |
| sales | `POST /sales` / `POST /sales/:id/confirm-in-transit` / `POST /sales/:id/cancel` | `sales.create` / `sales.confirm_in_transit` / `sales.cancel` |
| sales | `POST /sales/:id/payment` | `sales.record_payment` (ADR-018; pago total de una venta completada, idempotente) |
| finances | `GET /finances`, `GET /finances/totals`, `GET /finances/categories`, `GET /finances/responsibles` | `finances.read` |
| finances | `POST /finances` | `finances.manual.create` |
| closings | `GET /closings`, `GET /closings/:id`, `GET /closings/preview` | `closings.read` |
| closings | `POST /closings` / `POST /closings/:id/reopen` | `closings.create` / `closings.reopen` |
| counts | `GET /inventory/counts`, `GET /inventory/counts/:id` | `inventory.audit.create` o `inventory.audit.approve` |
| counts | `POST /inventory/counts`, `POST .../:id/lines`, `PATCH .../:id/lines/:lineId`, `POST .../:id/submit` | `inventory.audit.create` |
| counts | `POST /inventory/counts/:id/approve` | `inventory.audit.approve` e `inventory.adjust` |
| counts | `POST /inventory/counts/:id/cancel` | cualquiera de las dos capacidades de conteo |
| reports | `GET /reports/inventory`, `/movements`, `/sales`, `/finances` | `reports.read` más el permiso de lectura del dominio; columnas monetarias requieren `finances.read` |
| analytics | `GET /analytics/inventory`, `GET /analytics/sales` | `analytics.read` más el permiso de lectura del dominio |
| users | `GET /users`, `GET /users/:id`, `GET /roles`, `GET /permissions` | `users.read` |
| users | `PUT /users/:id/roles`, `PUT /users/:id/permissions` | `users.roles.manage` (ADR-020; reemplazo completo, idempotente) |
| users | `POST /users/:id/reactivate` | `users.status.manage` |
| integrations | `GET /integrations/keys` / `POST /integrations/keys` / `POST /integrations/keys/:id/revoke` | `integrations.manage` |
| integrations | `GET /integrations/catalog` | llave de integración de solo lectura, no sesión |
| mcp | `POST /mcp` | llave de asistente `mcp.catalog.read` (ADR-030) `mcp.finance.read` (ADR-031) o `mcp.finance.write` (ADR-032; registrar exige también `MCP_FINANCE_WRITE_ENABLED`), no sesión; exige `MCP_KEYS_ENABLED` |

Las rutas de integración permanecen detrás de `INTEGRATION_KEYS_ENABLED` y las de
Alexa detrás de `ALEXA_INTEGRATION_ENABLED`; ambas están apagadas por defecto.
El código y los tests son la fuente ejecutable de esta tabla.

Los reportes JSON conservan su paginación de servidor. Con `format=csv`, la
exportación ignora `page` y `pageSize` y conserva los filtros aplicados. El
límite es de 10,000 filas: un resultado mayor responde `413` con el código
`REPORT_EXPORT_TOO_LARGE` y solicita reducir el alcance mediante filtros, sin
entregar un archivo incompleto. El CSV de
inventario también incluye los productos del catálogo sin saldo registrado,
con cantidad `0.0000`, costo y valor vacíos. Si se filtra una bodega, esa fila
identifica la bodega seleccionada; sin ese filtro, los campos de bodega quedan
vacíos. Los permisos financieros se aplican igual que en la consulta JSON.

## Endpoints aún no implementados

Conservan su destino arquitectónico pero no existen como rutas:

| Módulo | Endpoints pendientes |
|---|---|
| users | edición de perfil (nombre, identificador) |
| catalogs | mutaciones de `/units` y `/warehouses` |
| imports | `POST /imports/dry-run`, `POST /imports/{id}/commit`, `GET /imports/{id}/report` (el importador legacy es una CLI) |
| settings/audit | `GET/PATCH /settings`, `GET /audit-logs` |

Cada fase debe promover solo las rutas realmente implementadas y probadas.
Swagger permanece sin montar.

## Estados HTTP

- `200` lectura/acción idempotente existente;
- `201` recurso creado;
- `204` mutación sin cuerpo cuando aplique;
- `400` solicitud mal formada;
- `401` sin sesión;
- `403` sesión sin permiso;
- `404` recurso no visible/existente;
- `409` estado, idempotencia, unicidad o concurrencia;
- `422` regla de dominio/validación semántica;
- `429` rate limit;
- `500` error inesperado con request ID.

## Compatibilidad y eliminación

Cambios incompatibles requieren nueva versión o ventana documentada. Movimientos, audit logs y datos legacy no exponen endpoints de edición/eliminación. La desactivación usa acciones explícitas, no `DELETE` físico.
