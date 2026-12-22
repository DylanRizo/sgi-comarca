# CRM nativo (CRM-1 a CRM-4) — liberación del piloto

Fecha: 2026-12-22.

## Alcance y autorización

El propietario aprobó [ADR-027](../decisions/ADR-027-crm-native.md) para CRM-1 a
CRM-4 y autorizó fusionar sus PR, migrar la base que usa staging, declarar los
cuatro permisos `crm.*` sin asignarlos y desplegar API y web. La liberación no
incluye activar el vínculo con ventas, asignar permisos ni crear fichas.

La implementación corresponde a los PR
[#34](https://github.com/DylanRizo/sgi-comarca/pull/34),
[#35](https://github.com/DylanRizo/sgi-comarca/pull/35),
[#36](https://github.com/DylanRizo/sgi-comarca/pull/36) y
[#42](https://github.com/DylanRizo/sgi-comarca/pull/42), fusionados en ese orden
sin rebase. El árbol final de `main` (`9d6f1f8`) es idéntico al candidato
validado en #42 (`bb554a5`). La promoción a `codex/staging-pilot` es el
[PR #46](https://github.com/DylanRizo/sgi-comarca/pull/46).

## Base de datos

Staging usa una base de contingencia en Neon, porque la original agotó su cuota
mensual. Contiene la operación real del piloto.

### Copias y ensayo

Se crearon dos ramas de Neon sin cómputo como puntos de retorno. La definitiva,
`checkpoint-pre-crm-2026-12-22-final`, es de las 19:49 UTC, justo antes de
migrar. Restaurarla perdería lo registrado después, así que exige autorización.

La sesión de trabajo no podía abrir una conexión directa a PostgreSQL. Por eso
no se ejecutaron `db:migrate:deploy` ni `db:bootstrap`: se aplicó el SQL de los
archivos con el conector de Neon, una transacción por migración. Cada una
comprobó el SHA-256 de su texto antes de ejecutarse y se registró en el historial
de Prisma con esa misma huella.

El procedimiento se ensayó en una rama aparte y se comparó con una base local
creada con los comandos oficiales. Columnas, restricciones, índices, triggers,
funciones, enumeraciones y secuencias del CRM coincidieron en el ensayo y en
staging. La estructura que ya existía conservó sus huellas.

### Resultado en staging

- 21 migraciones completas y ninguna inconclusa;
- 81 triggers y 66 tablas de aplicación, 13 de ellas del CRM y vacías;
- 35 permisos; los cuatro `crm.*` sin asignación a roles ni a personas;
- un evento de auditoría `SYSTEM_BOOTSTRAP_APPLIED` por los cuatro permisos;
- los mismos conteos antes y después en ventas, productos, movimientos,
  existencias, asientos, cierres y tesorería.

### Diferencia previa sin resolver

`daily_closing_status` tiene en staging un tercer valor, `new_value`, que no está
en el esquema ni en ninguna migración del repositorio. Ya existía al crearse la
base de contingencia y ningún cierre lo usa. El propietario decidió continuar sin
tocarlo. Un cierre con ese valor fallaría al leerse con Prisma. Su origen se
desconoce. `REQUIRES_HUMAN_APPROVAL` para retirarlo.

## Validación técnica

El [CI de main](https://github.com/DylanRizo/sgi-comarca/actions/runs/51152550323)
y el [CI de la promoción](https://github.com/DylanRizo/sgi-comarca/actions/runs/51156007314)
pasaron antes de promover: el candidato tiene 498 pruebas unitarias y 478 de
integración en PostgreSQL. Las pruebas Playwright del CRM pasaron al preparar cada
fase; no se repitieron para esta liberación.

El CI de #42 falló una vez por una prueba previa al CRM: la carrera entre ingreso y
revocación esperaba 201, pero un ingreso correcto responde 200. Se corrigió la
expectativa sin cambiar el producto.

## Despliegue y verificación

El despliegue automático no inició tras la promoción. Se lanzó primero la API
(activa a las 20:06 UTC) y después la web (20:09 UTC), ambas en `30f2bef`.

- `health` y `ready` respondieron 200;
- las rutas de lectura del CRM respondieron 401 sin sesión y crear un cliente sin
  sesión respondió 403;
- ventas, productos y tesorería siguieron respondiendo 401 sin sesión;
- `/login`, `/finances/treasury` y las seis páginas del CRM probadas (directorio,
  embudo, seguimientos, lista de espera, segmentos y analítica) respondieron 200;
- los logs de ambos servicios no registraron errores ni advertencias.

La revisión visual autenticada está pendiente y le corresponde al propietario.

**Vuelta atrás:** revertir la promoción a `cd9815f`. Esa versión respondió bien
con las tablas del CRM ya creadas, así que no hace falta retirarlas.

## Siguientes gates

Ver [NEXT_PHASE](../handoff/NEXT_PHASE.md): asignar permisos desde el panel,
sembrar canales y etapas, revisar las pantallas y, con autorización aparte, activar
el vínculo con ventas.
