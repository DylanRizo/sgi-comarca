# Piloto de lectura de inventario desde ChatGPT

## Preparación local de catálogo disponible

Se autorizó desplegar el código en staging apagado tras la validación
completa. La ventana de cinco códigos conserva su alcance. Para ensayar el catálogo
disponible en staging se requiere otra aprobación explícita. El modo ampliado
exige simultáneamente `MCP_CHATGPT_PRODUCT_CODES=staging-available` y
`"catalog":"available"` dentro de `MCP_CHATGPT_STAGING_WINDOW`. Si falta
uno de los dos ajustes o hay una lista de códigos junto al modo ampliado,
la configuración se rechaza. Se mantienen el lector único, la comprobación
TLS, la ventana máxima de una hora y los permisos revocables de hasta diez
minutos. El modo de laboratorio sigue separado.

Antes de activar, desplegar la web y la API con la integración apagada.
El consentimiento debe mencionar el catálogo completo de productos activos
con existencias y las consultas por nombre y código. Una pantalla anterior
que omita la confirmación del alcance ampliado no puede autorizarlo.
Probar listado y búsqueda de hasta 25 filas por página, consulta exacta,
auditoría, revocación y cierre. El tope por página permite recorrer todo
el catálogo en varias consultas. No habilitar en producción.

## Resultado de la primera ventana de cinco variantes

El responsable aprobó el piloto de solo lectura y la selección automática.
El 20 de diciembre de 2026 se verificaron cinco lecturas por código exacto
en ChatGPT privado. Coincidieron código, nombre, cantidad y precio. La
muestra no incluyó precios en revisión. Tras caducar el permiso, ChatGPT
pidió reconectar y la auditoría siguió en cinco lecturas. El 21 de diciembre,
después del corte, ambas rutas de descubrimiento, el canje y el recurso
MCP devolvieron 404. La salud y disponibilidad de la API devolvieron 200.
En otra ventana de cinco códigos se revocó el permiso desde Mi cuenta
menos de un minuto después de la conexión. El complemento rechazó la
misma consulta antes del cierre de sesión. La auditoría solo registró
la lectura previa. Se retiraron los tres parámetros privados de Render
y se volvió a verificar el bloqueo del MCP.
La evidencia detallada se conserva fuera de Git. Producción permanece
bloqueada y el laboratorio solo admite datos sintéticos.
Se conserva [ADR-026](../decisions/ADR-026-mcp.md).

## Alcance preparado

La primera prueba se limita a `get_stock` por código exacto. Con una lista de
códigos, las funciones de listado y búsqueda desaparecen del servidor
OAuth. Invocarlas directamente tampoco permite leer productos.

| Pregunta | Herramienta | Límite |
| --- | --- | --- |
| ¿Cuánto queda de esta variante? | `get_stock` | Código exacto autorizado, distingue mayúsculas |
| ¿Qué productos están disponibles? | `get_available_products` | Solo en el ensayo de catálogo completo, hasta 25 por página |
| ¿Qué productos coinciden con este nombre o código? | `search_products` | Solo en el ensayo de catálogo completo, búsqueda parcial paginada |

Cada fila contiene código, nombre, cantidad total, precio de venta y aviso de
precio. Se suman existencias entre bodegas según el modelo de lectura de
Inventario. El catálogo solo devuelve productos activos con disponibilidad.
Una consulta vacía puede corresponder a una variante inexistente, inactiva o
sin unidades disponibles. No informar cero sin poder distinguir la causa.
Si el precio falta, varía o requiere revisión, comunicar el aviso. No
estimar precios ni inferir una moneda.

Un código fuera del alcance produce una página vacía sin consultar el
inventario. Si la respuesta de Inventario contiene otro código o más de un
producto, la lectura falla. La lista de códigos no se publica en el esquema.
La restricción se aplica a la variante completa. La cantidad corresponde
al total entre bodegas. Para una separación por sede se necesitaría otro
diseño. En el modo completo se puede recorrer todo el catálogo por páginas.

## Selección de las cinco variantes

El 20 de diciembre se verificó el proyecto, la rama principal, la base y el
rol previstos para staging. Se usó una transacción de solo lectura con
instantánea repetible. El filtro coincide con Inventario. Se eligieron
las primeras cinco variantes activas con al menos un saldo positivo,
ordenadas por código ascendente y luego por identificador. Solo se guardaron
los códigos, cifrados con la protección del usuario de Windows, en un archivo
privado ignorado por Git. Los códigos permanecen fijos hasta una nueva
decisión. Una variante que se agote no se reemplaza automáticamente.

