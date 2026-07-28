# Requirements Document — V2

> **Versión 2 (2026-07-20).** Reescritura de los requisitos a partir de dos fuentes: la especificación V1 (`git log` de esta rama) y **el comportamiento real del sistema en producción** (rama `main`), que es el que el negocio usa hoy y considera correcto. Los requisitos 1–18 se conservan con enmiendas; los requisitos 19–26 formalizan funcionalidad que existe en producción y que la V1 nunca especificó.
>
> **Decisión de alcance V2:** lanzamiento limpio. No hay migración de datos desde la base de producción; el sistema V2 arranca con catálogo y usuarios sembrados de cero.

## Introduction

El sistema **Camarones Louisiana** es una aplicación single-tenant de gestión de órdenes para un restaurante de mariscos en Cuenca, Ecuador. Digitaliza tres procesos hoy manuales: la **toma de orden**, el **flujo de cocina** (KDS complementado con la **comanda impresa** en una impresora térmica de red) y el **cuadre de caja**, con el fin de reducir errores de comunicación y de dinero.

La escala es pequeña: aproximadamente 5 mesas, 3 usuarios operativos más 1 administrador, y entre 10 y 15 órdenes diarias. El sistema cubre el ciclo de vida completo de una orden (desde su apertura hasta el cobro y cierre), el control de disponibilidad del menú, el registro auditable de todo movimiento de dinero en un modelo de caja de un fondo físico con dos libros, la autenticación con credenciales propias, y la actualización en tiempo casi real mediante polling.

Este documento define los requisitos funcionales y de calidad. Las decisiones de implementación (stack Next.js + TypeScript, Clean Architecture, Prisma, PostgreSQL en Neon, AWS Amplify y S3, facades de servicios) se abordan en el documento de diseño.

### Cambios estructurales respecto a la V1

1. **El rol `digital` se elimina.** En producción existía una pantalla `/digital` con su propio rol, cuya única diferencia real era poder elegir `para_llevar`/`domicilio` y cobrar por anticipado. En V2 esa capacidad es una propiedad **del Canal**, no del rol: cualquier usuario con rol `mesero`, `operador` o `admin` crea órdenes de cualquier Canal desde la misma pantalla, y la regla de cobro anticipado aplica a los Canales `DELIVERY` y `RETIRAR` (ver Requisito 9).
2. **El ciclo de vida se completa en la interfaz.** La V1 dejó la transición `LISTA → ENTREGADA` sin ninguna pantalla que la ejecutara, lo que hacía imposible cobrar cualquier orden. El Requisito 6 ahora exige explícitamente el control de despacho.
3. **El catálogo es administrable de punta a punta.** La V1 exigía conocer el identificador interno de una categoría para crear un plato. El Requisito 3 ahora cubre la gestión de Categorías.
4. **Se formaliza la operación real del restaurante**: observaciones de preparación, cortesías, aprobación de órdenes sin stock, modificación de órdenes ya enviadas, historial por orden, priorización por tiempo en cocina y reportes de gestión (Requisitos 19–25).

### Asunciones a confirmar

1. Un usuario puede tener múltiples roles asignados simultáneamente.
2. El campo `stockDelDia` se reinicia diariamente; el administrador carga el stock cada mañana.
3. El pago dividido (split) queda fuera del alcance de la versión 2.
4. La impresora de comandas es una térmica de red 3nstar de 80mm (compatible ESC/POS, TCP puerto 9100) ubicada en cocina; existe un único punto de impresión.
5. Los ítems agregados después del envío inicial generan un Ticket_Adicion con solo los ítems nuevos; nunca se reimprime la comanda completa de forma automática (evita cocinar platos duplicados).
6. El Agente_Impresion corre en la PC de cocina (el mismo equipo donde se abre el KDS), conectada a la red local del restaurante junto con la impresora. *(Confirmada.)*
7. La jornada operativa del restaurante no cruza la medianoche; el corte del día es a las 00:00 en zona horaria `America/Guayaquil`. *(Ver Requisito 26.)*
8. El tiempo de preparación se estima por plato y se configura en el catálogo; no depende de la carga de cocina en el momento.

### Fuera de alcance (v2)

Microservicios; integración con WhatsApp Business API; pagos con tarjeta; facturación electrónica SRI; arquitectura multi-tenant; OCR de comprobantes; pago dividido; impresión de precuenta o recibo para el cliente (solo se imprime la comanda de cocina); múltiples impresoras por estación; propinas; cálculo de vuelto; migración de datos desde la base de producción de la v1; gestión de mesas como entidad (el número de mesa es un dato de la orden, no una entidad reservable).

## Glossary

