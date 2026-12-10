# ADR-025 — Tesorería y conciliación en el cierre diario

- Estado: `ACCEPTED`
- Alcance: D6, fases T1 a T4 y piloto de Tesorería.
- Aprobación de diseño condicionada a las pruebas de aceptación, con revisión
  de la excepción del motorizado al terminar el piloto.

## Cuentas y movimientos

El SGI representa una cuenta por custodio de efectivo, las cuentas bancarias de
la operación y las tarjetas como cuentas de deuda. Cada tarjeta mantiene un
saldo por moneda. Los cargos de una tarjeta adicional que comparte el estado de
cuenta se registran contra la misma deuda, con su origen identificable.

Los saldos se reconstruyen a partir de movimientos inmutables, incluido el de
apertura. Cada movimiento registra importe decimal, moneda, fecha, actor y
referencia al documento de origen. Las transferencias registran ambos lados en
una sola transacción. Los reintentos reutilizan el efecto previo. El cobro
ordinario usa su recibo de venta como origen único. En la excepción del
motorizado, cada rendición usa su propio documento como origen del efectivo
recibido. [ADR-004](ADR-004-inventory-ledger.md) establece el precedente del
historial inmutable y [ADR-018](ADR-018-sale-payment-recording.md) define el
recibo de venta.

| Operación | Efecto |
| --- | --- |
| Compra o gasto con tarjeta | Aumenta la deuda en la moneda del cargo. Los gastos van a su categoría y las compras de mercadería quedan vinculadas a la operación de inventario. |
| Cargo personal por reembolsar | Aumenta la deuda de la tarjeta y la cuenta por cobrar al socio. El reembolso ingresa a la cuenta receptora y reduce la cuenta por cobrar. |
| Intereses, membresías y comisiones | Aumentan la deuda y el costo financiero. Una reversión acreditada se vincula con el cargo original y reduce el costo asociado. |
| Pago de tarjeta | Reduce el banco y la deuda con los importes efectivamente debitados y liquidados. Las comisiones y el diferencial cambiario se reconocen en el resultado financiero del período que corresponda. |
| Rendición de efectivo | Una transferencia mueve el efectivo del custodio a la caja receptora o al banco. La entrega parcial conserva la antigüedad del importe pendiente. |

## Dinero libre y tipo de cambio

**Dinero disponible** suma el efectivo en custodia y los saldos bancarios.
**Dinero libre** descuenta la deuda de tarjeta del disponible. Los saldos por
cuenta se consultan en su moneda. El importe consolidado muestra el tipo de
cambio aplicado y su fecha.

Para estimar el dinero libre, se usa el último pago real de deuda en USD con
débito en NIO. La tasa efectiva es el principal debitado en NIO dividido por el
principal liquidado en USD. Si el estado de cuenta identifica una comisión
separada, esa comisión conserva su registro propio. Un pago hecho desde una
cuenta en USD conserva la última tasa NIO/USD observada. Finanzas puede registrar
una tasa manual con fecha, motivo, fuente y actor. El siguiente pago real que
aporte una tasa NIO/USD verificable sustituye automáticamente la tasa manual.
Si la apertura carece de una tasa documentada, el sistema presenta los saldos por
moneda y deja pendiente la estimación consolidada.

Para el resultado, el cargo original conserva el cambio del día del cargo. Al
liquidar una deuda, la diferencia entre su valor en libros y el débito real por
el principal se registra en **Diferencial cambiario** como pérdida o ganancia.
Un cargo de USD 100 registrado por C$3 662 y liquidado por C$3 680 genera C$18
de pérdida incluida en un único débito de C$3 680.

## Motorizado, reconocimiento del ingreso y fecha del cierre

La excepción aplica a ventas del piloto despachadas en tránsito cuyo efectivo
rinde el motorizado. La entrega efectiva completa la venta y determina la fecha
del ingreso en el resultado, aunque el efectivo siga pendiente de rendición.
El registro conserva la fecha original del despacho y la fecha de entrega.

Cada rendición registra cuánto efectivo recibió el vendedor, quién lo recibió,
la hora efectiva de recepción y la hora de registro. La recepción determina
la fecha del flujo de efectivo y del cuadre en `America/Managua`. El flujo y
las 72 horas de custodia del vendedor comienzan en esa recepción. Las
rendiciones parciales de una venta tienen identidad propia y la suma aplicada
queda limitada al pendiente. El recibo comercial de [ADR-018](ADR-018-sale-payment-recording.md)
y [ADR-022](ADR-022-split-payment-recording.md) sigue representando una
liquidación completa. Si esa liquidación se documenta tras las rendiciones,
se vincula con los movimientos ya registrados.

Para este piloto, la base del cuadre de [ADR-010](ADR-010-finances-closings-rules.md)
incluye las ventas ordinarias según su regla vigente y, para las ventas de esta
excepción, el importe de cada rendición recibida en el día. El desglose por
vendedor usa la misma base. En el código base, el cuadre selecciona ventas
completadas por `Sale.businessDate`. El piloto requiere una selección explícita
de ventas y rendiciones elegibles. [Selección del cierre](../../apps/api/src/finances/daily-closing.service.ts)

Cada rendición se vincula una sola vez al identificador del cierre de su fecha
efectiva. El vínculo es inmutable y se conserva si ese cierre se reabre. Si se
registra tarde y el cierre de ese día ya existe, se vincula mediante un anexo de
conciliación independiente que conserva las cifras y el estado originales. El
anexo documenta el importe y las dos fechas. Si el cierre aún no existe, la
rendición queda pendiente para el cierre de su propia fecha. La unicidad del
vínculo y la idempotencia se verifican en la base de datos.