Antes de una conexión operativa, confirmar en privado que staging es el
origen previsto y que los cinco códigos vigentes coinciden con la selección
conservada. Si faltan el archivo o su protección de Windows, detener la
preparación. Una nueva consulta de las primeras cinco filas podría cambiar
el alcance. No copiar el archivo a Render ni incluir la selección en los
registros de ejecución.

## Identidad y autorización

- El 20 de diciembre se creó y verificó el lector dedicado en staging.
  Con autorización posterior se emitió una invitación de un solo uso
  por 24 horas. El titular la usó dentro del plazo. Se verificaron la
  activación, la credencial vigente y el único permiso, `inventory.read`,
  sin roles ni invitaciones abiertas.
  La selección de cinco códigos limita el MCP. Una sesión interactiva
  del lector tendría acceso de lectura al inventario general.
- Antes de conectar, identificar al responsable y evitar compartir la
  contraseña. Tras la activación autorizada, verificar que la cuenta esté activa,
  tenga una credencial vigente y cuente únicamente con `inventory.read`
  entre los permisos efectivos. Revisar concesiones por rol, directas y
  denegaciones. El nombre de un rol por sí solo no prueba este alcance.
- El servidor requiere `MCP_CHATGPT_READER_ID` con un solo UUID v4 de
  usuario del entorno elegido. Esa variable se mantiene fuera del Git y
  del navegador. No crea la cuenta ni concede permisos. El laboratorio
  toma automáticamente el identificador de su lector ficticio.
- Para ensayos con selección explícita, `MCP_CHATGPT_PRODUCT_CODES` contiene
  una lista JSON de uno a cinco códigos únicos, por ejemplo `["MCP-1"]` en las
  pruebas. La ausencia o un error de formato deshabilita el acceso. El valor
  especial `synthetic-all` se admite solo en el entorno de prueba. El
  laboratorio lo establece para comprobar sus tres herramientas con datos
  ficticios. El cliente local con llave tiene autorización independiente y
  no debe conectarse al origen operativo.
- El usuario inicia sesión en el SGI y aprueba la conexión. ChatGPT recibe
  un permiso de lectura por un máximo de diez minutos, sin renovación
  automática. El servidor comprueba la sesión y los permisos al aprobar,
  al canjear el código, al recibir solicitudes y antes de entregar datos.
  Cuando detecta que una conexión ya no cumple los requisitos, la invalida.
- El alcance de cinco campos se aplica a las herramientas MCP. La sesión
  interactiva del SGI conserva el alcance propio de `inventory.read`.
  No entregar cookies, llaves de integración ni acceso a PostgreSQL al agente.
- Las consultas no cambian productos, saldos ni movimientos. El SGI mantiene
  la sesión y la auditoría técnica. Cada lectura registra actor, conexión,
  fecha, herramienta, página y número de filas. Si falla la auditoría, la
  herramienta no entrega el catálogo. No registrar consultas, resultados,
  credenciales, cookies ni códigos OAuth.

## Propuesta para staging

La versión de cinco códigos se probó y se cerró en staging. Activar el
lector o cambiar únicamente `MCP_CHATGPT_ENABLED` no habilita staging.
No se agregaron rutas ni cambios en la base de datos para esta etapa.

1. Revisar el cambio para API y web y preparar una revisión de retorno.
   Desplegar únicamente con autorización y con el MCP apagado. Comprobar
   que las rutas de descubrimiento devuelven 404 y que el SGI sigue operativo.
2. Verificar en privado el servicio, el destino Neon y la configuración TLS
   antes de proponer una ventana. No cambiar la conexión compartida del SGI
   para habilitar el piloto. Si es incompatible, detener la apertura.
   Mantener una instancia porque las autorizaciones residen en memoria.
3. Ensayar localmente con datos ficticios. Verificar rechazo por destino
   incorrecto, otro lector, permisos ampliados, código ajeno, reinicio
   con un token anterior y vencimiento durante una consulta. Comprobar que
   solo se anuncia `get_stock` y que se conservan intactos los saldos
   y movimientos. Revisar los registros de la API y del proxy.
