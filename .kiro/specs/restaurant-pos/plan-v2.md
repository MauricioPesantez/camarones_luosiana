# Plan de Implementación V2 — Camarones Louisiana

> Fecha: 2026-07-20 · Rama base: `feature/update-all` · Requisitos: [`requirements.md`](./requirements.md) V2
>
> Decisiones tomadas antes de escribir este plan:
> - **Lanzamiento limpio.** Sin migración de datos desde la base de producción. Se siembra catálogo y usuarios de cero.
> - **El rol `digital` desaparece.** Su capacidad se pliega al modelo de Canal (Requisitos 4.7 y 9.6).
> - **Alcance V2 confirmado:** cortesías, aprobación sin stock, reportes e historial por orden entran; migración de datos no.

---

## 1. Decisión de arquitectura: continuar, no reescribir

**Se continúa sobre `feature/update-all`.** Justificación:

| Criterio | `main` (producción) | `feature/update-all` |
|---|---|---|
| Contraseñas | Texto plano, comparación con `===` | bcrypt |
| Sesión | `localStorage`, editable desde devtools para volverse admin | JWT en cookie httpOnly + middleware edge |
| Autorización | 3 endpoints de 25 validan algo, y lo hacen con un `adminId` que envía el cliente | Middleware por ruta + revalidación en casos de uso |
| Precio de venta | Lo envía el navegador | Se lee del catálogo en servidor |
| Aritmética de dinero | `Decimal` de Prisma mezclado con `number` | `Money` en centavos, con pruebas |
| Stock | Lectura fuera de transacción, lost update garantizado con concurrencia | Transaccional |
| Total al editar | Pierde recargo y envío silenciosamente | Derivado del dominio |
| Máquina de estados | Ninguna: `PATCH` acepta cualquier string | Tabla de transiciones con pruebas |
| Pruebas | 0 | 282 |

El núcleo de dinero y autorización de la rama nueva es correcto y está probado; es exactamente lo que `main` hace mal y lo más caro de volver a construir. Lo que falta es la **última milla**: cablear transiciones a la interfaz, las funcionalidades de negocio que producción sí tiene, y el sistema de diseño.

Lo que se conserva de `main` es el **conocimiento del negocio**, no el código: reglas, textos, flujos y la ergonomía de las pantallas de cocina y de toma de orden, que están mejor resueltas que en la rama nueva.

### Deuda técnica que hereda la rama nueva

| Deuda | Impacto | Fase |
|---|---|---|
| `PollingNotifier.notificarCambio` es un no-op | El puerto existe pero no hace nada; ningún cambio se propaga salvo por el polling del cliente | F4 |
| Sin pruebas de la capa de presentación (falta `jsdom`) | Los dos bloqueantes de la V1 eran de wiring, exactamente lo que ninguna prueba cubría | F0 |
| Sin índices en `Order.createdAt` | Irrelevante hoy (15 órdenes/día), relevante al año | F5 |
| `next build` no corre en CI | La regresión se detecta a mano | F0 |
| `.env` con secretos versionado localmente | `JWT_SECRET` debe rotarse antes del lanzamiento | F5 |

---

## 2. Estrategia de fases

Seis fases. **F0 y F1 producen un sistema lanzable**; el resto agrega valor de forma incremental sin volver a romper nada.

```
F0 Desbloquear ──▶ F1 Operación real ──▶ F2 Impresión ──▶ F5 Lanzamiento
        │                   │                  ▲
        └──▶ F3 Diseño ─────┴──▶ F4 Gestión ───┘
```

| Fase | Objetivo | Requisitos | Criterio de salida |
|---|---|---|---|
| **F0** | Que el sistema pueda completar una venta | 3.8, 3.9, 6.9, 17.9 | Una orden va de creada a cobrada y aparece en el cierre de caja |
| **F1** | Paridad operativa con producción | 5, 19, 21, 22, 23, 24 | El restaurante podría operar un día completo sin volver a `main` |
| **F2** | Comanda impresa | 18 | Cocina recibe el ticket físico y puede reimprimirlo |
| **F3** | Sistema de diseño y ergonomía | 17.7–17.11 | Ninguna pantalla define estilos de control ad hoc |
| **F4** | Cortesías, reportes y cierre robusto | 20, 25, 26, 13.8 | El administrador cierra el día con los tres reportes |
| **F5** | Endurecimiento y lanzamiento | 4.9, 9.8, 16.5 | Despliegue con datos sembrados y secretos rotados |

---

## Fase 0 — Desbloquear el ciclo de venta

> Sin esta fase el sistema es inoperable, con independencia de lo bien que esté construido por dentro. Es la fase más corta y la de mayor retorno.

- [x] **0.1 Gestión de Categorías (R3.8, R3.9)**
  - Dominio: `Category` ya existe; agregar `orden: number` para el ordenamiento de presentación
  - ~~Puerto `MenuRepository`~~ → **puerto propio `CategoryRepository`**: `listar`, `obtener`, `guardar`, `eliminar`, `reordenar`. Motivo: `MenuRepository` vive dentro de `TransactionalRepositories` y lo reciben todos los casos de uso de orden; el CRUD de catálogo no participa en ninguna transacción de venta. A `MenuRepository` solo se le añadió `contarPorCategoria`
  - Caso de uso `GestionarCategorias` con pruebas de la regla de borrado
  - `GET/POST /api/menu/categorias`, `PATCH/DELETE /api/menu/categorias/[id]`, `PUT /api/menu/categorias/orden`
  - `PlatoForm`: reemplazar el `<input type="text">` de `categoriaId` por un selector poblado desde el servidor
  - **Verificación:** un administrador crea una categoría y un plato sin tocar la base de datos
  - **Hecho:** migración `20260721000000_categoria_orden`; `PrismaCategoryRepository` traduce la violación de clave foránea (`P2003`) a `CATEGORIA_CON_PLATOS`, de modo que la carrera entre contar y borrar produce el mismo error que el camino comprobado; `CategoriasPanel` nuevo; `MenuAdminTable` ya no imprime el cuid de la categoría

- [x] **0.2 Despacho de la orden (R6.9)**
  - `EntregarOrden` y `/api/orders/[id]/entregar` ya existen: falta exclusivamente el control en la interfaz
  - Añadir la acción "Entregar" en la lista de órdenes activas de `/orden`, visible solo en estado `LISTA`, con confirmación y toast
  - `OrdenesActivasList` pasa de ser una lista de solo lectura a exponer la acción por estado
  - **Verificación:** prueba de la máquina de estados que recorre `ABIERTA → … → CERRADA` invocando cada transición desde el cliente API
  - **Hecho:** `entregarOrden` en `presentation/api/orders.ts`; `puedeEntregar` y `mensajeConfirmarEntrega` en `orderTaking.ts`; acción por fila en `OrdenesActivasList`; handler `entregar` en `OrderTakingContainer` (refresca la lista siempre, incluso si otro terminal ya despachó). Cubierto por `presentation/api/orders.cycle.test.ts`

- [x] **0.3 Cobertura de las transiciones desde presentación (R6.9)**
  - Instalar `jsdom` y `@testing-library/react` (la V1 difirió todas las pruebas de UI, y ahí estaban los dos bloqueantes)
  - Prueba de contrato: por cada arista de `Order.TRANSICIONES` alcanzable por un operador, existe un control que la dispara
  - **Verificación:** la prueba falla si se agrega una transición sin interfaz
  - **Hecho:** `containers/transiciones.contract.test.tsx`. Las aristas se derivan de `Order.transicionesDesde()` (accesor nuevo, solo lectura), no de una lista escrita a mano. Cada arista se clasifica en `CUBIERTAS` (se renderiza la pantalla, se pulsa el control y se verifica la petición sobre `fetch`), `NO_OPERADOR` (motivo escrito) o `PENDIENTES` (trinquete de coincidencia exacta: solo puede encoger). `jsdom` se activa por archivo, no global, para no penalizar las ~300 pruebas de Node. Comprobado con dos mutaciones: quitar el botón "Entregar" y agregar una arista al dominio hacen fallar la prueba
  - **Destapó:** tres aristas de R7 sin control → tarea 1.9

