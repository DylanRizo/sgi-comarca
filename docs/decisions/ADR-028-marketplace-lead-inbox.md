# ADR-028 — Bandeja de interesados de Marketplace en el CRM

## Estado

`PROPOSED` — `REQUIRES_HUMAN_APPROVAL`. Redactado el 2026-12-22 a pedido del
propietario (CRM-5 de [ADR-027](ADR-027-crm-native.md)).

Es solo un documento. No autoriza código, migraciones, cambios en el bot, commits,
staging ni despliegues. Si se aprueba, enmienda
[ADR-024](ADR-024-marketplace-bot-monitoring-and-control.md); hasta entonces
ADR-024 rige sin cambios.

## Contexto

- El bot envía al SGI, en cada pulso saliente, una foto con los chats sin
  responder: cuenta, título del anuncio, etiqueta, fecha de inicio, última
  actividad y si nunca se respondió. No envía nombres, mensajes ni contactos de
  compradores, y ADR-024 y su guía lo exigen así.
- Esa lista se reemplaza en cada pulso, tiene un máximo de 50 filas y sus
  elementos **no tienen identificador**. No se puede saber quién atiende a un
  interesado, si terminó en una ficha ni cuántos se perdieron.
- El CRM ya tiene fichas, intereses, interacciones y oportunidades, pero alguien
  debe copiar el dato a mano desde el panel del bot.

## Decisión del propietario (2026-12-22)

La bandeja funciona **sin datos del comprador**. Llegan la cuenta, el anuncio, las
fechas y una referencia opaca del chat. El vendedor abre Messenger, conversa y
crea la ficha.

## Riesgo previo que esta propuesta no resuelve

Meta prohíbe acceder o recopilar datos de sus productos por medios automatizados
sin permiso previo, y su documentación indica que las API de la plataforma son la
única vía programática permitida salvo autorización escrita. También rechaza
automatizar acciones fuera de esas API [F1]. La API de conversaciones cubre
Páginas de Facebook y cuentas profesionales de Instagram [F2]; no se encontró una
API oficial para la bandeja de Marketplace de un perfil personal.

Por tanto:

- la automatización que el bot **ya realiza** (leer la bandeja y publicar) puede
  incumplir esas condiciones, y la consecuencia posible incluye perder las cuentas
  de venta;
- esta propuesta no la legitima. Reutiliza lo que el bot ya detecta y no añade
  datos de compradores, pero hace que el negocio dependa más de esa lectura;
- aceptar, reducir o eliminar ese riesgo es una decisión del propietario
  (pendiente 1) y precede a cualquier implementación.

## Decisión propuesta

### Entrada

- El pulso existente (`POST /api/v1/integrations/marketplace-bot/sync`) acepta una
  lista opcional y acotada de interesados. Conserva la llave
  `marketplace-bot.sync`, el límite de solicitudes y la conexión saliente. **No
  hay rutas públicas nuevas.** Un bot anterior que omita la lista sigue
  funcionando.
- Cada elemento contiene únicamente:

| Campo | Regla |
|---|---|
| `leadRef` | UUID aleatorio que genera el equipo del bot y conserva por chat. No se deriva del nombre, del perfil ni del identificador de Facebook, tampoco como hash |
| `account` | Cuenta que publicó el anuncio |
| `listingTitle` | Título del anuncio, recortado |
| `productCode` | Opcional: código del catálogo del SGI, solo si el bot ya lo conoce por haber publicado desde ese catálogo |
| `startedAt`, `lastActivityAt` | Fechas del chat |
| `awaitingReply` | Si espera respuesta según el último escaneo |

- La API valida contra esta lista cerrada. Cualquier otro campo se descarta sin
  guardarlo ni registrarlo, para que un error del bot no introduzca datos
  personales.
- El título del anuncio lo escribe el negocio, no el comprador.

### Persistencia y límites entre módulos

- Una tabla nueva del CRM, `crm_marketplace_leads`: instalación del bot,
  `leadRef`, los campos anteriores, estado, responsable, ficha vinculada, motivo
  de descarte, `version` optimista y marcas de tiempo. Única por instalación y
  `leadRef`; identidad inmutable y sin borrado, como el resto del CRM.
- `integrations` sigue siendo dueño del pulso. Dentro de su transacción llama a un
  escritor exportado por el CRM, el mismo patrón que `CrmSaleLinkWriter` en
  ventas. No escribe tablas `crm_*` por su cuenta.
- Repetir un pulso no duplica interesados. Un pulso atrasado no retrocede
  `lastActivityAt`.
- Que un interesado falte en un pulso **no** significa que se respondió: la lista
  está acotada. Solo cambia `awaitingReply` cuando el bot lo informa.
- La función está apagada por defecto con su propia bandera de entorno, separada
  del monitoreo y del control remoto.

### Estados

| Estado | Quién lo produce | Regla |
|---|---|---|
| Nuevo | El bot | Primer pulso con esa referencia |
| Tomado | Una persona | Queda como responsable; puede soltarlo |
| Convertido | Una persona | Definitivo; apunta a una ficha |
| Descartado | Una persona | Definitivo; motivo obligatorio |

El bot solo actualiza actividad. Nunca convierte, descarta, asigna ni reabre. Si
un chat cerrado vuelve a tener actividad, la fila lo muestra sin cambiar de
estado.

