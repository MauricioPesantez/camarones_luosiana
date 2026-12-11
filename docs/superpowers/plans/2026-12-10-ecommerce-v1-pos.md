# Ecommerce v1 — lado POS — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el POS reciba pedidos web en estado `por_confirmar`, avise al operador por el bot y los apruebe con `ok 123` / rechace con `no 123 motivo`, con envío calculado por tabla de km editable.

**Architecture:** Todo vive en este repo (POS). La web del cliente es otro repo y otro plan; solo consume `/api/public/*`. La orden web reusa `prepararOrden` / `registrarOrden` con un estado inicial nuevo (`por_confirmar`) que no imprime, no descuenta stock y no entra a caja. Aprobar reusa las mismas piezas que la aprobación por stock y que el flujo de WhatsApp (`salidasDeOrdenAceptada`, `enqueueOrderPrintJob`, `resolverEsperaMoto`).

**Tech Stack:** Next.js (App Router, route handlers), Prisma + PostgreSQL (Neon), AWS S3 (`lib/storage.ts`), OpenWA vía la cola `WhatsappSalida`, Google Routes API. Tests: `node:assert` ejecutados con `ts-node` (un script `test:*` por archivo en `package.json`), y pruebas `*.postgres.test.ts` contra `EMPLOYEE_TEST_DATABASE_URL`.

**Spec:** `docs/superpowers/specs/2026-12-10-ecommerce-v1-design.md`

## Global Constraints

- El POS recalcula todo precio y todo envío; nunca acepta montos del navegador.
- La API pública nunca devuelve stock, costos, cuentas bancarias, cédulas ni datos de otros clientes.
- Una orden `por_confirmar`: no imprime, no descuenta stock, no se publica en el grupo, no pide moto, no entra a caja, cuadre, cierre ni por cobrar.
- `ok` aprueba, no cobra.
- Comandos del webhook: `^(ok|no)\s+#?(\d+)(\s+.*)?$`, sin importar mayúsculas; solo desde `WHATSAPP_OPERATOR_IDS`; `numeroDiario` de **hoy**; solo órdenes `por_confirmar`.
- Respuesta a número inexistente o no `por_confirmar`: `No hay pedido web #123 por confirmar`. Respuesta al aprobar: `✅ #123 aprobado`.
- Nada sale automático del número del local; el bot solo escribe al chat del operador (mismo destino que `registrarResumenCierre`, `lib/whatsapp-salidas.ts:230`).
- Fotos: prefijo `productos/` del bucket `S3_BUCKET`; solo ese prefijo es público. Los comprobantes siguen privados.
- Pago v1: `efectivo` y `transferencia`, para todos los clientes.
- Sin temporizador ni recordatorio de pedidos sin confirmar.
- Textos al cliente: plantillas A, C y D de la spec, copiadas tal cual.
- Variables nuevas de entorno (agregar a la lista de `amplify.yml:7`): `GOOGLE_ROUTES_API_KEY`, `LOCAL_LAT`, `LOCAL_LNG`, `S3_PUBLIC_BASE_URL`, `PUBLIC_API_ORIGINS`, `LOCAL_WHATSAPP_NUMERO`.

## Decisiones de este plan (no estaban en la spec)

- **Creador de la orden web:** el mismo usuario digital del bot (`WHATSAPP_OPERATOR_USER_ID`), no un usuario "Web" nuevo. La distinción la da `Orden.origen = 'web'`.
- **"Local abierto" = hay caja abierta** (`obtenerCajaDeHoy`). No se crea un horario nuevo.
- **`Producto.enWeb`** (default `false`): el admin elige qué sale en la web; evita publicar extras internos.
- **`Orden.claveCreacion`** (`@unique`): idempotencia del `POST /api/public/pedidos`.
- **Límite de peticiones en base** (`LimitePublico`), porque Amplify corre varias instancias y un contador en memoria no sirve.
- **CORS** con lista fija `PUBLIC_API_ORIGINS` (`https://camaroneslouisiana.com,https://www.camaroneslouisiana.com`).
- **Ubicación:** se guarda como `ubicacionUrl` con el formato existente (`https://www.google.com/maps?q=lat,lng`, `lib/whatsapp-mensajes.ts:54`); no se agregan columnas de coordenadas.

