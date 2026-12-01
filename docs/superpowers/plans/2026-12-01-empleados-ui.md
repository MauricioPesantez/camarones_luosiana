# Rediseño UI: Cuentas y Consumos de empleados — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el admin vea de un vistazo quién debe y cuánto, y que el mesero registre un consumo de empleado tan rápido como una orden normal. Lo diario queda visible; lo raro (correcciones, reversos, regularización) pasa a modales o a una sección colapsada.

**Origen:** crítica `design:design-critique` del 2026-12-01 sobre `/admin/empleados` y `/consumos-empleados`.

**Architecture:** Solo cambia la UI. No se toca ninguna API, ningún payload ni `lib/employee-*`. Los datos que necesita la tabla resumen ya los devuelve `GET /api/empleados/cuentas` (`saldo`, `pendiente`, `saldoAFavor`, `activo`, `cuentaActivadaAt`, `ultimaLiquidacion`, `consumosPendientes`, `montoConsumosPendientes`). La cuadrícula de productos se extrae de `CrearOrden` a un componente compartido.

**Tech Stack:** Next.js App Router, React client components, Tailwind, pruebas `node:assert/strict` vía `ts-node` (scripts `test:*` en `package.json`).

## Global Constraints

- **Antes de cada tarea:** consultar el plugin `modern-web-guidance` y correr con Node 22 (`nvm use 22`). Es una regla del proyecto.
- **Sin cambios de comportamiento de negocio:** cada llamada a `enviar(...)` o `leer(...)` mantiene la misma URL y el mismo cuerpo. `ejecutar`, `useEnviar` y `crearEnvioIdempotente` no se tocan.
- Se mantienen todas las protecciones actuales: motivo mínimo de 3 caracteres, el checkbox "Revisé…" obligatorio, `disabled={ocupado}` y el bloqueo de reintentos.
- La vista "Mis descuentos" (`CuentasEmpleados` sin `admin`) solo recibe los cambios visuales de T1, T3 y T4. No ve la tabla resumen ni la regularización.
- Áreas táctiles de al menos 44×44px (`min-h-11`) en todo botón o checkbox nuevo. Se usa en tablet.
- Paleta `slate` como el resto del admin (ver `components/admin/CierreCaja.tsx`). Los montos llevan `tabular-nums` y van alineados a la derecha.
- Los modales usan `components/admin/ModalFormulario.tsx`. No crear otro.
- Textos en español, sin emojis nuevos.

## Review Focus

1. **Mesero sin regresión** (T5): crear una orden normal funciona idéntico. Mismo filtro sin tildes, mismas categorías, mismo destello verde y mismos badges de stock.
2. **Montos idénticos** (T6): un consumo armado con la cuadrícula envía el mismo `items[]` que hoy. Una línea por producto, `precioEsperado = precioEmpleado` y `nivelPicante` por línea en combos.
3. **Tabla resumen fresca** (T2): después de activar, descontar o revertir, la fila del empleado muestra el saldo nuevo sin recargar la página. Hoy el `<select>` queda con el saldo viejo; ese bug se corrige aquí.
4. **Acciones destructivas** (T4, T7): ninguna anulación, reverso, devolución ni reasignación se envía sin pasar por un modal que muestre qué afecta y por cuánto.
5. **Regularización** (T8): sigue disponible solo para admin y funciona igual después de moverla.

---

## Task 1: Base visual compartida en `components/empleados/ui.tsx`

**Files:**

- Modify: `components/empleados/ui.tsx`
- Create: `components/empleados/etiquetas.ts`
- Create: `components/empleados/etiquetas.test.ts`
- Modify: `package.json` (script `test:employee-etiquetas`)

- [ ] **Step 1: Ajustar los tokens existentes y agregar variantes**
  - `campo`: `w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900`
  - `boton` (primario): `min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50`
  - Nuevo `botonSecundario`: `min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 disabled:opacity-50`
  - Nuevo `botonPeligro`: `min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 font-semibold text-red-700 disabled:opacity-50`
  - `tarjeta`: cambiar `border-gray-200` por `border-slate-200`.
- [ ] **Step 2: Agregar el componente `AvisoExito`**, que sale en verde:
      `export function AvisoExito({ texto }: { texto: string }) { return texto ? <p role="status" className="rounded-lg bg-green-50 p-3 text-green-900">{texto}</p> : null; }`
  - En `CuentasEmpleados` reemplazar el `<p role="status" className="... bg-amber-50 ...">` por `<AvisoExito texto={aviso} />`. Hoy el éxito se pinta en ámbar.
  - En `ConsumosEmpleados` reemplazar el `<p>` verde inline por `<AvisoExito texto={aviso} />`.