- **Sistema**: El sistema completo de gestión de órdenes Camarones Louisiana.
- **Gestor_Ordenes**: Componente responsable del ciclo de vida de las órdenes, sus ítems y sus estados.
- **Gestor_Menu**: Componente responsable del catálogo de categorías, platos, precios, stock y disponibilidad.
- **Gestor_Caja**: Componente responsable de las sesiones de caja y los movimientos de dinero.
- **Gestor_Pagos**: Componente responsable del registro de cobros en efectivo y transferencia.
- **Gestor_Cocina**: Componente responsable de la pantalla de cocina (KDS) y el cambio de estado de preparación.
- **Gestor_Reportes**: Componente responsable de los reportes de gestión derivados de órdenes, cortesías y modificaciones.
- **Servicio_Auth**: Componente responsable de autenticación, sesión y autorización por rol/permiso (facade `AuthService`).
- **Gestor_Usuarios**: Componente responsable de la administración de usuarios, roles y permisos.
- **Registro_Auditoria**: Componente que persiste un registro inmutable de acciones sensibles a nivel de sistema (quién, qué, cuándo).
- **Historial_Orden**: Registro cronológico e inmutable de los eventos de una Orden concreta, legible como línea de tiempo por el administrador. Distinto del Registro_Auditoria: este último cubre acciones sensibles de todo el sistema; el Historial_Orden narra la vida de una orden.
- **Notificador_Realtime**: Componente que entrega actualizaciones al cliente mediante polling (facade `RealtimeNotifier`).
- **Servicio_Almacenamiento**: Componente que persiste archivos en almacenamiento de objetos (facade `StorageService`).
- **Proveedor_UI**: Componente de interfaz que expone confirmaciones modales y mensajes toast de forma consistente.
- **Sistema_Diseno**: Conjunto de tokens visuales y componentes base reutilizables que garantiza consistencia en todas las pantallas.
- **Servicio_Impresion**: Componente responsable de encolar, entregar y confirmar los trabajos de impresión de comandas (cola persistente `PrintJob`).
- **Agente_Impresion**: Proceso ligero en la red local del restaurante que consulta por polling los trabajos pendientes, los convierte a ESC/POS, los envía a la impresora térmica (TCP 9100) y confirma el resultado.
- **Comanda**: Ticket físico de cocina con el número de orden, canal, mesa o dirección, hora, los ítems con sus cantidades y sus observaciones de preparación.
- **Ticket_Adicion**: Comanda parcial con encabezado "ADICIÓN" que contiene únicamente los ítems agregados a una orden ya enviada a cocina.
- **Trabajo_Impresion**: Entidad `PrintJob` que representa una comanda por imprimir (`orderId`, `tipo` `INICIAL`/`ADICION`/`REIMPRESION`, contenido, estado `PENDIENTE`/`IMPRESO`/`FALLIDO`, intentos, timestamps).
- **Orden**: Pedido de un cliente con uno o más ítems, un canal y un estado.
- **Item_Orden**: Línea de una orden que referencia un plato del menú con una cantidad, una observación de preparación opcional y una marca de cortesía.
- **Plato**: Entrada del menú (`MenuItem`) con nombre, categoría, precio, foto, `stockDelDia`, `stockMinimo`, `minutosPreparacion` y `disponible`.
- **Categoria**: Agrupación del menú (`Category`) con nombre y orden de presentación; organiza los platos en la pantalla de toma de orden.
- **Canal**: Modalidad de la orden: `SALON`, `DELIVERY` o `RETIRAR`.
- **Estado_Orden**: Uno de `PENDIENTE_APROBACION`, `ENVIADA_A_COCINA`, `EN_PREPARACION`, `LISTA`, `EN_CAMINO`, `ENTREGADA`, `COBRADA`, `CERRADA`, `CANCELADA`. `ENVIADA_A_COCINA` y `PENDIENTE_APROBACION` son los dos estados iniciales posibles: la Orden nace en el primero, o en el segundo si sus ítems exceden el stock (R21). Las transiciones **dependen del Canal**: `EN_CAMINO` solo existe en `DELIVERY` y `ENTREGADA` no es alcanzable en `SALON` (R6.4).
- **Ruta_Entrega**: Secuencia de Estados_Orden entre `LISTA` y `COBRADA`, propia de cada Canal: `SALON` cobra directamente, `RETIRAR` pasa por `ENTREGADA` y `DELIVERY` por `EN_CAMINO` y `ENTREGADA` (R6.4).
- **Cobro_Anticipado**: Registro del pago de una Orden antes de que esté lista, disponible en los Canales `DELIVERY` y `RETIRAR` (R9.6). El pago es un hecho independiente del Estado_Orden: la Orden pagada sigue en producción hasta que su Ruta_Entrega termina.
- **Ventana_Cancelacion**: Lapso desde la creación de una Orden durante el cual su creador puede cancelarla sin rol `admin`. Se mide con el reloj del servidor (R4.12, R4.13).
- **Running_Tab**: Cuenta abierta de una orden que continúa acumulando ítems hasta un único cobro final.
- **Observacion_Preparacion**: Texto libre dirigido a cocina, asociado a un Item_Orden ("sin cebolla") o a la Orden completa ("para llevar en dos fundas").
- **Cortesia**: Item_Orden con precio unitario cero autorizado por un administrador; consume stock e impacta el margen, pero no el total cobrado.
- **Aprobacion_Stock**: Autorización de un administrador para producir una Orden cuyos ítems exceden el `stockDelDia` disponible.
- **Recargo_Envases**: Cargo fijo de $0.50 aplicado a las órdenes de canal `DELIVERY` o `RETIRAR`.
- **Envio**: Valor variable de la carrera de delivery (también llamado carrera).
- **Minutos_Estimados**: Tiempo de preparación estimado de una Orden, derivado de los `minutosPreparacion` de sus platos.
- **Sesion_Caja**: Entidad `CajaSession` que representa la jornada de caja (`fecha`, `fondoInicial`, `estado`, `efectivoContado`, `diferencia`, `firmadoPor`).
- **Movimiento_Caja**: Entidad `MovimientoCaja` que representa un evento de dinero (`tipo`, `libro`, `monto`, `orderId?`, `categoria?`, `esCarreraPassthrough`, `empleado`, `timestamp`, `nota`).
- **Libro**: Clasificación contable de un movimiento: `EFECTIVO` o `TRANSFERENCIA`.
- **Carrera_Passthrough**: Movimiento `PAGO_CARRERA` con `esCarreraPassthrough = true`, originado por una orden de delivery pagada por transferencia.
- **Permiso_Cobrar**: Permiso asignable que habilita a un usuario a registrar cobros, independiente del rol.
- **Accion_Sensible**: Acción restringida a administrador que afecta dinero o integridad: cancelar órdenes enviadas/cobradas, cortesías, aprobación de órdenes sin stock, override de precio, y apertura/cierre/ajustes de caja.
- **Jornada_Operativa**: Ventana de tiempo que agrupa la actividad de un día, definida en zona horaria `America/Guayaquil`.

## Requirements

### Requisito 1: Autenticación con credenciales propias

**Historia de Usuario:** Como usuario operativo del restaurante, quiero iniciar sesión con mi usuario y clave, para acceder a las funciones que me corresponden.

#### Criterios de Aceptación

1. WHEN un usuario envía una solicitud de login con usuario y clave válidos, THE Servicio_Auth SHALL emitir una sesión mediante cookie firmada y otorgar acceso.
2. IF la clave enviada no coincide con el hash almacenado del usuario, THEN THE Servicio_Auth SHALL rechazar el login y responder con un mensaje de credenciales inválidas.
3. IF el usuario indicado no existe, THEN THE Servicio_Auth SHALL rechazar el login y responder con un mensaje de credenciales inválidas.
4. THE Servicio_Auth SHALL almacenar las claves de usuario como hash con bcrypt o argon2.
5. WHEN un usuario sin sesión válida solicita una ruta protegida, THE Servicio_Auth SHALL denegar el acceso y redirigir a la pantalla de login.
6. THE Servicio_Auth SHALL exigir que el usuario escriba su identificador; THE Sistema SHALL NOT exponer la lista de usuarios existentes a solicitantes sin sesión. *(Nuevo en V2: en producción la pantalla de login enumeraba públicamente todos los usuarios y sus roles.)*
7. WHEN un usuario inicia sesión correctamente, THE Sistema SHALL redirigirlo a la pantalla principal correspondiente a sus roles.

### Requisito 2: Autorización por rol y permiso

**Historia de Usuario:** Como administrador, quiero que cada acción esté limitada por rol y permiso, para que cada usuario solo ejecute lo que le corresponde.

#### Criterios de Aceptación

1. THE Servicio_Auth SHALL asociar a cada usuario uno o más roles del conjunto {mesero, cocina, operador, admin}.
2. WHEN un usuario solicita una acción para la cual ninguno de sus roles ni permisos está autorizado, THE Servicio_Auth SHALL denegar la acción y responder con un error de autorización.
3. WHERE un usuario tiene el Permiso_Cobrar asignado, THE Gestor_Pagos SHALL permitir a ese usuario registrar cobros.
4. WHERE un usuario no tiene el Permiso_Cobrar asignado, THE Gestor_Pagos SHALL impedir a ese usuario registrar cobros.
5. WHEN un usuario solicita ejecutar una Accion_Sensible sin el rol admin, THE Servicio_Auth SHALL denegar la acción.
6. THE Gestor_Usuarios SHALL permitir al administrador asignar y revocar roles y el Permiso_Cobrar de cualquier usuario.
7. THE Servicio_Auth SHALL derivar la identidad del solicitante exclusivamente de la sesión firmada; THE Sistema SHALL NOT aceptar el identificador ni el rol del usuario como dato del cuerpo de una solicitud. *(Nuevo en V2: en producción la autorización de cortesías y aprobaciones se basaba en un `adminId` enviado por el cliente.)*

### Requisito 3: Gestión del menú, categorías y disponibilidad

**Historia de Usuario:** Como administrador, quiero gestionar el catálogo completo y su disponibilidad diaria, para reflejar lo que realmente se puede vender.

#### Criterios de Aceptación