## Review Focus

1. Doble `ok 123`, `ok` de una orden ya rechazada o de ayer → no aprueba dos veces ni toca la de ayer; responde el texto de "no hay". (Tarea 8)
2. Producto que se agotó entre el envío web y el `ok` → la orden pasa a `pendiente_aprobacion_stock`, el stock nunca queda negativo. (Tarea 7)
3. Una orden `por_confirmar` aparece como venta, en cocina o en por cobrar. (Tarea 2)
4. El cliente toca dos veces "Enviar pedido" o la red reintenta → una sola orden. (Tarea 6)
5. Navegador manipulado: precio distinto, producto sin `enWeb`, cantidad 0 o 500, coordenadas fuera de zona → se rechaza o se recalcula. (Tarea 6)

---

### Task 1: Esquema y migración

**Files:**

- Modify: `prisma/schema.prisma` (modelos `Producto`, `Orden`; modelos nuevos)
- Create: `prisma/migrations/20261210000000_ecommerce_v1/migration.sql`
- Modify: `types/orden.ts:206` (unión de estados)

**Interfaces:**

- Produces:
  - `Producto.enWeb Boolean @default(false)`, `Producto.imagenKey String?`
  - `Orden.origen String @default("pos")` (`"pos" | "whatsapp" | "web"`), `Orden.claveCreacion String? @unique`
  - `model TarifaEnvio { id String @id @default(cuid()); desdeKm Decimal(6,2); hastaKm Decimal(6,2); costo Decimal(10,2); createdAt; updatedAt }`
  - `model ConfigEnvio { id String @id @default("unica"); maxKm Decimal(6,2); updatedAt }`
  - `model LimitePublico { clave String; ventana DateTime; conteo Int @default(0); @@id([clave, ventana]) }`
  - Tipo `EstadoOrden` incluye `'por_confirmar'`.

- [ ] **Step 1:** Edita el esquema con los campos de arriba. Las órdenes que crea el webhook hoy deben guardar `origen: 'whatsapp'` (ajusta `construirSolicitud` → `registrarOrden` para pasarlo; el resto queda `'pos'` por default).
- [ ] **Step 2:** `npx prisma migrate dev --name ecommerce_v1 --create-only` contra una base de pruebas; revisa que el SQL solo agregue columnas y tablas (nada destructivo). Renombra la carpeta a `20261210000000_ecommerce_v1`.
- [ ] **Step 3:** `npx prisma generate && npx tsc --noEmit` → sin errores fuera de `.next/`.
- [ ] **Step 4:** Commit `feat(db): esquema para pedidos web`.

### Task 2: El estado `por_confirmar` no cuenta en ninguna parte

**Files:**

- Modify: `types/orden.ts` (helper), `app/api/ordenes/[id]/reimprimir/route.ts:21`, `app/api/ordenes/[id]/delivery/route.ts:6`, `app/api/admin/ordenes/por-cobrar/route.ts:37`, `app/digital/page.tsx:87,292`, `lib/payment-policy.ts:37`, `lib/ordenes-mesero.ts:87`, `lib/resumen-cierre.ts:174,197`, `lib/cobro-page.tsx:98`, `components/admin/OrdenesDia.tsx:59`, `components/admin/DetalleOrdenModal.tsx:554`, `types/revision.ts:117`, `types/cuadre.ts:103`
- Test: `lib/cuadre.test.ts`, `lib/resumen-cierre.test.ts`, `lib/ordenes-mesero.test.ts`, `types/revision.test.ts`

**Interfaces:**

- Produces: `export const ESTADOS_SIN_CONFIRMAR = ['pendiente_aprobacion_stock', 'por_confirmar'] as const;` y `export function esSinConfirmar(estado: string): boolean` en `types/orden.ts`.

