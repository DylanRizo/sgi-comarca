# Tesorería T1 — liberación del piloto

Fecha: 2026-12-10.

## Alcance y autorización

El propietario autorizó el respaldo privado verificado por restauración,
la migración T1, el bootstrap de 28 a 31 permisos, la fusión del PR y el
despliegue de API/web. La liberación no incluye cuentas, saldos de apertura,
movimientos reales ni asignaciones directas de aprobadores.

La implementación corresponde al [PR #27](https://github.com/DylanRizo/sgi-comarca/pull/27)
y la promoción a `codex/staging-pilot` al
[PR #28](https://github.com/DylanRizo/sgi-comarca/pull/28).
El commit funcional de staging es `e8d7dc8f5614f0663d0fae65c29f0c6abeebe0df`;
su árbol coincide exactamente con el candidato revisado del PR #27.

## Checkpoint y base de datos

El límite de ramas de Neon impedía crear otro checkpoint de rama. No se
eliminó ninguna rama. Se conservó un archivo completo de `pg_dump` en una
carpeta privada fuera de Git, con ACL restringida y SHA-256 confirmado.

El respaldo se restauró íntegro en una instancia local aislada de PostgreSQL
18.7, igual a la versión de origen, sin publicar puertos al equipo. Coincidieron
las huellas de las 50 tablas públicas, siete grupos de estructura y el estado
de la secuencia. La verificación conservó el orden lógico de columnas sin
exigir los huecos físicos de una columna eliminada, y volvió a analizar las
definiciones originales de tres CHECK en la copia local antes de compararlas.
Los contenedores temporales se eliminaron; el archivo y su evidencia privada
se conservaron. El dump usa `--no-owner` y `--no-privileges`; no incluye
los roles globales de PostgreSQL ni sus concesiones.

Con el destino directo de staging validado en memoria se ejecutaron, uno a uno:

```powershell
pnpm --filter @sgi/database db:migrate:deploy
pnpm --filter @sgi/database db:bootstrap
```

La única migración pendiente aplicada fue
`20261209120000_treasury_t1`. El resultado verificado fue:

- 17 migraciones completas y ninguna pendiente o inconclusa;
- 53 tablas de aplicación, más `_prisma_migrations`, y 57 triggers;
- cuatro tablas de Tesorería vacías y tres categorías financieras técnicas;
- 31 permisos, con `treasury.read` y `treasury.manage` en FINANCE;
- ninguna asignación directa de permisos de Tesorería.

El bootstrap creó tres permisos, dos asignaciones a rol y un evento de auditoría.
No creó usuarios, roles, bodegas ni asignaciones personales. Las huellas de
productos, existencias, movimientos, ventas, artículos, recibos, partidas,
asientos y cierres coincidieron antes y después de la preparación.
La conexión no se escribió en archivos ni se dejó en el entorno de la terminal.

## Validación técnica

El [CI de main](https://github.com/DylanRizo/sgi-comarca/actions/runs/48585762978)
y el [CI de la promoción](https://github.com/DylanRizo/sgi-comarca/actions/runs/48585908693)
pasaron antes de promover staging: lint, tipos, 442 pruebas unitarias,
423 de integración en PostgreSQL, migraciones reproducibles, bootstrap y build.
Las [12 pruebas Playwright de Finanzas](https://github.com/DylanRizo/sgi-comarca/actions/runs/48483273188)
pasaron sobre el mismo código funcional; los commits posteriores de ese
candidato solo cambiaron documentación y restauraron el workflow habitual.

## Despliegue y verificación

API y web quedaron activas en el mismo commit funcional, primero la API y
después la web. Se verificó el estado `live` de ambos despliegues.

El despliegue automático no inició un build tras la promoción. Se pausaron
temporalmente ambas automatizaciones y se seleccionó el commit exacto mediante
el CLI oficial de Render. La API se publicó primero; `health` y `ready`
respondieron 200, y Tesorería y sus opciones respondieron 401 sin sesión.
Después se publicó la web en ese mismo commit. `/login` y
`/finances/treasury` respondieron 200. Las automatizaciones se restauraron
a `commit` en ambos servicios, y la configuración comprobada coincidió con
la capturada antes del despliegue.

La comprobación visual autenticada del entorno publicado no está acreditada:
la herramienta de navegador falló al inicializar. Las pruebas Playwright
anteriores corresponden al entorno aislado y no registraron operaciones reales
en staging.

## Siguientes gates

1. Acordar y autorizar los aprobadores independientes de ajustes.
2. Definir las cuentas, el cierre de corte y los saldos reales para la apertura.
3. Realizar la primera apertura y verificar su evidencia con el propietario.
4. Retomar T2: conciliación por cuenta y excepción del motorizado, según ADR-025.

La liberación técnica de T1 no sustituye estos gates operativos. No se deben
crear datos de ejemplo en la base compartida para simularlos.
