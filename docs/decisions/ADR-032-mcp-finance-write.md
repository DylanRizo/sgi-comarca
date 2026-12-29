# ADR-032 — Registro en Finanzas y Tesorería desde asistentes

## Estado

`ACCEPTED_FOR_IMPLEMENTATION`. El propietario lo aprobó el 2026-12-28 y autorizó código,
migración reproducible y pruebas locales.

El 2026-12-29 autorizó fusionar, respaldar, migrar y desplegar en staging con la escritura
apagada, y crear las tres categorías. `REQUIRES_HUMAN_APPROVAL` por separado para encender la escritura y emitir la llave. Producción sigue bloqueada.

## Contexto

[ADR-031](ADR-031-mcp-finance-read.md) da a los asistentes lectura financiera y deja fuera
todo registro. El propietario quiere dictar gastos y movimientos de tarjeta, revisar una
vista previa y confirmarlos.

El SGI ya tiene las reglas: `TreasuryService` ([ADR-025](ADR-025-treasury.md)) y
`CreateFinancialEntryService` ([ADR-010](ADR-010-finances-closings-rules.md)). Sus
registros son inmutables: un error no se edita ni se borra. Por eso importan la vista
previa, la protección contra duplicados y saber qué registró un asistente.

## Decisión

**El MCP no contiene reglas contables.** Traduce la solicitud, llama a esos servicios y
presenta el resultado. Los servicios conservan validaciones, permisos, bloqueos,
idempotencia y triggers.

### Llave

- Uso nuevo `mcp.finance.write`, separado. Las llaves emitidas no cambian y no ven ni
  pueden ejecutar las herramientas de este ADR.
- El dueño necesita `inventory.read`, `finances.read`, `treasury.read`, `treasury.manage`
  y `finances.manual.create`. Se revisan al emitir la llave y en cada petición, y los
  servicios los revisan otra vez dentro de la transacción.
- Incluye las lecturas de ADR-031, para que un solo conector baste.
- Caduca en 30 días como máximo.
- Exige además `MCP_FINANCE_WRITE_ENABLED`, apagada por defecto. Permite cortar la
  escritura sin perder la lectura.

### Lecturas

| Herramienta | Contenido | Origen |
| --- | --- | --- |
| `list_treasury_accounts` | Cuenta, tipo, moneda, saldo e id de cada bolsillo | `overview` |
| `list_finance_categories` | Id, código, nombre, tipo y si está activa | `FinanceReadService.categories` |
| `list_treasury_activity` | Últimos movimientos, ajustes pendientes, cobros y gastos sin cuenta, y cargos de tarjeta que admiten reversión, con sus ids | `overview` y `choices` |

Muestran nombres de cuentas y notas, que ADR-031 excluye. No muestran titulares.

### Escrituras

| Herramienta | Servicio | Alcance |
| --- | --- | --- |
| `create_treasury_account` | `createAccount` | Solo `CARD` y `BANK`, sin titular |
| `record_card_movement` | `record` | `CARD_EXPENSE`, `CARD_PURCHASE`, `CARD_FEE`, `CARD_CREDIT` y `CARD_PAYMENT` |
| `record_expense` | `create` y, si se indica cuenta, `record` con `FINANCE_ENTRY` | Gasto en NIO pagado con caja o banco |
| `assign_expense_account` | `record` con `FINANCE_ENTRY` | Vincular un gasto que ya existe |
| `assign_sale_receipt` | `record` con `SALE_RECEIPT` | Asignar cada partida de un cobro |
| `request_adjustment` | `record` con `ADJUSTMENT` | Siempre queda como solicitud |

- `CASH` y `PARTNER_RECEIVABLE` exigen una persona titular y se crean en la web.
- Un gasto con tarjeta va solo por `CARD_EXPENSE`. `record_expense` rechaza una tarjeta,
  para que no se registre dos veces por dos caminos.
- `record_expense` guarda el gasto y su vínculo en una sola transacción: ambos o ninguno.
  El responsable es el dueño de la llave.
- `request_adjustment` crea una solicitud aunque el importe no supere el umbral de
  ADR-025. En la web, el umbral no cambia.

### Vista previa y confirmación

- Sin `confirm: true` no se guarda nada contable. La respuesta muestra cuentas afectadas,
  saldo antes y después, efecto en el resultado, avisos y los datos normalizados.
- **La vista previa ejecuta la operación real dentro de una transacción que siempre se
  revierte.** Así usa las mismas validaciones y triggers, sin una segunda versión de los
  cálculos.
- Como cualquier consulta del MCP, deja su auditoría técnica, el último uso de la llave y
  el límite de peticiones.
- Avisa si ya existe un registro parecido, si una cuenta quedaría en negativo, si hay una
  solicitud de ajuste igual pendiente o si el nombre de una cuenta se parece a otro.
- Las anotaciones son `readOnlyHint: false`, `destructiveHint: false`,
  `idempotentHint: true` y `openWorldHint: false`.
- **Límite:** el servidor no puede comprobar que una persona aprobó. `confirm` lo envía el
  asistente. La aprobación humana depende de que el cliente pida permiso, y debe
  configurarse para preguntar siempre.