Cada lugar que hoy compara con `'pendiente_aprobacion_stock'` para **excluir** una orden pasa a usar `esSinConfirmar` / `ESTADOS_SIN_CONFIRMAR`. Los que comparan para **aprobar o rechazar por stock** (`app/api/ordenes/aprobacion/*`, `lib/order-creation.ts`) no se tocan. Etiquetas: `OrdenesDia` muestra "Por confirmar (web)"; `ordenes-mesero` devuelve `'sin_aprobar'`; `resumen-cierre` imprime `'sin confirmar'`.

- [ ] **Step 1: Tests que fallan.** En cada test listado, agrega un caso con una orden `estado: 'por_confirmar'` y el mismo total que una orden `pendiente`:
  - `cuadre.test.ts`: `ventas` del cuadre no incluye la `por_confirmar`.
  - `resumen-cierre.test.ts`: la `por_confirmar` no suma y su etiqueta es `'sin confirmar'`.
  - `ordenes-mesero.test.ts`: estado visible `'sin_aprobar'`.
  - `types/revision.test.ts`: no entra a la cola de revisión.
- [ ] **Step 2:** Corre `npm run test:cuadre && npm run test:resumen-cierre && npm run test:revision` y el script de `ordenes-mesero` → FAIL.
- [ ] **Step 3:** Agrega el helper y reemplaza en los archivos listados.
- [ ] **Step 4:** Mismos comandos → PASS. `grep -rn "pendiente_aprobacion_stock" app lib components types | grep -v test` solo deja `aprobacion/*`, `order-creation.ts` y `types/orden.ts`.
- [ ] **Step 5:** Commit `feat(ordenes): estado por_confirmar excluido de caja, cuadre y cocina`.

### Task 3: Tarifa de envío editable

**Files:**

- Create: `lib/envio.ts`, `lib/envio.test.ts`, `app/api/admin/tarifa-envio/route.ts`, `components/admin/TarifaEnvio.tsx`
- Modify: `app/admin/page.tsx` (montar el componente donde están las demás configuraciones), `package.json` (`test:envio`)

**Interfaces:**

- Produces:
  - `type Tarifa = { desdeKm: number; hastaKm: number; costo: number }`
  - `function costoPorDistancia(km: number, tarifas: Tarifa[], maxKm: number): { costo: number } | { fueraDeZona: true }` — rango `desdeKm < km <= hastaKm`; el primer rango empieza en 0 inclusive.
  - `function validarTarifas(tarifas: Tarifa[], maxKm: number): string | null` — mensaje de error o `null`.
  - `async function leerTarifas(db): Promise<{ tarifas: Tarifa[]; maxKm: number } | null>` — `null` si no hay tabla cargada.
  - `GET/PUT /api/admin/tarifa-envio` (solo `admin`), body `{ tarifas: Tarifa[]; maxKm: number }`; el PUT reemplaza la tabla entera en una transacción.

- [ ] **Step 1: Tests que fallan** en `lib/envio.test.ts` con la tabla `[{0,3,2.00},{3,6,2.50},{6,10,3.50}]`, `maxKm 10`:
  - `costoPorDistancia(0, …)` → `{ costo: 2 }`; `(3, …)` → `2`; `(3.01, …)` → `2.5`; `(10, …)` → `3.5`; `(10.01, …)` → `{ fueraDeZona: true }`.
  - `validarTarifas`: rechaza huecos (`3→4`), solapes, `costo < 0`, `maxKm` mayor que el último `hastaKm`, lista vacía; acepta la tabla de arriba.
- [ ] **Step 2:** `npm run test:envio` → FAIL.
- [ ] **Step 3:** Implementa `lib/envio.ts` y la ruta (valida con `validarTarifas`, 400 con el mensaje).
- [ ] **Step 4:** `npm run test:envio` → PASS.
- [ ] **Step 5:** Componente: tabla de filas (desde, hasta, costo) con agregar/quitar y `maxKm`; guarda con PUT y muestra el error de la API. Consulta `modern-web-guidance` antes (regla del proyecto).
- [ ] **Step 6:** Verifica en el navegador (preview del dev server): carga una tabla, recarga, sigue ahí; una tabla con hueco muestra el error.
- [ ] **Step 7:** Commit `feat(envio): tabla de envío por km editable por el admin`.

### Task 4: Distancia por carretera (Google Routes)

