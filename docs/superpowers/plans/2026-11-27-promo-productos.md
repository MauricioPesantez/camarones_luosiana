# Promo por producto Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Descuento % por producto, configurable por tipo de orden, con fecha de fin, aplicado por el servidor al precio de cada línea.

**Architecture:** Campos de promo en `Producto`. Un helper puro `precioVigente` decide el precio de la línea; los dos puntos del servidor que hoy leen `producto.precio` lo usan y guardan `precioCarta`. Todo lo que lee `precioUnitario`/`subtotal` (totales, caja, cuadre, tickets, WhatsApp) hereda el cambio.

**Tech Stack:** Next.js App Router, Prisma + Postgres, TypeScript, pruebas `node:assert/strict` vía `ts-node` (scripts `test:*` en `package.json`).

**Spec:** `docs/superpowers/specs/2026-11-27-promo-productos-design.md`

## Global Constraints

- Tipos de orden exactos: `"local" | "para_llevar" | "domicilio"`.
- % entre 0 y 100, máximo 2 decimales; `null` = sin promo en ese tipo.
- `promoHasta`: `YYYY-MM-DD`, día Ecuador (`obtenerFechaEcuador` de `lib/fecha-ecuador.ts`), inclusive; `null` = sin fin.
- Redondeo a centavos half-up: `Math.round(precio * (100 - pct)) / 100` (opera en centavos).
- Consumo de empleados (`lib/employee-consumption.ts`) NO cambia.
- Recargo de envases y envío NO cambian.

## Review Focus

1. Mesero arma carrito con promo → total en pantalla = total guardado por servidor (Task 4 compara con `precioVigente`, mismo helper en cliente).
2. Promo vence a medianoche Ecuador, no UTC (19:00 local) → test `promoHasta` con `ahora` = 2026-11-29T04:30Z (aún 28 en Ecuador) da promo (Task 1).
3. Editar orden vieja tras fin de promo: líneas existentes conservan precio, línea nueva usa carta (Task 3, test en `lib/edicion-orden-route.test.cjs`).
4. Descuento manual del admin sobre orden con promo no supera subtotal ya rebajado (cubierto por lógica existente; Task 2 test de creación con promo + descuento `monto`).
5. Admin borra un % (campo vacío) → se guarda `null`, no `0` falso-positivo en UI (Task 2 validación).

---

### Task 1: Esquema + helper `precioVigente`

**Files:**

- Modify: `prisma/schema.prisma` (model `Producto`)
- Create: `prisma/migrations/20261127000000_promo_productos/migration.sql`
- Create: `lib/promo.ts`, `lib/promo.test.ts`
- Modify: `package.json` (script `test:promo`), `lib/product-select.ts` (añadir 4 campos a `PUBLIC_PRODUCT_SELECT`)

**Interfaces:**

- Produces:
  - Prisma `Producto`: `promoLocal Decimal? @db.Decimal(5,2)`, `promoParaLlevar Decimal? @db.Decimal(5,2)`, `promoDomicilio Decimal? @db.Decimal(5,2)`, `promoHasta String? @db.VarChar(10)`.
  - `type ProductoPromo = { precio: number | string | { toString(): string }; promoLocal?: …|null; promoParaLlevar?: …|null; promoDomicilio?: …|null; promoHasta?: string | null }`
  - `promoPorcentaje(producto: ProductoPromo, tipoOrden: string, ahora?: Date): number | null` — % activo o null.
  - `precioVigente(producto: ProductoPromo, tipoOrden: string, ahora?: Date): number`

- [ ] **Step 1: Tests en `lib/promo.test.ts`**

```ts
const p = {
  precio: '3.50',
  promoLocal: '25',
  promoParaLlevar: null,
  promoDomicilio: '10',
  promoHasta: '2026-11-28'
};
const viernes = new Date('2026-11-27T15:00:00Z');
assert.equal(precioVigente(p, 'local', viernes), 2.63); // 2.625 → half-up
assert.equal(precioVigente(p, 'para_llevar', viernes), 3.5); // null = sin promo
assert.equal(precioVigente(p, 'domicilio', viernes), 3.15);
assert.equal(precioVigente(p, 'local', new Date('2026-11-29T04:30:00Z')), 2.63); // aún 28 en Ecuador
assert.equal(precioVigente(p, 'local', new Date('2026-11-29T05:30:00Z')), 3.5); // ya 29
assert.equal(
  precioVigente({ ...p, promoHasta: null }, 'local', new Date('2027-01-01')),
  2.63
);
assert.equal(precioVigente({ precio: 5 }, 'local'), 5);
assert.equal(precioVigente({ ...p, promoLocal: '100' }, 'local', viernes), 0);
assert.equal(promoPorcentaje(p, 'domicilio', viernes), 10);
```

- [ ] **Step 2:** `npm run test:promo` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar `lib/promo.ts`. Mapear tipo → campo con objeto literal; tipo desconocido → null. `promoHasta` se compara como string con `obtenerFechaEcuador(ahora)`.
- [ ] **Step 4:** Añadir campos al schema, escribir migración (`ALTER TABLE "Producto" ADD COLUMN …` ×4), `npx prisma generate`. `npm run test:promo` → PASS. `npx tsc --noEmit` → limpio.
- [ ] **Step 5:** Commit `feat(promo): campos de promo en producto y precioVigente`.

### Task 2: Admin edita promo

**Files:**

