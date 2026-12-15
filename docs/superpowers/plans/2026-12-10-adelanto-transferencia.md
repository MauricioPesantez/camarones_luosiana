# Adelanto por transferencia Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un adelanto a empleado puede ser `efectivo` (mesero, resta caja) o `transferencia` (solo admin, no resta caja, se informa en banco).

**Architecture:** Columna `metodoPago` en `RetiroCaja` con default `efectivo`. Validación decide reglas por rol; `calcularResumenCuadre` separa efectivo de transferencia; las salidas (cierre, corte, WhatsApp, ticket) leen ese campo.

**Tech Stack:** Next.js App Router, Prisma/PostgreSQL, tests `assert` con ts-node (`npm run test:*`).

**Spec:** `docs/superpowers/specs/2026-12-10-adelanto-transferencia-design.md`

## Global Constraints

- Valores exactos: `'efectivo' | 'transferencia'`; default `'efectivo'`.
- Mesero: solo `efectivo`. Admin: solo categoría `adelanto` + `transferencia`.
- Transferencia no exige caja abierta ni toma `bloquearCajaAbierta`.
- Migración solo agrega columna; no reset ni `db push`.
- UI: consultar plugin Modern Web Guidance antes de tocar componentes (memoria del proyecto).
- Backend calcula, front presenta.

## Review Focus

- Reintento idempotente con mismo `clientRequestId` pero otro `metodoPago` → 409, no devuelve el registro previo.
- Retiro viejo sin `metodoPago` en fixtures/front (`undefined`) → se trata como efectivo.
- Adelanto por transferencia anulado → no suma en ningún lado.
- Admin registra transferencia con caja del día cerrada o sin abrir → se registra igual.
- Admin envía `metodoPago: 'efectivo'` o categoría distinta de adelanto → 400/403, no crea retiro.

---

### Task 1: Datos y validación

**Files:**

- Modify: `prisma/schema.prisma` (model `RetiroCaja`), Create: `prisma/migrations/20261210000000_retiro_metodo_pago/migration.sql`
- Modify: `types/retiro.ts`, `lib/retiros.ts`, `lib/retiros-validaciones.ts`
- Test: `lib/retiros-validaciones.test.ts`

**Interfaces — Produces:**

- `types/retiro.ts`: `export type MetodoRetiro = 'efectivo' | 'transferencia'`; `METODO_RETIRO_EFECTIVO`, `METODO_RETIRO_TRANSFERENCIA`; `RetiroCaja.metodoPago: MetodoRetiro`; `CrearRetiroRequest.metodoPago?: MetodoRetiro`.
- `DatosRetiro.metodoPago: MetodoRetiro`.
- `validarRetiroNuevo(body: unknown, rol: string): ResultadoValidacion<DatosRetiro>` — reglas de rol incluidas.
- `RETIRO_SELECT` incluye `metodoPago`; `serializarRetiro` lo devuelve (`'transferencia'` solo si es exactamente eso, si no `'efectivo'`).

- [x] Step 1: tests en `retiros-validaciones.test.ts` (actualizar llamadas existentes a `validarRetiroNuevo(body, 'mesero')`):
  - caso feliz mesero → `data.metodoPago === 'efectivo'` (también en el `deepEqual` existente).
  - mesero con `metodoPago: 'transferencia'` → error `/solo.*efectivo/i`.
  - admin `{categoria:'adelanto', beneficiarioId:'u1', metodoPago:'transferencia'}` → ok, `metodoPago === 'transferencia'`.
  - admin con `metodoPago:'efectivo'` o sin él → error `/transferencia/`.
  - admin con categoría `insumos` + transferencia → error `/adelanto/`.
  - `metodoPago: 'cheque'` → error `/método/i`.
  - rol `cocina` → error `/no puede registrar/`.
- [x] Step 2: `npm run test:retiros-validaciones` → FAIL.
- [x] Step 3: implementar tipos, validación, select/serializar; columna `metodoPago String @default("efectivo")` + SQL `ALTER TABLE "RetiroCaja" ADD COLUMN "metodoPago" TEXT NOT NULL DEFAULT 'efectivo';`. Aplicar con `npx prisma migrate deploy` en BD local y `npx prisma generate`.
- [x] Step 4: `npm run test:retiros-validaciones` → PASS.