**Files:**

- Create: `lib/distancia.ts`, `lib/distancia.test.ts`
- Modify: `package.json` (`test:distancia`), `amplify.yml:7` (agregar `GOOGLE_ROUTES_API_KEY|LOCAL_LAT|LOCAL_LNG`)

**Interfaces:**

- Produces: `async function distanciaKm(lat: number, lng: number, fetcher = fetch): Promise<number | null>` — `null` si falta la llave, Google falla, tarda más de 3 s o no devuelve ruta.

POST `https://routes.googleapis.com/directions/v2:computeRoutes`, `travelMode: DRIVE`, header `X-Goog-FieldMask: routes.distanceMeters`, origen `LOCAL_LAT/LOCAL_LNG`. Cache en memoria por coordenada redondeada a 3 decimales (≈100 m; la spec dice ~50 m, pero 3 decimales es lo simple y alcanza). Comentario obligatorio: `// shortcut: cache por instancia, se pierde al reciclar la lambda; pasar a tabla si el gasto en Google sube`.

- [ ] **Step 1: Tests que fallan** con `fetcher` simulado:
  - respuesta `{ routes: [{ distanceMeters: 5234 }] }` → `5.23`.
  - `-2.90011, -79.00591` y `-2.90012, -79.00588` → un solo llamado al fetcher (cache).
  - fetcher que lanza, status 500, `routes: []` o sin `GOOGLE_ROUTES_API_KEY` → `null`.
  - El body enviado contiene `"travelMode":"DRIVE"` y nunca la llave en la URL.
