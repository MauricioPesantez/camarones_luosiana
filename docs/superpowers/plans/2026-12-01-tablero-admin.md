# Tablero del admin — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Página `/admin/tablero`, solo para admin, con 3 cifras y 4 gráficos (2×2) y filtro cruzado por producto, todo calculado en el servidor.

**Architecture:** Una ruta `GET /api/admin/tablero` trae las órdenes del periodo y del periodo anterior con `select` mínimo, las convierte a una forma compacta y las agrega con funciones puras de `lib/tablero.ts`. La página pide el tablero en cada cambio de filtro y solo dibuja lo que recibe. Recharts dibuja la línea y las barras apiladas; "Lo más vendido" y el mapa de calor son HTML/CSS.

**Tech Stack:** Next 16 (App Router), React 19, Tailwind, Prisma 5, Recharts 3, pruebas con `node:assert/strict` ejecutadas con ts-node.

**Spec:** `docs/superpowers/specs/2026-12-01-tablero-admin-design.md`

## Global Constraints

- Trabajar en una rama nueva `feature/tablero-admin` creada desde `main`, en un worktree (superpowers:using-git-worktrees). No tocar la rama `feature/nomina-quincenal` ni sus cambios sin commit. Copiar al worktree el spec y este plan (están sin commit en el checkout principal) y hacer commit de ambos en la primera tarea.
- Regla: "el backend decide qué son los números; el front decide cómo se ven". Ninguna definición del negocio (venta, ticket, unidades sin cortesía, variación) en un componente.
- Venta = regla del cuadre: sin anuladas, sin consumos de empleados (`tipoOperacion === 'CONSUMO_EMPLEADO'` o `empleadoId`), sin mixto rechazado (`estado === 'cancelada'` y `origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL`); venta de la orden = `calcularVentaPropia` (`types/orden.ts`), que es `total − costoEnvio`. Cobradas y por cobrar cuentan igual.
- Fechas, horas y día de la semana en `America/Guayaquil` (`ZONA_HORARIA`, `obtenerRangoEcuador`, `moverFecha` de `lib/fecha-ecuador.ts`). Nunca en UTC.
- Tope de 90 días por periodo (`hasta − desde + 1 ≤ 90`).
- Canales válidos: `local`, `para_llevar`, `domicilio`.
- Dinero sumado en centavos enteros y devuelto en dólares con 2 decimales.
- Antes de escribir UI: consultar el plugin Modern Web Guidance con Node 22 de nvm.
- Dependencia nueva permitida: solo `recharts@^3`.

## Review Focus

1. Una orden creada a las 23:30 del último día del rango (04:30 UTC del día siguiente) debe entrar en ese día, y la de las 00:30 del día siguiente no. Prueba en la Tarea 3: límites de `createdAt` de la consulta.
2. Producto vendido solo como cortesía en el rango: no aparece en "Lo más vendido" ni suma unidades. Prueba en la Tarea 2.
3. Producto seleccionado que no tiene ventas en el nuevo rango o canal: el servidor ignora el filtro y responde `productoSeleccionado: null`, y el front quita el chip. Prueba en la Tarea 2.
4. Periodo anterior sin ventas (primeras semanas del sistema): la variación es `null` y el front muestra "—", nunca `Infinity` ni `NaN`. Prueba en la Tarea 2.
5. Clics rápidos sobre varios productos: una respuesta vieja no puede reemplazar a una nueva. Se verifica a mano en la Tarea 6 (con throttling de red).

---

### Tarea 1: Predicado único de "venta del local" en el cuadre

**Files:**

- Modify: `types/cuadre.ts` (la función `calcularResumenCuadre`, ~138-180)
- Test: `lib/cuadre.test.ts`
- Add: `docs/superpowers/specs/2026-12-01-tablero-admin-design.md`, `docs/superpowers/plans/2026-12-01-tablero-admin.md` (copiados del checkout principal)

**Interfaces:**