### Convertir en ficha

Lo hace una persona con `crm.manage`, en una sola transacción idempotente:

1. crea una ficha nueva, con el aviso de duplicados actual, o elige una existente;
2. si la persona lo confirma, anota el producto. `productCode` solo **propone** un
   producto activo con ese código exacto; el título nunca se usa para adivinar;
3. registra una interacción de tipo `MARKETPLACE` cuyo `external_ref` identifica
   al interesado, lo que impide registrarla dos veces;
4. marca el interesado como convertido.

Crear una oportunidad sigue siendo una acción aparte. Nada se vincula a ventas:
rige la decisión 1 de ADR-027.

### Permisos, auditoría e interfaz

- Sin permisos nuevos: `crm.read` consulta, `crm.manage` toma, convierte y
  descarta. El panel del bot conserva `sales.read` o `integrations.manage`.
- Se auditan tomar, soltar, convertir y descartar, con identificadores. Los pulsos
  no se auditan uno por uno, igual que hoy.
- Vista «Interesados» en el grupo Comercial: antigüedad, cuenta, anuncio,
  responsable y estado; accesible por teclado y usable a 390 px. Muestra la hora
  del último pulso y advierte cuando el bot está desconectado, para no presentar
  una lista vieja como actual.
- La analítica podría sumar interesados recibidos, convertidos, descartados por
  motivo y tiempo hasta tomarlos. Queda fuera del primer tramo.

### Fuera de alcance

Nombre, foto, perfil o mensajes del comprador; enlace directo al chat, porque
expondría su identificador; respuestas automáticas o asistidas por IA; fichas
creadas sin una persona; y cualquier comando nuevo hacia el bot.

## Requisito previo en el bot

El bot vive en otro repositorio, que no se revisó para este ADR. Antes de
implementar hay que comprobar allí que:

- puede reconocer el mismo chat entre escaneos y guardar su `leadRef` localmente;
- conoce el código del catálogo de cada anuncio, o se omite `productCode`;
- al reinstalarlo se conserva ese registro. Si se pierde, los chats reaparecen
  con otra referencia y una persona tendrá que descartar los repetidos.

Si no puede dar una referencia estable, la propuesta no es viable y se mantiene el
panel actual.

## Consecuencias

- Cada interesado tiene responsable y resultado, y se mide cuántos terminan en
  una ficha.
- El vendedor debe localizar el chat en Messenger por cuenta, anuncio y hora. Es
  más lento que ver el nombre; es el costo de no recopilarlo.
- La cobertura depende de los escaneos del bot: la bandeja no es un registro
  completo de los chats.
- Una migración aditiva y un cambio compatible en el contrato de sincronización.

## Alternativas descartadas

- **Enviar el nombre visible**: agiliza el reconocimiento, pero recopila datos
  personales de forma automatizada. Descartada por el propietario.
- **Crear fichas automáticamente**: llenaría el directorio de contactos sin
  nombre ni consentimiento.
- **Hash del identificador de Facebook como referencia**: sigue siendo un
  seudónimo derivado de la persona y puede revertirse probando identificadores.
- **Usar la foto actual sin tabla**: no permite asignar ni medir.
- **Vender desde una Página de Facebook con la API oficial**: es la vía permitida
  y puede reemplazar esta bandeja, pero cambia la operación comercial. Merece una
  evaluación propia (pendiente 2).

## Decisiones pendientes (`REQUIRES_HUMAN_APPROVAL`)

1. Aceptar, reducir o eliminar el riesgo de automatización con Meta descrito
   arriba.
2. Evaluar la venta desde una Página de Facebook como alternativa oficial.
3. Aprobar este ADR y la enmienda de ADR-024.
4. Motivos de descarte iniciales.
5. Si un interesado tomado y sin avance debe volver a «Nuevo» después de cierto
   tiempo (propuesto: no; solo se resalta su antigüedad).
6. Cuánto tiempo conservar interesados cerrados. No contienen datos del comprador,
   pero uno convertido queda asociado a una ficha.

## Gates

1. Aprobación del ADR y de la decisión pendiente 1.
2. Comprobación del requisito previo en el repositorio del bot.
3. Implementación local con datos sintéticos y pruebas de repetición, pulsos
   atrasados, campos no permitidos, concurrencia al tomar y permisos.
4. Autorización separada para commits, PR, respaldo y migración de staging,
   despliegue, actualización del bot y encendido de la bandera.

## Fuentes

Consultadas el 2026-12-22 en sus páginas oficiales.

| Ref. | Fuente | Qué respalda |
|---|---|---|
| F1 | [Meta — Automated Data Collection](https://developers.facebook.com/documentation/development/terms-and-policies/automated-data-collection.md), que cita la sección 3.2.3 de las Condiciones del servicio | Prohibición de acceso automatizado sin permiso previo y de automatizar acciones fuera de las API |
| F2 | [Meta — Conversations API](https://developers.facebook.com/documentation/business-messaging/messenger-platform/conversations.md) | Alcance limitado a Páginas y cuentas profesionales de Instagram |

La página de las Condiciones del servicio no pudo leerse directamente; el texto
proviene de la cita literal que hace F1.