- [ ] **Step 2:** `npm run test:distancia` → FAIL. **Step 3:** implementa. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(envio): distancia por carretera con Google Routes`.

### Task 5: Base de la API pública (límite, CORS) + menú y envío

**Files:**

- Create: `lib/api-publica.ts`, `lib/api-publica.test.ts`, `app/api/public/menu/route.ts`, `app/api/public/envio/route.ts`
- Modify: `package.json` (`test:api-publica`), `amplify.yml:7` (`PUBLIC_API_ORIGINS|S3_PUBLIC_BASE_URL`)

**Interfaces:**

- Consumes: `leerTarifas`, `costoPorDistancia` (Tarea 3), `distanciaKm` (Tarea 4), `obtenerCajaDeHoy` (`lib/caja.ts:77`).
- Produces:
  - `function ipDe(request: Request): string` — primer valor de `x-forwarded-for`, o `'desconocida'`.
  - `async function consumirLimite(db, clave: string, max: number, ventanaSeg: number, ahora = new Date()): Promise<boolean>` — `upsert` sobre `LimitePublico` con `ventana` = inicio de la ventana; `false` si pasa de `max`.
  - `function conCors(request: Request, response: Response): Response` y `function preflight(request: Request): Response` — solo orígenes de `PUBLIC_API_ORIGINS`.
  - `function urlImagen(key: string | null): string | null` — `${S3_PUBLIC_BASE_URL}/${key}`.
  - `GET /api/public/menu` → `{ abierto: boolean; categorias: { nombre: string; productos: { id; nombre; descripcion; precio: number; imagenUrl: string | null }[] }[] }`, solo `enWeb && disponible`. `export const revalidate = 60`.
  - `POST /api/public/envio` body `{ lat, lng }` → `{ km, costo }` | `{ fueraDeZona: true }` | `{ porConfirmar: true }` (sin tabla o sin distancia). Límite: 30 por IP por minuto → 429.

- [ ] **Step 1: Tests que fallan** (`lib/api-publica.test.ts`, base simulada con un `Map`):
  - `consumirLimite` con `max 2`: `true, true, false`; en la ventana siguiente vuelve a `true`.
  - `ipDe` con `x-forwarded-for: "1.2.3.4, 10.0.0.1"` → `"1.2.3.4"`.
  - `conCors`: origen permitido → `Access-Control-Allow-Origin` igual al origen; origen ajeno → sin el encabezado.
  - Menú: un producto con `enWeb: false` y otro con `disponible: false` no salen; la respuesta no tiene `stock`, `stockMinimo` ni `precioEmpleado`.
- [ ] **Step 2:** `npm run test:api-publica` → FAIL. **Step 3:** implementa. **Step 4:** → PASS.
- [ ] **Step 5:** Con el dev server: `curl -s localhost:3000/api/public/menu | head` y un `curl -X POST …/envio` con coordenadas del local → `{ km: 0, costo: <primer rango> }`.
- [ ] **Step 6:** Commit `feat(api-publica): menú y cotización de envío`.

### Task 6: Crear pedido web

**Files:**

- Create: `lib/pedido-web.ts`, `lib/pedido-web-mensajes.ts`, `lib/pedido-web-mensajes.test.ts`, `app/api/public/pedidos/route.ts`
- Modify: `lib/order-creation.ts` (opción de estado inicial), `lib/whatsapp-salidas.ts` (extraer destino del operador), `lib/whatsapp-orden.postgres.test.ts` (casos nuevos), `package.json` (`test:pedido-web-mensajes`), `amplify.yml:7` (`LOCAL_WHATSAPP_NUMERO`)

**Interfaces:**

- Consumes: `prepararOrden`, `registrarOrden` (`lib/order-creation.ts:80,440`), `leerTarifas`/`costoPorDistancia`/`distanciaKm`, `consumirLimite`/`ipDe`/`conCors`, `enlaceDePin` (`lib/whatsapp-mensajes.ts:47`).
- Produces:
  - `prepararOrden(actor, body, requestUrl, db, opciones?: { porConfirmar?: boolean })` — con `porConfirmar` el `estadoInicial` es `'por_confirmar'` (ni `pendiente` ni aprobación por stock).
  - `async function chatDelOperador(db, config): Promise<string | null>` en `lib/whatsapp-salidas.ts`, extraída de `registrarResumenCierre` (que pasa a usarla).
  - `type PedidoWebInput = { clave: string; nombre: string; telefono: string; tipo: 'domicilio' | 'para_llevar'; lat?: number; lng?: number; referencia?: string; metodoPago: 'efectivo' | 'transferencia'; nota?: string; factura?: { identificacion: string; correo: string }; items: { productoId: string; cantidad: number; nota?: string }[] }`
  - `async function crearPedidoWeb(input: PedidoWebInput, requestUrl: string): Promise<{ numeroDiario: number; total: number; costoEnvio: number | null; yaRegistrado: boolean }>`
  - `function textoAvisoOperador(orden, enlace: string): string` y `function textoConfirmacionCliente(orden): string` (A, C o D según tipo y pago) y `function enlaceWaMe(telefono: string, texto: string): string` en `lib/pedido-web-mensajes.ts`.
  - Salida encolada: `tipo: 'PEDIDO_WEB'`, `destino: chatDelOperador`, `clave: 'pedido-web:<ordenId>'`.

Validaciones de `crearPedidoWeb` (lanza `OrdenInvalidaError`, la ruta responde 400): caja abierta; 1–30 líneas; `cantidad` entero 1–20; todo producto `enWeb && disponible`; teléfono ecuatoriano de 9–10 dígitos; domicilio exige `lat/lng` y envío no `fueraDeZona`; `nombre` 2–60 caracteres. El precio sale del catálogo (`precioUnitario: 0`, como `construirSolicitud`). Envío `porConfirmar` → `costoEnvio: 0` y el aviso dice `envío POR CONFIRMAR`. Teléfono a formato `593…` para `enlaceWaMe`. Factura: `identificacion` de 10 (cédula) o 13 (RUC) dígitos y correo válido; hoy el POS no tiene campos de facturación (la integración SRI no está construida), así que se agrega a `observaciones` como `Factura: <identificacion> · <correo>` y sale en el aviso al operador (`🧾 Factura: …`). Comentario obligatorio: `// shortcut: factura en observaciones hasta que existan los campos del SRI (2026-12-09-facturacion-sri-aws-design.md)`. `claveCreacion = input.clave`; si ya existe, devuelve la orden existente con `yaRegistrado: true`. Límite: 5 pedidos por IP cada 10 min → 429.