- Produces, en `types/cuadre.ts`:
  - `esConsumoEmpleado(orden: Pick<OrdenParaCuadre, 'tipoOperacion' | 'empleadoId'>): boolean`
  - `esMixtoRechazado(orden: Pick<OrdenParaCuadre, 'estado' | 'origenCobro'>): boolean`
  - `esVentaDelLocal(orden: Pick<OrdenParaCuadre, 'tipoOperacion' | 'empleadoId' | 'estado' | 'origenCobro' | 'anulada'>): boolean` = no consumo, no anulada, no mixto rechazado.

- [ ] **Step 1: Agregar pruebas al final de `lib/cuadre.test.ts`**

```ts
import { esVentaDelLocal } from '../types/cuadre';
const base = {
  tipoOperacion: 'VENTA_CLIENTE',
  empleadoId: null,
  estado: 'entregada',
  origenCobro: null,
  anulada: false
};
assert.equal(esVentaDelLocal(base), true);
assert.equal(esVentaDelLocal({ ...base, anulada: true }), false);
assert.equal(
  esVentaDelLocal({ ...base, tipoOperacion: 'CONSUMO_EMPLEADO' }),
  false
);
assert.equal(esVentaDelLocal({ ...base, empleadoId: 'e1' }), false);
assert.equal(
  esVentaDelLocal({
    ...base,
    estado: 'cancelada',
    origenCobro: ORIGEN_TRANSFERENCIA_PARCIAL
  }),
  false
);
assert.equal(
  esVentaDelLocal({ ...base, estado: 'cancelada', origenCobro: 'lista' }),
  true
);
```

- [ ] **Step 2: Correr `npm run test:cuadre`.** Esperado: FALLA porque `esVentaDelLocal` no existe.
- [ ] **Step 3: Implementar los tres predicados** y reemplazar en `calcularResumenCuadre` el filtro de consumos y la condición `mixtoRechazado` por `esConsumoEmpleado` y `esMixtoRechazado`. Sin cambiar ningún resultado del cuadre.
- [ ] **Step 4: Correr `npm run test:cuadre` y `npx tsc --noEmit`.** Esperado: todo pasa, incluidas las pruebas previas del cuadre.
- [ ] **Step 5: Commit**

```bash
git add types/cuadre.ts lib/cuadre.test.ts docs/superpowers/specs/2026-12-01-tablero-admin-design.md docs/superpowers/plans/2026-12-01-tablero-admin.md
git commit -m "refactor(cuadre): extract shared sale predicate for dashboard"
```

---

### Tarea 2: Agregación pura del tablero (`lib/tablero.ts`)

**Files:**

- Create: `lib/tablero.ts`
- Test: `lib/tablero.test.ts`
- Modify: `package.json` (script `"test:tablero"`, mismo formato ts-node que `test:cuadre`)

**Interfaces:**

- Consumes: `esVentaDelLocal` (Tarea 1); `calcularVentaPropia` de `types/orden.ts`; `ZONA_HORARIA`, `moverFecha`, `obtenerRangoEcuador` de `lib/fecha-ecuador.ts`.
- Produces:

```ts
export type Canal = 'local' | 'para_llevar' | 'domicilio';
export const CANALES: readonly Canal[];
export interface ItemTablero {
  productoId: string;
  nombre: string;
  categoria: string;
  cantidad: number;
  subtotal: number;
}
export interface OrdenTablero {
  fecha: string;
  hora: number;
  diaSemana: number;
  canal: Canal;
  venta: number;
  items: ItemTablero[];
} // diaSemana 0 = lunes … 6 = domingo
export interface FiltrosTablero {
  desde: string;
  hasta: string;
  canal: Canal | null;
  productoId: string | null;
}
export interface Cifra {
  valor: number;
  anterior: number;
  variacion: number | null;
}
export interface Tablero {
  cifras: {
    venta: Cifra;
    segunda: Cifra & { etiqueta: 'Órdenes' | 'Unidades' };
    ticket: Cifra;
  };
  masVendido: {
    categoria: string;
    productos: {
      productoId: string;
      nombre: string;
      unidades: number;
      dinero: number;
    }[];
  }[];
  ventasPorDia: { fecha: string; valor: number; referencia: number }[];
  mapaCalor: {
    horas: number[];
    celdas: { diaSemana: number; hora: number; valor: number }[];
  };
  canalPorSemana: {
    semanaInicio: string;
    local: number;
    para_llevar: number;
    domicilio: number;
  }[];
  productoSeleccionado: { productoId: string; nombre: string } | null;
}
// Fila tal como la devuelve Prisma con el select de la Tarea 3 (Decimal llega como objeto: usar Number()).
export interface OrdenDb {
  createdAt: Date;
  tipoOrden: string;
  total: unknown;
  costoEnvio: unknown;
  tipoOperacion: string;
  empleadoId: string | null;
  estado: string;
  origenCobro: string | null;
  anulada: boolean;
  items: {
    productoId: string;
    cantidad: number;
    subtotal: unknown;
    esCortesia: boolean;
    producto: { nombre: string; categoria: string };
  }[];
}
export function aOrdenTablero(orden: OrdenDb): OrdenTablero | null; // null si !esVentaDelLocal; quita items de cortesía
export function periodoAnterior(
  desde: string,
  hasta: string
): { desde: string; hasta: string }; // misma duración, termina el día antes de `desde`
export function validarFiltros(
  p: URLSearchParams
): FiltrosTablero | { error: string };
export function armarTablero(
  actual: OrdenTablero[],
  anterior: OrdenTablero[],
  f: FiltrosTablero
): Tablero;
```

Semántica de `armarTablero` (del spec, tabla "Qué muestra cada gráfico"):

- Primero se filtra por `canal` (si hay) en ambos periodos.
- Si `productoId` no aparece en ningún item del periodo actual (ya filtrado por canal), se trata como `null` y `productoSeleccionado` es `null`.
- Sin producto: venta = Σ venta; segunda = órdenes (`'Órdenes'`); ticket = venta / órdenes; ventasPorDia.valor = venta del día y `referencia` = venta del día i del periodo anterior (alineado por posición); mapaCalor y canalPorSemana cuentan órdenes.
- Con producto P: venta = Σ subtotal de P; segunda = unidades de P (`'Unidades'`); ticket = Σ venta de las órdenes que incluyen P / número de esas órdenes; ventasPorDia.valor = subtotal de P por día y `referencia` = venta total del día; mapaCalor y canalPorSemana suman unidades de P.
- `masVendido` nunca se filtra por producto. Ordenado por unidades descendente y luego por nombre; categorías en orden alfabético.
- `ventasPorDia` incluye todos los días de `desde` a `hasta`, también los que están en 0.
- `mapaCalor.horas`: horas distintas con al menos una orden del periodo actual filtrado por canal (sin el filtro de producto), ordenadas.
- `canalPorSemana`: semanas que empiezan en lunes (fecha del lunes en `semanaInicio`), ordenadas.
- `variacion` = `(valor − anterior) / anterior × 100` redondeada a 1 decimal; `null` si `anterior === 0`.
- Dinero sumado en centavos y devuelto con 2 decimales.
- `validarFiltros`: `desde` y `hasta` deben pasar `obtenerRangoEcuador`; `desde ≤ hasta`; rango ≤ 90 días; `canal` ausente o en `CANALES`; `productoId` ausente o no vacío. Mensajes en español.

