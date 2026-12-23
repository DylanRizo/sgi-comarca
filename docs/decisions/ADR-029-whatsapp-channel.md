# ADR-029 — WhatsApp como canal del CRM

## Estado

**Etapa A: `ACCEPTED`** por el propietario el 2026-12-22, con la regla de números
de Nicaragua (decisión 4). **Etapas B y C: `PROPOSED`** —
`REQUIRES_HUMAN_APPROVAL`. Redactado el 2026-12-22 a pedido del propietario (CRM-5
de [ADR-027](ADR-027-crm-native.md)).

Para las etapas B y C no autoriza código, migraciones, rutas públicas, permisos,
cuentas de Meta, contratación de proveedores ni gastos. Commits, staging y
despliegues se autorizan aparte en todas las etapas.

`docs/project-brief.md` §7 excluye WhatsApp Business API de V1. Esa exclusión
sigue vigente. Aprobar la etapa A no la modifica; aprobar la etapa B sí.

## Contexto

- Parte de las ventas se conversa por WhatsApp. El CRM guarda el número como punto
  de contacto y permite anotar a mano una interacción de tipo `WHATSAPP`, pero no
  abre la conversación ni la recibe.
- Los teléfonos se guardan normalizados a dígitos **sin inferir el país**. La
  decisión 4 afecta solo al enlace, no a lo guardado ni a la búsqueda de duplicados.
- `crm_interactions` es inmutable: no puede contener texto que deba eliminarse
  después.
- El SGI no tiene cron, colas ni almacenamiento de archivos, y su API de staging
  se suspende por inactividad ([ADR-013](ADR-013-free-staging-pilot.md)).

## Decisiones del propietario (2026-12-22)

1. **Por etapas**, empezando por el enlace `wa.me`.
2. **Número actual en coexistencia**: el mismo número seguiría en la app WhatsApp
   Business del teléfono y en el SGI.
3. **Texto con plazo limitado**: 90 días, ajustable. En la ficha queda solo el
   resumen de la interacción, sin fotos ni audios.
4. **Etapa A aprobada, y ocho dígitos son un número de Nicaragua**: «de momento solo
   vendo a Nicaragua». Si se vende a otro país, la regla se revisa.

## Etapas

| Etapa | Qué permite | Costo de Meta | Ruta pública | Migración |
|---|---|---|---|---|
| A | Abrir el chat desde la ficha y anotar la interacción | Ninguno | No | No |
| B | Recibir y responder desde el SGI | Por mensaje, tras el cupo gratuito | Sí | Sí |
| C | Iniciar conversaciones con plantillas de servicio y consentimiento registrado | Por mensaje | La de B | Sí |

## Etapa A — «Abrir en WhatsApp»

- En la ficha, cada contacto de tipo `WHATSAPP` ofrece un enlace
  `https://wa.me/<número>`. Un contacto de tipo teléfono no lo ofrece: tener
  teléfono no implica usar WhatsApp.
- `wa.me` exige el número completo en formato internacional, sin ceros iniciales,
  signos ni separadores [F1]. El enlace aparece si el valor tiene ocho dígitos (se
  antepone 505, decisión 4), si sus dígitos son 505 seguidos de ocho, o si se
  escribió con `+` y otro código de país. En otro caso no hay enlace y la ficha pide
  agregar el número completo.
- Sin texto prellenado: el enlace no lleva nombre, producto ni monto.
- Se abre en otra pestaña con `noopener noreferrer`. Al volver, la ficha ofrece el
  formulario de interacción existente. El SGI no registra nada por sí solo, porque
  no puede saber si se envió un mensaje.
- `crm.read` ya permite ver el contacto y basta para abrir el enlace; anotar exige
  `crm.manage`, como hoy.
- Si alguien pide no ser contactado, se retira su contacto de WhatsApp con el flujo
  actual y se deja una nota. Meta obliga a respetar esa solicitud también fuera de
  la API [F2].

## Etapa B — Recibir y responder

### Primer filtro: la coexistencia depende de un tercero

La decisión del propietario tiene un requisito que hay que resolver antes de
escribir código. Según Meta [F3], solo un **Solution Partner** o un **Tech
Provider** puede registrar un número que ya usa la app WhatsApp Business.

| Vía | Implica |
|---|---|
| Contratar un Solution Partner | Tarifa propia por confirmar y un tercero más con acceso a las conversaciones |
| Que el negocio se registre como Tech Provider | Verificación del negocio, política de privacidad publicada y revisión de la aplicación con videos [F4]. Meta describe esa figura para atender a otros negocios; **falta confirmar que la acepte para uso propio** |
| Número nuevo sin coexistencia | No exige socio, pero contradice la decisión 2 y requiere una decisión nueva |

