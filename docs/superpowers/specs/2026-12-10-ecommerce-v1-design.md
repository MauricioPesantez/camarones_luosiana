# Ecommerce v1 (camaroneslouisiana.com) — diseño

Fecha: 2026-12-10 · Estado: borrador para aprobación

## Intención

Que un cliente arme su pedido en `camaroneslouisiana.com` sin escribirle a nadie, y que ese pedido llegue al POS ya cargado. Hoy el cliente escribe por WhatsApp en texto libre, el operador lo transcribe y se lo manda al bot. La prioridad del dueño: **que crear órdenes sea mucho más rápido.**

El filtro humano se mantiene: un pedido web no se cocina hasta que el operador habló con el cliente por el WhatsApp del local y lo aprobó. Aprobar cuesta un mensaje: `ok 123`.

Referencias:

- Boceto de pantallas: [Flujo de compra del ecommerce](https://claude.ai/artifact/2VRBPBCo2Xu1PGSdmWFSBN). Esta spec manda sobre el boceto donde difieran (ver _Cambios al boceto_).
- Sitio revisado como referencia: elzammariscos.com (plataforma Clickeame), 2026-12-10.
- Seguimiento en vivo: `2026-12-07-seguimiento-delivery-design.md` (no es parte de esta v1).

## Decisiones tomadas

| Tema                         | Decisión                                                                                                                                                                            | Por qué                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Construir o alquilar         | Construir. No se evalúa alquilar.                                                                                                                                                   | Una plataforma externa duplica menú y POS.                                                                |
| Dominios                     | Ecommerce en `camaroneslouisiana.com` y `www.`; POS pasa a `app.camaroneslouisiana.com`. Dos repos, dos apps de Amplify.                                                            | Separar superficie pública del POS: cookies solo de host, WAF y límites propios.                          |
| Base de datos                | El ecommerce **no** tiene `DATABASE_URL`. Todo pasa por una API pública pequeña del POS.                                                                                            | El repo público nunca puede tocar la base.                                                                |
| Precios                      | El POS recalcula todo: productos del catálogo y envío. El navegador manda solo producto + cantidad + datos de entrega.                                                              | Backend calcula, front presenta.                                                                          |
| Envío                        | La **misma tabla por rangos de km** que se cobra hoy, con km por carretera de **Google Routes**, consultado desde el servidor.                                                      | El cliente no nota cambio de precio.                                                                      |
| Tabla de envío               | Editable por el admin en el POS (rangos de km, precio de cada rango y distancia máxima).                                                                                            | Cambia con el combustible y los motorizados; no debe requerir un deploy.                                  |
| Pago v1                      | Efectivo y transferencia, **para todos** los clientes, nuevos o no. Tarjeta (Payphone) después.                                                                                     | El dueño acepta el riesgo del efectivo; el filtro es la confirmación por WhatsApp.                        |
| Cuentas bancarias            | No salen del POS ni de la web. Si es transferencia, el operador manda la **respuesta rápida** que ya tiene guardada en el WhatsApp Business del local.                              | Ya existe y funciona; el POS no necesita guardar cuentas.                                                 |
| Fotos de productos           | Las saca el dueño y las sube desde el POS al mismo almacenamiento S3 de los comprobantes.                                                                                           | Reusar lo que ya está configurado.                                                                        |
| Cuentas de cliente           | No. Pedido como invitado; direcciones recordadas en el navegador.                                                                                                                   | Menos fricción, nada que proteger.                                                                        |
| Confirmación                 | El pedido entra "por confirmar". El bot avisa al número del local; el operador confirma con el cliente desde el WhatsApp Business del local y aprueba respondiendo al bot `ok 123`. | Filtro humano barato contra pedidos falsos; prueba que el cliente contesta antes de gastar comida y moto. |
| Comprobante de transferencia | El cliente lo manda por WhatsApp, al mismo chat donde le confirmaron. No se sube en la web.                                                                                         | Es la costumbre; salir a la app del banco y volver a la web es donde se pierde gente.                     |
| Número del local             | WhatsApp Business **sin API**. Nada sale de él automáticamente: lo que se envía lo manda una persona.                                                                               | El bot (OpenWA) es un número aparte; automatizar el del local arriesga baneo.                             |

## Flujo del cliente

1. **Menú** — categorías, buscador, tarjetas con foto. El "+" agrega directo cuando el producto no tiene opciones; tocar la tarjeta abre el detalle (cantidad, picante, nota). Barra fija abajo: "N · $total · Ver carrito".
2. **Carrito** — cambiar cantidades, eliminar, "Continuar". El envío dice "se calcula con tu ubicación".
3. **Tus datos** — nombre y teléfono (obligatorios). El teléfono no se usa para buscar datos de nadie.
4. **Entrega**
   - _Para retirar_: salta a Resumen.
   - _Domicilio_: mapa con **pin fijo al centro**; el cliente mueve el mapa. Al soltar, el POS devuelve el envío (ver _Envío_). Después, "Detalles de la entrega": calle principal, secundaria o referencia, piso/casa, indicaciones al motorizado. Las direcciones se guardan en el navegador ("Casa", "Trabajo").
   - Sin permiso de ubicación: el cliente busca o mueve el mapa a mano. No hay camino por WhatsApp en la v1: el pedido web siempre lleva coordenadas.
5. **Pago** — efectivo o transferencia. En transferencia la web **no** muestra la cuenta: dice "te mandamos los datos por WhatsApp al confirmar".
6. **Resumen** — productos, envío, total, nota para el local, "Quiero factura" (campos según `2026-12-09-facturacion-sri-aws-design.md`). Botón "Enviar pedido".
7. **Recibido** — "Pedido #123 recibido. Te escribiremos por WhatsApp desde el número del local para confirmarlo." Muestra ese número para que el cliente lo reconozca.

Local cerrado: el menú se ve, pero "Enviar pedido" queda desactivado con el horario de atención.

## Flujo del operador

1. El cliente envía. El POS crea la orden en estado **`por_confirmar`**: no imprime, no descuenta stock, no se publica en el grupo, no pide moto, no entra a caja.
2. En la misma transacción, el POS encola una salida al **chat del operador** (el mismo destino que usa `registrarResumenCierre` en `lib/whatsapp-salidas.ts:230`):

   ```
   🛒 Pedido web #123 · Carolina · 0987654321
   2× combo simple natural
   Domicilio · envío $2.50 (5,2 km) · TOTAL $14.50 · efectivo
   Confirmar con el cliente: https://wa.me/593987654321?text=…
   Responde: ok 123   ·   no 123 motivo
   ```

3. El operador toca el enlace `wa.me`. Se abre el chat con el cliente en el WhatsApp Business del local, con el mensaje ya escrito (resumen, total y pedido de confirmación; texto en _Mensaje al cliente_). Lo envía. Si es transferencia, enseguida manda la respuesta rápida con las cuentas que ya tiene guardada.
4. El cliente responde (y en transferencia manda el comprobante).
5. El operador le escribe al bot `ok 123`. La orden pasa a `pendiente` y sigue el camino de siempre: impresión en cocina, publicación en el grupo, aviso de moto. El bot contesta "✅ #123 aprobado".
6. Si el cliente no contesta o es falso: `no 123 no contesta`. La orden queda `cancelada` con ese motivo.

El operador no entra al POS en ningún paso. El POS también muestra los pedidos `por_confirmar` con botones Aprobar y Rechazar, por si el bot está caído. No hay temporizador ni recordatorio: un pedido queda `por_confirmar` hasta que el operador decide.

### Mensaje al cliente

Texto que arma el enlace `wa.me` (elegido por el dueño el 2026-12-10). No lleva cuentas bancarias. Los `*` son negrita de WhatsApp. Una línea por producto; la nota del producto va entre paréntesis.

**Domicilio en efectivo (A)**

```
Hola {nombre} 👋, somos *Camarones Louisiana*. Recibimos tu pedido *#{numero}*:
• {cantidad}× {producto}
Envío ${envio} · *Total ${total}* (efectivo)
📍 {direccion}
¿Lo confirmas? Responde *SÍ* y lo preparamos.
Si deseas agregar algo más, cambiar algo o tienes alguna pregunta, escríbenos por aquí.
```

**Domicilio por transferencia (C)** — igual que A, con `(transferencia)` en la línea del total, y el cierre cambia por:

```
Elegiste *transferencia*: en el siguiente mensaje te mando las cuentas. Cuando transfieras, envíanos aquí la foto del comprobante y despachamos tu pedido.
Si deseas agregar algo más, cambiar algo o tienes alguna pregunta, escríbenos por aquí.
```

**Para retirar (D)**

```
Hola {nombre} 👋, recibimos tu pedido *#{numero}* para retirar en *Camarones Louisiana*:
• {cantidad}× {producto}
*Total: ${total}*
Confírmanos con *SÍ* y te avisamos cuando esté listo para que pases.
Si deseas agregar algo más, cambiar algo o tienes alguna pregunta, escríbenos por aquí.
```

Si el cliente agrega o cambia algo, el operador corrige la orden en el POS **antes** del `ok 123`; el POS recalcula el total. Una orden `por_confirmar` tiene que poder editarse.

### Comandos `ok` / `no` en el webhook

- Solo se aceptan desde los IDs de `WHATSAPP_OPERATOR_IDS`, igual que los pedidos (`lib/whatsapp-webhook.ts:137`).
- Se evalúan antes de interpretar el texto como pedido, junto a la regla de respuestas numéricas (`lib/whatsapp-ingreso.ts:172`). Formato: `^(ok|no)\s+#?(\d+)(\s+.*)?$`, sin importar mayúsculas. No choca con los pedidos, que empiezan con "Domicilio" o "Para retirar".
- `123` es `numeroDiario` de **hoy** (`@@unique([fechaNumeroDiario, numeroDiario])`). Solo actúa sobre una orden `por_confirmar`; cualquier otro caso responde "No hay pedido web #123 por confirmar" y no toca nada.
- Idempotente: un `ok 123` repetido (reintento del gateway o doble envío) no aprueba dos veces; la transición usa `updateMany where estado = 'por_confirmar'`, como hace la aprobación por stock.
- **`ok` aprueba, no cobra.** En transferencia el operador aprueba después de ver el comprobante, pero el cobro se registra como hoy. No se mezcla con caja ni con la liquidación del motorizado.
- Al aprobar, las salidas se generan con `salidasDeOrdenAceptada` (no depende de que la orden haya nacido de un mensaje de WhatsApp). Si falta stock, la orden pasa a `pendiente_aprobacion_stock` en vez de `pendiente`, y sigue el flujo de aprobación por stock que ya existe.
- Quién queda como aprobador: el usuario del operador digital, en `historialOrden`.

## Envío

- `POST /api/public/envio` con `lat, lng` → `{ km, costo }` o `{ fueraDeZona: true }` o `{ porConfirmar: true }`.
- Distancia: Google Routes (en auto) desde el local hasta el punto. La llave vive solo en el servidor del POS.
- Precio: la tabla de rangos que el admin edita en el POS (la carga inicial la manda el dueño). Más allá de la distancia máxima: "fuera de zona", no se puede enviar el pedido a domicilio.
- Si Google falla o no responde: `porConfirmar`. El pedido se puede enviar; el mensaje del bot dice "envío POR CONFIRMAR" y el operador lo fija antes de aprobar.
- Al crear la orden, el POS **vuelve a calcular** el envío con las coordenadas recibidas; el número que mostró la web no se acepta tal cual.
- Cache de distancia por coordenada redondeada (unos 50 m) para no pagar dos veces la misma consulta mientras el cliente mueve el mapa.

## API pública del POS

Todo bajo `/api/public/*`, sin sesión, con límite de peticiones por IP.

| Ruta                       | Qué hace                                                                       | Notas                                                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/public/menu`     | Categorías y productos visibles con precio e imagen; si el local está abierto. | Cacheada (revalidate); no despierta la base en cada visita. Nada de stock, costos ni datos internos.                             |
| `POST /api/public/envio`   | Cotiza el envío.                                                               | Límite estricto: cada llamada cuesta en Google.                                                                                  |
| `POST /api/public/pedidos` | Crea la orden `por_confirmar`.                                                 | `idempotencyKey` del cliente; precios del catálogo; envío recalculado; valida horario, zona y teléfono. Responde `numeroDiario`. |

La creación reutiliza `registrarOrden` (`lib/order-creation.ts:440`), que ya ignora el precio enviado y usa el del catálogo.

## Cambios al modelo de datos

- `Orden.estado`: nuevo valor `por_confirmar`. Hay que revisar cada consulta que filtra por estado (cocina, caja, reportes, cuadre) para que una orden `por_confirmar` no aparezca como venta ni como pendiente de cocina.
- `Orden.origen` (nuevo, `"pos" | "whatsapp" | "web"`): para reportes y para la pantalla de pendientes web. Hoy no existe un campo así.
- `Orden.coordenadas` (lat/lng) o `ubicacionUrl` generado desde ellas, el formato que ya produce el POS en `lib/whatsapp-mensajes.ts:54`.
- `Producto.imagenKey` (nuevo): hoy los productos no tienen imagen. El admin la sube desde el POS al bucket de `S3_BUCKET` (`lib/storage.ts`), bajo un prefijo propio (`productos/`). Ojo: los comprobantes son privados y se leen con enlaces firmados (`getSignedReadUrl`); las fotos del menú tienen que ser públicas y cacheables. Abrir lectura pública **solo** del prefijo `productos/`, nunca del bucket entero.
- `TarifaEnvio` (nueva): rangos `desdeKm`, `hastaKm`, `costo`, más la distancia máxima. Pantalla de admin para editarla.
- Creador de la orden web: el usuario digital del bot (`WHATSAPP_OPERATOR_USER_ID`); la orden se distingue con `Orden.origen = 'web'`.
- `Producto.enWeb`: el admin elige qué productos salen en la web.
- "Local abierto" = hay caja abierta.
- Detalle de implementación del lado POS: `docs/superpowers/plans/2026-12-10-ecommerce-v1-pos.md`.
- `numeroDiario` se asigna al crear, porque el `ok 123` lo necesita. Un pedido web rechazado deja un hueco en la numeración del día; se acepta.

## Seguridad y abuso

- El ecommerce no tiene secretos ni base. Si lo comprometen, solo puede llamar a la API pública como cualquiera.
- Límites por IP en las tres rutas; más estrictos en `pedidos` y `envio`.
- Un pedido falso cuesta un `no 123`: no imprime, no gasta stock, no pide moto.
- La API pública nunca devuelve cuentas bancarias, cédulas ni datos de otros clientes. Las cuentas solo viajan en el mensaje que envía el operador.
- Cookies del POS solo de host (`app.`), nunca `Domain=.camaroneslouisiana.com`.

## Cambios al boceto

- Ubicación: pin fijo con mapa que se mueve (en el boceto el pin se arrastra).
- Sin "Prefiero enviar mi ubicación por WhatsApp" en la v1.
- La confirmación ya no abre WhatsApp desde el teléfono del cliente con un mensaje armado: el pedido llega al POS y el local le escribe.
- Pantalla "Detalles de la entrega" nueva.
- Correo solo si pide factura.

## Pendientes antes de construir

1. **Tabla de envío** y distancia máxima: el dueño la manda, a más tardar al construir. Es la carga inicial de `TarifaEnvio`.

## Sin verificar

- Verificado por el dueño el 2026-12-10: un enlace `wa.me` de 924 caracteres (emojis, tildes, saltos de línea, negritas) abrió bien. Falta probar uno de pedido grande (unos 2.000 caracteres o más); si WhatsApp lo corta, resumir los productos en el texto.
- Precio y cuota gratis actual de Google Routes.
- Si OpenWA manda en el webhook a qué mensaje se responde (habilitaría un `ok` sin número más adelante).

## No objetivos (v1)

- Pago con tarjeta (Payphone).
- Seguimiento en vivo en la web (tiene su spec propia).
- Cuentas de cliente, historial "Mis pedidos", puntos o cupones.
- Pedidos programados.
- Que el cliente hable con el bot.