Al terminar el piloto se revisarán diferencias, rendiciones tardías y efectos
en reportes. Ampliar el cuadre a todos los cobros requerirá un ADR propio.

### Aceptación de la excepción

| Caso | Resultado esperado |
| --- | --- |
| Entrega el lunes y rendición el martes | El ingreso queda el lunes. El lunes cuadra con cero para esta venta y el martes cuadra con el efectivo rendido. La diferencia de ambos cierres es cero. |
| Entrega el 31 de enero y rendición el 1 de febrero | El ingreso figura en enero y el flujo de efectivo en febrero. |
| Rendición de C$300 el martes y C$200 el miércoles | Cada parte genera un único movimiento y se cuadra por su importe en su propia fecha. |
| Recepción el lunes registrada el martes | La rendición se asigna al lunes en hora de Managua. Si el cierre ya existe, el anexo deja intactas las cifras guardadas, incluso si se reabre. |
| Reintento o reapertura | El vínculo de cada rendición conserva su cierre original. Los cierres anteriores mantienen sus cifras congeladas. |

## Conciliación y aprobación

El cierre captura una sola observación por caja y cuenta para comparar su saldo
con el historial a la misma hora de corte. Banco y tarjeta se contrastan con
evidencia de su entidad. Para la tarjeta se identifica por moneda la fecha del
estado de cuenta y los movimientos posteriores al corte. Las diferencias se
pueden guardar como pendientes en el cierre.

Un ajuste de conciliación registra importe, motivo y solicitante. El umbral
inicial es **mayor de C$200** por importe absoluto, con revisión tras dos meses
de cierres. Para USD se tomará el equivalente en NIO según la tasa documentada
en la solicitud. Sobre el umbral, el movimiento se registra después de que un
socio activo con permiso explícito lo apruebe. El solicitante y el titular o
custodio de la cuenta quedan excluidos de la aprobación. Si ambas exclusiones
agotan los aprobadores elegibles, el ajuste queda pendiente. El backend verifica
estas reglas y registra solicitante, aprobador, fechas y evidencia de la decisión.
La asignación de usuarios se realiza en la configuración privada del piloto.

## Flete de importación y costo unitario

Si el flete se conoce o se puede estimar al recibir el lote, su importe se
incorpora al costo unitario de la recepción y se registra como **Flete por
pagar** en su moneda. El pago liquida ese pendiente. La diferencia entre el
flete estimado y el importe real se registra como ajuste al costo de lo vendido
del mes del pago, al alza o a la baja. El efecto del tipo de cambio se registra
en **Diferencial cambiario**. Si se paga con tarjeta, la obligación pasa de flete
por pagar a deuda de tarjeta en una sola operación. Cada obligación se cuenta
una sola vez al determinar compromisos de compra.

Si al recibir el lote se desconocía el flete, se distribuye el cargo por código
de producto. Para cada código, se capitaliza la proporción correspondiente a
las unidades en stock al registrar el cargo, con un máximo igual a las unidades
recibidas en ese lote. El resto se registra en el costo de lo vendido del mes
en que se registra el cargo. El total distribuido debe igualar el cargo. Los
ajustes quedan vinculados a la recepción y preservan los movimientos originales
y el `unitCostSnapshot` de cada venta. [ADR-009](ADR-009-sales-pricing-cost.md)

## Fases y aceptación

| Fase | Entrega y prueba |
| --- | --- |
| T1 | Migración aditiva, permisos, cuentas, aperturas, cobros y gastos con cuenta, transferencias, ajustes y vistas de dinero disponible y libre. Probar pagos en una y dos monedas, sustitución de tasa manual, reversión de cargos, reembolso personal, control de aprobaciones e idempotencia. Con C$10 000 disponibles y C$4 000 de deuda, un pago de C$2 000 en la misma moneda sin comisión deja C$8 000 disponibles, C$2 000 de deuda y C$6 000 libres. |
| T2 | Observación y conciliación por cuenta desde el cierre. Probar efectivo por vendedor, banco, tarjeta en dos monedas y cierre con una diferencia pendiente. Habilitar la excepción del motorizado una vez que pase su matriz de aceptación. |
| T3 | Vincular compra, recepción y flete. Probar estimación exacta, diferencia positiva y negativa, flete desconocido con stock menor y mayor que la recepción, y conservación de los costos históricos. |
| T4 | Alertar por efectivo pendiente tras 72 horas y mostrar **disponible para comprar = dinero libre − reserva mínima − compromisos pendientes**. Una obligación ya incluida en la deuda de tarjeta se descuenta una vez. Probar la rendición parcial y un compromiso parcialmente liquidado. |

## Apertura del piloto

El registro operativo privado define las cuentas habilitadas, su custodia y los
aprobadores. La apertura usa la fecha y hora del primer cierre con T1
habilitado, en `America/Managua`, con evidencia del efectivo observado, saldo
bancario y deuda por moneda. La tarjeta usa un solo saldo por moneda cuando sus
plásticos comparten estado de cuenta.
Las operaciones anteriores al corte se reflejan en la apertura y las posteriores
se registran como movimientos. El primer registro real requiere validar T1,
verificar el entorno y cumplir el checkpoint operativo aplicable.