4. Antes de desplegar, someter el cambio y su reversión a revisión.
   El despliegue, la apertura de la ventana y la entrega de datos
   reales a ChatGPT requieren autorización expresa.

### Condiciones para una ventana autorizada

La API de staging usa `NODE_ENV=production`. El modo restringido requiere
el origen de Render del servicio API de [ADR-014](../decisions/ADR-014-staging-custom-domains.md),
el emisor HTTPS de staging y el dominio web principal en primera posición.
Se admite como segundo origen del SGI solo el respaldo de Render de la web.
Únicamente el dominio principal puede enviar el consentimiento. El servidor
rechaza una llave MCP local configurada. El piloto desplegado exige
exactamente cinco códigos distintos. La ampliación local se describe al
inicio de esta guía. No cambiar las variables del laboratorio.

Además del lector, los códigos y la habilitación explícita, la API requiere
`MCP_CHATGPT_STAGING_WINDOW`, un objeto JSON privado con tres campos.

| Campo | Comprobación |
| --- | --- |
| `databaseHost` | Host exacto del proyecto Neon de staging verificado por separado. La base y el rol deben coincidir con el [destino documentado](../deployment/render-neon-staging-pilot.md). |
| `startsAt` | Inicio absoluto en UTC con sufijo Z, incluido. |
| `endsAt` | Fin absoluto en UTC con sufijo Z, excluido, como máximo una hora después del inicio. |

La URL PostgreSQL exige `sslmode=verify-full`. Solo se aceptan como
parámetros adicionales `channel_binding=require` y `schema=public`.
No se admiten parámetros repetidos. El nombre del host o el formato de
la URL por sí solos no acreditan que el entorno sea el correcto.

El código de autorización dura hasta un minuto. El token dura hasta diez
minutos y se acorta al tiempo restante en segundos completos. Al terminar
la ventana se oculta el descubrimiento y se rechaza el acceso, incluso
si el proceso se reinicia. Una revocación dentro de la ventana debe
producir 401 al reutilizar el token. Fuera de la ventana se espera 404.

Para cerrar antes de tiempo, revocar en **Mi cuenta**, verificar el rechazo
y desactivar `MCP_CHATGPT_ENABLED`. Retirar los parámetros privados del piloto
en el cierre autorizado. Si una revisión falla, volver a la revisión
anterior de API y web y comprobar disponibilidad y cierre del MCP.

## Decisiones antes de la primera consulta desde ChatGPT

**REQUIRES_HUMAN_APPROVAL.** Registrar en privado el responsable, la cuenta
del SGI, la cuenta o espacio de ChatGPT, el origen exacto del inventario,
el destinatario de los cinco campos, la referencia a la selección, la hora de
inicio y corte, y quién puede revocar. No guardar identificadores reales
en este documento.

1. Confirmar la vigencia de los saldos con el responsable. Comprobar la
   activación por el titular, la custodia del lector y el alcance de su
   sesión interactiva. Si el enlace vence o se pierde, solicitar aprobación
   antes de regenerarlo. Mantener separadas
   las cuentas de administración y lectura.
2. Revisar y aprobar el diseño del acceso operativo dentro del SGI, la
   disponibilidad, el origen HTTPS, el tratamiento de registros y la
   revocación. Conservar la separación del laboratorio. No apuntar el
   túnel temporal, las llaves de ensayo ni el servicio suspendido a la
   base real. El estado de autorización actual reside en un solo proceso.
3. Verificar por separado cualquier alta de cuenta o concesión necesaria,
   el despliegue y su reversión. Las modificaciones en staging requieren
   autorización propia. Ensayar el cierre aun si se pierde la sesión del
   operador. Comprobar un 401 después de revocar y el bloqueo del acceso
   al terminar la ventana.
4. Con el alcance aprobado, cotejar en privado contra la pantalla del SGI
   un código disponible, un caso de precio en revisión y una consulta
   vacía si existen. Anotar solo coincidencia o diferencia por campo y la
   hora de la lectura. Si cambia el stock entre consultas, repetir el
   cotejo antes de atribuir la diferencia al MCP.
5. Ante datos inesperados, una diferencia sin explicar o una falla de
   auditoría, revocar en **Mi cuenta**, cerrar sesión y desactivar la
   integración. No corregir inventario por MCP. Comprobar que una nueva
   consulta requiere autorización. Registrar el cierre aunque el ensayo
   haya resultado satisfactorio.
