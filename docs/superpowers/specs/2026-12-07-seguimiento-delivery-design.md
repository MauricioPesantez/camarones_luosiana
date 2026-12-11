# Seguimiento del delivery en vivo — diseño

Fecha: 2026-12-07 · Estado: listo para aprobación

## Intención

El cliente de un pedido a domicilio quiere saber por dónde va su pedido. Hoy pregunta por WhatsApp y nadie en el local lo sabe. Queremos que el cliente abra un link y vea la moto moverse en un mapa, sin descargar nada.

Los motorizados son externos: el local manda el pedido a un coordinador de una base de motorizados y llega quien esté disponible. La base no tiene seguimiento propio. El motorizado navega con Google Maps o Waze en pantalla, así que una página web abierta en su teléfono no sirve: el navegador deja de leer el GPS cuando queda en segundo plano. Por eso el motorizado usa una app Android pequeña que manda el GPS en segundo plano y le abre el mapa para navegar.

Quién lleva cada pedido se resuelve con papel: junto a la comanda de domicilio se imprime un ticket aparte con un QR. Quien lo escanea lleva el pedido.

Primero se hace un piloto con 4 o 5 motorizados frecuentes, con un interruptor para prender y apagar la función.

## Objetivos

- **Ticket del motorizado.** Toda orden de domicilio imprime, después de su comanda y con corte propio, un ticket con un QR grande, el número de orden y el texto "MOTORIZADO — escanea para iniciar el viaje". La reimpresión (`REPRINT`, la que imprime "COPIA - NO PREPARAR DE NUEVO") también lo trae, por si el ticket se pierde.
- **Escanear es la única acción obligatoria del motorizado.** Al escanear:
  - **Con la app:** se abre la app en la orden. Sin más toques, empieza a mandar el GPS, muestra una notificación fija ("Compartiendo ubicación · Orden 12") y abre la ubicación del cliente en el mapa para navegar.
  - **Sin la app:** se abre una página web con los mismos datos de la orden, un botón para abrir la ubicación en el mapa, otro para instalar la app y otro para "Entregado". Mientras está abierta manda el GPS, y pide que la pantalla no se apague.
- **El cliente recibe su link** cuando la moto inicia el viaje: el operador lo reenvía desde el número del local (ver _Decisiones tomadas_).
- **Página del cliente.** Muestra uno de dos estados (el link sale recién con el escaneo, así que no existe un "por salir"):
  - _En camino_ — la moto en el mapa y "actualizado hace X s". Sin posición reciente (más de 60 s), "En camino" sin el punto, o con el último punto marcado como viejo; esto lo decide quien construya.
  - _Terminado_ — "Entregado" o "Seguimiento terminado", sin ubicación.
    Tiene un botón "Ya lo recibí".
- **El seguimiento termina sin depender del motorizado.** Termina con lo que pase primero:
  1. El motorizado toca "Entregado": en la app, o en la notificación si se puede (ver _Lo que queda al constructor_).
  2. El cliente toca "Ya lo recibí".
  3. Pasan 60 min desde que se escaneó.
  4. El mismo teléfono escanea otra orden.
  5. La orden se anula.
- **Si escanean dos teléfonos, sirve el último.** El teléfono anterior deja de ser aceptado y su app se detiene sola.

## No objetivos (primera versión)

- Tiempo estimado de llegada y cálculo de rutas.
- Detección automática de llegada al destino (necesita coordenadas del destino que hoy no siempre existen).
- Paso del mesero para marcar "salió".
- App para iPhone (usan la página web de respaldo).
- Play Store: el piloto se instala con APK por link.
- Historial del recorrido, reportes de tiempos de entrega o de motorizados.
- Registrar quién es el motorizado (nombre, teléfono). La app no tiene cuentas.

## Anti-objetivos (fallaría aunque "funcione")

- Que el seguimiento toque dinero: "Entregado" no marca cobro, no cambia `estado` de la orden ni mueve caja. La liquidación con el motorizado sigue como hoy.
- Que el cliente siga viendo al motorizado después de entregar, o que se guarde el recorrido.
- Que el mesero o el operador tengan un paso nuevo obligatorio.
- Que el ticket del motorizado se confunda con el QR de cobro ya impreso en los domicilios en efectivo.
- Que una orden sin escanear se comporte distinto a hoy: sin escaneo, todo sigue igual.
- Que el link del cliente revele el nombre o el teléfono del motorizado.

## Restricciones