Si ninguna de las dos primeras vías resulta aceptable, la etapa B se detiene y
vuelve al propietario. No se cambia a un número nuevo por cuenta propia.

Efectos sobre el teléfono actual que hay que aceptar de antemano [F3]:

- se desactivan las listas de difusión, los mensajes temporales, los de una sola
  visualización y la ubicación en tiempo real en los chats individuales;
- se desvinculan todos los dispositivos. **WhatsApp para Windows no es
  compatible** y no podrá volver a vincularse;
- los grupos y las llamadas siguen en el teléfono y no llegan al SGI;
- si el teléfono principal pasa unos 14 días inactivo, Meta desconecta la API;
- el negocio puede desconectarse desde la propia app.

### Datos que llegarían sin pedirlos

- **Contactos del teléfono.** Al registrar el número hay que sincronizar en 24
  horas; si no, el registro se anula [F3]. Los contactos de la agenda llegan al
  webhook, y también sus cambios futuros. El SGI los **descarta al recibirlos**,
  sin guardarlos ni registrarlos. Nunca crean fichas.
- **Historial.** Puede abarcar seis meses. La app permite no compartirlo, y así se
  haría. Si llegara de todos modos, se descarta: importar conversaciones previas
  contradice el criterio de no reconstruir relaciones históricas.
- **Todos los chats individuales del número**, incluidos los personales. La etapa B
  exige que el número sea exclusivamente comercial (pendiente 4).

### Ruta pública

Requiere aprobación expresa: sería la primera ruta pública que recibe datos
personales de clientes.

- `GET` y `POST /api/v1/whatsapp/webhook`, con `PublicRoute` y
  `ServerToServerRoute`, validación exacta de Host y HTTPS.
- `GET` responde el reto solo si el token de verificación coincide [F5].
- `POST` valida `X-Hub-Signature-256` (HMAC-SHA256 con el secreto de la
  aplicación) sobre los **bytes recibidos**, en tiempo constante y antes de
  interpretar el JSON. Exige conservar el cuerpo sin procesar solo en esa ruta.
- Límite de 3 MB, el máximo de Meta [F6], solo en esa ruta; las demás conservan
  100 kB. Una firma inválida responde `401` sin registrar el contenido.
- También se comprueba que el identificador del número sea el configurado.
- Responde `200` **después** de guardar. Meta reintenta de inmediato y unas pocas
  veces más durante siete días, y no ofrece recuperar notificaciones pasadas
  [F5]. Los tipos no compatibles se aceptan y descartan para no provocar
  reintentos inútiles.
- Cada mensaje es único por su identificador de WhatsApp. El orden de llegada no
  se da por garantizado.
- La API debe estar siempre activa. Con la suspensión del plan gratuito, los
  mensajes llegarían tarde o podrían perderse.

### Identidad

- Meta puede **omitir el teléfono** de quien adopte un nombre de usuario. Siempre
  entrega un identificador propio de la relación entre la persona y el negocio,
  con prefijo de país y hasta 128 caracteres, que **cambia si la persona cambia de
  número** [F7].
- La conversación se identifica por ese valor; el teléfono es opcional. El aviso
  de cambio de identificador actualiza la conversación y conserva el anterior.
- Una conversación nueva queda «sin ficha». Si su teléfono coincide exactamente con
  un contacto activo, el SGI **sugiere** la ficha; una persona la vincula o crea
  otra. Nada se vincula ni se crea automáticamente.

### Datos y retención

Tablas nuevas del CRM, separadas de `crm_interactions`:

| Tabla | Contenido |
|---|---|
| `crm_whatsapp_conversations` | Identificador de la persona, teléfono opcional, ficha opcional, responsable, fin de la ventana de 24 horas |
| `crm_whatsapp_messages` | Identificador único, dirección, origen (SGI o app), tipo, texto, vencimiento del texto, estado de entrega, autor |

- El texto vence a los 90 días de cada mensaje. Desde ese instante ninguna consulta
  lo devuelve, aunque aún no se haya purgado.
- Purga sin cron: cada recepción elimina un lote acotado de textos vencidos, y un
  comando de operador, con simulación previa, elimina el resto. Se conservan la
  fecha, la dirección y el estado.
- Un trigger permite un único cambio del texto: eliminarlo, por vencimiento o por
  una solicitud registrada con motivo. Nunca se edita.
- De fotos, audios, documentos y ubicaciones se guarda solo el tipo. El SGI no
  descarga archivos: se ven en el teléfono.