- [ ] **Step 3: Crear `etiquetas.ts`** con funciones puras:
  - `etiquetaMovimiento(tipo: string): { texto: string; tono: "cargo" | "abono" }`. Mapa exacto:
    - `APERTURA` → "Saldo de apertura", cargo
    - `ADELANTO` → "Adelanto", cargo
    - `CONSUMO` → "Consumo", cargo
    - `REVERSO_LIQUIDACION` → "Reverso de descuento", cargo
    - `DESCUENTO_SUELDO` → "Descuento de sueldo", abono
    - `REVERSO_ADELANTO` → "Adelanto anulado", abono
    - `REVERSO_CONSUMO` → "Devolución de consumo", abono
    - Tipo desconocido: `tipo.replaceAll("_", " ")` en minúsculas con la inicial en mayúscula, y tono `cargo`.
  - `refCorta(id: string, numeroDiario?: number | null): string`. Devuelve `#${numeroDiario}` si existe; si no, los primeros 8 caracteres del id.
  - `estadoConsumo(c: { anulada: boolean; estado: string }): { texto: string; clase: string }`:
    - Anulado → "Anulado", `bg-slate-100 text-slate-600`
    - `entregada` → "Entregado", `bg-green-100 text-green-800`
    - `cancelada` / `rechazada` → "Cancelado", `bg-slate-100 text-slate-600`
    - Cualquier otro → "Por regularizar", `bg-amber-100 text-amber-900`
- [ ] **Step 4: Escribir el test** `etiquetas.test.ts` con `node:assert/strict`. Cubrir los 7 tipos del mapa, un tipo desconocido (`"FOO_BAR"` → "Foo bar"), `refCorta` con y sin `numeroDiario`, y los 4 casos de `estadoConsumo`.
- [ ] **Step 5:** Agregar `"test:employee-etiquetas"` a `package.json`, igual que `test:employee-envio`. Correrlo hasta que pase.

**Done:** el test pasa, `tsc --noEmit` pasa y las dos pantallas se ven igual salvo el color del aviso y los bordes `slate`.

---

## Task 2: Cuentas — tabla resumen de empleados (solo admin)

**Files:**

- Modify: `components/empleados/CuentasEmpleados.tsx`

- [ ] **Step 1: Ampliar el tipo `Empleado`** con los campos que la API ya envía: `pendiente: number; saldoAFavor: number; ultimaLiquidacion: { id: string; createdAt: string } | null; consumosPendientes: number`.
- [ ] **Step 2: Extraer la carga de la lista** a `const cargarLista = () => leer<...>("/api/empleados/cuentas").then(d => { setEmpleados(d.empleados); setHuerfanos(d.adelantosSinBeneficiario ?? []); })`. El `useEffect` actual pasa a usarla.
- [ ] **Step 3: Reemplazar el `<select>` de empleado** por una tabla que se muestra cuando `admin && !seleccionado`:
  - Columnas: **Empleado** (nombre más el badge "Inactivo" o "Sin activar" si corresponde) · **Pendiente** · **A favor** · **Último descuento** (`fecha(ultimaLiquidacion.createdAt)` o "—") · **Por regularizar** (`consumosPendientes`, o vacío si es 0).
  - Orden: `pendiente` de mayor a menor, y luego por nombre.
  - Cada fila es un `<button>` de fila completa, o un `<tr>` con un botón "Ver cuenta" de al menos 44px. Al pulsarla: `setSeleccionado(e.id); setCuenta(null)`.
  - Montos con `tabular-nums text-right`. "Pendiente" en `font-semibold` cuando es mayor que 0.
  - Encima de la tabla, una línea de totales: "Total pendiente: $X · N empleados con saldo".
  - La tabla va dentro de un contenedor `overflow-x-auto` con `min-w-[560px]`, igual que en CierreCaja.
- [ ] **Step 4: Navegación de vuelta.** Con un empleado seleccionado, mostrar arriba un `botonSecundario` "← Todos los empleados" que hace `setSeleccionado(""); setCuenta(null)`.
- [ ] **Step 5: Mantener la lista al día.** Después de cada acción exitosa (activar, descontar, revertir) y del `actualizar` de la regularización, llamar `await cargarLista()` además de `cargar()`.
- [ ] **Step 6:** El bloque "Adelantos sin beneficiario" se queda, pero se muestra solo junto a la tabla (`!seleccionado`), debajo de ella y no encima.