- [ ] **Step 1: Tests que fallan** (`lib/pedido-web-mensajes.test.ts`):
  - Domicilio efectivo → el texto es exactamente la plantilla A de la spec con `{nombre}`, `{numero}`, líneas `• 2× Combo simple natural`, `Envío $2.50 · *Total $14.50* (efectivo)`, `📍 {direccion}` y la línea "Si deseas agregar algo más…".
  - Transferencia → plantilla C (`(transferencia)` y el cierre de comprobante).
  - Para llevar → plantilla D.
  - `enlaceWaMe('0987654321', t)` y `enlaceWaMe('987654321', t)` → `` `https://wa.me/593987654321?text=${encodeURIComponent(t)}` `` con `t = 'Hola *x*\nlínea'`.
  - `textoAvisoOperador` contiene `🛒 Pedido web #123`, el total, el enlace y `Responde: ok 123   ·   no 123 motivo`; con factura, una línea `🧾 Factura: 0102030405 · a@b.com`.
- [ ] **Step 2:** `npm run test:pedido-web-mensajes` → FAIL. **Step 3:** implementa los mensajes. **Step 4:** → PASS.
- [ ] **Step 5: Tests postgres que fallan** en `lib/whatsapp-orden.postgres.test.ts`:
  - `crearPedidoWeb` válido → orden `por_confirmar`, `origen 'web'`, stock **sin** cambios, ningún `PrintJob`, una sola `WhatsappSalida` `PEDIDO_WEB` al chat del operador.
  - Misma `clave` dos veces → una orden, segunda respuesta `yaRegistrado: true`.
  - `precioUnitario` del input ignorado: total = catálogo.
  - Producto `enWeb: false`, cantidad `0` o `21`, coordenadas fuera de `maxKm`, caja cerrada → error y ninguna orden.
- [ ] **Step 6:** `EMPLOYEE_TEST_DATABASE_URL=<base de pruebas> npm run test:whatsapp-postgres` → FAIL. **Step 7:** implementa `crearPedidoWeb`, la opción de `prepararOrden` y la ruta (CORS + límite + `preflight` en `OPTIONS`). **Step 8:** → PASS, y `npm run test:order-creation && npm run test:resumen-cierre` siguen PASS.
- [ ] **Step 9:** Commit `feat(pedido-web): crear pedido web por confirmar y avisar al operador`.

### Task 7: Aprobar y rechazar pedido web (núcleo)

**Files:**

- Modify: `lib/pedido-web.ts`, `lib/whatsapp-orden.postgres.test.ts`

**Interfaces:**

- Consumes: `enqueueOrderPrintJob`/`shouldEnqueuePrintJob` (`lib/print-jobs`), `salidasDeOrdenAceptada` (`lib/whatsapp-salidas.ts:37`), `resolverEsperaMoto` (`lib/espera-moto.ts:38`), `leerConfiguracion` del webhook.
- Produces:
  - `async function aprobarPedidoWeb(tx, ordenId: string, actor: { id; nombre; rol }, ahora: Date): Promise<{ resultado: 'aprobada' | 'sin_stock' | 'no_disponible'; orden?: OrdenRegistrada['orden']; printJobQueued?: boolean }>`
  - `async function rechazarPedidoWeb(tx, ordenId: string, actor, motivo: string): Promise<'rechazada' | 'no_disponible'>`

`aprobarPedidoWeb`: transición `updateMany where { id, estado: 'por_confirmar', anulada: false }`; count 0 → `no_disponible`. Descuenta stock con `updateMany where stock >= cantidad` por línea; si alguna falla, deja la orden en `pendiente_aprobacion_stock` (sin descontar nada) → `sin_stock`. Si todo alcanza → `pendiente`, encola impresión si corresponde, genera `salidasDeOrdenAceptada` con la espera de `resolverEsperaMoto`, `historialOrden` `orden_web_aprobada` con el actor. `rechazarPedidoWeb`: `por_confirmar → cancelada`, `historialOrden` `orden_web_rechazada` con `razon: motivo`.

