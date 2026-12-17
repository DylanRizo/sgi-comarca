# Laboratorio HTTPS de catálogo para ChatGPT

**Estado al 17 de diciembre de 2026.** El flujo de la nueva entrada se verificó por HTTPS local. No hay una URL pública activa para esta fase. Los dos túneles del 16 de diciembre caducaron y se eliminaron los complementos correspondientes. La validación de la imagen en Linux y la publicación tienen controles independientes.

## Alcance y destino propuesto

Un servicio web Docker independiente, llamado `sgi-comarca-mcp-lab`, con el dominio HTTPS que [Render asigna al servicio](https://render.com/docs/web-services). El destino de OAuth siempre se deriva del origen verificado. Nunca se toma del nombre de host enviado por un cliente. No se cambia el DNS de La Comarca, la rama de staging, el Blueprint existente ni Neon.

El servicio aloja una instancia del mismo monolito NestJS, cuatro páginas ya compiladas de Next.js y una base PostgreSQL 18 desechable. Solo la entrada del laboratorio escucha en el puerto del proveedor. La API y PostgreSQL escuchan en loopback. Tanto el nombre de la base como su rol, el puerto, la versión y la ausencia de datos previos se verifican antes de crear los datos ficticios. La aplicación habitual no ejecuta este código al arrancar.

**Costo y disponibilidad.** El candidato es el [plan Free de Render](https://render.com/docs/free). Las 750 horas mensuales se comparten en cada espacio. Al agotarse, se suspenden sus servicios gratuitos. El servicio se duerme tras 15 minutos de inactividad. Una URL estable no garantiza respuesta inmediata. Hay que comprobar también el consumo de compilación y transferencia. Sin margen verificable o con riesgo para los servicios actuales, dejar el laboratorio apagado. No contratar capacidad, activar facturación ni enviar solicitudes automáticas para mantenerlo despierto.

## Controles previos

1. Confirmar el espacio, el presupuesto y el origen del código. Revisar los servicios existentes solo en lectura. La autorización del 17 de diciembre permite publicar únicamente el MCP, sus pruebas, esta documentación y la verificación de GitHub Actions en `codex/mcp-foundation`. No fusionar, mover `codex/staging-pilot` o reutilizar secretos del SGI.
2. Con Docker Linux y BuildKit disponibles, ejecutar desde la raíz de la revisión seleccionada.

```sh
docker build --platform linux/amd64 --file deploy/mcp-lab/Dockerfile --tag sgi-mcp-lab:verification .
```

3. Confirmar el éxito de la prueba integrada en `deploy/mcp-lab/check.mjs`. La construcción aplica las migraciones versionadas a un clúster nuevo y vacío dentro de la imagen de construcción. La plantilla final no contiene usuarios del SGI, datos del negocio ni contraseñas. La prueba crea una copia en memoria sin red externa, comprueba las páginas, el acceso, las cookies y la política de rutas, y descarta esa copia. Un fallo detiene la construcción. [MCP catalog lab](../../.github/workflows/mcp-lab.yml) automatiza esta comprobación en cada push de la rama del piloto. Repite la prueba sobre la imagen final en Linux, con 512 MiB, sistema de archivos de solo lectura y almacenamiento temporal. Verificar la ejecución de la revisión exacta antes de proponer un despliegue. El flujo no publica imágenes, abre puertos ni usa credenciales de despliegue.
4. Solo después de comprobar capacidad y autorizaciones, crear un servicio nuevo, plan Free, región acordada, una instancia, despliegue automático desactivado, contexto del repositorio en la raíz y archivo `deploy/mcp-lab/Dockerfile`. Usar la revisión verificada. No conectar discos, grupos de variables, bases de otros entornos ni dominios existentes. Usar la comprobación TCP predeterminada y verificar la aplicación desde fuera antes de habilitar una conexión.
5. Configurar `MCP_LAB_MODE=synthetic-only` y el secreto de ejecución `MCP_LAB_READER_HASH`. Este último debe ser un resumen Argon2id de una clave aleatoria exclusiva del ensayo, generado con `Argon2PasswordHasher` del proyecto. El responsable conserva la clave original en su gestor de contraseñas. No usar una contraseña del negocio ni pasarla por la línea de comandos, un chat o un registro de compilación. El contenedor genera su propia credencial interna de PostgreSQL y claves de sesión. No configurar `DATABASE_URL`, `API_PUBLIC_URL`, `WEB_ORIGINS` ni credenciales de Alexa o Marketplace.
6. El contenedor exige las [variables del proveedor](https://render.com/docs/environment-variables) y admite exclusivamente el dominio asignado con nombre `sgi-comarca-mcp-lab` y su eventual sufijo de Render. Esperar el estado activo y comprobar el origen real anunciado. Si cambia el dominio, repetir la verificación antes de reconectar. La dirección de conexión termina en `/api/v1/mcp/chatgpt`.

## Verificación sin credenciales

Ejecutar las consultas contra el origen exacto verificado, sin seguir redirecciones, sin cookies ni portadores. Para páginas privadas usar un cliente HTTP sin cabeceras de navegación.

| Solicitudes | Resultado |
| --- | --- |
| GET de `/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource/api/v1/mcp/chatgpt` | 200 con emisor, recurso y rutas del mismo origen |
| POST de `/api/v1/mcp/chatgpt` | 401 con desafío de autorización |
| POST vacío de `/api/v1/mcp/chatgpt/token` | 400 |
| GET de `/account`, `/account/chatgpt` y `/api/v1/auth/session` | 401 |
| GET de `/api/v1/health`, `/api/v1/users`, `/api/v1/inventory`, `/api/v1/sales`, `/api/v1/finances`, `/app` y `/account/change-password` | 404 |
| POST de `/api/v1/mcp` y `/api/v1/auth/activate` | 404 |

## Uso privado y cierre

- Abrir `/login` y comprobar el rótulo de ensayo antes de introducir la clave del lector `piloto`. Una navegación a la pantalla de consentimiento sin sesión redirige al formulario del mismo origen. Solo se admite el retorno a Mi cuenta o al consentimiento.
- Registrar el servidor privado en ChatGPT con OAuth. Verificar el cliente, el retorno fijo de ChatGPT, PKCE S256 y el único alcance `mcp.catalog.read`. Confirmar los cinco campos y los diez minutos de lectura. No publicar el complemento para otros usuarios.
- Consultar `MCP-1` y `MCP-10` con `get_stock`. Comparar con la [tabla del ensayo](../integrations/mcp.md). Revocar en Mi cuenta y solicitar una llamada nueva. Debe recibir 401 y no debe sumar una lectura. Rechazar la reconexión y cerrar la sesión.
- La pasarela no registra cuerpos, cadenas de consulta, cookies ni portadores. La API se ejecuta con registros silenciosos. El proveedor termina TLS y puede conservar metadatos de infraestructura. Revisar su política y acceso antes de activar. El evento interno conserva la herramienta, la página y el número de resultados. Los datos y eventos del laboratorio se pierden al recrear la instancia. Un reinicio invalida las autorizaciones.
- Para retirar el servicio, revocar primero y comprobar el bloqueo. Suspender únicamente el laboratorio en Render y comprobar que su recurso dejó de responder. No eliminar una aplicación permanente, otro servicio ni ninguna base de staging como parte del cierre. La eliminación de registros en ChatGPT requiere autorización para los registros concretos.

## Límites

La URL del ensayo no habilita un catálogo real. Para un entorno operativo se necesita una decisión distinta sobre destino, permisos, auditoría persistente, revocación entre procesos y disponibilidad. El control de ventas, inventario, CRM, finanzas y bot queda fuera de este laboratorio.