**Done:** el admin entra a `/admin/empleados`, ve la tabla ordenada por deuda, abre una cuenta, registra un descuento, vuelve y la fila ya muestra el saldo nuevo.

---

## Task 3: Cuentas — encabezado de la cuenta y pestañas

**Files:**

- Modify: `components/empleados/CuentasEmpleados.tsx`

- [ ] **Step 1: Encabezado.** En la tarjeta del empleado, poner el nombre (`text-xl font-bold`) y debajo dos cifras grandes lado a lado (`grid grid-cols-2`):
  - "Pendiente de descuento": `text-3xl font-bold tabular-nums`, en `text-red-700` si es mayor que 0.
  - "Saldo a favor": `text-3xl font-bold tabular-nums text-green-700`, o `text-slate-400` si es 0.
  - Quitar la línea "Saldo total actual". Es igual a pendiente menos a favor, así que repite información.
  - El aviso "Cuenta pendiente de revisión…" se queda.
  - El párrafo explicativo largo pasa a un `<details><summary>¿Cómo se calcula?</summary>…</details>` con `text-sm text-slate-600`.
- [ ] **Step 2: Pestañas.** Las tarjetas "Historial de movimientos" y "Descuentos y comprobantes" se unen en una sola tarjeta con dos pestañas: `role="tablist"` y botones `role="tab"` con `aria-selected`, de al menos 44px. Los nombres son "Movimientos" y "Descuentos (N)".
- [ ] **Step 3: Un solo filtro de fechas** (desde/hasta) encima de las pestañas, que aplica a las dos:
  - Movimientos: el filtro actual por `createdAt`, sin cambios.
  - Descuentos: el mismo criterio sobre `l.fechaDescuento`, con el mismo `toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" })`.
  - El botón "Cargar más historial" queda al pie de la tarjeta y no cambia.
- [ ] **Step 4: Filas de movimiento:**
  - Badge con `etiquetaMovimiento(m.tipo)`: verde para abono y slate para cargo.
  - Monto a la derecha con `tabular-nums`.
  - Debajo, `fecha · motivo` en `text-sm text-slate-600`.
  - "Documento original" se mantiene como `<details>`, pero con `refCorta(...)` en lugar del id completo.
- [ ] **Step 5:** En `Comprobante` y en el bloque "Antecedentes por regularizar", reemplazar `Ref. {id}` por `refCorta(id)`, con el id completo en `title` para quien lo necesite.

**Done:** las dos pestañas filtran por el mismo rango y no aparece ningún UUID completo ni tipo en mayúsculas crudas.

---

## Task 4: Cuentas — revertir descuento en un modal

**Files:**

- Modify: `components/empleados/CuentasEmpleados.tsx` (función `Comprobante`)

- [ ] **Step 1:** Quitar el formulario inline "Motivo del reverso / Revertir descuento" de cada comprobante. En su lugar, un `botonPeligro` "Revertir…" que solo se muestra cuando `admin && !l.revertidaAt`, igual que hoy.
- [ ] **Step 2:** Al pulsarlo se abre `ModalFormulario` con el título "Revertir descuento". El modal contiene:
  - Un resumen: "Se registrará un cargo de {dinero(l.montoAplicado)} a la cuenta. El comprobante {refCorta(l.id)} se conserva."
  - El campo "Motivo del reverso" (requerido, `minLength={3}`).
  - Dos botones: `botonSecundario` "Cancelar" y `botonPeligro` "Confirmar reverso" (deshabilitado si `ocupado` o si el motivo tiene menos de 3 caracteres).
- [ ] **Step 3:** El submit hace exactamente la llamada actual (`enviar(`${base}/liquidaciones/${l.id}/revertir`, { razon })`) y quita el `window.confirm`. Si sale bien, cierra el modal, limpia el motivo y llama a `actualizar()`.
- [ ] **Step 4:** "Ver comprobante guardado" e "Imprimir copia" pasan a `botonSecundario`.

**Done:** se puede revertir solo pasando por el modal, y el cuerpo de la petición es idéntico al de hoy.

---

## Task 5: Extraer `GridProductos` de `CrearOrden`

**Files:**