- El resumen permanente lo escribe una persona como interacción de tipo
  `WHATSAPP`. El SGI no copia mensajes a la ficha.
- Los respaldos y el historial de la base conservan el texto más allá de 90 días.
  El plazo real es 90 días más la retención de respaldos, que está pendiente en el
  proyecto.
- Ni los logs ni la auditoría contienen texto, teléfonos o identificadores de
  WhatsApp.

### Envío

- Solo una persona, con un permiso nuevo `crm.whatsapp.send` declarado **sin
  grant**. Leer conversaciones usa `crm.read` (pendiente 7).
- Solo respuestas dentro de la ventana de 24 horas desde el último mensaje de la
  persona [F2]. La valida el servidor; la interfaz muestra el tiempo restante.
- Idempotente. El mensaje se guarda como pendiente, se llama a Meta fuera de la
  transacción y después se guarda el resultado. Si la respuesta se pierde, queda
  **«sin confirmar» y nunca se reenvía solo**: el estado se concilia con la
  notificación de Meta, que devuelve la referencia interna enviada [F8].
- Un agente mediante MCP no puede enviar mensajes. Cambiarlo exige otra decisión.
- El token y el secreto de Meta viven solo en variables del servidor.
- Los mensajes que el equipo envíe desde la app llegan como copia y se muestran
  como tales [F3].
- Algunos mensajes no llegan completos al SGI, por ejemplo los de personas que
  usan un dispositivo vinculado no compatible [F3]. La interfaz lo indica y remite
  al teléfono, que sigue siendo la referencia.

### Costo

- Desde el 1 de octubre de 2026 Meta cobra cada respuesta entregada por la API,
  con **1 000 gratuitas al mes por número**, sin acumulación. Sin método de pago
  registrado, deja de entregar al agotarlas [F9].
- Lo enviado desde la app sigue siendo gratuito [F3]. Meta cobra solo mensajes del
  negocio hacia las personas, no los recibidos [F9].
- Nicaragua pertenece a la región «Rest of Latin America» [F9]. Varias fuentes
  externas indican USD 0.0113 por respuesta adicional: unos USD 11.30 por cada
  1 000. **No se pudo abrir la tarifa oficial**; hay que confirmarla.
- El SGI aplica un tope mensual configurable y bloquea el envío al alcanzarlo.
  Propuesta inicial: 1 000, para no salir del cupo gratuito.
- Se suman la API siempre activa y la tarifa del socio, si lo hay. El presupuesto
  objetivo del proyecto es de USD 15 al mes.

### Condiciones para empezar

Todas: etapa A en uso con una necesidad medida (por ejemplo, conversaciones
semanales y tiempo de respuesta), vía de coexistencia confirmada por escrito,
costo total aprobado, API siempre activa, revisión legal terminada y ruta pública
aprobada.

## Etapa C — Plantillas con consentimiento

Fuera de la ventana de 24 horas solo se permiten plantillas aprobadas por Meta, y
solo a quien dio su número o nombre de usuario y aceptó recibir mensajes [F2].

- Registro de consentimiento por persona, append-only: finalidad, medio, fecha,
  quién lo registró, y su revocación. Sin consentimiento vigente no se envía.
- Se empieza únicamente con plantillas de servicio (por ejemplo, avisar que llegó
  un producto de la lista de espera), una persona a la vez.
- Una solicitud de baja revoca de inmediato el consentimiento y bloquea envíos.
- **Fuera de este ADR**: campañas, envíos a segmentos y plantillas de marketing.

## Protección de datos personales

La Ley 787 de Nicaragua y su reglamento (Decreto 36-2012) contienen obligaciones
que alcanzan a todo el directorio del CRM, no solo a WhatsApp. **Este ADR no
interpreta la ley.** Se piden respuestas de un abogado antes de la etapa B, y
conviene tenerlas antes de cargar fichas reales:

| Tema | Referencia [F10] |
|---|---|
| Consentimiento, sus excepciones y el consentimiento tácito | Ley, arts. 6 y 9; reglamento, arts. 5 a 8 |
| Aviso previo sobre finalidad, destinatarios y derechos | Ley, art. 7 |
| Supresión a solicitud, con plazo de cinco días hábiles, y terminada la relación contractual. **Hoy el CRM solo archiva: no puede suprimir** | Ley, arts. 10 y 19 |
| Cesión a terceros y transferencia a otros países: servidores, Meta y un posible socio | Ley, arts. 13 a 15 |
| Inscripción del fichero de datos y vigencia práctica del registro | Ley, art. 22 |
| Conservación de cinco años que mencionan algunos artículos frente a los 90 días propuestos | Ley, arts. 19 y 24 |
| Publicidad, oposición y baja | Ley, arts. 25 y 26 |