- [x] **0.4 Etiquetas legibles de estado (R17.9)**
  - `presenters/order/estadoOrden.ts`: mapa `Estado_Orden → etiqueta en español` + tono de color, como función pura probada
  - ~~Sustituir las cinco impresiones directas del enum~~ → eran **dos** (`OrdenesActivasList:73`, `OrderTakingContainer:346`); `OrderCard` y las tablas de admin ya mapeaban
  - **Hecho:** `etiquetaEstado`/`tonoEstado`/`clasesTono` con `Record<OrderStatus, …>` exhaustivo — agregar un estado al dominio rompe la compilación hasta que se le dé etiqueta. Tono **semántico** (`pendiente`/`atencion`/`curso`/`cerrado`/`anulado`), no color: F3 cambiará solo el mapa de clases. Presentador `EstadoBadge` porque el marcado estaba duplicado literal en los dos sitios

- [x] **0.5 Pantalla de inicio**
  - `/` hoy dice "Proyecto base configurado". Redirigir a `landingPara(sesión)`, que ya está implementado y probado
  - **Hecho:** server component (`runtime = "nodejs"`, `dynamic = "force-dynamic"`), sin parpadeo de carga ni JavaScript. `SessionUser` ya satisface `PerfilNav`, así que `landingPara` se reutiliza sin adaptador
  - **Cuidado:** `landingPara` devuelve `"/"` cuando el perfil no tiene ninguna pantalla visible; redirigir a ciegas sería un bucle infinito. La página lo detecta y renderiza un aviso

- [x] **0.6 CI mínimo**
  - GitHub Actions: `npm ci`, `tsc --noEmit`, `vitest run`, `next build` en cada push
  - **Hecho:** `.github/workflows/ci.yml` con `prisma generate` (los tipos del cliente son generados), lint y `prisma validate`. Requiere `DATABASE_URL`/`DIRECT_URL`/`JWT_SECRET` con valores **falsos y evidentes**: `PrismaClient` se instancia al importar el módulo y `next build` importa el contenedor. La build no abre ninguna conexión

---

## Fase 1 — Paridad operativa con producción

- [x] **1.1 Cantidades y observaciones en el ítem (R5.6, R5.7, R19)**
  - Dominio: `OrderItem` con `observacion?: string` (máx. 200) y `Order.cambiarCantidad(itemId, cantidad)`
  - Casos de uso `CambiarCantidadItem` (ajusta stock por la diferencia) y extensión de `AgregarItemAOrden` con observación
  - `Order.observacion` para la nota general
  - `PATCH /api/orders/[id]/items/[itemId]`
  - **Interfaz:** stepper `−/+` en cada línea del carrito, campo de observación por línea y textarea de observación general
  - **Ergonomía:** el stepper agrupa los cambios y confirma una sola vez, en lugar de una petición por toque como hoy
  - **Pruebas:** conservación de stock al subir y bajar cantidad; límite de 200 caracteres
  - **Hecho:** `CambiarItemDeOrden` recibe la cantidad **absoluta** y calcula el delta de stock dentro de la transacción; con incrementos, dos peticiones cruzadas descontarían el doble. Fusión de líneas (R5.7) solo cuando coincide la observación: "Ceviche sin cebolla" y "Ceviche" son platos distintos para cocina. Cantidad 0 se rechaza — quitar la línea es `QuitarItem`, que restaura todo el stock. Migración `20260721010000_observaciones_preparacion`
  - **También:** el KDS muestra ambas observaciones (R19.3, R19.4). Sin eso la funcionalidad sería backend sin interfaz, el modo de fallo de la V1
  - **Defecto corregido en el diseño:** el caso de uso mutaba la línea antes de ajustar el stock; una cantidad inválida dejaba el agregado a medias en memoria aunque la base revirtiera. Ahora valida todo antes de mutar nada (`OrderItem.esCantidadValida`)