- Create: `components/shared/GridProductos.tsx`
- Modify: `components/mesero/CrearOrden.tsx`

- [ ] **Step 1: Crear `GridProductos`** moviendo el bloque de `CrearOrden.tsx` que va desde el `<input type="search">` (aprox. l. 1038) hasta el cierre de la cuadrícula (aprox. l. 1185).
  - Props: `{ productos: P[]; precio: (p: P) => number; onAgregar: (p: P) => void }`, con `P extends { id: string; nombre: string; categoria: string; stock: number; stockMinimo?: number | null }`.
  - Se mueven adentro del componente: el estado `categoriaActiva`, `busqueda` y `agregadoReciente` (con su `setTimeout`, aprox. l. 289-295), además de `sinTildes`, `categorias`, `productosFiltrados`, `getStockColor` y `getStockBadge`.
  - El destello verde se dispara dentro del componente al hacer clic, antes de llamar a `onAgregar`.
  - El precio se muestra con `precio(p)`.
- [ ] **Step 2:** En `CrearOrden`, reemplazar el bloque por `<GridProductos productos={productos} precio={p => Number(p.precio)} onAgregar={agregarAlCarrito} />` y quitar el estado y las funciones que se movieron. Antes de borrar algo, revisar con grep que nada más en `CrearOrden` lo use.
- [ ] **Step 3: Verificar** en el navegador como mesero: la búsqueda "camaron" encuentra "Camarón", los filtros de categoría, la vista agrupada "Todas", el destello ✓, los badges de stock y el agregado al carrito. Correr `npm run test:order-creation` y `tsc --noEmit`.

**Done:** crear una orden se ve y funciona igual que antes. El diff de `CrearOrden` solo elimina el bloque movido y agrega una línea.

---

## Task 6: Consumos — cuadrícula y carrito con stepper

**Files:**

- Modify: `components/empleados/ConsumosEmpleados.tsx`

- [ ] **Step 1: Diseño en dos columnas** como en `CrearOrden`: `grid grid-cols-1 lg:grid-cols-3 gap-6`. A la izquierda (`lg:col-span-2`) van el empleado, el tipo de consumo y `GridProductos`; a la derecha, el carrito.
- [ ] **Step 2: Empleado y tipo de consumo:**
  - "Empleado beneficiario" sigue siendo un `<select>`. La lista es corta y el campo es requerido.
  - "Consumo" pasa a dos botones segmentados ("En el local" / "Para llevar") con `aria-pressed` y al menos 44px.
- [ ] **Step 3:** Reemplazar el `<select>` "Agregar producto" por `<GridProductos productos={productos} precio={p => Number(p.precioEmpleado)} onAgregar={agregar} />`.
  - `agregar(p)`: si ya hay una línea con ese `productoId`, sube `cantidad` en 1. Si no, agrega `{ productoId, cantidad: 1, precioEsperado: Number(p.precioEmpleado), nivelPicante: "" }`.
  - Así queda una línea por producto. Hoy se pueden duplicar líneas del mismo producto; el payload sigue siendo válido para la API actual (`items[]` con `nivelPicante` por línea).
- [ ] **Step 4: Carrito.** Cada línea muestra:
  - El nombre y el subtotal de la línea a la derecha (`tabular-nums`).
  - Un stepper `−` / cantidad / `+` con botones de al menos 44px. Usar el mismo patrón visual que `CrearOrden` (aprox. l. 1206-1225), pero con `aria-label="Quitar una unidad de {nombre}"` y `aria-label="Agregar una unidad de {nombre}"`. Si `−` lleva la cantidad a 0, la línea se elimina.
  - Si es combo (`esCategoriaCombo`), el `<select>` "Salsa Louisiana" requerido, igual que hoy.
  - Se quita el enlace rojo "Quitar {nombre}" (lo reemplaza el `−`) y el `input type=number`.
- [ ] **Step 5: Pie del carrito** (sin cambios en el cálculo):
  - Productos y envases en `text-sm`, Total en `text-xl font-bold`.
  - Observaciones en un `<details>` "Agregar observación", que se abre solo si ya tiene texto.
  - Botón "Confirmar entrega y cargo" a ancho completo.
  - El párrafo explicativo largo se acorta a una línea: "Carga a la cuenta del empleado productos ya entregados, a precio de empleado."
- [ ] **Step 6:** El submit envía exactamente el mismo cuerpo de hoy.