- [ ] **Step 1: Tests postgres que fallan:**
  - Aprobar → `pendiente`, stock descontado, un `PrintJob`, salidas `PUBLICACION_GRUPO` (+ `RECORDATORIO_DELIVERY` si domicilio).
  - Aprobar dos veces → la segunda `no_disponible`, stock descontado una sola vez.
  - Stock agotado entre crear y aprobar → `sin_stock`, estado `pendiente_aprobacion_stock`, stock intacto (nunca negativo).
  - Rechazar → `cancelada`, sin stock ni impresión; aprobar después → `no_disponible`.
- [ ] **Step 2:** → FAIL. **Step 3:** implementa. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(pedido-web): aprobar y rechazar pedidos web`.

### Task 8: Comandos `ok 123` / `no 123` en el webhook

**Files:**

- Modify: `lib/whatsapp-pedido.ts` (parser), `lib/whatsapp-ingreso.ts:170-178` (`evaluarPedido`), `lib/whatsapp-mensajes.ts` (textos), `lib/whatsapp-pedido.test.ts`, `lib/whatsapp-ingreso.test.ts`, `lib/whatsapp-orden.postgres.test.ts`

**Interfaces:**

- Consumes: `aprobarPedidoWeb`, `rechazarPedidoWeb` (Tarea 7); `fechaNumeroDiario` de hoy como la calcula `lib/daily-order-number`.
- Produces: `function interpretarComando(texto: string): { accion: 'ok' | 'no'; numero: number; motivo: string | null } | null` en `lib/whatsapp-pedido.ts`.

En `evaluarPedido`, antes de la regla numérica: si `interpretarComando` devuelve algo, busca la orden por `{ fechaNumeroDiario: hoy, numeroDiario }` y llama aprobar/rechazar. Respuestas: `✅ #123 aprobado` · `⚠️ #123 sin stock: queda para aprobación del admin` · `❌ #123 rechazado` · `No hay pedido web #123 por confirmar`. La `Evaluacion` devuelve `ordenId` y, al aprobar, `ordenCreada` = la orden aprobada (así `procesarMensaje` notifica a cocina como hoy, `lib/whatsapp-ingreso.ts:453`) y sus `salidas`.

- [ ] **Step 1: Tests que fallan** (`whatsapp-pedido.test.ts`):
  - `'ok 123'`, `'OK #123'`, `' ok 123 '` → `{ accion: 'ok', numero: 123, motivo: null }`.
  - `'no 45 no contesta'` → `{ accion: 'no', numero: 45, motivo: 'no contesta' }`.
  - `'ok'`, `'okey 12'`, `'Domicilio\nok 12'`, `'12'` → `null`.
- [ ] **Step 2:** `npm run test:whatsapp-pedido` → FAIL. **Step 3:** implementa. **Step 4:** → PASS.
- [ ] **Step 5: Tests postgres que fallan:** mensaje `ok <n>` del operador → orden `pendiente` y respuesta `✅ #<n> aprobado`; el mismo `messageId` repetido → `duplicado`, sin segunda aprobación; `ok <n>` con `n` de una orden `pendiente` normal o de ayer → `No hay pedido web #<n> por confirmar` y nada cambia; mensaje `ok <n>` de un remitente que no es operador → ignorado (`lib/whatsapp-webhook.ts:137`).
- [ ] **Step 6:** → FAIL. **Step 7:** conecta en `evaluarPedido`. **Step 8:** → PASS; `npm run test:whatsapp-ingreso && npm run test:whatsapp-webhook` siguen PASS.
- [ ] **Step 9:** Commit `feat(whatsapp): aprobar y rechazar pedidos web con ok/no`.

### Task 9: Respaldo en el POS y edición antes de aprobar

**Files:**

- Create: `app/api/ordenes/web/[id]/aprobar/route.ts`, `app/api/ordenes/web/[id]/rechazar/route.ts`
- Modify: `app/digital/page.tsx` (sección "Pedidos web por confirmar"), `lib/edicion-orden.ts:13` (`ESTADOS_EDITABLES` + `por_confirmar`), `app/api/ordenes/[id]/items/route.ts` (sin stock ni impresión cuando `por_confirmar`), `lib/edicion-orden.test.ts`

**Interfaces:**

