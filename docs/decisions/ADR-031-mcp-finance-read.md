# ADR-031 — Lectura financiera para asistentes

## Estado

`ACCEPTED_FOR_IMPLEMENTATION`. El 2026-12-24 el propietario pidió que el MCP pueda
consultar datos financieros. Autoriza código, migración reproducible y pruebas locales.

`REQUIRES_HUMAN_APPROVAL` para fusionar, migrar y desplegar en staging. El propietario
emite la llave. Producción sigue bloqueada.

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
- **No expone** personas, clientes, vendedores, nombres de cuentas, notas, descripciones,
  identificadores ni el costo por producto.
- Solo lectura. Mover dinero, registrar gastos y cerrar caja siguen fuera.
- Las consultas se auditan como `INTEGRATION_MCP_FINANCE_READ`, sin importes ni fechas.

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