**Done:** un consumo de 2 combos para llevar más 1 bebida da el mismo total y el mismo `items[]` que hoy, armado solo con toques.

---

## Task 7: Consumos — lista de registrados compacta y correcciones en un modal

**Files:**

- Modify: `components/empleados/ConsumosEmpleados.tsx` (sección "Consumos registrados" y `ConsumoRegistrado`)

- [ ] **Step 1: Filtros** encima de la lista, del lado del cliente (la API ya devuelve 30 días):
  - Segmentado "Hoy / 7 días / 30 días", con "Hoy" por defecto. Usa `createdAt` en el día de Ecuador.
  - Un `<select>` "Todos los empleados / {nombre}".
  - El botón "Actualizar" pasa a `botonSecundario`.
- [ ] **Step 2: Fila compacta.** Una fila por consumo con: hora (`toLocaleTimeString` Ecuador) · `refCorta(c.id, c.numeroDiario)` · empleado · total (`tabular-nums`, derecha) · badge `estadoConsumo(c)`.
  - Los ítems pasan a un `<details>` "N productos", cerrado por defecto.
  - Acciones a la derecha: `botonSecundario` "Imprimir" y, si es admin y aplica, `botonSecundario` "Corregir…".
  - Si después del filtro no queda nada, mostrar el texto "Sin consumos en este período."
- [ ] **Step 3: Modal de corrección.** El contenido actual de `<details>Corrección administrativa</details>` pasa a un `ModalFormulario` con el título "Corregir consumo {refCorta}" que se abre con "Corregir…". Va el mismo contenido: motivo, anular, devolución parcial y reasignación.
  - Anular y reasignar usan `botonPeligro`, y la devolución usa `boton`.
  - Cada `window.confirm` se reemplaza por un segundo paso dentro del mismo modal: un resumen ("Se abonarán $X a {empleado}", "Se moverá el cargo de $X de A a B", "Se anula el consumo completo de $X") con los botones "Volver" y "Confirmar".
  - Los montos del resumen se calculan con los mismos datos de la pantalla: `precioUnitario × cantidad` de las líneas devueltas y `c.total`.
  - Las llamadas `accion("anular" | "corregir", cuerpo)` mantienen el cuerpo idéntico. Si salen bien, el modal se cierra.

**Done:** la lista de hoy cabe en una pantalla de tablet y ninguna corrección se envía sin pasar por el resumen del modal.

---

## Task 8: Mover la regularización a Cuentas

**Files:**

- Modify: `components/empleados/ConsumosEmpleados.tsx`
- Modify: `components/empleados/CuentasEmpleados.tsx`

- [ ] **Step 1:** Quitar `<RegularizacionConsumos actualizar={cargar} />` y su import de `ConsumosEmpleados`.
- [ ] **Step 2:** En `CuentasEmpleados`, con `admin && !seleccionado`, renderizar `<RegularizacionConsumos actualizar={cargarLista} />` al final, debajo de la tabla y de "Adelantos sin beneficiario". Queda colapsado, como ya es.
- [ ] **Step 3:** En "Antecedentes por regularizar", cambiar el texto para el admin a: "Revise la regularización de consumos anteriores al final de la lista de empleados."

**Done:** el mesero ya no ve nada de la regularización (no la veía porque era solo admin, pero ahora tampoco ocupa espacio en su pantalla), y el admin la encuentra en Cuentas y funciona igual.

---

## Task 9: Verificación final

- [ ] **Step 1:** Correr `tsc --noEmit` y estos tests: `npm run test:employee-etiquetas`, `test:employee-envio`, `test:navegacion`, `test:order-creation`, `test:employee-consumption-route` y `test:employee-account-routes`.
- [ ] **Step 2:** Levantar Docker y la base local (puerto 55432) y luego `preview_start restaurant-pos`. Revisar en viewport tablet (768×1024) y en desktop:
  - Como admin: la tabla resumen, abrir una cuenta, registrar un descuento, revertirlo con el modal, las pestañas con filtro y la regularización.
  - Como mesero: registrar un consumo con combo para llevar, imprimir y confirmar que no aparece "Corregir…".
  - Como mesero: crear una orden normal (regresión de T5).
  - Como empleado: "Mis descuentos" muestra el encabezado y las pestañas, sin tabla ni regularización.
- [ ] **Step 3:** Usar `read_console_messages` para confirmar que no hay errores, y tomar capturas de las dos pantallas como evidencia.
