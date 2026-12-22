# Límites de módulos

## Regla de organización

Cada módulo expone casos de uso y contratos; sus tablas se acceden a través de repositorios/servicios del mismo módulo. Los controladores traducen HTTP y delegan. Las transacciones que abarcan módulos son coordinadas por un servicio de aplicación propietario del flujo, no por controladores ni UI.

## Módulos de negocio

| Módulo | Responsabilidad | Entidades principales | Dependencias permitidas |
|---|---|---|---|
| `auth` | login, logout, activación, sesiones, CSRF, throttle y administración limitada de FASE 3B | sessions, invitations, credentials | users, roles, audit-logs |
| `users` | cuentas, estado y perfil; su módulo completo es posterior | users | roles, audit-logs |
| `roles` | roles, permisos y asignaciones | roles, permissions, user_roles | audit-logs |
| `products` | catálogo, precio vigente, desactivación y búsqueda | products | units, product-groups, audit-logs |
| `units` | catálogo de unidades | units | audit-logs |
| `product-groups` | catálogo de grupos/categorías | product_groups | audit-logs |
| `warehouses` | almacenes configurables | warehouses | audit-logs |
| `inventory` | balance único producto–almacén, alertas y consultas | inventory_balances | products, warehouses, stock-movements |
| `stock-movements` | ledger inmutable de cambios | stock_movements | products, warehouses, users |
| `stock-receipts` | entradas y sus artículos | stock_receipts, stock_receipt_items | inventory, stock-movements, products |
| `transfers` | transferencia entre almacenes; implementada (fundamento 6A, API/UI 6B), servida por el controlador de `inventory` | inventory_transfers, inventory_transfer_items | inventory, stock-movements, warehouses, users |
| `sales` | venta, artículos, estados, confirmación y cancelación | sales, sale_items | inventory, stock-movements, products, warehouses |
| `finances` | ingresos/gastos manuales y vista calculada de ventas | financial_categories, financial_transactions | sales, users, audit-logs |
| `daily-closings` | cierre, detalle por vendedor y reapertura | daily_closings, closing_details | sales, finances, audit-logs |
| `inventory-audits` | sesiones de conteo, aprobación y ajustes; implementado como módulo `inventory-counts` (tablas `inventory_count_sessions`, `inventory_count_session_warehouses`, `inventory_count_lines`) para no colisionar con `InventoryAuditService` (audit log) | inventory_count_sessions, inventory_count_lines | inventory, stock-movements, users |
| `reports` | consultas operativas, filtros, CSV e impresión | proyecciones de lectura | módulos propietarios, sin escritura |
| `analytics` | KPIs y series verificables | proyecciones de lectura | inventory, sales, finances, closings |
| `imports` | batches, staging, errores, mapeos y reconciliación | import_batches, import_errors, import staging | módulos propietarios mediante adaptadores |
| `settings` | moneda, zona, umbrales y configuración no secreta | system_settings | audit-logs |
| `audit-logs` | historial inmutable de mutaciones y seguridad | audit_logs | users; no depende de módulos de negocio |
| `integrations` | llaves de integración de solo lectura (ADR-017) y catálogo proyectado para programas externos | integration_keys, integration_rate_limit_windows | auth, inventory, products, audit-logs |
| `crm` | directorio de clientes y prospectos, contactos y canales (ADR-027, CRM-1); embudo, historial de etapas, interacciones y seguimientos (CRM-2); vínculo con ventas nuevas, intereses y lista de espera (CRM-3); segmentos, exportación y analítica comercial (CRM-4) | crm_customers, crm_contact_points, crm_channels, crm_commands, crm_pipeline_stages, crm_opportunities, crm_opportunity_stage_changes, crm_interactions, crm_follow_ups, crm_settings, crm_sale_links, crm_product_interests, crm_segments | auth, users, audit-logs; `sales` invoca `CrmSaleLinkWriter` dentro de su propia transacción de creación; lee ventas, productos y saldos sin escribirlos |
| `alexa` | vinculación OAuth, autorización y adaptación de consultas audibles de solo lectura | alexa_account_links, alexa_authorization_codes, alexa_oauth_tokens, alexa_rate_limit_windows | auth, inventory, products, warehouses, sales, audit-logs |

## Propietario de cada flujo transversal

| Flujo | Coordinador | Escrituras atómicas |
|---|---|---|
| Entrada | `stock-receipts` | recepción, items, balances, movimientos, auditoría |
| Ajuste | `inventory` | ajuste, balance, movimiento, auditoría |
| Transferencia | `transfers` | documento, items, ambos balances, movimientos, auditoría |
| Venta | `sales` | encabezado, items, balances, movimientos, auditoría |
| Confirmación/cancelación | `sales` | estado/evento, reposición si aplica, movimientos, auditoría |
| Cierre | `daily-closings` | cierre, detalles y auditoría; no cancela tránsito silenciosamente |
| Auditoría física | `inventory-audits` | sesión aprobada, ajustes, balances, movimientos, auditoría |
| Importación | `imports` | lote delimitado y entidades destino o rollback del lote |
| Administración de usuario FASE 3B | `auth` temporalmente | invitación, credencial, sesiones/estado y auditoría según comando |

## Invariantes de frontera

- Solo `inventory` aplica deltas a `inventory_balances`.
- Solo `stock-movements` crea movimientos; nunca se actualizan o borran.
- `sales` no inserta ingresos automáticos en `financial_transactions`.
- `reports` y `analytics` son de lectura y no limpian datos.
- `imports` preserva identidad legacy y no usa servicios HTTP internos.
- `audit-logs` se escribe dentro de la misma transacción de la mutación cuando sea posible.
- Catálogos no se codifican en componentes UI.
- `crm` es dueño exclusivo de las tablas `crm_*` y no escribe inventario,
  ventas, pagos ni finanzas. La única dependencia de `sales` hacia `crm` es
  `CrmSaleLinkWriter`, que valida la ficha y escribe el vínculo dentro de la
  transacción de creación de venta. Otros módulos (incluido un servidor MCP)
  reutilizan sus servicios de aplicación exportados en lugar de leer o escribir
  esas tablas.
- `alexa` no consulta tablas de negocio directamente: sus gateways llaman a
  los servicios de lectura propietarios y proyectan antes de responder. No
  expone ni coordina comandos de inventario, ventas o finanzas.

## Decisiones aún abiertas

La asignación inicial de SALES quedó resuelta en FASE 3B, el grant
`transfers.create → INVENTORY_MANAGER` en FASE 6A y las reglas de cierre en
ADR-010. Transferencias, ventas, finanzas, cierres, conteos, reportes y
analytics están implementados; las decisiones legacy aún abiertas (por ejemplo
DEC-006, DEC-007, DEC-018 y DEC-026) y el dashboard canónico siguen pendientes
según [open-decisions](../legacy/open-decisions.md). Los endpoints de edición de
roles/permisos no existen todavía; no deben duplicar los comandos de `auth`.
