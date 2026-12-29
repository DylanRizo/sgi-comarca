# ADR-033 — Rechazar o retirar una solicitud de ajuste de Tesorería

## Estado

`PROPOSED`. Borrador del 2026-12-29 para revisión del propietario. No autoriza código.

Tras su visto bueno autorizaría código, migraciones reproducibles y pruebas locales.
`REQUIRES_HUMAN_APPROVAL` por separado para fusionar, migrar y desplegar en staging.
Producción sigue bloqueada.

## Contexto

[ADR-025](ADR-025-treasury.md) hace que un ajuste sobre el umbral quede como solicitud hasta
que lo apruebe otro socio. No previó qué hacer si la solicitud está mal: solo existe
**Aprobar**. Una equivocada o repetida queda pendiente para siempre, mantiene encendido el
aviso y alguien podría aprobarla por error.

[ADR-032](ADR-032-mcp-finance-write.md) aumenta el riesgo, porque toda solicitud de un
asistente queda pendiente, aunque sea pequeña.

## Decisión

Una solicitud pendiente termina de una sola forma:

| Acción | Quién | Permiso |
| --- | --- | --- |
| **Aprobar** (sin cambios) | Otro socio, que no sea quien la pidió ni el titular de la cuenta | `treasury.adjustments.approve` |
| **Rechazar** | Otro socio, con las mismas exclusiones | `treasury.adjustments.approve` |
| **Retirar** | Solo quien la pidió, aunque sea el titular | `treasury.manage` |

- **Rechazar y retirar no mueven dinero.** Ningún saldo ni resultado cambia.
- El titular no puede rechazar un ajuste de su propia cuenta pedido por otra persona: podría
  ocultar así una diferencia de la caja que custodia.
- El motivo es obligatorio en ambas acciones, de hasta 400 caracteres.
- Son definitivas. Si fue un error, se crea otra solicitud. Un ajuste ya aprobado no se
  rechaza: se compensa con otro ajuste.
- No hay permisos nuevos ni cambia el umbral.

### Registro

- Se guarda un evento nuevo `ADJUSTMENT_REJECTION`, vinculado a la solicitud. La solicitud no
  se edita ni se borra.
- Es el mismo tipo para rechazar y retirar: lo distingue si el actor es quien la pidió.
- Usa `TreasuryLedger.write`, con su candado, idempotencia, permisos y auditoría.
- **Una solicitud admite una sola resolución.** Si dos personas aprueban y rechazan a la vez,
  gana la primera y la otra recibe un aviso. Lo garantizan el candado y un índice único.

### Web

- En **Ajustes pendientes**, cada solicitud ofrece solo lo que esa persona puede hacer. Hoy
  **Aprobar** aparece también para quien la pidió, y el servidor lo rechaza.
- Rechazar y retirar piden el motivo y confirmación.
- Se avisa si hay dos solicitudes pendientes de la misma cuenta y monto, o si una igual ya se
  aprobó en los últimos 30 días.
- La solicitud resuelta sale de pendientes y queda en **Movimientos recientes** como
  rechazada o retirada, con su motivo.

### Asistentes

- **No pueden aprobar, rechazar ni retirar.** Resolver una solicitud sigue siendo una acción
  de una persona en la web.
- `list_treasury_activity` deja de mostrar como pendientes las resueltas.
- `request_adjustment` cambia su aviso: la solicitud puede retirarse en la web.

## Datos persistentes

Dos migraciones, porque PostgreSQL no permite usar un valor nuevo de un tipo en la misma
transacción que lo agrega:

1. Agregar `ADJUSTMENT_REJECTION` a `treasury_event_kind`.
2. Ampliar `treasury_event_source`, exigir que el rechazo tenga solicitud y motivo, impedirle
   movimientos de saldo y reemplazar el índice de aprobación única por uno de resolución
   única.

No cambian filas. Antes de aplicarlas se comprueba que ninguna solicitud tenga más de una
resolución.

**Vuelta atrás:** la versión anterior de la API no reconoce el valor nuevo. Mientras no haya
rechazos se puede volver sin problema. Después del primero, Tesorería fallaría al leerlo, y
hay que corregir hacia adelante.

## Consecuencias

- Una solicitud equivocada deja de ser un riesgo permanente y conserva su rastro.
- Con pocos socios, quien pide y el titular pueden dejar a una solicitud sin nadie que la
  apruebe o rechace. Quien la pidió siempre puede retirarla.
- Quien pide un ajuste puede retirarlo sin permiso de otro. Es aceptable porque no movió
  dinero y queda registrado.

## Alternativas descartadas

- Borrar o editar la solicitud: rompe el historial inmutable de ADR-025.
- Vencimiento automático: ocultaría solicitudes válidas que nadie revisó.
- Una tabla aparte: facilita la vuelta atrás, pero duplica candado, idempotencia y auditoría,
  y separa aprobación y rechazo en dos lugares.
- Aprobarla y compensarla con otro ajuste: registra dos movimientos de dinero que no
  existieron.
