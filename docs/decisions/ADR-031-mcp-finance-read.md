# ADR-031 — Lectura financiera para asistentes

## Estado

`ACCEPTED_FOR_IMPLEMENTATION`. El 2026-12-24 el propietario pidió que el MCP pueda
consultar datos financieros. Autoriza código, migración reproducible y pruebas locales.

El mismo día autorizó fusionar, migrar y desplegar en staging. El propietario emite la
llave. Producción sigue bloqueada. La ampliación de bodegas y equipo
`REQUIRES_HUMAN_APPROVAL` para fusionar y desplegar.

## Contexto

[ADR-030](ADR-030-mcp-assistant-keys.md) da a cada asistente una llave que lee catálogo y
reposición. Los importes son más sensibles: una llave de catálogo ya emitida no debe
empezar a mostrar ingresos por un despliegue.

## Decisión

- Se añade el uso `mcp.finance.read`. Ofrece todo lo de `mcp.catalog.read` más finanzas,
  para que un solo conector baste. Se emite en **Integraciones → Asistente con finanzas**.
- **Las llaves `mcp.catalog.read` no cambian** y ni siquiera ven las herramientas nuevas.
  ChatGPT conserva el alcance de [ADR-026](ADR-026-mcp.md).
- El dueño necesita `inventory.read` y `finances.read`, al emitir la llave y en cada
  petición. Además, cada herramienta respeta su propio permiso, y sin él desaparece:

| Herramienta | Permiso adicional | Contenido |
| --- | --- | --- |
| `get_financial_summary` | Ninguno; las ventas exigen `sales.read` | Ingresos, gastos, resultado, gastos por categoría, ventas, venta promedio, ganancia bruta, canales y diez productos más vendidos |
| `get_cash_position` | `treasury.read`; lo pendiente de cobro exige `sales.read` | Disponible, libre, deuda por moneda, tasa, partidas sin asignar y ventas por cobrar |
| `get_daily_closings` | `closings.read` | Ventas del sistema, efectivo y digital contados, diferencia y estado de cada cierre |

- **Reutiliza los cálculos del SGI**: finanzas ([ADR-010](ADR-010-finances-closings-rules.md)),
  analítica y tesorería ([ADR-025](ADR-025-treasury.md)). No define cifras propias, salvo
  el agrupado de gastos por categoría y el total de ventas completadas con pago pendiente.
- **No expone** clientes, nombres de cuentas, notas, descripciones, identificadores ni el
  costo por producto. Los nombres del equipo solo aparecen donde lo indica la sección
  siguiente.
- Solo lectura. Mover dinero, registrar gastos y cerrar caja siguen fuera.
- Las consultas se auditan como `INTEGRATION_MCP_FINANCE_READ`, sin importes ni fechas.

## Bodegas y equipo — 2026-12-27

El propietario pidió ver qué tiene cada bodega, cuánto vendió cada vendedor y los
movimientos de cada persona. Se añaden tres herramientas a la misma llave:

| Herramienta | Permiso adicional | Contenido |
| --- | --- | --- |
| `get_warehouse_stock` | Ninguno | Totales de cada bodega activa y unidades por producto |
| `get_seller_sales` | `sales.read` | Ventas completadas, unidades, importe y venta promedio por persona |
| `get_inventory_movements` | Ninguno; los datos de la venta exigen `sales.read` | Fecha, tipo, producto, bodega, cantidad, saldo, quién registró y, en ventas, número, vendedor e importe de la línea |

- `get_seller_sales` usa la analítica. Una venta operativa sin vendedor es de quien la
  creó; una histórica sin persona aparece como «Sin vendedor».
- En los movimientos, quien registra y quien vende pueden ser personas distintas. El
  filtro por persona busca en ambos y la respuesta los separa.
- Las fechas de los movimientos van en hora de Managua. El reporte de movimientos del SGI
  corta el día en UTC, así que puede diferir en lo ocurrido desde las 18:00.
- Las observaciones de los movimientos no se exponen: son texto libre.
- Las llaves de finanzas ya emitidas las reciben al desplegar. Las de catálogo no.
- Los nombres del equipo llegan al proveedor del asistente. Conviene que lo sepan.

## Cómo leer las cifras

- `income` ya incluye las ventas completadas: no se suma a `sales.totalRevenue`.
- `net` es ingresos menos gastos registrados. No descuenta el costo de la mercadería.
- `grossProfit` cubre solo las líneas con costo confiable. `marginCoverage` dice cuántas.
- Un dato nulo significa falta de permiso o de información, nunca cero.

## Datos persistentes

La migración `20261224120000_mcp_finance_keys` amplía la restricción
`integration_keys_purpose_check`. No cambia filas, tablas ni permisos. El código anterior
responde 403 a una llave de finanzas, así que se puede volver atrás sin revertirla.

## Consecuencias

- Los importes consultados llegan al proveedor del asistente según las condiciones de la
  cuenta usada.
- Una llave filtrada muestra ingresos, ganancias y saldos hasta revocarla. Conviene una
  caducidad corta y no guardarla en el entorno compartido por las sesiones en la nube.