1. THE Gestor_Menu SHALL permitir al administrador crear, editar y eliminar Platos con nombre, categoría, precio, foto, `stockDelDia`, `stockMinimo`, `minutosPreparacion` y `disponible`.
2. WHEN el administrador define el `stockDelDia` de un Plato, THE Gestor_Menu SHALL registrar el valor entero indicado para ese Plato.
3. WHEN se confirma la adición de un Item_Orden, THE Gestor_Menu SHALL decrementar el `stockDelDia` del Plato correspondiente en la cantidad pedida.
4. WHEN el `stockDelDia` de un Plato alcanza 0, THE Gestor_Menu SHALL establecer `disponible = false` para ese Plato.
5. WHERE un Plato tiene `disponible = false`, THE Gestor_Ordenes SHALL impedir agregar ese Plato a una orden, salvo por la vía del Requisito 21.
6. THE Gestor_Menu SHALL permitir al administrador establecer manualmente `disponible` y `stockDelDia` de cualquier Plato.
7. WHEN inicia una nueva Jornada_Operativa, THE Gestor_Menu SHALL reiniciar el `stockDelDia` de los Platos según la carga del administrador.
8. THE Gestor_Menu SHALL permitir al administrador crear, renombrar, reordenar y eliminar Categorias, y SHALL impedir eliminar una Categoria que tenga Platos asociados. *(Nuevo en V2.)*
9. WHEN el administrador crea o edita un Plato, THE Gestor_Menu SHALL permitirle elegir la Categoria de una lista de Categorias existentes. *(Nuevo en V2: la V1 exigía escribir a mano el identificador interno de la categoría, lo que hacía imposible cargar el menú desde la interfaz.)*
10. THE Gestor_Menu SHALL ofrecer dos modos de ajuste de stock: establecer una cantidad absoluta y sumar o restar una cantidad relativa. *(Nuevo en V2: presente en producción.)*
11. THE Gestor_Menu SHALL rechazar cualquier ajuste que deje el `stockDelDia` de un Plato por debajo de 0.

### Requisito 4: Creación de órdenes por canal

**Historia de Usuario:** Como mesero u operador, quiero crear una orden indicando su canal, para registrar el pedido del cliente correctamente.

#### Criterios de Aceptación

1. WHEN un usuario autorizado crea una orden de canal `SALON`, THE Gestor_Ordenes SHALL registrar la orden con el número de mesa y estado inicial `ENVIADA_A_COCINA`. *(Cambiado en V2: el estado inicial era `ABIERTA` y requería un paso posterior de "enviar a cocina"; ver 4.10.)*
2. WHEN un usuario autorizado crea una orden de canal `DELIVERY`, THE Gestor_Ordenes SHALL registrar la orden con los datos de dirección del cliente y estado inicial `ENVIADA_A_COCINA`.
3. WHEN un usuario autorizado crea una orden de canal `RETIRAR`, THE Gestor_Ordenes SHALL registrar la orden con el nombre del cliente y estado inicial `ENVIADA_A_COCINA`.
4. IF un usuario crea una orden de canal `SALON` sin número de mesa, THEN THE Gestor_Ordenes SHALL rechazar la creación y solicitar el número de mesa.
5. IF un usuario crea una orden de canal `DELIVERY` sin datos de dirección del cliente, THEN THE Gestor_Ordenes SHALL rechazar la creación y solicitar la dirección.
6. IF un usuario crea una orden de canal `RETIRAR` o `DELIVERY` sin nombre de cliente, THEN THE Gestor_Ordenes SHALL rechazar la creación y solicitar el nombre. *(Nuevo en V2: sin nombre no hay forma de entregar el pedido correcto.)*
7. THE Gestor_Ordenes SHALL permitir a cualquier usuario con rol `mesero`, `operador` o `admin` crear órdenes de los tres Canales desde la misma pantalla. *(Nuevo en V2: reemplaza el rol `digital` de producción.)*
8. THE Gestor_Ordenes SHALL calcular el precio unitario de cada Item_Orden a partir del catálogo del servidor; THE Sistema SHALL NOT aceptar precios enviados por el cliente. *(Nuevo en V2: en producción el precio venía del navegador.)*
9. WHEN un usuario reenvía una solicitud de creación de orden ya procesada, THE Gestor_Ordenes SHALL reconocerla como duplicada y SHALL NOT crear una segunda Orden ni volver a descontar stock.
10. WHEN un usuario autorizado confirma la creación de una Orden, THE Gestor_Ordenes SHALL enviarla a cocina en el mismo acto, sin exigir una acción posterior del usuario, y SHALL registrar sus Minutos_Estimados y su marca de envío a cocina (R24.2, R24.7). *(Nuevo en V2: en la V1 y en producción la Orden quedaba `ABIERTA` esperando un botón "Enviar a cocina" que se olvidaba, y mientras tanto la Orden ya había descontado stock sin que cocina la viera. El Estado_Orden `ABIERTA` deja de existir.)*
11. THE Proveedor_UI SHALL componer la Orden completa antes de crearla y SHALL rotular el control de confirmación con el efecto que produce —enviar a cocina—, no con la acción técnica de crear. *(Nuevo en V2: si el control sigue diciendo "Crear orden" mientras la Orden sale a cocina, el usuario cree que aún puede revisarla y el olvido se sustituye por un envío prematuro.)*
12. WHERE una Orden fue creada hace menos de la Ventana_Cancelacion, THE Gestor_Ordenes SHALL permitir a su creador cancelarla sin exigir rol `admin`, aunque la Orden ya esté en cocina; una vez agotada la ventana, la cancelación SHALL seguir las reglas del Requisito 7. *(Nuevo en V2: sustituye a 6.8, que permitía cancelar libremente en `ABIERTA`. Sin esta ventana, corregir un error de tecleo a los diez segundos exigiría buscar a un administrador.)*
13. THE Gestor_Ordenes SHALL medir la Ventana_Cancelacion con el reloj del servidor; THE Sistema SHALL NOT aceptar la marca de tiempo enviada por el cliente.

### Requisito 5: Gestión de ítems de la orden

**Historia de Usuario:** Como mesero u operador, quiero agregar, ajustar y quitar ítems de una orden, para reflejar lo que el cliente pide.

#### Criterios de Aceptación

1. WHERE una Orden está en estado `EN_PREPARACION`, THE Gestor_Ordenes SHALL permitir agregar y quitar Items_Orden. *(Cambiado en V2: `ABIERTA` desapareció con R4.10. La composición de la Orden ocurre antes de crearla, no sobre una Orden ya persistida.)*
2. WHEN un usuario quita un Item_Orden que había decrementado stock, THE Gestor_Menu SHALL incrementar el `stockDelDia` del Plato en la cantidad correspondiente.
3. WHEN un usuario agrega un Item_Orden, THE Proveedor_UI SHALL mostrar un toast con el texto "{plato} agregado".
4. WHEN un usuario quita un Item_Orden, THE Proveedor_UI SHALL mostrar un toast sutil con el texto "{plato} quitado".
5. WHERE una Orden de canal `SALON` está en estado `LISTA`, THE Gestor_Ordenes SHALL permitir agregar Items_Orden y aumentar cantidades sin exigir motivo, manteniendo la misma Orden abierta como Running_Tab hasta el cobro, y SHALL devolver el Estado_Orden a `EN_PREPARACION` (R6.10); THE Gestor_Ordenes SHALL NOT permitir reducir cantidades por esta vía (R22.3). *(Cambiado en V2: el Running_Tab vivía en `ENTREGADA`, un estado que `SALON` ya no alcanza, y su autolazo era una arista muerta —agregar ítems nunca fue un cambio de estado—.)*
6. THE Gestor_Ordenes SHALL permitir modificar la cantidad de un Item_Orden existente sin eliminar la línea, ajustando el `stockDelDia` por la diferencia. *(Nuevo en V2: la V1 solo permitía eliminar la línea completa, obligando a rehacer el ítem.)*
7. WHEN un usuario agrega un Plato que ya está en la Orden, THE Gestor_Ordenes SHALL incrementar la cantidad de la línea existente en lugar de crear una línea duplicada.
8. THE Gestor_Ordenes SHALL recalcular el `total` de la Orden tras cualquier alta, baja o cambio de cantidad, conservando el Recargo_Envases y el Envio. *(Nuevo en V2: en producción editar una orden borraba silenciosamente el recargo y el envío del total.)*

