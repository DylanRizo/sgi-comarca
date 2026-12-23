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

La migración se hizo sobre la base creada el 2026-12-22 en Neon, porque la original
agotó su cuota mensual. Contiene la operación real del piloto.

Ese mismo día, después de la liberación, el propietario decidió que esta base sea la
**principal** y que la original pase a ser la **de contingencia**. No hubo que
cambiar ninguna conexión: API y web ya la usaban. Los proyectos de Neon conservan
sus nombres anteriores, que ahora dicen lo contrario de su papel. Esta decisión no
declara el entorno como producción ni abre los gates reservados a ella.

La original no sirve todavía como respaldo utilizable: no tiene las migraciones del
CRM ni lo registrado desde el cambio de base, y no acepta conexiones hasta que se
renueve su cuota.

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

### Resultado en staging al migrar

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

La misma prueba volvió a fallar después en #45, con un 500. Ahí el defecto era del
producto y también anterior al CRM: `LoginService` no manejaba el conflicto de su
transacción serializable cuando otra operación cambiaba al mismo usuario. No quedaba
ninguna sesión abierta. Se corrigió en
[#47](https://github.com/DylanRizo/sgi-comarca/pull/47) y se desplegó ese mismo día
con la promoción [#48](https://github.com/DylanRizo/sgi-comarca/pull/48), API y web en
`275f970`. La prueba no se relajó. El mismo defecto en el cambio de contraseña se
corrigió en [#49](https://github.com/DylanRizo/sgi-comarca/pull/49) y se desplegó con
la promoción [#50](https://github.com/DylanRizo/sgi-comarca/pull/50): API activa el
2026-12-23 a las 00:03 UTC y web a las 00:06 UTC, ambas en `bd04efc`.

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

## Permisos y catálogos

El propietario pidió que las cuatro personas del equipo tengan todos los permisos del
CRM. Se asignaron `crm.read`, `crm.manage`, `crm.export` y `crm.sales.link` a cada
una como permisos directos: 16 asignaciones y cuatro eventos
`ADMIN_USER_PERMISSIONS_CHANGED`. No se hizo desde el panel sino con el conector de
Neon, y cada evento lo indica en `executedVia`. Ningún rol cambió.

Los montos del CRM siguen exigiendo `finances.read`, que tienen dos de las cuatro
personas. No se amplió, porque es un permiso de Finanzas.

También se sembraron los siete canales y las seis etapas propuestos en ADR-027, con
13 eventos de auditoría a nombre del administrador. En una copia local, los
comandos oficiales `crm:prepare-channels` y `crm:prepare-stages` los reconocieron
completos, sin nada pendiente. No se crearon fichas ni se activó el vínculo con
ventas.

## Siguientes gates

Ver [NEXT_PHASE](../handoff/NEXT_PHASE.md): revisar las pantallas con sesión,
resolver la política de datos personales y, con autorización aparte, activar el
vínculo con ventas.

## Etapa A de WhatsApp — 2026-12-23

El propietario autorizó publicarla y desplegarla. #52 se fusionó en `main` y #53 la
promovió a staging desde la rama de la función, no desde `main`: `main` ya contenía #51
(ADR-030), cuya migración no estaba aplicada en staging y exigía autorización aparte. #55
la promovió después, el mismo día, con su
[migración](../integrations/mcp-assistants.md#liberación-apagada--2026-12-23).

- Solo cambió la web, activa en `23aaa64` a las 05:20 UTC. La API seguía en `bd04efc`.
- Páginas principales en 200, `health` y `ready` en 200, CRM sin sesión en 401, el
  enlace presente en el código servido y ningún error en los logs tras el despliegue.
- Pendiente: abrir un chat real. `wa.me` no es accesible desde el entorno de pruebas.