- Consumes: `aprobarPedidoWeb`, `rechazarPedidoWeb` (Tarea 7).
- Produces: `POST /api/ordenes/web/[id]/aprobar` y `…/rechazar` (body `{ motivo }`), roles `digital` y `admin`; respuestas `{ resultado }`, 409 si `no_disponible`.

En `items/route.ts`, cuando `order.estado === 'por_confirmar'`: no tocar `producto.stock` (líneas 289, 355–360, 440–456) ni encolar `AMENDMENT` (línea ~706); el total sí se recalcula. El stock se valida recién al aprobar (Tarea 7).

- [ ] **Step 1: Tests que fallan:** `edicion-orden.test.ts` — una orden `por_confirmar` es editable. Postgres — agregar un producto a una orden `por_confirmar` cambia el total, no cambia stock y no crea `PrintJob`.
- [ ] **Step 2:** → FAIL. **Step 3:** implementa rutas y cambios. **Step 4:** → PASS; `node lib/edicion-orden-route.test.cjs` sigue PASS.
- [ ] **Step 5:** Sección en `app/digital/page.tsx`: lista de `por_confirmar` (número, cliente, total, pago, tipo) con Aprobar, Rechazar (pide motivo) y Editar (el editor existente). Consulta `modern-web-guidance` antes.
- [ ] **Step 6:** Verifica en el navegador con el dev server: crea un pedido web con `curl`, aparece en la sección, edítalo, apruébalo → pasa a cocina.
- [ ] **Step 7:** Commit `feat(digital): aprobar, rechazar y editar pedidos web desde el POS`.

### Task 10: Fotos de productos y "mostrar en web"

**Files:**

- Create: `app/api/admin/productos/[id]/imagen/route.ts`
- Modify: `app/admin/productos/page.tsx`, `app/api/productos/[id]/route.ts` (aceptar `enWeb`), `lib/storage.ts` (subida con `CacheControl` largo, si `putObject` no lo permite)

**Interfaces:**

- Consumes: `validarComprobante` y `MAX_COMPROBANTE_BYTES` (`lib/comprobantes.ts`) para tipo y tamaño de imagen, `putObject` (`lib/storage.ts:51`), `urlImagen` (Tarea 5).
- Produces: `POST /api/admin/productos/[id]/imagen` (solo `admin`, multipart con `archivo`) → guarda en `productos/<productoId>/<uuid>.<ext>`, actualiza `Producto.imagenKey`, responde `{ imagenUrl }`.

- [ ] **Step 1:** Implementa la ruta reusando la lectura acotada del cuerpo de `app/api/cobros/[token]/comprobante/route.ts` (mismo límite y mensajes). Key nueva por subida: la URL cambia y no hace falta invalidar cache.
- [ ] **Step 2:** En la lista de productos: interruptor "Mostrar en web" y botón "Foto" con vista previa.
- [ ] **Step 3: Configuración manual (la hace el dueño, el plan solo la deja escrita en el PR):** política del bucket con `s3:GetObject` público **solo** para `arn:aws:s3:::<S3_BUCKET>/productos/*`; `S3_PUBLIC_BASE_URL` apunta a ese bucket. Comprobar que un comprobante existente sigue devolviendo 403 sin firma.
- [ ] **Step 4:** Verifica en el navegador: sube una foto, abre `imagenUrl` en otra pestaña (carga); `GET /api/public/menu` la trae (tras `revalidate`).
- [ ] **Step 5:** Commit `feat(productos): foto y visibilidad en la web`.

---

## Fuera de este plan

- La web del cliente (`camaroneslouisiana.com`, otro repo): plan propio cuando esta API exista.
- Cookies del POS: ya son solo de host (`lib/session.ts` no fija `domain`); no hay nada que cambiar, solo no agregar `domain` al mudar a `app.`.
- Campos estructurados de factura: llegan con la integración SRI.
- Dominio y paso del POS a `app.` (operativo: `NEXT_PUBLIC_APP_URL`, `API_BASE_URL` del agente, webhook en OpenWA).
- Carga inicial de la tabla de envío: la hace el admin en la pantalla de la Tarea 3 con la tabla del dueño.