- [x] **1.2 Modificación de órdenes ya enviadas (R22, R6.10)**
  - Caso de uso `ModificarOrdenEnCocina`: recibe un diff de acciones (`agregar`/`cambiar_cantidad`/`quitar`) y una razón obligatoria
  - Reglas: en `LISTA` no se elimina ni se reduce por debajo de lo ya preparado; agregar devuelve la orden a `EN_PREPARACION`
  - Todo en una transacción junto con el ajuste de stock y el `Historial_Orden`
  - **Interfaz:** modal de edición con el diff visible (total anterior, total nuevo, diferencia) y razón obligatoria
  - **Pruebas:** las cuatro reglas de `LISTA`; el total conserva recargo y envío (el bug #9 de producción); rechazo por stock insuficiente
  - **Hecho:** `POST /api/orders/[id]/modificar` con el diff entero en una petición — trocearlo por ítem haría imposible la transacción única de R22.8. Nueva arista `LISTA → EN_PREPARACION` en la máquina de estados (R6.10), cubierta en la prueba de contrato. Migración `20260722000000_orden_modificada`
  - **Se cerró el atajo que anulaba R22.2:** `AgregarItemAOrden`, `QuitarItem` y `CambiarItemDeOrden` admitían `EN_PREPARACION` sin razón, así que cualquiera esquivaba el motivo usando el endpoint directo. Ahora el camino directo es `ABIERTA` + `ENTREGADA` (running tab, que R22.1 deja fuera de su alcance) y los tres estados en cocina pasan **solo** por la modificación auditada. `permiteEditarItems` es el espejo exacto en cliente y hay una prueba de que ningún estado cae en los dos lados
  - **Stock por diferencia neta de cada plato** (R22.6), no acción por acción: un `quitar` de 3 más un `agregar` de 4 del mismo plato consume 1, no 4. En secuencia fallaría por stock insuficiente teniendo existencias de sobra
  - **Sin `cantidadPreparada` por línea:** en `LISTA` la cantidad preparada *es* la cantidad actual, porque R22.3 impide bajarla y agregar unidades devuelve la orden a `EN_PREPARACION`. La invariante se sostiene sola; un campo extra sería estado redundante que se puede desincronizar
  - **La razón se persiste ya**, en `AuditEntry` (`MODIFICAR_ORDEN`) con autor, estado previo, diff e impacto económico. Exigir un motivo y tirarlo hasta que exista el `Historial_Orden` habría sido teatro; 1.3 añade el evento de la línea de tiempo **dentro de esta misma transacción**
  - **También:** el KDS marca la orden modificada (R22.4) con su prueba de render — junto con las observaciones de 1.1, que hasta ahora no tenían ninguna. Y la ✕ del carrito desaparece en `ENTREGADA`, donde `QuitarItem` siempre la habría rechazado: era un control que solo podía fallar

- [x] **1.3 Historial de la orden (R23)**
  - Dominio `OrdenEvento` (inmutable): `tipo`, `usuarioId`, `rol`, `descripcion`, `itemAfectado?`, `antes?`, `despues?`, `razon?`, `impacto?: Money`, `timestamp`
  - Puerto `OrdenEventoRepository` + `PrismaOrdenEventoRepository`
  - Emisión desde cada caso de uso que muta la orden, **dentro de su transacción**
  - `GET /api/orders/[id]/historial` (solo admin)
  - **Interfaz:** `HistorialTimeline` en el detalle de orden del panel de administración
  - Nota: el autor sale de la sesión, nunca del cuerpo de la petición (R23.6)
  - **Hecho:** `historial: OrdenEventoRepository` se sumó a `TransactionalRepositories`, así que cada caso de uso lo recibe **transaccional** y su evento se confirma o revierte con el cambio (probado: una cantidad inválida no deja evento). Emiten CREACION, CAMBIO_ESTADO (×4 transiciones), ITEM_AGREGADO/QUITADO/CANTIDAD, MODIFICACION, COBRO y CANCELACION. Migración `20260723000000_historial_orden`
  - **Las cuatro transiciones se volvieron transaccionales.** Eran `plain` (una escritura, sin actor); para asentar el evento con autor y de forma atómica ahora pasan por el `TransactionRunner`. Toda su mecánica idéntica vive una vez en `transicionarConHistorial`; cada caso de uso solo aporta destino, texto y la notificación al KDS (efecto posterior al commit, fuera de la transacción). Threading de `actor` hasta `AgregarItemAOrden`/`QuitarItem`/`CambiarItemDeOrden`, que no lo recibían
  - **`OrdenEvento` es distinto de `AuditEntry`, a propósito.** Auditoría (R16) es el libro global de acciones sensibles que se filtra por usuario/acción/fecha; el historial (R23) es la biografía de **una** orden, leída de corrido. `CancelarOrden` y `ModificarOrdenEnCocina` escriben en **ambos**: un cambio de estado corriente vive solo en el historial y no ensucia la auditoría
  - **Un solo evento MODIFICACION por lote** (R22.5), con la diferencia total y la razón; la granularidad por ítem (R23.1) la cubren los casos de uso directos. Un `Record<OrdenEventoTipo,…>` exhaustivo de etiquetas y tono hace que un tipo nuevo no compile hasta mapearlo
  - **Alcance de la interfaz:** el selector de `/admin/ordenes` lista las órdenes activas; el listado de órdenes ya cerradas necesita un endpoint que aún no existe y llega con los reportes (F4). El `HistorialTimeline` ya sirve cualquier `orderId`

- [x] **1.4 Aprobación de órdenes sin stock (R21)**
  - Nuevo `OrderStatus.PENDIENTE_APROBACION` y sus aristas en la máquina de estados
  - `Order.faltantes: {menuItemId, nombre, solicitado, disponible}[]` congelado al solicitar
  - Casos de uso `SolicitarAprobacionStock`, `AprobarOrdenSinStock`, `RechazarOrdenSinStock`
  - Al aprobar: consume el stock disponible **sin bajar de 0** (R21.9, corrige producción), marca `aprobadaSinStock`, encola comanda
  - `GET /api/orders/pendientes-aprobacion`, `POST /api/orders/[id]/aprobar|rechazar`
  - **Interfaz:** modal de faltantes al enviar a cocina; panel de pendientes en `/admin` con polling
  - **Pruebas:** el stock nunca queda negativo; rechazar no toca el stock; no-admin recibe 403
  - **Conflicto de modelado resuelto sin tocar Property 1.** R21.1 habla de "enviar a cocina una orden que excede el stock", pero R3.3/Property 1 descuentan stock **al agregar el ítem**: una orden `ABIERTA` ya consumió su stock y nunca podría "faltar". Solución: la orden con faltantes **nace directamente en `PENDIENTE_APROBACION`** (`SolicitarAprobacionStock` es hermano de `CrearOrdenConItems`, no un paso posterior) y **no compromete stock** hasta que se aprueba. Así el descuento-al-agregar sigue intacto para las órdenes normales, y `PENDIENTE_APROBACION` no tiene arista de entrada desde `ABIERTA` — es un estado inicial alternativo
  - **`PENDIENTE_APROBACION` fuera de `activas()`** (R21.2): no entra al KDS ni a la lista de órdenes en curso; solo lo ve el admin en su panel vía `pendientesAprobacion()`
  - **Property 12 sostenida:** aprobar consume `min(pedido, disponible)` por plato, nunca por debajo de 0 (corrige el bug de producción del stock negativo). El faltante no se "cubre": se prepara lo que hay y el snapshot congelado queda como evidencia (R21.9). La orden conserva la cantidad pedida —es lo que el cliente ordenó—; ajustar lo servido es una modificación aparte (R22)
  - **Autorización en profundidad:** los endpoints usan `requireAdmin` y los casos de uso revalidan el rol (`APROBACION_REQUIERE_ADMIN`); rechazar es cancelar desde `PENDIENTE_APROBACION`, que la máquina de estados ya exige admin. Ambos asientan `AuditEntry` **y** `OrdenEvento` (R21.8)
  - **Compose relajado:** `MenuGrid` gana un modo `permitirSinStock` que deja sobre-pedir un plato disponible; al "Crear orden", si el borrador excede el stock aparece el `FaltantesModal` (con lo pedido/disponible/faltante) que ofrece solicitar la aprobación. El chequeo cliente es espejo de `calcularFaltantes`; el servidor manda (`APROBACION_NO_REQUERIDA` si en realidad alcanza)
  - **También:** las dos aristas nuevas (`PENDIENTE_APROBACION → ENVIADA_A_COCINA` / `→ CANCELADA`) entran a la prueba de contrato como CUBIERTAS, ejercidas desde `AprobacionesContainer` con razón obligatoria. Nuevos eventos de historial `APROBACION_SOLICITADA/CONCEDIDA/RECHAZADA` (ya estaban declarados en el enum desde 1.3)
  - **Pendiente para F2 (impresión):** al aprobar solo se notifica al KDS; encolar la Comanda (R21.4, R33.10) llega con el Servicio_Impresion

- [x] **1.5 Tiempo estimado y semáforo de cocina (R24)**
  - `MenuItem.minutosPreparacion` con valor por defecto configurable y aviso en el catálogo cuando falta (R24.6)
  - `Order.minutosEstimados` calculado al enviar a cocina; `Order.enviadaACocinaEn` como marca de tiempo del cronómetro (R24.7)
  - Función pura `nivelUrgencia(transcurridos, estimados)` → `A_TIEMPO | PROXIMA | URGENTE | RETRASADA` con los cortes 60/90/100 %
  - **Interfaz:** en cada tarjeta del KDS, minutos transcurridos, barra de progreso y color por nivel; la cola se ordena por urgencia
  - **Pruebas:** los cuatro niveles, incluidos los bordes exactos
  - **Hecho:** migración `20260727000000_tiempo_preparacion` (tres columnas nulables). `registrarEnvioACocina(minutos, cuando)` es espejo de `registrarCobro`: transiciona **primero** y solo entonces congela el estimado y estampa la hora, así una transición rechazada no reinicia el cronómetro de la orden más atrasada. El estimado se calcula una sola vez, dentro de la transacción, con el `MenuRepository` transaccional
  - **El estimado es el máximo, no la suma.** Cocina prepara en paralelo: la orden está lista cuando termina el plato más lento. Sumar daría estimados absurdos (seis platos ⇒ hora y media) y el semáforo diría "a tiempo" con la orden ya retrasada, que es justo lo que R24 quiere evitar. Por lo mismo la cantidad no alarga el estimado: tres ceviches salen de la misma tanda
  - **Las dos puertas a cocina estampan.** `EnviarACocina` y `AprobarOrdenSinStock` comparten `estimarMinutosDePreparacion`; si solo lo hiciera la primera, la orden aprobada sin stock —la que ya llegó con problemas— quedaría "a tiempo" para siempre. Se añadió un hook `transicionar` a `transicionarConHistorial` para que la transición con datos propios siga viviendo en el helper común, con un guardia que rechaza (`ORDER_TRANSICION_INCOMPLETA`) si no deja la orden en el estado destino: el evento de historial nunca describe un cambio que no ocurrió
  - **Valor por defecto configurable de verdad** (R24.6): `MINUTOS_PREPARACION_DEFECTO` es el fallback del dominio y `minutosPreparacionDefecto()` lo sobreescribe por entorno. Una configuración vacía, no entera o ≤ 0 cae en el fallback en vez de propagar un cero: el semáforo tiene que seguir significando algo con una variable mal escrita, que es como se apagó en producción. El aviso del catálogo no nombra el número, así que el cliente no puede divergir del servidor
  - **La cola cambió de criterio de orden.** Antes iban primero las órdenes sin atender; ahora manda el porcentaje consumido (R24.5) y el badge "Nueva" sigue destacándolas (R14.3). Dos decisiones que no se leen del requisito: las órdenes `LISTA` van al final —su cronómetro sigue corriendo y encabezarían siempre la cola, desplazando a la orden urgente que sí hay que cocinar— y el empate se rompe por número, de modo que una cola sin cronómetro (órdenes anteriores a R24) degrada al orden que la pantalla ya tenía en vez de quedar indefinido
  - **`urgenciaDe` devuelve `null` cuando no hay nada que medir** y la tarjeta omite el semáforo entero: más honesto que pintar "0 min · a tiempo" para una orden cuyo tiempo nadie conoce. El nivel viaja con etiqueta además del tono, porque cocina lee la pantalla a distancia y el color solo no es un canal fiable
  - **El cronómetro es del cliente** (`useAhora`, 15 s): los minutos se derivan de `enviadaACocinaEn`, así que la cuenta sigue subiendo aunque la red falle y el KDS muestre "Reconectando…"
  - **La modificación en cocina extiende el estimado, nunca lo recalcula** (R22.4 × R24.2). `ModificarOrdenEnCocina` no lo tocaba: agregar un apanado de 25 min a una orden estimada en 8 la dejaba `RETRASADA` desde el instante de la modificación y para siempre, justo en la orden que más se manipula. `Order.extenderEstimadoDePreparacion` toma el máximo con lo que ya había —recalcular de cero dejaría que encogiera al quitar el plato lento, castigando hacia atrás trabajo ya hecho— y **no toca `enviadaACocinaEn`**, que reiniciarlo es el fallo de producción de R24.7. Los minutos salen de los `MenuItem` ya resueltos por el diff: cero lecturas extra dentro de la transacción
  - **Escala de urgencia propia en tokens** (`--success/--warning/--urgent/--overdue`, R17.8). Antes los cuatro niveles se apoyaban en `primary` con opacidades, y eso fallaba dos veces: `primary` ya significa "Nueva", "tiene observación" y "aprobada sin stock" en la misma tarjeta, y su tono se invierte entre temas, de modo que la urgencia oscurecía en claro y aclaraba en oscuro. La escala **no reutiliza `--destructive`** para el último paso: ese token tiene que ser un rojo claro en tema oscuro para servir a `text-destructive`, y un relleno con texto encima necesita lo contrario; un solo token no puede cumplir los dos usos sobre AA
  - **El semáforo subió a `text-lg`**, al nivel del número de orden. Estaba en `text-xs`, el texto más pequeño de la tarjeta: la señal que hay que resolver de un vistazo era menos legible que el identificador, que ya se conoce. `tabular-nums` evita que la cifra baile en cada tic
  - **`src/app/urgencia.contrast.test.ts` lee `globals.css` y mide.** Cada nivel cumple 4.5:1 con su foreground (texto del indicador) y 3:1 contra la pista `--muted` (barra de progreso), en ambos temas. La primera versión de la escala pasaba el primer umbral y fallaba el segundo —el ámbar claro daba 1.47:1 contra su pista y la barra desaparecía en el nivel más común—; la prueba lo cazó y está comprobada por mutación. **El tono no es canal suficiente**: verde y ámbar tienen la misma luminancia en tema claro, así que el indicador siempre lleva etiqueta de texto y `RETRASADA` va en versalitas
  - **Accesibilidad del campo de minutos:** `aria-invalid` más `aria-describedby` que suma el id del error al de la ayuda. Sin eso el lector anunciaba el campo como válido y el `role="alert"` quedaba huérfano. Y `aria-valuetext` de la barra ya no recorta el exceso: una orden al triple de su estimado no puede anunciarse igual que una que acaba de agotarlo
  - **Verificado:** `tsc --noEmit`, `next lint`, `prisma validate`, `next build` y 529 pruebas en verde (28 en `kds.test.ts`, 14 en `OrderCard.test.tsx`, 7 en `EnviarACocina.test.ts`, 18 de contraste, 4 de `PlatoForm`)
  - **Queda abierto:** `--destructive` en tema oscuro da 3.88:1 con su foreground y no llega a AA. Es preexistente y afecta a toda la aplicación (botones de borrar, textos de error), no al semáforo, que ya no lo usa. Corresponde a F3

- [x] **1.6 KDS legible a distancia**
  - Recuperar de producción lo que funcionaba: ítems en tipografía grande, badge de canal, mesa o cliente, mesero, observaciones destacadas, marca de orden modificada
  - Cocina lee la pantalla a más de un metro; hoy la tarjeta usa el mismo tamaño de texto que un formulario
  - **Hecho:** la tarjeta recupera la jerarquía que funcionaba en producción sin copiar su modelo inseguro ni sus colores literales: badge exhaustivo de Canal, mesa o nombre de cliente como título de `text-3xl`, número de orden separado, mesero, cantidades en `text-3xl`, platos y observaciones generales en `text-2xl`, notas por ítem en `text-xl`, y acciones de 52 px con texto grande. Las marcas `Nueva`, `Lista`, `Modificada` y `Aprobada sin stock` conservan texto además del tono
  - **El nombre del mesero cruza las capas sin duplicarse en la base.** `Order` conserva `creadoPorId` como identidad y admite `creadoPorNombre` como enriquecimiento de solo lectura; `PrismaOrderRepository` incluye `creadoPor.nombre` junto con los ítems en todas sus lecturas y `toOrderDTO` lo expone. La fuente de verdad sigue siendo `User.nombre`, no se añadió columna ni migración, React no consulta infraestructura y no aparece un N+1 por tarjeta
  - **View-model puro y exhaustivo:** `etiquetaCanal` es un `Record<OrderChannel, string>` —un canal nuevo no compila hasta tener rótulo— y `referenciaOrden` decide mesa/cliente con fallbacks legibles para órdenes históricas incompletas. `OrderCard` solo pinta el DTO; `KdsContainer` conserva polling, reloj y acciones
  - **Densidad deliberada:** el tablero pasa de cuatro a tres columnas en escritorio y de `sm` a `md` para la segunda columna. Así cada tarjeta conserva ancho para la tipografía de cocina; comprobado en navegador real a 1366×900 (tres columnas) y 768×1024 (dos columnas), sin overflow horizontal ni recortes en los elementos operativos
  - **Verificado:** `tsc --noEmit`, `next lint`, `prisma validate`, `next build` y 538 pruebas en verde. El trinquete incluye 31 pruebas puras de KDS, 17 de render de `OrderCard` y 2 del mapper Prisma para el enriquecimiento del creador

- [x] **1.7 Máquina de estados dependiente del canal (R4.6, R9.6, R9.7, R24)** *(ampliada: era solo "cobro anticipado por canal")*
  - Esta tarea es lo que reemplaza al rol `digital` de producción: la capacidad pasa a ser del Canal, no del rol
  - `CobrarOrden` acepta Órdenes `DELIVERY` y `RETIRAR` desde `ENVIADA_A_COCINA` en adelante
  - Una Orden cobrada antes de estar lista **permanece en la cola del KDS** hasta marcarse `LISTA` (R9.7): el cobro deja de ser sinónimo del fin del ciclo
  - `esCobrable` en el view-model de cobro pasa a depender del Canal, no solo del Estado_Orden
  - `CrearOrden`: nombre de cliente obligatorio en `RETIRAR` y `DELIVERY` (R4.6)
  - **Interfaz:** en la lista de cobrables, distintivo para las Órdenes cobradas que siguen en producción; en el KDS, marca de "ya pagada" para que cocina no la retenga

  **Ampliación: `LISTA` deja de tener un solo sucesor.** El destino depende del Canal, porque "entregar" son tres acciones físicas distintas y hoy las tres comparten estado y botón:

  ```
  SALON     LISTA ──▶ COBRADA          (no hay paso de entrega)
  RETIRAR   LISTA ──▶ ENTREGADA ──▶ COBRADA
  DELIVERY  LISTA ──▶ EN_CAMINO ──▶ ENTREGADA ──▶ COBRADA
  ```

  - **`SALON` pierde `ENTREGADA`** y cobra directamente desde `LISTA`. Decisión del negocio: el mesero sirve y cobra, marcar "servido en mesa" era un clic por orden que nadie iba a dar de forma fiable. Se acepta el riesgo de poder cobrar comida que sigue en el pase — en la práctica nadie pide la cuenta antes de que llegue el plato
  - **`ENTREGADA` sobrevive con un significado único:** el pedido salió de las manos del restaurante hacia el cliente. En `RETIRAR` lo recoge el cliente; en `DELIVERY` llega a su destino
  - **`EN_CAMINO` es nuevo y solo alcanzable en `DELIVERY`.** Hoy `ENTREGADA` aplasta dos momentos que el cliente vive como distintos: la moto salió, y la moto llegó. La página de tracking diría "entregado" con el pedido todavía en la avenida — que es justo cuando el cliente mira
  - **El running tab (R5.5) se muda a `LISTA ⟲ EN_PREPARACION`.** Hoy vive en el autolazo `ENTREGADA → ENTREGADA`, que es una **arista muerta**: nada la recorre, porque agregar ítems no es un cambio de estado (`AgregarItemAOrden` muta la orden sin llamar a `transicionarA`). En `LISTA` la vuelta a `EN_PREPARACION` es real y ya existe por R6.10: pedir otra cerveza significa que alguien tiene que servirla. Requiere admitir `LISTA` en `AgregarItemAOrden` para canal `SALON` **sin razón obligatoria** — R22.1 ya deja el running tab fuera de su alcance, así que la excepción solo se muda de `ENTREGADA` a `LISTA`
  - **Se borra el autolazo `ENTREGADA → ENTREGADA`.** No cambia ningún comportamiento: solo conseguía que `puedeTransicionarA(ENTREGADA)` mintiera desde `ENTREGADA` y que la prueba de contrato cargara una excepción escrita a mano
  - **Coste real que esto tiene:** `Order.TRANSICIONES` deja de ser un `Record<OrderStatus, OrderStatus[]>` plano. Toca `transicionarA`, `puedeTransicionarA`, `esTerminal` y `transicionesDesde` — y de este último **deriva la prueba de contrato de 0.3**, que pasará a iterar aristas *por canal* en vez de aristas sueltas. Es el cambio de dominio más grande desde el arranque de la V2; no es un ajuste de dos líneas
  - **Etiquetas por canal.** Un solo texto genérico para tres acciones distintas es parte de por qué el clic de salón se sentía burocrático. `mensajeConfirmarEntrega` y `mensajeOrdenEntregada` pasan a depender del Canal: "Retirada por el cliente" / "En camino" / "Entregada al cliente". Los `Record<OrderStatus, …>` de `estadoOrden.ts` son exhaustivos, así que `EN_CAMINO` no compila hasta tener etiqueta y tono — probablemente un tono `transito` nuevo, que la escala de tokens de 1.5 ya puede vestir
  - **Compensación por perder `ENTREGADA` en salón:** el mesero deja de distinguir "llévalo a la mesa" de "cóbrale a la mesa". Sin clic no hay dato, pero sí hay tiempo: la lista de órdenes activas muestra **"Lista hace N min"** derivado del cronómetro de 1.5. "Lista hace 1 min" es ve a buscarla; "Lista hace 25 min" es ya está comiendo. Menos preciso que un estado, gratis en clics, y el mesero lo interpreta sin que nadie se lo explique
  - **Pruebas:** `SALON` en `ENVIADA_A_COCINA` se rechaza; `DELIVERY` en `ENVIADA_A_COCINA` se acepta; una Orden cobrada anticipadamente sigue apareciendo en `ordenesActivas`; `SALON` no puede alcanzar `ENTREGADA` ni `EN_CAMINO`; `EN_CAMINO` no es alcanzable fuera de `DELIVERY`; agregar un ítem a una orden `LISTA` de salón la devuelve a `EN_PREPARACION` sin exigir razón
  - **Hecho:** diseño en `system-design-task-1.7.md`. `Order.TRANSICIONES` es ahora `Record<OrderChannel, Record<OrderStatus, OrderStatus[]>>`, compuesta de un **tronco** común más la **ruta de entrega**, que es lo único que varía por canal. Los estados que un canal no alcanza quedan con lista vacía en vez de omitirse: el `Record` exhaustivo obliga a decidir qué hace cada estado en cada canal. Migración `20260728000000_canal_estados` (valor de enum `EN_CAMINO` + columna `listaEn`), aditiva
  - **El cobro dejó de ser un estado, y ese es el cambio de fondo.** R9.7 era incompatible con el modelo anterior: si cobrar *es* la transición a `COBRADA`, una orden de delivery cobrada en cocina desaparece de la cola, que es justo lo que el requisito prohíbe. Ahora el pago es un hecho ortogonal (`pagada ≡ metodoPago !== null`) y `COBRADA` significa "ciclo terminado y pagado". `registrarPago` asienta el pago y **solo cierra el ciclo si el canal ya lo permite**; si el pago llegó antes, lo cierra la entrega, encadenada en su misma transacción. Sin ese cierre automático la orden pagada por anticipado se quedaría en `ENTREGADA` para siempre: el cierre de caja solo recoge `COBRADA`, así que nunca cerraría y seguiría entre las activas como si debiera dinero
  - **Ninguna columna nueva para el pago.** `metodoPago` ya es `null` hasta el cobro y no vuelve a serlo; un booleano aparte sería estado redundante que se puede desincronizar del método y del `MovimientoCaja`. La idempotencia de `CobrarOrden` pasó a mirar `pagada` en vez de `estado === COBRADA`, que con cobro anticipado ya no significaba lo mismo
  - **`transicionarConHistorial` ganó dos costuras.** `destino` y `descripcion` admiten función de la orden —el texto del historial depende del canal y el caso de uso no la tiene cargada— y `encadenada` describe la segunda transición condicional. Las dos emiten **dos eventos**: la línea de tiempo cuenta que la orden se entregó y que con eso se cerró, en vez de un salto de `EN_CAMINO` a `COBRADA` que nadie hizo
  - **El running tab se mudó a `LISTA` de salón, y hubo que acotarlo.** Admitir `CambiarItemDeOrden` ahí abría por la puerta de atrás justo lo que R22.3 niega: bajar la cantidad con la comida ya hecha, y sin motivo. La regla es que en `LISTA` la cantidad **solo sube** (`ORDER_LISTA_NO_REDUCE`); el `−` del stepper se deshabilita en vez de esconderse. Subirla devuelve la orden a `EN_PREPARACION` con su evento, igual que agregar una línea. El autolazo `ENTREGADA → ENTREGADA` se borró: era una arista muerta que solo conseguía que `puedeTransicionarA` mintiera
  - **Token `--transito` nuevo, azul.** `primary` ya significa "nueva", "tiene nota" y "aprobada sin stock"; `warning` y `success` son pasos del semáforo de cocina en la misma sesión de trabajo. Azul es el único hueco de la paleta y queda fuera de la rampa verde→ámbar→naranja→rojo, así que no puede leerse como un nivel de urgencia. Cumple los dos umbrales de la escala de 1.5 (7.73/7.39 en claro, 6.51/5.32 en oscuro) y la prueba de contraste lo mide leyendo `globals.css`. El "Pagada" del KDS va en **contorno**, no en relleno: el verde relleno ya es "A tiempo" en esa misma tarjeta
  - **Compensación por perder `ENTREGADA` en salón:** `listaEn` se estampa dentro de la transición a `LISTA` —espejo de `enviadaACocinaEn`, nunca `updatedAt`— y la lista de activas muestra "Lista hace N min". No se puede derivar del cronómetro de 1.5: `enviadaACocinaEn + minutosEstimados` da cuándo la orden *debía* estar lista, no cuándo lo estuvo, y en la orden retrasada —la que importa— los dos valores difieren justo en lo que se quiere medir
  - **La prueba de contrato de 0.3 pasó a iterar aristas por canal** (`canal·desde→hasta`), con un helper que declara el mismo escenario para los tres cuando el control es el mismo. Escenarios nuevos: `SALON·LISTA→COBRADA` (cobro), `SALON·LISTA→EN_PREPARACION` (running tab, vía `MenuGrid`), `RETIRAR·LISTA→ENTREGADA`, `DELIVERY·LISTA→EN_CAMINO`, `DELIVERY·EN_CAMINO→ENTREGADA` y `ENTREGADA→COBRADA` en los dos canales externos. Se sumó una prueba de que salón no alcanza la ruta de entrega: si esa arista reapareciera, el mesero recuperaría el clic que esta tarea eliminó y nadie se enteraría
  - **También:** `POST /api/orders/[id]/en-camino` con `DespacharOrden`; nombre de cliente obligatorio en `RETIRAR`/`DELIVERY` (R4.6), con la validación extraída a `datosDeCanal.ts` porque `CrearOrden` y `CrearOrdenConItems` la tenían duplicada; la lista de cobrables muestra canal y estado —el cajero ya no cobra solo órdenes entregadas— y una sección aparte, no enfocable, de "Ya pagadas · en producción"
  - **Verificado:** `tsc --noEmit`, `next lint`, `prisma validate`, `next build` y 596 pruebas en verde (32 de contrato, 59 de `Order`, 11 de `CobrarOrden`, 5 de `EntregarOrden`/`DespacharOrden`, 26 de contraste). `requirements.md` actualizado: R5.5, R6.4 (+4a, +4b), R9.2, R9.7 (+7a) y el glosario con `EN_CAMINO`, `Ruta_Entrega` y `Cobro_Anticipado`
  - **Queda para 1.9:** las aristas de cancelación siguen intactas, incluida la nueva `EN_CAMINO → CANCELADA` que aún no existe

- [ ] **1.8 Ajuste de stock en dos modos (R3.10, R3.11)**
  - `AjustarStock` expone establecer cantidad absoluta y sumar/restar cantidad relativa
  - Rechaza cualquier resultado negativo
  - **Interfaz:** selector de modo en la pantalla de catálogo, edición inline por plato, y alerta de stock bajo con `stockMinimo` (R3.1)
  - **Pruebas:** el modo relativo con valor negativo mayor al stock se rechaza sin mutar nada

- [ ] **1.9 Cancelación por administrador de órdenes ya enviadas (R7.1, R7.2)** *(la destapó la prueba de contrato de 0.3)*
  - `CancelarOrden` y `POST /api/orders/[id]/cancelar` ya existen y exigen admin; falta el control
  - Aristas sin cubrir: `ENVIADA_A_COCINA → CANCELADA`, `EN_PREPARACION → CANCELADA`, `COBRADA → CANCELADA`
  - `OrderTakingContainer` hoy solo ofrece "Cancelar orden" en `ABIERTA` (R6.8). Añadir el control para admin en los tres estados restantes, con motivo obligatorio (R16.2: la cancelación es acción sensible y debe quedar auditada)
  - **Verificación:** sacar las tres aristas de `PENDIENTES` y darles escenario en `CUBIERTAS`; la prueba de contrato falla si se saca una sin cablearla
  - **Dos huecos que destapó la revisión del flujo completo, y que entran aquí:**
    - **No se puede cancelar desde `LISTA` ni `ENTREGADA`.** El corte es arbitrario: se cancela en `EN_PREPARACION` —comida a medio hacer— pero no en `LISTA`, con la comida terminada en el pase. Si el cliente se va o el repartidor no encuentra la dirección, el admin no tiene salida; el único camino es `LISTA → ENTREGADA → COBRADA → CANCELADA`, o sea **fingir un cobro para poder anular**. Añadir `LISTA → CANCELADA` y `ENTREGADA → CANCELADA` (y `EN_CAMINO → CANCELADA` cuando 1.7 lo introduzca), todas solo admin
    - **Cancelar una orden cobrada no devuelve el dinero.** `CobrarOrden` asienta `MovimientoCaja`; `CancelarOrden` corre sobre `{ orders, menu, audit, historial }` y **nunca toca `caja`**. Hoy `COBRADA → CANCELADA` anula la orden, restaura el stock y deja el movimiento de venta en el libro: el cierre del día sigue esperando ese efectivo en el cajón. Cancelar una orden pagada es una **devolución**, no una anulación. Decisión pendiente: contra-movimiento en caja conservando `CANCELADA` (recomendado, evita un décimo estado y deja el rastro en el libro, que es donde importa) frente a estado `DEVUELTA` propio, que solo se justifica si F4 necesita separar "anulada" de "devuelta" en los reportes

- [ ] **1.10 Envío automático a cocina: eliminar `ABIERTA` (R4.10–R4.13, R6.1, R6.8)**
  - **Motivo:** hoy la orden nace `ABIERTA` y espera un clic en "Enviar a cocina". Ese clic se olvida, y mientras tanto la orden existe, ya consumió stock y cocina no la ve. `ABIERTA` no es donde se compone la orden —eso ya ocurre **en memoria** en el container, que llama a `crearOrden` una sola vez con el carrito completo— sino un limbo posterior cuyo único contenido es esperar
  - `CrearOrdenConItems` crea directamente en `ENVIADA_A_COCINA`, estampando estimado y cronómetro con `registrarEnvioACocina` (R24.2, R24.7), que ya existe desde 1.5
  - Se borran el estado `ABIERTA` y su arista `ABIERTA → ENVIADA_A_COCINA`. `requirements.md` **ya está actualizado**: R4.1–R4.3 nacen en `ENVIADA_A_COCINA`, R4.10–R4.13 son nuevos (envío en el mismo acto, rótulo del control, ventana de cancelación con reloj de servidor), R5.1 pierde `ABIERTA`, R6.1 pasa a describir las dos puertas de entrada a cocina y R6.8 se reescribe sobre la ventana. El glosario define `Ventana_Cancelacion` y quita `ABIERTA` de `Estado_Orden`
  - **`PENDIENTE_APROBACION` se queda, y esta tarea lo hace más necesario.** Es condicional, no siempre: `OrderTakingContainer` solo lo usa cuando el borrador excede el stock. Con envío automático desaparece el momento en que alguien podía notar el faltante antes de comprometer la orden, y las alternativas son rechazar la venta (el restaurante no puede vender lo que va a reponer) o enviar igual (stock negativo, el bug de producción que R21.9 corrige). Quedan **dos estados iniciales hermanos**, que es exactamente como `OrderStatus.ts` ya lo describe: *"es un estado inicial alternativo, no se llega desde `ABIERTA`"*
  - **Efecto lateral bueno:** `AgregarItemAOrden`, `QuitarItem` y `CambiarItemDeOrden` admiten hoy `ABIERTA` sin exigir razón — es el camino directo que 1.2 tuvo que acotar con cuidado. Sin `ABIERTA`, toda edición posterior pasa obligatoriamente por `ModificarOrdenEnCocina` con razón y auditoría: R22.2 se queda sin puerta trasera
  - **Ventana de cancelación (sustituye a R6.8).** Sin `ABIERTA` toda cancelación exigiría admin, y eso es demasiada fricción para un error de tecleo a los diez segundos. `VENTANA_CANCELACION_MS = 2 min`: quien creó la orden puede cancelarla sin admin mientras no se agote, aunque ya esté en cocina. Se mide con el **reloj del servidor** (`clock.now()`), nunca con el del navegador. `Order.creadoEn` se mapea de la columna `createdAt` que ya existe → **sin migración**. `transicionarA` pasa de `{ esAdmin }` a `{ esAdmin, esCreador, ahora }`
  - **Interfaz:** el botón deja de decir "Crear orden" y pasa a decir **"Enviar a cocina"**. Quitar el botón sin renombrar el otro convierte la creación en irreversible sin ningún gesto que lo señale, y el error nuevo sería peor que el de hoy: el olvido actual se corrige con un clic, mandar a cocina un pedido a medio componer ya está en la plancha. Renombrar cuesta una cadena de texto y elimina justo la ambigüedad que causa el olvido — el mesero pulsa "Crear orden" y cree que ya terminó
  - **Descartado:** ventana de "deshacer" en un toast. Prometería recuperar comida que quizá ya se está cocinando
  - **Pruebas:** ninguna orden se persiste jamás en `ABIERTA`; una orden recién creada trae cronómetro y estimado; el creador cancela dentro de la ventana sin ser admin; fuera de la ventana el mismo usuario recibe `ORDER_CANCELACION_REQUIERE_ADMIN`; un usuario distinto al creador nunca entra por la ventana
  - **⚠️ Va antes de F2.** La comanda impresa se encola **cuando la orden entra a cocina**, y esta tarea cambia ese momento: pasa a ser la creación. Hacerlo después obliga a rehacer el enganche del `Servicio_Impresion`

---

## Fase 2 — Impresión de comandas

Corresponde a la tarea 26 de la V1, nunca iniciada. El diseño de `design.md` §Impresión sigue vigente: cola persistente en base de datos más agente local, porque el backend serverless no alcanza la impresora de la red del restaurante.

> **Requiere 1.10 cerrada.** La Comanda se encola cuando la Orden entra a cocina, y 1.10 mueve ese momento a la creación (desaparece el paso "Enviar a cocina"). Empezar F2 antes obliga a rehacer el disparador.

- [ ] **2.1** Dominio `PrintJob` (`PENDIENTE`/`IMPRESO`/`FALLIDO`, tipos `INICIAL`/`ADICION`/`REIMPRESION`, máximo 3 intentos) con pruebas de transición y de límite de intentos — *R18.3, R18.4*
- [ ] **2.2** Modelo Prisma con índice único parcial `(orderId, esInicial)` para la idempotencia, puerto y repositorio — *R18.1, R18.8*
- [ ] **2.3** Casos de uso `EncolarComanda`, `ConfirmarImpresion`, `ReimprimirComanda`, integrados de forma **no bloqueante** en `EnviarACocina`, `AgregarItemAOrden`, `AprobarOrdenSinStock` (R18.10) y `AplicarCortesia` (R18.11) — *R18.6, R18.7, R18.9*
- [ ] **2.4** `GET /api/print-jobs/pending` y `POST /api/print-jobs/[id]/confirm|fail`, autenticados con `PRINT_AGENT_TOKEN` — *R18.2*
- [ ] **2.5** Agente local en `agent/`: polling, render ESC/POS para 3nstar 80mm (48 columnas), envío TCP 9100, reconexión, y documentación de instalación como servicio en la PC de cocina — *R18.2–R18.4*
- [ ] **2.6** Alerta de comanda no impresa en el KDS y botón de reimpresión — *R18.5, R18.6*

> El contenido de la comanda se toma del ticket de producción (`lib/printer.ts` en `main`), que ya está validado por el uso: tipo de orden, mesa o cliente con teléfono, mesero, hora y fecha `es-EC`, ítems en tipografía grande con su observación, observaciones generales, desglose y número de orden.

---

## Fase 3 — Sistema de diseño y ergonomía

> Auditoría de partida: 21 combinaciones distintas de estilo de botón para 59 controles, `formatMoney` duplicado cinco veces, cinco pares de tokens de color definidos y jamás usados, `cn()` usado en un solo archivo, cero transiciones, y modo oscuro definido pero nunca activado.

- [ ] **3.1 Primitivas (R17.7)**
  - `Button` (`primary` / `secondary` / `ghost` / `danger`; `sm` / `md` / `lg`; estados `disabled` y `loading`; altura mínima 44 px por defecto)
  - `Input`, `Select`, `Textarea`, `Field` (etiqueta + error + texto de ayuda)
  - `Card`, `Badge` (tonos neutro, éxito, aviso, peligro, informativo), `Table`, `EmptyState`, `Spinner`, `Skeleton`
  - Migrar las apariciones; la prueba de lint prohíbe `min-h-[44px]` fuera de `components/ui`
  - **Auditoría 2026-07-21:** 23 combinaciones distintas de clase de `<button>`; la clase de campo de texto está repetida en **9 archivos** (`LoginForm`, `PlatoForm`, `CategoriasPanel`, `AuditFiltroBar`, `UsuarioForm`, `Cart`, `AperturaCaja`, `CierrePanel`, `MovimientosPanel`) y ya divergió en dos (`text-sm` de más). `Badge` debe absorber `EstadoBadge`; `Stepper` debe absorber el de `Cart`
  - **Auditoría 2026-07-22 (tras 1.2):** el stepper ya está copiado **literalmente** en dos sitios (`Cart` y `ModificarOrdenModal`, misma constante `BOTON_PASO` duplicada), y `BOTON_SECUNDARIO` en tres. Extraer `Stepper` deja de ser cosmético: el próximo cambio de ergonomía habría que hacerlo dos veces
  - **Objetivo táctil:** los controles de solo icono necesitan `min-w`, no solo `min-h`. Dos casillas de verificación siguen en `size-5` (20 px): `UsuarioForm:96`, `UsuariosTable:82`

- [ ] **3.2 Tokens (R17.8)**
  - Añadir `--success`, `--warning`, `--info` y la escala de urgencia del KDS; sin ellos el semáforo de la fase 1 se codifica a mano
  - **Tras 1.5:** el semáforo ya existe y sus clases están confinadas a dos mapas de `kds.ts` (`CLASES_URGENCIA`, `CLASES_BARRA_URGENCIA`), con una prueba de que ninguno usa literales de color. Los cuatro niveles se distinguen hoy por relleno/contorno/opacidad sobre `primary` y `destructive`, porque no hay token de aviso: al introducirlo solo cambian esos dos mapas
  - **`secondary`, `accent` y `muted` son hoy el mismo color** (`210 40% 96.1%`), por eso no se usan: pintar con ellos no distingue nada. Al darles valor propio, revisar `CLASES_TONO` de `estadoOrden.ts`, que hoy compensa la falta de tonos con contorno y opacidad
  - Eliminar o adoptar los tokens muertos (`card`, `secondary`, `accent`, `popover`)
  - Escala tipográfica explícita, con un nivel `kds` para lectura a distancia
  - Tokens de movimiento (duración y curva) y transiciones en los estados interactivos
  - Decisión sobre el modo oscuro: activarlo con un conmutador o retirar el bloque `.dark`. Cocina en un local iluminado sugiere retirarlo

- [ ] **3.3 Formato único**
  - Un solo `formatMoney`, un solo `formatFecha` (`es-EC`, `America/Guayaquil`) en `presentation/format/`

- [ ] **3.4 Ergonomía de la toma de orden**
  - Menú agrupado por categoría con filtro de píldoras y buscador de texto — hoy es una lista plana; con 34 platos es scroll continuo
  - Foto del plato: `fotoUrl` existe en el modelo y en el DTO, y la cuadrícula no la pinta
  - Confirmación visual al agregar: el tile en verde durante 800 ms y vibración háptica, como en producción
  - Contador de unidades y total siempre visibles en tablet vertical

- [ ] **3.5 Errores sin diálogos nativos (R17.10)**
  - Barrido: ningún `alert`, `confirm` ni `prompt`; todo pasa por `UIProvider`

- [ ] **3.6 Verificación en tablet (R17.11)**
  - Recorrido de las cinco pantallas principales en 768×1024 vertical y horizontal
  - Nueva auditoría WCAG 2.1 AA sobre las primitivas, no sobre 59 controles sueltos

---

## Fase 4 — Cortesías, reportes y cierre robusto

- [ ] **4.1 Cortesías (R20)**
  - `OrderItem.esCortesia`, `autorizadaPorId`, `razonCortesia`; excluidas del subtotal (R8.1)
  - Caso de uso `AplicarCortesia` (solo admin, transaccional, valida stock, emite `AuditEntry` + `OrdenEvento` + trabajo de impresión) y `RetirarCortesia` (R20.10)
  - **Interfaz:** modal con buscador por nombre, cantidad, razón y autorizante visible; render diferenciado en KDS, órdenes y detalle
  - **Pruebas:** no suma al total; consume stock; no-admin recibe 403; rechazo si el plato no tiene stock

- [ ] **4.2 Jornada operativa (R26)**
  - `JornadaOperativa` como valor de dominio con los límites en `America/Guayaquil`, independiente de la zona del servidor
  - Adoptarla en `CerrarCaja` y en los tres reportes
  - **Pruebas:** con `TZ=UTC` en el proceso, la jornada del 20 de julio sigue empezando a las 00:00 de Ecuador

- [ ] **4.3 Reporte de la jornada (R25.1, R25.2, R25.7)**
  - Total vendido excluyendo canceladas, cobrado por método contando los cobros anticipados, conteo por estado, detalle y exportación tabular

- [ ] **4.4 Reporte de cortesías (R25.3)** — totales, valor de menú regalado, ranking de platos y de autorizantes, detalle con razón

- [ ] **4.5 Reporte de modificaciones (R25.4, R25.5)**
  - Se alimenta **solo** de los eventos del Requisito 22, filtrados por tipo en el `Historial_Orden`; nunca por exclusión de tipos conocidos, que es lo que rompió el reporte de producción

- [ ] **4.6 Advertencia de órdenes abiertas al cerrar (R13.8)**

- [ ] **4.7 Resolver el facade de tiempo real (R14.1, R14.6)**
  - Hoy `PollingNotifier.notificarCambio` es un no-op: los casos de uso lo invocan y no ocurre nada. El puerto existe pero miente
  - `main` usaba SSE con un registro en memoria; **ese diseño no funciona en el despliegue serverless de Amplify** y su propio código lo documenta: cada instancia tiene su `Map`, y lo que salvaba la operación era el polling de respaldo de 30 s
  - **Decisión recomendada:** conservar el polling como mecanismo real (3–5 s, ya implementado y probado) y dejar de fingir que hay un canal push. Dos salidas aceptables, una sola a elegir:
    - (a) Retirar `RealtimeNotifier` y sus llamadas; el KDS se refresca por polling y el código deja de sugerir algo que no pasa
    - (b) Conservar el puerto documentando explícitamente que la implementación actual es pasiva, como punto de extensión para un canal push futuro
  - No elegir SSE salvo que se abandone el despliegue serverless
  - **Verificación:** ningún caso de uso invoca un colaborador cuyo efecto sea nulo y no documentado

---

## Fase 5 — Endurecimiento y lanzamiento

- [ ] **5.1 Idempotencia de la creación de orden (R4.9)** — clave de idempotencia por petición; hoy un doble toque crea dos órdenes y descuenta stock dos veces
- [ ] **5.2 Cobro exactamente una vez (R9.8)** — bloqueo optimista sobre la orden dentro de la transacción de cobro
- [ ] **5.3 Auditoría transaccional (R16.5)** — repaso de que ningún `AuditEntry` quede fuera de la transacción de su acción
- [ ] **5.4 Índices** — `Order.createdAt`, `Order.enviadaACocinaEn`, `OrdenEvento.ordenId`
- [ ] **5.5 Semilla de producción** — catálogo real (las tres categorías y los 34 platos con sus precios), usuarios reales, sin claves de ejemplo
- [ ] **5.6 Secretos** — rotar `JWT_SECRET`, generar `PRINT_AGENT_TOKEN`, verificar que `.env` no se versiona, revisar los orígenes permitidos
- [ ] **5.7 Migraciones reales** — `prisma migrate deploy` en el despliegue, nunca `db push` (producción quedó con el historial de migraciones divergido de la base)
- [ ] **5.8 Ensayo operativo** — un servicio completo simulado: apertura de caja, 15 órdenes de los tres canales, una cortesía, una aprobación sin stock, una modificación, cobros mixtos y cierre firmado
- [ ] **5.9 Actualizar `design.md`** con los modelos nuevos (`OrdenEvento`, `PrintJob`, cortesías, aprobación, jornada) y las propiedades de corrección añadidas

---

## 3. Mapa: funcionalidad de producción → fase

Ninguna funcionalidad que hoy existe en `main` queda fuera del plan. Las dos que no se replican tal cual llevan nota.

| Funcionalidad en `main` | Requisito V2 | Tarea | Fase |
|---|---|---|---|
| Impresión de comanda ESC/POS | R18 | 2.1 – 2.6 | F2 |
| Cortesías (`esCortesia`, `adminCortesia`) | R20 | 4.1 | F4 |
| Historial / timeline por orden | R23 | 1.3 | F1 |
| Aprobación de orden sin stock | R21 | 1.4 | F1 |
| Observaciones por ítem y por orden | R19 | 1.1 | F1 |
| Reporte de cortesías | R25.3 | 4.4 | F4 |
| Reporte de modificaciones | R25.4, R25.5 | 4.5 | F4 |
| Cuadre del día por método de pago | R25.1, R25.2 | 4.3 | F4 |
| Editar orden ya enviada, con razón | R22 | 1.2 | F1 |
| Semáforo de urgencia en cocina | R24 | 1.5 ✅ | F1 |
| Aviso sonoro de orden nueva | R14.7 | — | ya implementado (`useAudioUnlock`) |
| Alerta de stock bajo (`stockMinimo`) | R3.1 | 1.8 | F1 |
| Dos modos de ajuste de stock | R3.10, R3.11 | 1.8 | F1 |
| Búsqueda y agrupación por categoría en el menú | R17.11 | 3.4 | F3 |
| Confirmación háptica y visual al agregar | R17.7 | 3.4 | F3 |
| **Canal digital (`/digital` + rol `digital`)** | R4.7, R9.6, R9.7 | 1.7 | F1 |
| **SSE en tiempo real (`lib/sse.ts`)** | R14.1, R14.6 | 4.7 | F4 |

**Canal digital — no se replica como pantalla ni como rol.** Sus tres diferencias reales frente a `/mesero` eran: poder elegir `para_llevar`/`domicilio`, cobrar antes de que cocina termine, y mostrar el desglose de recargo y envío en la tarjeta. Las tres pasan a ser propiedades del Canal (tarea 1.7), disponibles para cualquier mesero, operador o administrador desde la única pantalla de toma de orden. Se gana la capacidad y se elimina una pantalla duplicada de 370 líneas y un rol que solo existía para desbloquearla.

**SSE — no se replica.** No es una funcionalidad que se pierda, es un mecanismo que en producción ya está roto: el registro de clientes vive en memoria y solo se ancla a `globalThis` en desarrollo, así que en un despliegue serverless o multi-instancia las notificaciones no llegan. Lo que sostiene la operación hoy es el polling de respaldo de 30 s. El polling de 3–5 s de la rama nueva es estrictamente mejor. La tarea 4.7 cierra la incoherencia del facade muerto.

## 4. Riesgos

| Riesgo | Mitigación |
|---|---|
| La fase 1 reintroduce los bugs de dinero de producción al copiar su lógica | Se copia el comportamiento observable, no el código; el cálculo sigue derivándose del dominio con `Money` |
| El agente de impresión no arranca en la PC de cocina | La impresión nunca bloquea la operación (R18.7); el KDS es la fuente de verdad y la fase 2 no es prerrequisito del lanzamiento |
| La fase 3 se convierte en un rediseño abierto | Está acotada a extraer primitivas de lo que ya existe y a cuatro mejoras concretas de ergonomía, no a un cambio de identidad visual |
| Falta de pruebas de interfaz vuelve a dejar transiciones sin cablear | La tarea 0.3 hace de esa prueba un criterio de salida, no una tarea opcional |

## 5. Propiedades de corrección añadidas en V2

Se suman a las nueve de `design.md`:

- **Property 10 — Ninguna transición huérfana.** Toda arista alcanzable de la máquina de estados tiene un control en la interfaz que la dispara. *(Requisito 6.9; el fallo de la V1.)*
- **Property 11 — El total sobrevive a la edición.** Tras cualquier modificación de ítems, `total = subtotal + envases + envío`, con envases y envío intactos. *(Requisitos 5.8 y 22.5; el bug #9 de producción.)*
- **Property 12 — El stock nunca es negativo.** Ninguna vía —creación, edición, cortesía o aprobación sin stock— deja `stockDelDia < 0`. *(Requisitos 3.11 y 21.9.)*
- **Property 13 — El día es el día de Ecuador.** Los límites de la Jornada_Operativa no dependen de la zona horaria del proceso. *(Requisito 26.1.)*
- **Property 14 — Autor derivado de la sesión.** Ningún registro de auditoría o de historial toma la identidad del autor del cuerpo de la petición. *(Requisitos 2.7 y 23.6.)*