### Requisito 6: Ciclo de vida de la orden

**Historia de Usuario:** Como equipo del restaurante, quiero que la orden siga una máquina de estados definida, para que el flujo de trabajo sea consistente y trazable.

#### Criterios de Aceptación

1. WHEN un usuario autorizado crea una Orden, THE Gestor_Ordenes SHALL registrarla directamente en Estado_Orden `ENVIADA_A_COCINA` (R4.10); WHEN un administrador aprueba una Orden en estado `PENDIENTE_APROBACION`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `ENVIADA_A_COCINA`. *(Cambiado en V2: eran dos pasos —crear y enviar— y el segundo se olvidaba. Éstas son ahora las dos únicas puertas de entrada a cocina.)*
2. WHEN cocina inicia la preparación de una Orden en estado `ENVIADA_A_COCINA`, THE Gestor_Cocina SHALL cambiar el Estado_Orden a `EN_PREPARACION`.
3. WHEN cocina marca lista una Orden en estado `EN_PREPARACION`, THE Gestor_Cocina SHALL cambiar el Estado_Orden a `LISTA`.
4. WHEN un usuario autorizado despacha una Orden en estado `LISTA`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden según la Ruta_Entrega de su Canal: `SALON` a `COBRADA` (el mesero sirve y cobra, sin paso de entrega), `RETIRAR` a `ENTREGADA` y `DELIVERY` a `EN_CAMINO`. *(Cambiado en V2: los tres Canales compartían estado y control, y "entregar" son tres acciones físicas distintas.)*
4a. WHEN un usuario autorizado marca como entregada una Orden de canal `DELIVERY` en estado `EN_CAMINO`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `ENTREGADA`. *(Nuevo en V2: `ENTREGADA` aplastaba dos momentos que el cliente vive como distintos —la moto salió y la moto llegó—, de modo que el seguimiento decía "entregado" con el pedido todavía en la avenida.)*
4b. THE Gestor_Ordenes SHALL NOT permitir alcanzar los estados `ENTREGADA` ni `EN_CAMINO` en una Orden de canal `SALON`, ni el estado `EN_CAMINO` en una de canal `RETIRAR`.
5. WHEN se registra el cobro de una Orden, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `COBRADA`.
6. WHEN se ejecuta el cierre de una Orden en estado `COBRADA`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `CERRADA`.
7. IF un usuario solicita una transición de estado no contemplada por la máquina de estados, THEN THE Gestor_Ordenes SHALL rechazar la transición y conservar el Estado_Orden actual.
8. WHEN el creador de una Orden la cancela dentro de la Ventana_Cancelacion, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `CANCELADA` sin exigir rol `admin` (R4.12). *(Cambiado en V2: este criterio hablaba de `ABIERTA`, que desapareció con R4.10; la ventana temporal cubre el mismo caso —corregir un error propio recién cometido— sin dejar una Orden fuera de cocina.)*
9. THE Sistema SHALL exponer en la interfaz un control para cada transición de la máquina de estados, de modo que ninguna transición alcanzable quede sin operador. *(Nuevo en V2: en la V1 la transición `LISTA → ENTREGADA` existía en el dominio y en la API pero ninguna pantalla la invocaba, lo que impedía cobrar cualquier orden. Este criterio es verificable: por cada arista de la máquina de estados debe existir al menos una prueba que la ejercite desde la capa de presentación.)*
10. WHEN una Orden en estado `LISTA` recibe ítems nuevos, THE Gestor_Ordenes SHALL devolver el Estado_Orden a `EN_PREPARACION`. *(Nuevo en V2: comportamiento de producción; cocina debe volver a ver la orden.)*

### Requisito 7: Cancelación de órdenes enviadas o cobradas

**Historia de Usuario:** Como administrador, quiero ser el único que pueda cancelar órdenes ya enviadas o cobradas, para controlar las fugas de dinero.

#### Criterios de Aceptación

1. WHEN el administrador cancela una Orden en estado `ENVIADA_A_COCINA` o `EN_PREPARACION`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `CANCELADA`.
2. IF un usuario sin rol admin solicita cancelar una Orden en estado `ENVIADA_A_COCINA`, `EN_PREPARACION` o `COBRADA`, THEN THE Servicio_Auth SHALL denegar la acción.
3. WHEN el administrador cancela una Orden, THE Registro_Auditoria SHALL persistir un registro con el usuario, la acción de cancelación, la orden afectada y la marca de tiempo.
4. WHEN se cancela una Orden, THE Gestor_Menu SHALL restaurar el `stockDelDia` de todos sus Items_Orden que hubieran consumido stock.
5. THE Gestor_Ordenes SHALL NOT eliminar Órdenes de forma permanente; la cancelación es la única forma de retirar una Orden de la operación. *(Nuevo en V2: producción exponía un borrado duro en cascada que destruía ítems e historial sin devolver stock.)*

### Requisito 8: Cálculo de montos de la orden

**Historia de Usuario:** Como cajero, quiero que el total de la orden se calcule de forma exacta, para cobrar el monto correcto.

#### Criterios de Aceptación

1. THE Gestor_Ordenes SHALL calcular el `subtotal` de una Orden como la suma del precio por cantidad de todos sus Items_Orden que no sean Cortesia.
2. WHERE el Canal de una Orden es `DELIVERY` o `RETIRAR`, THE Gestor_Ordenes SHALL aplicar un Recargo_Envases de $0.50.
3. WHERE el Canal de una Orden es `SALON`, THE Gestor_Ordenes SHALL aplicar un Recargo_Envases de $0.00.
4. WHERE el Canal de una Orden es `DELIVERY`, THE Gestor_Ordenes SHALL permitir registrar un Envio de valor variable.
5. THE Gestor_Ordenes SHALL calcular el `total` de una Orden como `subtotal` + Recargo_Envases + Envio.
6. THE Gestor_Ordenes SHALL derivar el `total` siempre de los Items_Orden vigentes; THE Sistema SHALL NOT permitir editar el `total` de forma manual.

### Requisito 9: Registro de cobro

**Historia de Usuario:** Como usuario con permiso de cobro, quiero registrar el pago de una orden en efectivo o transferencia, para cerrar la venta.

#### Criterios de Aceptación

1. THE Gestor_Pagos SHALL aceptar como método de pago únicamente `EFECTIVO` o `TRANSFERENCIA`.
2. WHEN un usuario con Permiso_Cobrar registra el cobro de una Orden de canal `SALON` en estado `LISTA`, THE Gestor_Pagos SHALL registrar el cobro por el `total` de la Orden y cambiar el Estado_Orden a `COBRADA`. *(Cambiado en V2: el estado era `ENTREGADA`, que `SALON` dejó de tener con R6.4.)*
3. WHEN un usuario registra un cobro por `TRANSFERENCIA`, THE Servicio_Almacenamiento SHALL almacenar el comprobante de transferencia subido y asociarlo a la Orden.
4. WHEN un usuario confirma el cobro, THE Proveedor_UI SHALL solicitar confirmación con el mensaje "¿Registrar el cobro de $X en {método}?" y, al confirmar, mostrar un toast "Cobro registrado · orden #N".
5. WHEN un usuario sube un comprobante de transferencia, THE Proveedor_UI SHALL mostrar un toast con el texto "Comprobante cargado".
6. WHERE el Canal de una Orden es `DELIVERY` o `RETIRAR`, THE Gestor_Pagos SHALL permitir registrar el cobro desde el estado `ENVIADA_A_COCINA` en adelante, sin exigir que la Orden haya sido entregada. *(Nuevo en V2: formaliza el cobro anticipado que producción resolvía con el rol `digital`; el cliente de delivery paga por transferencia antes de que el pedido salga.)*
7. WHERE una Orden fue cobrada antes de estar lista, THE Gestor_Cocina SHALL seguir mostrándola en la cola de cocina hasta que se marque `LISTA`, y THE Proveedor_UI SHALL distinguirla como pagada para que cocina no la retenga.
7a. WHEN una Orden ya pagada completa su Ruta_Entrega, THE Gestor_Ordenes SHALL cambiar su Estado_Orden a `COBRADA` en el mismo acto, sin exigir un segundo cobro. *(Nuevo en V2: sin esto la Orden pagada por anticipado se quedaría fuera del cierre de caja, que solo recoge Órdenes `COBRADA`.)*
8. IF una Orden ya fue cobrada, THEN THE Gestor_Pagos SHALL rechazar cualquier intento posterior de cobro sobre esa Orden. *(Nuevo en V2: en producción dos clics simultáneos podían registrar dos cobros.)*
9. WHEN no existe una Sesion_Caja en estado `ABIERTA`, THE Gestor_Pagos SHALL rechazar el cobro e indicar que debe abrirse la caja.