- [ ] **Step 1: Escribir `lib/tablero.test.ts`** con un helper `orden(parcial)` que arma un `OrdenTablero` y estas pruebas (`assert` estricto):
  - `aOrdenTablero`: `createdAt: new Date('2026-11-30T04:30:00Z')` da `fecha: '2026-11-29'`, `hora: 23`, `diaSemana: 6` (domingo); orden anulada → `null`; item `esCortesia: true` → no está en `items`; domicilio con `total: 23.5`, `costoEnvio: 2` → `venta: 21.5`.
  - `periodoAnterior('2026-11-01', '2026-11-30')` → `{ desde: '2026-10-02', hasta: '2026-10-31' }`.
  - `validarFiltros`: rango de 91 días → `{ error }`; `canal=mesa` → `{ error }`; `desde > hasta` → `{ error }`; válido sin canal → `canal: null, productoId: null`.
  - Sin producto, 3 órdenes de 10.10, 20.20 y 0.30 → `cifras.venta.valor === 30.6`, `segunda.valor === 3`, `etiqueta === 'Órdenes'`, `ticket.valor === 10.2`.
  - Con producto P presente en 2 de las 3 órdenes (cantidades 2 y 1, subtotales 22 y 11) → `venta.valor === 33`, `segunda.valor === 3`, `etiqueta === 'Unidades'`, `ticket.valor` = venta de esas 2 órdenes / 2, `productoSeleccionado.productoId === P`.
  - Con `productoId` que no está en el periodo → `productoSeleccionado === null` y cifras iguales a las de sin producto.
  - `canal: 'domicilio'` deja fuera las órdenes locales en cifras, `masVendido` y gráficos.
  - Periodo anterior vacío → `variacion === null` en las 3 cifras; anterior 100 y actual 112 → `variacion === 12`.
  - Rango de 3 días con ventas solo el día 2 → `ventasPorDia.length === 3` con valores `[0, x, 0]`.
  - Producto solo con cortesía → no aparece en `masVendido`.
  - `masVendido` agrupa por categoría y ordena por unidades.
  - Dos órdenes en semanas distintas → `canalPorSemana` con 2 filas, `semanaInicio` en lunes.
  - Con producto, `mapaCalor.horas` es igual al de sin producto.
- [ ] **Step 2: Correr `npm run test:tablero`.** Esperado: FALLA, el módulo no existe.
- [ ] **Step 3: Implementar `lib/tablero.ts`** con las firmas de arriba. Hora y fecha con `Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA, … hour12: false })`; día de la semana con `getUTCDay` de la fecha local a las 12:00Z, pasado a lunes = 0.
- [ ] **Step 4: Correr `npm run test:tablero` y `npx tsc --noEmit`.** Esperado: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/tablero.ts lib/tablero.test.ts package.json
git commit -m "feat(tablero): pure dashboard aggregation with cross-filter"
```

---

### Tarea 3: Ruta `GET /api/admin/tablero`

**Files:**

- Create: `app/api/admin/tablero/route.ts`
- Test: `lib/tablero-route.test.ts` (mismo patrón que `lib/revision-route.test.ts`: transpila la ruta y le inyecta `next/server`, `@/lib/db`, `@/lib/session`, `@/lib/tablero`, `@/lib/fecha-ecuador`, `@/lib/ordenes-anulacion`)
- Modify: `package.json` (script `"test:tablero-route"`)

**Interfaces:**

- Consumes: `validarFiltros`, `periodoAnterior`, `aOrdenTablero`, `armarTablero`, `OrdenDb` (Tarea 2); `obtenerRangoEcuador`; `ORDENES_VIGENTES`; `getAuthenticatedUser`.
- Produces: `GET(request: Request): Promise<Response>` → 200 con `Tablero` en JSON; 401 `{ error: "Sesion requerida" }`; 403 `{ error: "Solo administradores" }`; 400 `{ error }` de `validarFiltros`; 500 `{ error: "No se pudo cargar el tablero" }`.

Consulta, una por periodo, en `Promise.all`: `prisma.orden.findMany` con `where: { ...ORDENES_VIGENTES, tipoOperacion: 'VENTA_CLIENTE', createdAt: { gte: obtenerRangoEcuador(desde).inicio, lt: obtenerRangoEcuador(hasta).fin } }` y un `select` con exactamente los campos de `OrdenDb`. El filtro de canal y producto no va en SQL: lo aplica `armarTablero`. Agregar el comentario `// shortcut: agrega en memoria tras un select mínimo (tope 90 días); si se necesita un año, agregar en SQL`.