- Next 16 + Prisma + PostgreSQL, publicado en AWS Amplify (sin servidor siempre encendido). Por eso la página del cliente consulta cada pocos segundos en vez de usar socket.io.
- **El backend calcula y el front presenta.** El estado del seguimiento (en camino / terminado, motivo, segundos desde la última posición, si venció) lo calcula el servidor; la página solo lo dibuja.
- Los links con token siguen el patrón de `lib/payment-link.ts`: 32 bytes aleatorios en base64url, en la base el hash SHA-256 (único) y la URL en texto (para reimprimir, como `cobroUrl`). A diferencia del cobro, la base **exige** `NEXT_PUBLIC_APP_URL`: el dominio va fijo en el APK y en `assetlinks.json`, así que no puede salir de la petición. Sin esa variable no se crea la fila de seguimiento y todo sigue como hoy.
- La impresión en producción es `print-agent-python/agent.py`; el ticket del motorizado se hace ahí. `lib/printer.ts` (agente Node) no se toca.
- `ubicacionUrl` puede ser un link corto de Google Maps que el POS **nunca descarga** (`lib/delivery-location.ts`). El diseño no necesita coordenadas del destino: la app abre ese mismo link para navegar.
- WhatsApp sale por la cola `WhatsappSalida` que procesa el agente (`whatsapp-agent/`, OpenWA). El envío lo hace el **número ejecutor**, no el número del local que conoce el cliente.
- Fechas y horas en `America/Guayaquil` (`lib/fecha-ecuador.ts`) cuando se muestran.

## Enfoques considerados

| Enfoque                                     | Qué ofrece                                                                                          | Por qué no / sí                                                                                               |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Página web para el motorizado (sin app)     | Nada que instalar                                                                                   | Descartado como solución principal: el GPS del navegador se corta con Waze en pantalla. Queda como respaldo.  |
| "Compartir viaje" de Waze o Maps            | Sin programar                                                                                       | Depende de que el motorizado se acuerde y queda fuera del sistema. Queda como opción manual, sin código.      |
| App PWA instalable                          | Sin tienda                                                                                          | Igual que la web: sin GPS en segundo plano.                                                                   |
| **App Expo (React Native) + APK por link**  | Mismo TypeScript del POS, GPS en segundo plano con servicio en primer plano, compilación en la nube | **Elegido.**                                                                                                  |
| Capacitor (la página web dentro de una app) | Reusa la página de respaldo                                                                         | El plugin de GPS en segundo plano tiene menos mantenimiento y el puente web↔nativo es más difícil de depurar. |
| Kotlin nativo                               | Control total                                                                                       | Otro lenguaje que nadie del equipo usa hoy, para 2–3 pantallas.                                               |

## Diseño

### Datos

Un modelo nuevo, una fila por orden de domicilio, creado junto con la orden:

```
SeguimientoMoto
  ordenId            único → Orden
  motoTokenHash      único      // QR del motorizado
  motoUrl            único      // para reimprimir
  clienteTokenHash   único      // link del cliente
  clienteUrl         único
  dispositivoId      String?    // teléfono vigente (el último que escaneó)
  iniciadoAt         DateTime?  // primer escaneo; marca "en camino"
  latitud, longitud, precisionM   Decimal/Float?   // solo la última posición
  posicionAt         DateTime?
  terminadoAt        DateTime?
  motivoFin          String?    // "ENTREGADO_MOTO" | "RECIBIDO_CLIENTE" | "VENCIDO" | "OTRA_ORDEN" | "ORDEN_ANULADA"
```

- Se guarda **solo la última posición**. Al terminar, se borran latitud, longitud y precisión.
- "Vencido" se calcula al leer (`iniciadoAt + 60 min < ahora`); no hace falta un proceso programado. Quien construya decide si además lo escribe en `terminadoAt` al detectarlo.
- Las órdenes de domicilio creadas antes del cambio no tienen fila: no imprimen QR y no tienen seguimiento.

### Rutas públicas (el token es la autorización)

Motorizado — `token` = token del QR:

- `GET /api/moto/[token]` → datos para trabajar: número de orden, nombre y teléfono del cliente, `ubicacionUrl`, referencia de entrega y monto a cobrar (los mismos datos que hoy recibe el grupo Motos en `textoRecordatorio`). 410 si el seguimiento terminó o la orden está anulada.
- `POST /api/moto/[token]/iniciar` `{ dispositivoId }` → fija `dispositivoId` (el último gana) y pone `iniciadoAt` si estaba vacío. Termina con `OTRA_ORDEN` cualquier otro seguimiento activo con ese `dispositivoId`. La primera vez encola el mensaje al operador con el link del cliente. Debe poder repetirse sin efectos dobles (`clave` única del mensaje).
- `POST /api/moto/[token]/posicion` `{ dispositivoId, latitud, longitud, precisionM, at }` → guarda la posición si el dispositivo es el vigente y el seguimiento está activo. Responde 410 en cualquier otro caso, y la app se detiene al recibirlo. Valida los rangos de lat/lng, ignora precisión mayor a ~500 m y un `at` en el futuro, e ignora envíos con menos de ~5 s de diferencia.
- `POST /api/moto/[token]/entregado` → termina con `ENTREGADO_MOTO`.

Cliente — `token` = token del cliente:

- `GET /api/seguimiento/[token]` → `{ estado, latitud?, longitud?, segundosDesdePosicion?, motivoFin? }`. Las coordenadas solo vienen en "en camino".
- `POST /api/seguimiento/[token]/recibido` → termina con `RECIBIDO_CLIENTE`.

Al anular la orden (`app/api/ordenes/[id]/anular/route.ts`, dentro de su transacción, junto a `registrarAnulacionWhatsapp`) y al rechazarla en la aprobación de stock (`app/api/ordenes/aprobacion/rechazar/route.ts`, que pone `estado: 'cancelada'` sin `anulada`), el seguimiento termina con `ORDEN_ANULADA`. Las rutas del motorizado responden 410 también si `estado = 'cancelada'`.

### Páginas web

- `/moto/[token]` — destino del QR. Si la app está instalada, Android la abre directamente (App Links). Si no, es la página de respaldo descrita en Objetivos. El `dispositivoId` se guarda en `localStorage`. Llama a `iniciar` con un POST desde el navegador, nunca desde el GET. Incluye un botón "Abrir en la app" (`intent://` con respaldo a la web) por si la verificación de App Links falló.
- `/seguimiento/[token]` — página del cliente. Usa Leaflet con mapas de OpenStreetMap (gratis, con atribución visible) y consulta cada ~5 s mientras la pestaña está visible. Si el navegador da permiso, puede mostrar también la ubicación del cliente; quien construya decide si vale la pena.
- `public/.well-known/assetlinks.json` con el paquete de la app y la huella SHA-256 del certificado de firma, para que Android verifique los App Links.
- Ninguna de las dos páginas pide sesión. Ninguna muestra datos del motorizado.

### App del motorizado (`motorizado-app/`, Expo)

- Carpeta nueva en la raíz del repo, igual que `print-agent-python/` y `whatsapp-agent/`. TypeScript.
- **App Links:** abre `https://<dominio>/moto/*`. Sin escaneo, la pantalla de inicio dice "Escanea el QR del ticket" y ofrece abrir la cámara (opcional).
- **Al abrir una orden, sin toques:**
  1. La primera vez pide el permiso de ubicación "mientras se usa" y el de notificaciones (Android 13+). No pide ubicación "todo el tiempo": el servicio se inicia con la app visible.
  2. Llama a `iniciar` con un `dispositivoId` aleatorio guardado en la app.
  3. Arranca `expo-location` con un servicio en primer plano y la notificación "Compartiendo ubicación · Orden N". Envía cada ~10 s o ~20 m.
  4. Abre `ubicacionUrl` con el sistema (Google Maps). Si la orden no tiene ubicación, muestra la referencia y no abre nada.
- **Pantalla de la orden:** datos de la orden, botón grande "Entregado" y botón "Abrir mapa".
- **Detención:** con "Entregado", con un 410 en `posicion`, o al abrir otra orden.
- **Envíos fallidos:** se descartan; la siguiente posición reemplaza a la anterior. No hay cola sin conexión.
- **Batería:** la primera vez, una pantalla guía para quitar la optimización de batería a la app (Xiaomi y Samsung cierran servicios en segundo plano).
- **Distribución:** compilación APK con EAS Build. Se descarga desde una URL configurable (variable de entorno, por ejemplo `MOTO_APP_APK_URL`) que usa el botón "Instalar app" de la página de respaldo.

### Impresión