### Requisito 10: Apertura de caja

**Historia de Usuario:** Como administrador, quiero abrir la caja con un fondo inicial, para iniciar la jornada con el efectivo registrado.

#### Criterios de Aceptación

1. WHEN el administrador abre la caja con un fondo inicial, THE Gestor_Caja SHALL crear una Sesion_Caja con estado `ABIERTA`, la fecha y el `fondoInicial` indicado.
2. WHEN el administrador abre la caja, THE Gestor_Caja SHALL registrar un Movimiento_Caja de tipo `APERTURA` con signo positivo en el Libro `EFECTIVO` por el valor del `fondoInicial`.
3. IF un usuario sin rol admin solicita abrir la caja, THEN THE Servicio_Auth SHALL denegar la acción.
4. IF el administrador solicita abrir una caja mientras existe una Sesion_Caja en estado `ABIERTA`, THEN THE Gestor_Caja SHALL rechazar la apertura.

### Requisito 11: Registro de movimientos de caja

**Historia de Usuario:** Como administrador, quiero que todo evento de dinero quede registrado como movimiento de caja, para tener un libro mayor auditable.

#### Criterios de Aceptación

1. WHEN se registra una venta en efectivo, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `VENTA_EFECTIVO` con signo positivo en el Libro `EFECTIVO`.
2. WHEN se registra una venta por transferencia, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `VENTA_TRANSFERENCIA` con signo positivo en el Libro `TRANSFERENCIA`.
3. WHEN el administrador registra un pago a proveedor, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `PAGO_PROVEEDOR` con signo negativo en el Libro `EFECTIVO`.
4. WHEN el administrador registra una compra menor, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `COMPRA_MENOR` con signo negativo en el Libro `EFECTIVO`.
5. WHEN el administrador registra un ingreso manual, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `INGRESO_MANUAL` con signo positivo en el Libro `EFECTIVO`.
6. WHEN el administrador registra un retiro manual, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `RETIRO_MANUAL` con signo negativo en el Libro `EFECTIVO`.
7. THE Gestor_Caja SHALL registrar en cada Movimiento_Caja el empleado, la marca de tiempo y, cuando aplique, el `orderId` asociado.

### Requisito 12: Lógica de carrera passthrough en delivery

**Historia de Usuario:** Como administrador, quiero que la carrera de un delivery pagado por transferencia se contabilice correctamente entre libros, para que el cuadre de caja refleje la realidad.

#### Criterios de Aceptación

1. WHEN se despacha una Orden de Canal `DELIVERY` pagada por `TRANSFERENCIA`, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `VENTA_TRANSFERENCIA` con signo positivo en el Libro `TRANSFERENCIA` por el `total` de la Orden.
2. WHEN se despacha una Orden de Canal `DELIVERY` pagada por `TRANSFERENCIA`, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `PAGO_CARRERA` con signo negativo en el Libro `EFECTIVO` por el valor del Envio, con `esCarreraPassthrough = true`.
3. WHEN se despacha una Orden de Canal `DELIVERY` pagada por `EFECTIVO`, THE Gestor_Caja SHALL crear un Movimiento_Caja de tipo `VENTA_EFECTIVO` con signo positivo en el Libro `EFECTIVO` por el valor de `subtotal` + Recargo_Envases, sin registrar la carrera en la caja.

### Requisito 13: Cierre de caja

**Historia de Usuario:** Como administrador, quiero cerrar y firmar el día con un cuadre legible en segundos, para conciliar el efectivo físico contra lo esperado.

#### Criterios de Aceptación

1. THE Gestor_Caja SHALL calcular el `efectivoEsperado` como la suma de los montos con signo de todos los Movimientos_Caja del Libro `EFECTIVO` de la Sesion_Caja.
2. WHEN el administrador ingresa el `efectivoContado`, THE Gestor_Caja SHALL calcular la `diferencia` como `efectivoContado` − `efectivoEsperado`.
3. THE Gestor_Caja SHALL calcular el monto puente como la suma de los Movimientos_Caja de tipo `PAGO_CARRERA` con `esCarreraPassthrough = true` de la Sesion_Caja.
4. WHEN el administrador firma y cierra la Sesion_Caja, THE Gestor_Caja SHALL cambiar el estado de la Sesion_Caja a `CERRADA`, registrar `efectivoContado`, `diferencia` y `firmadoPor`, y crear un Movimiento_Caja de tipo `CIERRE`.
5. WHILE una Sesion_Caja está en estado `CERRADA`, THE Gestor_Caja SHALL impedir la edición de los Movimientos_Caja de esa sesión.
6. IF un usuario sin rol admin solicita cerrar la caja, THEN THE Servicio_Auth SHALL denegar la acción.
7. WHEN el administrador confirma el cierre del día, THE Proveedor_UI SHALL solicitar confirmación con el mensaje "No podrás editar los movimientos después de cerrar. ¿Confirmar?" y, al confirmar, mostrar un toast "Día cerrado y firmado".
8. IF existen Órdenes en estado distinto de `COBRADA`, `CERRADA` o `CANCELADA` al solicitar el cierre, THEN THE Gestor_Caja SHALL advertir al administrador y listar esas Órdenes antes de permitir continuar. *(Nuevo en V2: evita cerrar el día con ventas sin cobrar.)*

### Requisito 14: Actualización en tiempo casi real de cocina

**Historia de Usuario:** Como cocina, quiero ver las órdenes activas actualizadas automáticamente, para no depender de avisos manuales.

#### Criterios de Aceptación

1. WHILE la pantalla de cocina está activa, THE Notificador_Realtime SHALL solicitar las órdenes activas en un intervalo de entre 3 y 5 segundos.
2. THE Gestor_Cocina SHALL mostrar de forma persistente la cola visual de órdenes pendientes sin depender de una señal de audio.
3. WHEN una Orden pendiente no ha sido atendida, THE Gestor_Cocina SHALL mostrar un badge destacado para esa Orden.
4. THE Gestor_Cocina SHALL exponer un control inicial para activar el sonido mediante un gesto del usuario.
5. WHILE la pantalla de cocina está activa, THE Gestor_Cocina SHALL mantener la pantalla encendida mediante la Screen Wake Lock API.
6. IF una solicitud de polling falla, THEN THE Notificador_Realtime SHALL reintentar la solicitud automáticamente e informar visualmente el estado de reconexión.
7. WHEN aparece una Orden nueva en la cola y el sonido está activado, THE Gestor_Cocina SHALL emitir una señal audible. *(Nuevo en V2: comportamiento de producción.)*