- [ ] **Step 1: Escribir las pruebas:** sin sesión → 401; rol `mesero` → 403; `desde=2026-01-01&hasta=2026-12-01` → 400; `canal=mesa` → 400; válido → 200 y `findMany` llamado 2 veces; para `desde=hasta=2026-11-29`, el primer `where.createdAt` es `{ gte: 2026-11-29T05:00:00Z, lt: 2026-11-30T05:00:00Z }` (Review Focus 1); con `productoId` presente en los datos simulados → `cifras.segunda.etiqueta === 'Unidades'`.
- [ ] **Step 2: Correr `npm run test:tablero-route`.** Esperado: FALLA.
- [ ] **Step 3: Implementar la ruta** con la autorización igual a `app/api/admin/cuadre/route.ts`.
- [ ] **Step 4: Correr `npm run test:tablero-route`, `npm run test:tablero` y `npx tsc --noEmit`.** Esperado: PASS.
- [ ] **Step 5: Commit**

```bash
git add app/api/admin/tablero/route.ts lib/tablero-route.test.ts package.json
git commit -m "feat(tablero): admin-only dashboard API"
```

---

### Tarea 4: Página, filtros, cifras y "Lo más vendido"

**Files:**

- Create: `app/admin/tablero/page.tsx`
- Create: `components/admin/tablero/BarraFiltros.tsx`, `components/admin/tablero/Cifras.tsx`, `components/admin/tablero/MasVendido.tsx`
- Modify: `lib/navegacion.ts` (nueva entrada en la sección "Análisis", antes de `reportes`: `{ id: "tablero", label: "Tablero", emoji: "📈", href: "/admin/tablero" }`, sin `enBarraInferior`)
- Modify: `lib/navegacion.test.ts` (top bar del admin: `['cuadre', 'empleados', 'productos', 'tablero', 'reportes', 'usuarios']`; la barra inferior no cambia)

**Interfaces:**

- Consumes: `Tablero`, `Canal`, `CANALES` (solo tipos y la lista de canales) de `lib/tablero.ts`; `GET /api/admin/tablero` (Tarea 3).
- Produces: componentes de presentación sin cálculos de negocio:
  - `BarraFiltros({ desde, hasta, canal, producto, onRango, onCanal, onQuitarProducto })`, con atajos "7 días", "30 días" (por defecto), "90 días" y "Este mes", calculados con `obtenerFechaEcuador` y `moverFecha`; select de canal "Todos / Local / Para llevar / Domicilio"; chip "Filtrado: {nombre} ✕" cuando hay producto.
  - `Cifras({ cifras, cargando })`: muestra `variacion` con ▲/▼ y "—" si es `null`.
  - `MasVendido({ grupos, seleccionado, onSeleccionar })`: pestañas por categoría; cada producto es un `<button aria-pressed>` con barra de ancho `unidades / máximo de la pestaña`; atenúa los no seleccionados.

Página: patrón de `app/admin/reportes/page.tsx` (`useAuth`, guarda `rol !== "admin"`, `AppShell` con `activoId="tablero"`). Estado: `{ desde, hasta, canal, productoId }`. Un `useEffect` hace `fetch` con `AbortController` y aborta la petición previa en cada cambio. Mientras carga, deja los datos anteriores con `aria-busy="true"`. Si la respuesta trae `productoSeleccionado: null` y había `productoId`, lo limpia. Cambiar de canal o de pestaña de categoría no borra `productoId`. Estado vacío "No hay ventas en este rango" cuando `masVendido` está vacío. Cuadrícula `grid md:grid-cols-2`.

- [ ] **Step 1: Consultar Modern Web Guidance** sobre botones toggle (`aria-pressed`), regiones con `aria-busy` y cuadrículas responsivas. Anotar lo que cambie el enfoque.
- [ ] **Step 2: Actualizar `lib/navegacion.test.ts` y correr `npm run test:navegacion`.** Esperado: FALLA.
- [ ] **Step 3: Agregar la entrada a `lib/navegacion.ts`; correr `npm run test:navegacion`.** Esperado: PASS.
- [ ] **Step 4: Implementar la página y los 3 componentes.** Los slots de los 3 gráficos de la Tarea 5 quedan como paneles vacíos con su título.
- [ ] **Step 5: Correr `npx tsc --noEmit` y `npm run lint`.** Esperado: sin errores.
- [ ] **Step 6: Commit**