## Consecuencias

- La etapa A aporta valor inmediato con riesgo mínimo y permite medir si la API
  hace falta.
- La etapa B añade la primera entrada pública de datos personales, un proveedor
  externo, costo recurrente y vigilancia operativa.
- El SGI no será el archivo de WhatsApp: pasados 90 días, el historial solo existe
  en el teléfono.

## Alternativas descartadas

- **Automatizar WhatsApp Web o usar bibliotecas no oficiales**: expone el número a
  un bloqueo y carece de contrato y soporte.
- **Empezar por la API**: compromete costo y datos antes de medir la necesidad.
  Descartada por el propietario.
- **Guardar todo el historial de forma permanente**: acumula datos personales y
  dificulta atender una supresión. Descartada por el propietario.
- **Guardar los mensajes en `crm_interactions`**: su inmutabilidad impide aplicar
  un plazo.
- **Identificar por teléfono**: falla cuando Meta lo omite.
- **Respuestas con IA**: requieren su propia decisión.

## Decisiones pendientes (`REQUIRES_HUMAN_APPROVAL`)

Para la etapa A (resueltas el 2026-12-22, decisión 4):

1. Aprobar la etapa A: **aprobada**.
2. Si un número de ocho dígitos debe tratarse como nicaragüense: **sí**.

Para la etapa B:

3. Vía de coexistencia: contratar un socio, intentar el registro propio o
   reconsiderar un número nuevo.
4. Confirmar que el número es exclusivamente comercial, que ya usa la app WhatsApp
   Business y que se aceptan los efectos sobre el teléfono.
5. Aprobar la ruta pública y la sustitución parcial de project-brief §7.
6. Tope mensual de mensajes y presupuesto total.
7. Si leer conversaciones requiere un permiso distinto de `crm.read`.
8. Retención de respaldos y procedimiento de supresión a solicitud.
9. Revisión legal de las preguntas anteriores.

Para la etapa C:

10. Texto y medio del consentimiento, y plantillas iniciales.

## Gates

1. **Etapa A**: aprobación, implementación local y pruebas de formato de número,
   permisos, teclado y 390 px. Commits, PR y despliegue se autorizan aparte.
2. **Etapa B**: condiciones cumplidas y ADR actualizado con la vía elegida;
   después, implementación con un número de prueba de Meta y datos sintéticos.
   Pruebas mínimas: firma válida e inválida, cuerpo alterado, repetición,
   desorden, persona sin teléfono, cambio de identificador, vencimiento y purga,
   ventana de 24 horas, tope mensual y respuesta perdida. Conectar el número real
   es un gate propio con plan de desconexión.
3. **Etapa C**: decisión propia con la etapa B estable.

## Fuentes

Consultadas el 2026-12-22. Meta cambia estas reglas con frecuencia: se revalidan
antes de cada etapa.

| Ref. | Fuente | Lectura |
|---|---|---|
| F1 | [WhatsApp — Clic para chatear](https://faq.whatsapp.com/5913398998672934) | Extracto del buscador; página no accesible desde la sesión |
| F2 | [WhatsApp Business — Política de mensajería](https://whatsappbusiness.com/policy/), actualizada el 2026-09-23 | Página oficial |
| F3 | [Meta — Onboard WhatsApp Business app users](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users.md) | Página oficial |
| F4 | [Meta — Become a Tech Provider](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers.md) y [Partners](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/overview.md) | Página oficial |
| F5 | [Meta — Create a webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint.md) | Página oficial |
| F6 | [Meta — Webhooks overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview.md) | Página oficial |
| F7 | [Meta — Business-scoped user IDs](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids.md) | Página oficial |
| F8 | [Meta — Status messages webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status.md) (`biz_opaque_callback_data`) | Página oficial |
| F9 | [Meta — Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing.md) y [Service messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages.md) | Página oficial. La cifra de USD 0.0113 proviene de terceros, entre ellos [Calypso](https://www.calypso.so/whatsapp-api-pricing) |
| F10 | [Ley 787](https://nicaragua.justia.com/nacionales/leyes/ley-de-proteccion-de-datos-personales-mar-29-2012/gdoc) y [Decreto 36-2012](https://nicaragua.justia.com/nacionales/decretos-ejecutivos/reglamento-de-la-ley-no-787-ley-de-proteccion-de-datos-personales-oct-19-2012/gdoc) | Texto reproducido por Justia, no la edición oficial de La Gaceta |