### Requisito 15: Marcar orden lista en cocina

**Historia de Usuario:** Como cocina, quiero marcar una orden completa como lista, para avisar que está terminada.

#### Criterios de Aceptación

1. THE Gestor_Cocina SHALL marcar como `LISTA` la Orden completa, sin estaciones parciales.
2. WHEN cocina solicita marcar lista una Orden, THE Proveedor_UI SHALL solicitar confirmación con el mensaje "¿Deseas marcar la orden #N como terminada?".
3. WHEN cocina confirma marcar lista una Orden, THE Proveedor_UI SHALL mostrar un toast con el texto "Orden #N lista".

### Requisito 16: Registro de auditoría de acciones sensibles

**Historia de Usuario:** Como administrador, quiero un registro inmutable de las acciones sensibles, para saber quién hizo qué y cuándo.

#### Criterios de Aceptación

1. WHEN un administrador ejecuta una Accion_Sensible, THE Registro_Auditoria SHALL persistir un registro con el usuario, el tipo de acción, la entidad afectada y la marca de tiempo.
2. THE Registro_Auditoria SHALL incluir en su alcance las cancelaciones de órdenes enviadas o cobradas, las Cortesias, las Aprobaciones_Stock, el override de precio, y la apertura, cierre y ajustes de caja.
3. WHERE un usuario tiene rol admin, THE Registro_Auditoria SHALL permitir consultar el historial de registros de auditoría.
4. WHEN un usuario sin rol admin solicita consultar el Registro_Auditoria, THE Servicio_Auth SHALL denegar el acceso.
5. THE Registro_Auditoria SHALL persistir el registro dentro de la misma transacción que la acción auditada, de modo que no exista acción sensible sin rastro. *(Nuevo en V2: en producción el historial se escribía fuera de la transacción y podía perderse.)*

### Requisito 17: Convenciones de interfaz, sistema de diseño y accesibilidad

**Historia de Usuario:** Como usuario del sistema, quiero confirmaciones claras para acciones consecuentes y feedback inmediato, en una interfaz accesible y consistente, para operar con confianza y sin errores.

#### Criterios de Aceptación

1. WHEN un usuario solicita una acción consecuente o irreversible, THE Proveedor_UI SHALL presentar un modal de confirmación antes de ejecutar la acción.
2. WHEN un usuario solicita cancelar una Orden, THE Proveedor_UI SHALL presentar un modal de confirmación de tipo danger con el mensaje "Se cancelará y quedará en el historial de auditoría. ¿Continuar?".
3. WHEN un usuario solicita enviar una Orden a cocina, THE Proveedor_UI SHALL presentar un modal con el mensaje "Se enviarán N ítems a cocina. ¿Continuar?" y, al confirmar, mostrar un toast "Orden enviada a cocina".
4. WHILE un modal de confirmación está abierto, THE Proveedor_UI SHALL gestionar el foco en el modal, cerrarlo con la tecla Escape y exponerlo con `role="dialog"` y `aria-modal`.
5. THE Proveedor_UI SHALL presentar los toasts en una región `aria-live="polite"` con cierre automático en aproximadamente 2.6 segundos.
6. THE Proveedor_UI SHALL cumplir los criterios de accesibilidad WCAG 2.1 AA aplicables, incluyendo contraste de color, objetivos táctiles de al menos 44 píxeles y navegación por teclado.
7. THE Sistema_Diseno SHALL exponer componentes base reutilizables para botón, campo de entrada, selector, tarjeta, badge, tabla, estado vacío e indicador de carga; THE Sistema SHALL NOT repetir estilos de control ad hoc en las pantallas. *(Nuevo en V2: la V1 acumuló 21 combinaciones distintas de estilo de botón para 59 controles.)*
8. THE Sistema_Diseno SHALL expresar todo color, radio y espaciado mediante tokens; THE Sistema SHALL NOT contener valores de color literales en los componentes.
9. THE Sistema SHALL presentar los Estados_Orden con etiquetas legibles en español; THE Sistema SHALL NOT mostrar identificadores internos como `ENVIADA_A_COCINA` en la interfaz.
10. THE Sistema SHALL comunicar los errores mediante toasts o mensajes inline del Proveedor_UI; THE Sistema SHALL NOT usar diálogos nativos del navegador (`alert`, `confirm`, `prompt`). *(Nuevo en V2: producción los usaba en todos los flujos.)*
11. THE Sistema SHALL operar de forma usable en tablet en orientación vertical y horizontal, que es el dispositivo primario de mesero y cocina.

### Requisito 18: Impresión de comanda en cocina

**Historia de Usuario:** Como cocina, quiero que al enviarse una orden se imprima automáticamente la comanda con todos sus ítems en la impresora de red, para tener el ticket físico sin depender solo de la pantalla.

#### Criterios de Aceptación

1. WHEN una Orden transiciona al estado `ENVIADA_A_COCINA`, THE Servicio_Impresion SHALL encolar exactamente un Trabajo_Impresion de tipo `INICIAL` con la Comanda de la Orden: número, canal, mesa o dirección según canal, hora, mesero, todos los Items_Orden iniciales con nombre, cantidad y su Observacion_Preparacion, y las Observaciones_Preparacion de la Orden.
2. THE Servicio_Impresion SHALL entregar los Trabajos_Impresion en estado `PENDIENTE` al Agente_Impresion mediante polling autenticado, en orden de creación (FIFO).
3. WHEN el Agente_Impresion confirma la impresión exitosa de un Trabajo_Impresion, THE Servicio_Impresion SHALL cambiar su estado a `IMPRESO` y registrar la marca de tiempo.
4. IF el Agente_Impresion reporta un fallo de impresión, THEN THE Servicio_Impresion SHALL incrementar el contador de intentos y mantener el Trabajo_Impresion como `PENDIENTE` hasta un máximo de 3 intentos, tras lo cual SHALL marcarlo como `FALLIDO`.
5. WHERE un Trabajo_Impresion está en estado `FALLIDO` o lleva más de 60 segundos en `PENDIENTE`, THE Gestor_Cocina SHALL mostrar en el KDS una alerta visible de comanda no impresa para esa Orden.
6. WHEN un usuario de cocina o administrador solicita reimprimir una Comanda, THE Servicio_Impresion SHALL encolar un nuevo Trabajo_Impresion de tipo `REIMPRESION` para esa Orden y THE Proveedor_UI SHALL mostrar un toast "Comanda enviada a impresión · orden #N".
7. IF el encolado o la impresión de la Comanda falla, THEN THE Gestor_Ordenes SHALL completar de todos modos el envío de la Orden a cocina o la adición del ítem; la impresión nunca bloquea ni revierte la operación de negocio (el KDS es la fuente de verdad).
8. THE Servicio_Impresion SHALL garantizar idempotencia: el envío inicial de una Orden a cocina genera a lo sumo un Trabajo_Impresion de tipo `INICIAL` aunque la operación se reintente.
9. WHEN se agregan Items_Orden a una Orden en estado `EN_PREPARACION` o `ENTREGADA`, THE Servicio_Impresion SHALL encolar un Trabajo_Impresion de tipo `ADICION` que contenga únicamente los ítems agregados, con encabezado "ADICIÓN" y el número de la Orden; THE Servicio_Impresion SHALL NOT reimprimir automáticamente la Comanda completa.
10. WHEN una Orden con Aprobacion_Stock pasa a `ENVIADA_A_COCINA`, THE Servicio_Impresion SHALL encolar su Comanda igual que cualquier otra Orden. *(Nuevo en V2: en producción las órdenes aprobadas nunca se imprimían.)*
11. WHEN se aplica una Cortesia a una Orden ya enviada a cocina, THE Servicio_Impresion SHALL encolar un Trabajo_Impresion de tipo `ADICION` con el ítem de cortesía marcado como tal.