```bash
git add app/admin/tablero components/admin/tablero lib/navegacion.ts lib/navegacion.test.ts
git commit -m "feat(tablero): admin dashboard page with filters, KPIs and top products"
```

---

### Tarea 5: Gráficos de línea, mapa de calor y canal

**Files:**

- Modify: `package.json`, `package-lock.json` (`npm install recharts@^3`)
- Create: `components/admin/tablero/VentasPorDia.tsx`, `components/admin/tablero/MapaCalor.tsx`, `components/admin/tablero/CanalPorSemana.tsx`
- Modify: `app/admin/tablero/page.tsx` (reemplazar los paneles vacíos)

**Interfaces:**

- Consumes: `Tablero['ventasPorDia']`, `Tablero['mapaCalor']`, `Tablero['canalPorSemana']` y `productoSeleccionado` (para las leyendas).
- Produces:
  - `VentasPorDia({ datos, conProducto })`: `LineChart` responsivo; `valor` en línea sólida y `referencia` punteada (leyenda "Periodo anterior", o "Venta total" si `conProducto`); tooltip con dinero formateado y fecha `es-EC`.
  - `MapaCalor({ horas, celdas, conProducto })`: cuadrícula CSS de 7 filas (Lun…Dom) × `horas`; opacidad = `valor / máximo`; cada celda con `aria-label` "Sábado 20:00 · 34 órdenes" (o "unidades" si `conProducto`).
  - `CanalPorSemana({ datos, conProducto })`: `BarChart` apilado (`stackId`) local / para llevar / domicilio con 3 colores distinguibles; eje X con `semanaInicio` formateado "Semana del 3 nov"; el tooltip muestra cantidad y % de la semana (presentación, calculado con los valores recibidos).

- [ ] **Step 1: Instalar Recharts** y confirmar en `package.json` que quedó `^3`.
- [ ] **Step 2: Consultar Modern Web Guidance** sobre gráficos accesibles y `prefers-reduced-motion` (desactivar la animación de Recharts si está activo).
- [ ] **Step 3: Implementar los 3 componentes y conectarlos en la página.**
- [ ] **Step 4: Correr `npx tsc --noEmit`, `npm run lint` y `npm run build`.** Esperado: sin errores.
- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json components/admin/tablero app/admin/tablero/page.tsx
git commit -m "feat(tablero): sales line, heatmap and channel charts"
```

---

### Tarea 6: Verificación de punta a punta

**Files:** ninguno nuevo (solo se corrige lo que aparezca).

- [ ] **Step 1: Correr las suites tocadas:** `npm run test:cuadre`, `npm run test:tablero`, `npm run test:tablero-route` y `npm run test:navegacion`. Esperado: todo PASS.
- [ ] **Step 2: Levantar el dev server** con `preview_start` y entrar como admin con las credenciales del seed. Abrir `/admin/tablero`.
- [ ] **Step 3: Verificar que cuadra:** para un día con órdenes, la venta del tablero (rango de ese día solo) es igual a "Ventas" del cierre de caja de ese día.
- [ ] **Step 4: Verificar el filtro cruzado:** clic en un combo cambia cifras, línea, mapa y canal; segundo clic lo quita; ✕ lo quita; cambiar a un rango sin ese combo quita el chip (Review Focus 3).
- [ ] **Step 5: Clics rápidos con la red en "Slow 3G"** sobre 3 combos: el tablero termina mostrando el último (Review Focus 5).
- [ ] **Step 6: Con usuario mesero:** `/admin/tablero` no muestra datos y `GET /api/admin/tablero` responde 403.
- [ ] **Step 7: Revisar la top bar en 1024 px de ancho:** los 6 destinos caben en una línea. Si no caben, mover "Tablero" como primer hijo de Reportes y avisar al usuario antes de hacer commit.
- [ ] **Step 8: Capturas** del tablero sin filtro y con filtro cruzado para el usuario.
- [ ] **Step 9: Commit** de cualquier corrección con mensaje `fix(tablero): …`.