- Modify: `lib/admin-validaciones.ts` (`DatosProducto`, `validarProductoNuevo`, `validarProductoParcial`), `lib/admin-validaciones.test.ts`
- Modify: `components/admin/FormularioProducto.tsx` (3 inputs % + input `type="date"`)
- Modify: `app/api/productos/route.ts` y `app/api/productos/[id]/route.ts` solo si no pasan los campos validados tal cual a Prisma.

**Interfaces:**

- Consumes: campos Prisma de Task 1.
- Produces: `DatosProducto` gana `promoLocal`, `promoParaLlevar`, `promoDomicilio: number | null` y `promoHasta: string | null`.

- [ ] **Step 1: Tests**

```ts
const base = { nombre: 'Cola', categoria: 'Bebidas', precio: 1 };
assert.deepEqual(
  pick(
    datosDe(
      validarProductoNuevo({
        ...base,
        promoLocal: 25,
        promoHasta: '2026-11-30'
      })
    ),
    ['promoLocal', 'promoParaLlevar', 'promoHasta']
  ),
  { promoLocal: 25, promoParaLlevar: null, promoHasta: '2026-11-30' }
);
assert.equal(
  datosDe(validarProductoParcial({ promoLocal: null })).promoLocal,
  null
);
for (const v of [-1, 101, 12.345, '25', true])
  assert.equal(validarProductoParcial({ promoDomicilio: v }).ok, false);
for (const f of ['30-11-2026', '2026-13-01', 'mañana'])
  assert.equal(validarProductoParcial({ promoHasta: f }).ok, false);
```

- [ ] **Step 2:** `npm run test:admin-validaciones` → FAIL.
- [ ] **Step 3:** Helpers `porcentaje(valor, campo): number | null` y `fechaOpcional(valor): string | null` siguiendo el estilo de `precioEmpleado()`. Error: `'El descuento debe estar entre 0 y 100%'`, `'Fecha de fin inválida'`.
- [ ] **Step 4:** Formulario: sección "Promoción" con 3 % (Local / Para llevar / Domicilio), vacío → `null`, y "Válida hasta". Botón "Aplicar a los tres" copia el % de Local a los otros dos.
- [ ] **Step 5:** `npm run test:admin-validaciones` PASS, `npx tsc --noEmit` limpio. Commit `feat(promo): admin configura promo por tipo de orden`.

### Task 3: Servidor usa precio vigente

**Files:**

- Modify: `lib/order-creation.ts:165-180` (añadir 4 campos al `select`), `:252` (`precioUnitario = precioVigente(producto, tipoOrden)`; añadir `precioCarta: Number(producto.precio)` al item)
- Modify: `app/api/ordenes/[id]/items/route.ts:369` (`unitPrice = precioVigente(product, order.tipoOrden)`; `precioCarta` en `tx.item.create`)
- Test: `lib/order-creation.test.ts`, `lib/edicion-orden-route.test.cjs`

**Interfaces:**

- Consumes: `precioVigente` (Task 1).

- [ ] **Step 1: Tests**
  - `order-creation`: producto `precio 4, promoLocal 25` en orden `local` → item `precioUnitario 3`, `precioCarta 4`, `subtotal` = cantidad×3; misma orden `domicilio` con `promoDomicilio null` → 4. Con descuento `{tipo:'monto', valor: 3.5}` y 1 unidad → rechaza "El descuento supera el subtotal de productos".
  - `edicion-orden-route`: agregar producto con `promoParaLlevar 50`, precio 2 en orden `para_llevar` → `item.create` recibe `precioUnitario 1`, `precioCarta 2`; promo vencida (`promoHasta` ayer) → 2.
- [ ] **Step 2:** `npm run test:order-creation && npm run test:edicion-orden-route` → FAIL.
- [ ] **Step 3:** Implementar los dos cambios.
- [ ] **Step 4:** Ambos PASS; `npm run test:whatsapp-postgres` si hay DB local (WhatsApp entra por `order-creation`). `npx tsc --noEmit` limpio.
- [ ] **Step 5:** Commit `feat(promo): ordenes nuevas y líneas agregadas usan precio de promo`.

### Task 4: Mesero ve precio de promo

**Files:**

- Modify: `components/mesero/CrearOrden.tsx:274` (carrito usa `precioVigente(producto, tipoOrden)`), `:1052`, `:1098` (mostrar vigente + carta tachada si difieren)
- Modify: `components/mesero/EditarOrdenModal.tsx:589` y `lib/edicion-orden.ts:171` (`agregarProducto` recibe `tipoOrden` y usa `precioVigente`); actualizar llamadas
- Test: `lib/edicion-orden.test.ts`

**Interfaces:**

- Consumes: `precioVigente` (Task 1). `ProductoEdicion` gana campos promo opcionales.
- Produces: `agregarProducto(lineas, producto, nivelPicante, tipoOrden: string): Linea[]`

- [ ] **Step 1: Test** — `agregarProducto([], { ...limonada, precio: 2, promoLocal: 25 }, null, 'local')[0].precioUnitario === 1.5`.
- [ ] **Step 2:** `npm run test:edicion-orden` → FAIL.
- [ ] **Step 3:** Implementar. Si `tipoOrden` cambia en `CrearOrden` con carrito lleno, recalcular `precioUnitario` de cada línea.
- [ ] **Step 4:** PASS + `npx tsc --noEmit` limpio. Verificar en navegador: producto con 25% local → carrito muestra precio rebajado; crear orden → total del detalle igual al del carrito; cambiar a domicilio sin promo → precio de carta.
- [ ] **Step 5:** Commit `feat(promo): mesero ve precio de promo al crear y editar`.