- `lib/print-jobs.ts` agrega `motoUrl` al payload de las órdenes de domicilio que tienen seguimiento, y solo si es una URL https de `NEXT_PUBLIC_APP_URL`. La reimpresión (`app/api/ordenes/[id]/reimprimir/route.ts`) arma el payload desde la base, así que también debe cargar la fila de seguimiento.
- `print-agent-python/agent.py`, en las impresiones de orden (inicial y COPIA, no en AMENDMENT), después del corte de la comanda imprime un segundo bloque con corte propio:
  - "MOTORIZADO" grande
  - "Orden N"
  - el QR de `motoUrl`
  - "Escanea para iniciar el viaje"
  - Nada de montos ni datos del cliente.
- El QR de cobro se queda en la comanda donde está hoy.
- `encode_esc_pos_qr` (línea ~552) tiene fijos los textos "ESCANEA PARA COBRAR" y "Se requiere iniciar sesion" y el error `INVALID_PAYMENT_URL`. Hay que recibir los textos como parámetro; el ticket del motorizado nunca dice "cobrar".
- Comanda y ticket del motorizado van en el mismo trabajo de impresión. Si `motoUrl` no es válida, el agente omite el ticket del motorizado y lo registra en el log; la comanda se imprime igual.

### Mensaje al cliente

Va por el operador, una sola vez por orden, al primer `iniciar` (ver _Decisiones tomadas_). Toda orden de domicilio exige `telefonoCliente` (`lib/order-creation.ts`), así que siempre hay destino.

## Decisiones tomadas

- **Un pedido por viaje.** Un motorizado nunca lleva dos pedidos del local a la vez, así que un teléfono sigue una sola orden. Escanear otra cierra la anterior con `OTRA_ORDEN`.
- **El link del cliente pasa por el operador (opción b).** El número ejecutor no le escribe al cliente: sería un número desconocido para él y escribir a desconocidos con OpenWA arriesga un bloqueo. Al primer `iniciar` se encola un mensaje al chat del operador: "Orden N salió. Reenvía al cliente:" seguido del texto listo para reenviar ("Tu pedido #N va en camino. Síguelo aquí: <clienteUrl>"). El operador lo reenvía desde el número del local. El destino se resuelve como en `registrarResumenCierre` (el último remitente entre los operadores vigentes). Si no hay operador, no se encola nada y el seguimiento sigue funcionando. Hay un tipo nuevo de `WhatsappSalida`, `SEGUIMIENTO_OPERADOR`, con `clave` `seguimiento:<ordenId>`.
- **Interruptor del piloto.** La variable de entorno `SEGUIMIENTO_MOTO_HABILITADO=true` activa la función. Apagada, las órdenes nuevas no crean fila de seguimiento, así que no imprimen el ticket del motorizado ni envían nada. Las filas ya creadas siguen funcionando hasta terminar. No hace falta tocar el agente de impresión: imprime el ticket solo si el payload trae `motoUrl`.

## Lo que queda al constructor

- Botón "Entregado" directamente en la notificación (con `expo-notifications` y una acción) si funciona en segundo plano. Si no, tocar la notificación abre la app con el botón grande.
- Si la página de respaldo ofrece además un botón de Waze cuando se conocen las coordenadas (pines de WhatsApp).
- Cómo se ve "en camino" sin posición reciente.
- Cómo validar `dispositivoId` (un UUID) y la forma exacta de las respuestas de error.
- Si se usa EAS Update para actualizar la app sin reinstalar el APK.

## Pruebas

- **Primero, antes del resto:** confirmar en un Android real que la versión de `expo-location` en uso acepta actualizaciones en segundo plano con el permiso "mientras se usa" y el servicio en primer plano. Algunas versiones exigen "permitir todo el tiempo". Si es así, se pide ese permiso con su explicación y cambia el texto de la primera pantalla.

- Funciones puras con tests (runner de Node, como el resto de `lib/`):
  - cálculo del estado (en camino / terminado, motivo, vencimiento a los 60 min, posición vieja)
  - validación de posiciones
  - "el último dispositivo gana"
  - cierre con `OTRA_ORDEN`
  - que el aviso al cliente se encole una sola vez
- Rutas: un 410 tras terminar; que una posición de un dispositivo anterior se rechace; que anular la orden termine el seguimiento.
- Agente Python: test del ticket del motorizado (aparece en domicilio, en inicial y COPIA; no en AMENDMENT ni en otros tipos).
- Piloto con teléfonos reales (Xiaomi y Samsung incluidos): GPS con Waze o Maps en pantalla, pantalla bloqueada, 30+ min de recorrido.