### Referencia única

- Toda escritura exige `reference`. El servidor deriva de ella la clave de idempotencia,
  por dueño y no por llave: cambiar de llave no permite duplicar.
- Misma referencia y mismos datos: devuelve el registro existente y lo indica. Con datos
  distintos o en otra herramienta: error.
- Los importes se normalizan antes de comparar. La fecha es obligatoria. La hora es
  obligatoria si la fecha es hoy o el día de la apertura; en otro caso se usa el mediodía
  de Managua. Así un reintento produce los mismos datos.

### Auditoría

Los eventos `treasury.event_recorded` y `finances.entry_created` añaden a su metadata, en la
misma transacción, `channel: MCP`, el id de la llave y la herramienta. Lo registrado en la
web no lleva esos campos. El actor sigue siendo el dueño de la llave.

### Fuera de alcance

Aprobar ajustes, crear o reabrir cierres, registrar la apertura, borrar, registrar
ingresos, transferencias o tipos de cambio, y tocar ventas, inventario, precios, clientes,
usuarios o permisos. Los textos que contengan un número de tarjeta válido se rechazan.

## Cambios necesarios en los servicios

No alteran cálculos ni el comportamiento de la web:

1. `TreasuryLedger` y `CreateFinancialEntryService` aceptan una transacción externa y el
   origen de la solicitud. Hace falta para la vista previa, la operación conjunta y la
   auditoría.
2. `TreasuryService.record` acepta una opción que obliga a que un ajuste quede como
   solicitud.

## Casos resueltos

### A. Tarjeta con deuda anterior a la apertura

La vía es crear la cuenta y solicitar un ajuste positivo por moneda, que aprueba otro
socio. En una cuenta `CARD`, un saldo positivo es deuda. El ajuste no genera gasto: aumenta
la deuda y reduce el dinero libre.

1. Comprobar que la tarjeta no exista. Las cuentas son inmutables: no se renombran ni se
   borran.
2. Crearla **sin titular**. El titular no puede aprobar ajustes de su cuenta y podría dejar
   la solicitud sin aprobador elegible.
3. Confirmar que haya un tipo de cambio registrado en una fecha igual o anterior a la del
   ajuste. Se usa para fijar el valor en córdobas de la deuda en USD.
4. Solicitar el ajuste por la deuda **al corte de la apertura**, no por la del último
   estado de cuenta. Los cargos posteriores se registran uno a uno; incluirlos en ambos
   sitios los duplicaría.
5. Aprobar el ajuste antes de registrar pagos. Un pago mayor que la deuda se rechaza.

Al pagar, la diferencia entre ese valor y el débito real se reconoce como diferencial
cambiario, según ADR-025.

### B. Gastos con fecha anterior a la apertura

Ese dinero ya salió antes del corte, así que el saldo de apertura lo refleja y vincularlo lo
descontaría dos veces. Se excluyen de `unallocated.financeEntries` y de los gastos por
asignar los asientos cuya fecha de negocio sea anterior a la fecha de apertura en Managua.

- Siguen contando en Finanzas, con su fecha y categoría.
- Es un filtro de lectura: sin migración ni cambios en los asientos.
- Los del mismo día de la apertura siguen en el aviso, porque pueden ser posteriores al
  corte. Para vincularlos hay que indicar la hora.

Un cargo antiguo de tarjeta se registra así como gasto en NIO, y su deuda queda cubierta una
sola vez por el ajuste del caso A.

### C. Categorías

Se añaden al catálogo versionado de
[categorías financieras](../deployment/financial-catalogs.md):

| Código | Nombre |
| --- | --- |
| `EXPENSE_SOFTWARE_SUBSCRIPTIONS` | Software y suscripciones |
| `EXPENSE_HOSTING_DOMAIN` | Hosting y dominio |
| `EXPENSE_SALES_COMMISSIONS` | Comisiones de venta |

Las existentes no cambian. «Costos financieros de tarjeta» sigue siendo para comisiones e
intereses del banco. Se crean con el comando actual, que detiene todo ante un código o
nombre equivalente. Su auditoría cita este ADR, no el sistema anterior.

## Datos persistentes

Una migración amplía `integration_keys_purpose_check` con `mcp.finance.write`. No cambia
filas, tablas ni permisos. El código anterior responde 403 a una llave de este uso.

## Consecuencias

- Una llave filtrada permitiría registrar movimientos falsos que no se pueden borrar, solo
  compensar. De ahí la caducidad corta, el interruptor y el origen en la auditoría.
- Un texto malicioso leído por el asistente podría inducir un registro. La confirmación en
  el cliente es la defensa principal.
- **Hoy no existe forma de rechazar o retirar una solicitud de ajuste.** Una equivocada
  queda pendiente para siempre y alguien podría aprobarla por error. Requiere una decisión
  aparte.

## Alternativas descartadas

- Ampliar `mcp.finance.read`: daría escritura a llaves ya emitidas.
- Calcular la vista previa aparte: duplicaría reglas contables y podría diferir.
- Registrar la deuda antigua como `CARD_EXPENSE`: inflaría los gastos actuales.
- Repetir la apertura: la base solo admite una.