### Task 2: Cálculo del cuadre

**Files:** Modify `types/cuadre.ts`; Test `lib/cuadre.test.ts`

**Interfaces:**

- `RetiroParaCuadre.metodoPago?: string | null` (ausente = efectivo).
- `ResumenCuadre.adelantosTransferencia: number`, `cantidadAdelantosTransferencia: number`. `retirosEfectivo`/`cantidadRetiros` solo efectivo.

- [x] Step 1: tests: con retiros `[{monto:10,estado:'registrado'}, {monto:25,estado:'registrado',metodoPago:'transferencia'}, {monto:5,estado:'anulado',metodoPago:'transferencia'}]` sobre `ventasDelDia` → `retirosEfectivo 10`, `cantidadRetiros 1`, `adelantosTransferencia 25`, `cantidadAdelantosTransferencia 1`, `efectivoEnCaja` = el de solo 10, `depositosRecibidos` sin cambio. Sin retiros → ambos campos 0.
- [x] Step 2: `npm run test:cuadre` → FAIL. Step 3: implementar. Step 4: PASS.

### Task 3: Rutas (registro y corte)

**Files:** Modify `app/api/retiros/route.ts`, `app/api/caja/corte/route.ts`; Test `lib/corte-turno-route.test.ts` (si mockea `retiroCaja.findMany`, afirmar que el `where` incluye `metodoPago: 'efectivo'`).

- [x] POST: quitar el `403` por `ROL_REGISTRA_RETIRO`; pasar `usuario.rol` a `validarRetiroNuevo`. Si `metodoPago === 'transferencia'`: no `obtenerCajaDeHoy`/estado ni `bloquearCajaAbierta`. Guardar `metodoPago`. Las dos comparaciones de idempotencia agregan `|| existente.metodoPago !== datos.metodoPago`.
- [x] Corte GET: `where.metodoPago = 'efectivo'`.
- [x] `npm run test:corte-turno` y `npx tsc --noEmit` → PASS.

### Task 4: Resumen de cierre y comprobante

**Files:** Modify `lib/resumen-cierre.ts`, `lib/withdrawal-print.ts`; Tests `lib/resumen-cierre.test.ts`, `lib/withdrawal-print.test.ts`

- [x] Resumen: línea `- Salidas de caja (...)` sin cambio (ya solo efectivo por Task 2). Si `cantidadAdelantosTransferencia > 0`, tras la línea `Contado/resultado`-bloque agregar `Adelantos por transferencia (N): $X (no salen de caja)`. En `lineasSalidas`, sufijo ` · transferencia` en la línea del retiro con ese método. Test: assert de ambos textos.
- [x] Ticket: si transferencia, agregar `Metodo: Transferencia` tras `Categoria` y rótulo `MONTO TRANSFERIDO:` en vez de `MONTO RETIRADO:`. Test: assert sobre `lines`. `WithdrawalReceiptSource` acepta `metodoPago?`.
- [x] `npm run test:resumen-cierre && npm run test:withdrawal-print` → PASS.

### Task 5: Pantallas

**Files:** Modify `components/admin/CierreCaja.tsx`, `components/empleados/CuentasEmpleados.tsx`

- [x] CierreCaja: en lista de retiros, `· Transferencia` junto a la categoría si aplica. Sección banco: tras `Total`, si `resumen.cantidadAdelantosTransferencia > 0`, renglón `Salió del banco: adelantos por transferencia` con detalle `N en el día · no sale de la caja`.
- [x] CuentasEmpleados: componente `AdelantoTransferencia` (monto, motivo, checkbox de confirmación, botón "Registrar adelanto"), visible si `admin && cuenta.empleado.cuentaActivadaAt && cuenta.empleado.activo`. Envía con `enviar('/api/retiros', {categoria:'adelanto', metodoPago:'transferencia', beneficiarioId: empleadoId, monto, motivo})`, luego `setAviso` + `actualizar()`.
- [x] Verificación navegador (admin): registrar adelanto por transferencia → aparece en historial de la cuenta y en Cierre con renglón de banco; "Debe haber en la caja" no cambia.