---

## Requisitos nuevos en V2

Los requisitos 19 a 26 formalizan funcionalidad que el restaurante usa hoy en producción y que la especificación V1 no cubría, más las reglas operativas que la auditoría identificó como faltantes.

### Requisito 19: Observaciones de preparación

**Historia de Usuario:** Como mesero, quiero anotar indicaciones de preparación para un plato o para toda la orden, para que cocina prepare exactamente lo que el cliente pidió.

#### Criterios de Aceptación

1. WHEN un usuario agrega o edita un Item_Orden, THE Gestor_Ordenes SHALL permitir registrar una Observacion_Preparacion de texto libre asociada a esa línea.
2. THE Gestor_Ordenes SHALL permitir registrar una Observacion_Preparacion de texto libre asociada a la Orden completa.
3. WHERE un Item_Orden tiene Observacion_Preparacion, THE Gestor_Cocina SHALL mostrarla junto al ítem en el KDS de forma visualmente distinguible.
4. WHERE una Orden tiene Observacion_Preparacion, THE Gestor_Cocina SHALL mostrarla destacada en la tarjeta de la Orden.
5. THE Servicio_Impresion SHALL incluir ambas Observaciones_Preparacion en la Comanda impresa.
6. THE Gestor_Ordenes SHALL limitar cada Observacion_Preparacion a 200 caracteres.

### Requisito 20: Cortesías autorizadas

**Historia de Usuario:** Como administrador, quiero invitar un plato a un cliente dejando constancia de quién lo autorizó y por qué, para controlar el impacto en el margen.

#### Criterios de Aceptación

1. WHEN el administrador aplica una Cortesia a una Orden, THE Gestor_Ordenes SHALL agregar un Item_Orden con precio unitario `$0.00`, marcado como Cortesia, con el administrador autorizante y la razón indicada.
2. THE Gestor_Ordenes SHALL permitir aplicar Cortesias únicamente a Órdenes en estado `ENVIADA_A_COCINA`, `EN_PREPARACION`, `LISTA` o `ENTREGADA`.
3. IF un usuario sin rol admin solicita aplicar una Cortesia, THEN THE Servicio_Auth SHALL denegar la acción.
4. WHEN se aplica una Cortesia, THE Gestor_Menu SHALL decrementar el `stockDelDia` del Plato correspondiente en la cantidad indicada.
5. IF el Plato de la Cortesia no está disponible o no tiene stock suficiente, THEN THE Gestor_Ordenes SHALL rechazar la Cortesia.
6. THE Gestor_Ordenes SHALL excluir las Cortesias del `subtotal` y del `total` de la Orden.
7. WHEN se aplica una Cortesia, THE Registro_Auditoria y THE Historial_Orden SHALL persistir el evento con el administrador autorizante, el plato, la cantidad y la razón, dentro de la misma transacción.
8. THE Sistema SHALL presentar las Cortesias visualmente diferenciadas en el KDS, en la pantalla de órdenes y en el detalle de la Orden, indicando quién las autorizó.
9. THE Gestor_Ordenes SHALL permitir al administrador buscar el Plato de la Cortesia por nombre.
10. THE Gestor_Ordenes SHALL permitir al administrador retirar una Cortesia que él mismo aplicó mientras la Orden no esté `COBRADA`, restaurando el stock y dejando registro.

### Requisito 21: Aprobación de órdenes sin stock suficiente

**Historia de Usuario:** Como mesero, quiero poder pedir autorización para tomar una orden cuando falta stock, para no perder la venta cuando la reposición está en camino.

#### Criterios de Aceptación

1. WHEN un usuario intenta enviar a cocina una Orden cuyos Items_Orden exceden el `stockDelDia` disponible, THE Gestor_Ordenes SHALL informar qué Platos faltan, con la cantidad solicitada y la disponible, y ofrecer solicitar una Aprobacion_Stock.
2. WHEN el usuario solicita una Aprobacion_Stock, THE Gestor_Ordenes SHALL registrar la Orden en estado `PENDIENTE_APROBACION` conservando el detalle de los Platos faltantes, y SHALL NOT decrementar stock, encolar Comanda ni mostrarla en el KDS.
3. THE Gestor_Ordenes SHALL presentar al administrador la lista de Órdenes en estado `PENDIENTE_APROBACION` con su detalle de faltantes.
4. WHEN el administrador aprueba una Orden en estado `PENDIENTE_APROBACION`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `ENVIADA_A_COCINA`, decrementar el stock, marcar la Orden como aprobada sin stock, registrar el administrador autorizante y la razón, y encolar la Comanda.
5. WHEN el administrador rechaza una Orden en estado `PENDIENTE_APROBACION`, THE Gestor_Ordenes SHALL cambiar el Estado_Orden a `CANCELADA` sin alterar el stock.
6. IF un usuario sin rol admin solicita aprobar o rechazar una Orden en estado `PENDIENTE_APROBACION`, THEN THE Servicio_Auth SHALL denegar la acción.
7. WHERE una Orden fue aprobada sin stock, THE Gestor_Cocina SHALL mostrar en el KDS una marca visible que lo indique.
8. WHEN se aprueba o rechaza una Orden, THE Registro_Auditoria y THE Historial_Orden SHALL persistir el evento con el administrador, la razón y la marca de tiempo.
9. THE Gestor_Ordenes SHALL permitir que el `stockDelDia` quede en 0 pero SHALL NOT permitir que quede negativo; la Aprobacion_Stock consume el stock disponible y registra el faltante como evidencia. *(Corrige el comportamiento de producción, donde aprobar dejaba stock negativo.)*

### Requisito 22: Modificación de órdenes ya enviadas a cocina

**Historia de Usuario:** Como mesero, quiero modificar una orden que ya está en cocina dejando constancia del motivo, para atender cambios del cliente sin perder trazabilidad.

#### Criterios de Aceptación

1. THE Gestor_Ordenes SHALL permitir modificar los Items_Orden de una Orden en estado `ENVIADA_A_COCINA`, `EN_PREPARACION` o `LISTA`.
2. WHEN un usuario modifica una Orden ya enviada a cocina, THE Gestor_Ordenes SHALL exigir una razón de texto libre no vacía.
3. WHERE una Orden está en estado `LISTA`, THE Gestor_Ordenes SHALL impedir eliminar Items_Orden ya preparados y SHALL impedir reducir su cantidad por debajo de la cantidad ya preparada.
4. WHEN se agregan Items_Orden a una Orden en estado `LISTA`, THE Gestor_Ordenes SHALL devolver el Estado_Orden a `EN_PREPARACION` y THE Gestor_Cocina SHALL señalar la Orden como modificada.
5. WHEN se modifica una Orden, THE Gestor_Ordenes SHALL marcarla como modificada, recalcular el `total` conservando Recargo_Envases y Envio, y registrar el evento en el Historial_Orden con la diferencia económica resultante.
6. WHEN se modifica una Orden, THE Gestor_Menu SHALL ajustar el `stockDelDia` por la diferencia neta de cada Plato y SHALL rechazar la modificación si el stock resultante fuera negativo. *(Corrige el comportamiento de producción, donde la edición saltaba la validación de stock.)*
7. THE Proveedor_UI SHALL mostrar al usuario el total anterior, el total nuevo y la diferencia antes de confirmar la modificación.
8. THE Gestor_Ordenes SHALL ejecutar la modificación de ítems, el ajuste de stock y el registro en el Historial_Orden dentro de una única transacción.

### Requisito 23: Historial de la orden

**Historia de Usuario:** Como administrador, quiero ver la línea de tiempo completa de una orden, para entender qué pasó, quién lo hizo y cuánto costó.

#### Criterios de Aceptación

1. THE Historial_Orden SHALL persistir un evento por cada uno de: creación de la Orden, cambio de Estado_Orden, alta, baja y cambio de cantidad de Items_Orden, aplicación y retiro de Cortesias, solicitud, aprobación y rechazo de Aprobacion_Stock, y registro de cobro.
2. THE Historial_Orden SHALL registrar en cada evento el usuario, su rol, la marca de tiempo, una descripción legible, el ítem afectado cuando aplique, el estado antes y después, la razón cuando aplique, y el impacto económico cuando aplique.
3. WHERE un usuario tiene rol admin, THE Sistema SHALL presentar el Historial_Orden de cualquier Orden como una línea de tiempo cronológica.
4. WHEN un usuario sin rol admin solicita consultar el Historial_Orden, THE Servicio_Auth SHALL denegar el acceso.
5. THE Historial_Orden SHALL ser inmutable: THE Sistema SHALL NOT permitir editar ni eliminar eventos ya registrados.
6. THE Historial_Orden SHALL derivar la identidad del autor de cada evento de la sesión firmada. *(Corrige el comportamiento de producción, donde el nombre y el rol del autor venían del cliente.)*

### Requisito 24: Tiempo estimado y priorización visual en cocina

**Historia de Usuario:** Como cocina, quiero ver de un vistazo qué orden va retrasada, para priorizar sin tener que calcular tiempos mentalmente.

#### Criterios de Aceptación

1. THE Gestor_Menu SHALL permitir al administrador definir los `minutosPreparacion` de cada Plato.
2. WHEN una Orden se envía a cocina, THE Gestor_Ordenes SHALL calcular sus Minutos_Estimados a partir de los `minutosPreparacion` de sus Platos.
3. WHILE una Orden está en la cola de cocina, THE Gestor_Cocina SHALL mostrar los minutos transcurridos desde su envío a cocina.
4. THE Gestor_Cocina SHALL clasificar visualmente cada Orden de la cola según el porcentaje de sus Minutos_Estimados ya consumido, en cuatro niveles: a tiempo (menos del 60 %), próxima (60 % a 90 %), urgente (90 % a 100 %) y retrasada (más del 100 %).
5. THE Gestor_Cocina SHALL ordenar la cola priorizando las Órdenes con mayor porcentaje de tiempo consumido.
6. IF un Plato no tiene `minutosPreparacion` definido, THEN THE Gestor_Ordenes SHALL usar un valor por defecto configurable y THE Sistema SHALL advertir al administrador en la pantalla de catálogo. *(Nuevo en V2: en producción el cálculo dependía de nombres de categoría que ya no existían, dejando el semáforo permanentemente en cero.)*
7. THE Gestor_Cocina SHALL derivar el tiempo transcurrido de la marca de envío a cocina, no de la última modificación de la Orden. *(Corrige la métrica de producción, que se falseaba con cualquier actualización.)*

### Requisito 25: Reportes de gestión

**Historia de Usuario:** Como administrador, quiero reportes del día y del período, para entender las ventas, el impacto de las cortesías y el de las modificaciones.

#### Criterios de Aceptación

1. THE Gestor_Reportes SHALL presentar, para una Jornada_Operativa seleccionada, el total vendido, el total cobrado en `EFECTIVO`, el total cobrado en `TRANSFERENCIA`, el número de Órdenes por Estado_Orden y el detalle de las Órdenes del día.
2. THE Gestor_Reportes SHALL excluir las Órdenes `CANCELADA` de los totales de venta y SHALL contabilizar como cobradas todas las Órdenes con cobro registrado, con independencia de su Estado_Orden. *(Corrige el reporte de producción, donde el total del día incluía canceladas y los cobros anticipados no aparecían en ningún subtotal por método.)*
3. THE Gestor_Reportes SHALL presentar, para un rango de fechas, el reporte de Cortesias: cantidad total, Órdenes afectadas, valor de menú regalado, ranking de Platos, ranking de administradores autorizantes y detalle por Cortesia con su razón.
4. THE Gestor_Reportes SHALL presentar, para un rango de fechas, el reporte de modificaciones: número de modificaciones, Órdenes modificadas, monto agregado, monto reducido, impacto neto, ranking de Platos agregados y eliminados, ranking de usuarios y razones más frecuentes.
5. THE Gestor_Reportes SHALL contabilizar como modificación únicamente los eventos de alta, baja y cambio de cantidad de Items_Orden originados en el Requisito 22; THE Gestor_Reportes SHALL NOT contabilizar como modificación las creaciones, Cortesias ni Aprobaciones_Stock. *(Corrige el reporte de producción, que inflaba los totales y mezclaba administradores en el ranking de meseros.)*
6. WHEN un usuario sin rol admin solicita cualquier reporte, THE Servicio_Auth SHALL denegar el acceso.
7. THE Gestor_Reportes SHALL permitir exportar el reporte de la Jornada_Operativa en un formato tabular.

### Requisito 26: Jornada operativa y zona horaria

**Historia de Usuario:** Como administrador, quiero que "el día" signifique lo mismo en todos los reportes y en el cierre de caja, para que los números cuadren con la realidad del local.

#### Criterios de Aceptación

1. THE Sistema SHALL definir los límites de una Jornada_Operativa en la zona horaria `America/Guayaquil`, con independencia de la zona horaria del servidor. *(Corrige el comportamiento de producción, donde el corte del día se desplazaba 5 horas al desplegar en UTC.)*
2. THE Gestor_Reportes y THE Gestor_Caja SHALL usar la misma definición de Jornada_Operativa.
3. THE Sistema SHALL presentar todas las fechas y horas al usuario en la zona horaria `America/Guayaquil` con formato local `es-EC`.
4. THE Gestor_Caja SHALL asociar cada Sesion_Caja a una única Jornada_Operativa.

---

## Trazabilidad: requisitos nuevos frente a la implementación existente

| Requisito | Origen | Estado en la rama `feature/update-all` |
|---|---|---|
| 1.6, 1.7 | Debilidad de producción | 1.7 implementado (`nav.landingPara`); 1.6 ya cumplido por diseño |
| 2.7 | Debilidad de producción | Cumplido (sesión JWT + `apiSession`) |
| 3.8, 3.9 | Bloqueante de la V1 | **No implementado** — impide cargar el catálogo |
| 3.10, 3.11 | Producción | No implementado |
| 4.6–4.9 | Producción y auditoría | 4.7 parcial; 4.8 cumplido; 4.9 no implementado |
| 5.6–5.8 | Producción y auditoría | **No implementado** |
| 6.9 | Bloqueante de la V1 | **No implementado** — impide cobrar cualquier orden |
| 6.10 | Producción | No implementado |
| 7.4, 7.5 | Producción | 7.4 cumplido; 7.5 cumplido por diseño |
| 9.6–9.9 | Producción y auditoría | 9.9 cumplido; 9.6–9.8 no implementados |
| 13.8 | Auditoría | No implementado |
| 14.7 | Producción | Cumplido (`useAudioUnlock`) |
| 16.5 | Debilidad de producción | Parcial |
| 17.7–17.11 | Auditoría de diseño | **No implementado** |
| 18.10, 18.11 | Debilidad de producción | Requisito 18 completo sin implementar |
| 19 | Producción | **No implementado** |
| 20 | Producción | **No implementado** |
| 21 | Producción | **No implementado** |
| 22 | Producción | **No implementado** |
| 23 | Producción | Parcial (`AuditEntry` genérico, sin vista por orden) |
| 24 | Producción | **No implementado** |
| 25 | Producción | **No implementado** |
| 26 | Debilidad de producción | No implementado |
