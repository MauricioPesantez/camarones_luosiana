# Ahorro de consultas a Neon — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la BD de Neon no reciba llamadas automáticas fuera de 12:00–22:00 y quitar llamadas que no aportan dentro del horario.

**Architecture:** Quitar el polling y el SSE del cliente en cocina y admin; dejar de escribir `lastUsedAt` en cada request; añadir dos índices; disparar el barrido SRI (Lambda `barrer`, ya existente) al cerrar caja con invocación asíncrona y cambiar su schedule a cada hora en horario. El punto del agente de impresión queda fuera hasta la propuesta del usuario.

**Tech Stack:** Next 16 (App Router), Prisma 5.22 + PostgreSQL (Neon), `@aws-sdk/client-lambda`, tests con `ts-node` + `node:assert`.

**Spec:** `docs/superpowers/specs/2026-12-14-ahorro-consultas-neon-design.md`

## Global Constraints

- Rama: `feat/ahorro-consultas-neon`, creada desde `feat/facturacion-sri` (el barrido solo existe ahí).
- Horario del local: 12:00–22:00, zona `America/Guayaquil`.
- Cron del barrido: `cron(0 12-22 * * ? *)` con `--schedule-expression-timezone America/Guayaquil`.
- Cerrar caja nunca espera al SRI ni falla por la Lambda.
- No tocar `lib/sse.ts` ni `app/api/ordenes/events/route.ts` (se reutilizarán con el monitor de cocina).
- No tocar `docs/superpowers/*/2026-12-10-adelanto-transferencia*` (trabajo ajeno sin commit).
- Antes de cambiar UI (Tasks 3), consultar el plugin Modern Web Guidance con Node 22 de nvm.

## Review Focus

1. Cierre de caja con facturación deshabilitada (`FACTURACION_ENABLED` distinto de `true`): no invoca nada y responde 200 → test en Task 2.
2. La invocación a la Lambda falla o tarda: `dispararBarrido` no lanza, así que el cierre responde 200 → test en Task 2 (Step 1).
3. Cierre rechazado (409, caja ya cerrada o con saldos pendientes): no dispara barrido → test en Task 2.
4. Cocina con sesión vencida: va a `/login` en lugar de guardar `{error}` como lista de órdenes → verificación en Task 3.
5. Cocina tras cambiar el estado de una orden: recarga con la misma función que valida la respuesta → verificación en Task 3.

---

## Tareas del usuario (fuera del código)

- [ ] **U1. Agente WhatsApp:** en la carpeta `whatsapp-agent` de la máquina con Docker, añadir `HORARIO=12-22` al `.env` y ejecutar `docker compose up -d agente`. Comprobar con `docker compose exec agente printenv HORARIO` → `12-22`.
- [ ] **U2. Agente de impresión (Ubuntu):** en su `.env`, `POLL_ACTIVE_START_HOUR=12` y `POLL_ACTIVE_END_HOUR=22`; reiniciar el servicio systemd. La hora final no se incluye: con `21` deja de imprimir a las 21:00.
- [ ] **U3. Schedule del barrido:** al crear (o actualizar) el schedule de EventBridge para la Lambda, usar el cron de Global Constraints en lugar de `rate(5 minutes)`. Si ya existe uno en dev: `aws scheduler update-schedule` con la misma expresión.
- [ ] **U4. Monitores externos:** confirmar que ningún servicio tipo UptimeRobot llame al POS fuera del horario.
- [ ] **U5. Verificar en Neon** (2–3 días después del despliegue): Monitoring → compute debe bajar a 0 entre 22:00 y 12:00.

---

### Task 1: Sesión sin escritura por request + índices + horario por defecto de WhatsApp

**Files:**

- Modify: `lib/session.ts:78-82` (borrar el bloque `void prisma.sesionUsuario.update(...)` y su comentario)
- Modify: `prisma/schema.prisma` (model `Item`: `@@index([ordenId])`; model `Orden`: `@@index([estado, createdAt])`)
- Create: `prisma/migrations/20261214000000_indices_consultas/migration.sql`
- Modify: `whatsapp-agent/docker-compose.yml:65` → `HORARIO: ${HORARIO:-12-22}`
- Modify: `whatsapp-agent/README.md:67-70` (ejemplo `HORARIO=12-22`; quitar "sin esa línea, trabaja todo el día" y decir que por defecto usa 12-22)
- Modify: `print-agent-python/restaurant-print-agent.env.example:11` → `POLL_ACTIVE_END_HOUR=22`

**Interfaces:**

- Consumes: nada.
- Produces: nada que usen otras tareas. `getAuthenticatedUser()` mantiene su firma y retorno.

- [ ] **Step 1: Editar `lib/session.ts`, `schema.prisma`, compose, README y env.example** como indica Files. La columna `lastUsedAt` se conserva (sigue con `@default(now())` al crear la sesión).

- [ ] **Step 2: Escribir la migración**

```sql
-- CreateIndex
CREATE INDEX "Item_ordenId_idx" ON "Item"("ordenId");

-- CreateIndex
CREATE INDEX "Orden_estado_createdAt_idx" ON "Orden"("estado", "createdAt");
```

- [ ] **Step 3: Verificar que la migración coincide con el schema**

Run (contra la BD local de pruebas de `.env.test.local`):
`DATABASE_URL=<url de pruebas> npx prisma migrate deploy && DATABASE_URL=<url de pruebas> npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script`
Expected: la migración se aplica; el diff imprime `-- This is an empty migration.`

- [ ] **Step 4: Verificar tipos y tests de sesión/caja**

Run: `npx prisma generate && npx tsc --noEmit && npm run test:corte-turno`
Expected: sin errores; test PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/session.ts prisma/schema.prisma prisma/migrations/20261214000000_indices_consultas whatsapp-agent/docker-compose.yml whatsapp-agent/README.md print-agent-python/restaurant-print-agent.env.example
git commit -m "perf(bd): menos escrituras por request, índices y horario por defecto de agentes"
```

---

### Task 2: Barrido SRI al cerrar caja + cron por hora en la guía

**Files:**

- Modify: `lib/facturacion/lambda.ts` (nueva función)
- Create: `lib/facturacion/lambda.test.ts`
- Modify: `package.json` (script `test:facturacion-lambda`, mismo formato que `test:facturacion-estado`)
- Modify: `app/api/caja/route.ts` (PATCH: tras la transacción, antes de responder)
- Modify: `lib/corte-turno-route.test.ts` (simular `@/lib/facturacion/lambda` en `base`)
- Modify: `docs/FACTURACION.md:190-191` (cron de Global Constraints) y una línea en esa sección: "Al cerrar la caja, el POS dispara este mismo barrido."
- Modify: `docs/superpowers/specs/2026-12-09-facturacion-sri-aws-design.md:101` (`Scheduler (cada hora 12–22) + cierre de caja`)

**Interfaces:**

- Consumes: `leerConfiguracionSri()` de `lib/facturacion/lambda.ts`.
- Produces: `export async function dispararBarrido(): Promise<void>` en `lib/facturacion/lambda.ts`. Nunca lanza.

- [ ] **Step 1: Escribir tests de `dispararBarrido` en `lib/facturacion/lambda.test.ts`**

Simular `LambdaClient.prototype.send` (como en `emision.postgres.test.ts:340`) y fijar env por caso:

```ts
// facturación habilitada (FACTURACION_ENABLED=true, SRI_AMBIENTE=pruebas, SRI_ESTAB=001,
// SRI_PTO_EMI=001, SRI_LAMBDA_NOMBRE=sri-dev, SRI_AWS_REGION=us-east-1)
await dispararBarrido();
assert.equal(enviados.length, 1);
assert.equal(enviados[0].input.FunctionName, 'sri-dev');
assert.equal(enviados[0].input.InvocationType, 'Event');
assert.deepEqual(
  JSON.parse(Buffer.from(enviados[0].input.Payload).toString()),
  { accion: 'barrer' }
);

// send rechaza → no lanza
await assert.doesNotReject(dispararBarrido());

// FACTURACION_ENABLED='false' → no envía
await dispararBarrido();
assert.equal(enviados.length, 0);
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm run test:facturacion-lambda`
Expected: FAIL, `dispararBarrido` no existe.

- [ ] **Step 3: Implementar `dispararBarrido(): Promise<void>`** en `lambda.ts`

Sin configuración → retorna. Reusa el `cliente` del módulo (`cliente ??= new LambdaClient({ region, maxAttempts: 1 })`). `InvokeCommand` con `InvocationType: 'Event'`, `Payload` `{"accion":"barrer"}` y `abortSignal: AbortSignal.timeout(3_000)`. Cualquier error → `console.error('No se pudo disparar el barrido de facturas', nombreDelError)` sin detalles.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npm run test:facturacion-lambda`
Expected: PASS.

- [ ] **Step 5: Escribir tests en `lib/corte-turno-route.test.ts`**

Añadir a `base`: `'@/lib/facturacion/lambda': { dispararBarrido: async () => { barridos++; } }`. Que un fallo de la Lambda no rompa el cierre lo cubre Step 1 (`dispararBarrido` nunca lanza). Casos, al final de `run()`, reutilizando la variable `estado` del test:

- `estado = 'abierta'` y PATCH → status 200, `resumenWhatsapp === 'encolado'` y `barridos` sube en 1.
- `estado = 'cerrada'` y PATCH → status 409 y `barridos` no cambia.

- [ ] **Step 6: Ejecutar y ver que falla**

Run: `npm run test:corte-turno`
Expected: FAIL, `barridos` es 0.

- [ ] **Step 7: Llamar `await dispararBarrido()` en `PATCH` de `app/api/caja/route.ts`**, después de `prisma.$transaction(...)` y antes de `NextResponse.json(...)`. Se usa `await` (no `void`) para que Amplify no corte la invocación al responder; con `Event` tarda milisegundos.

- [ ] **Step 8: Ejecutar tests y tipos**

Run: `npm run test:corte-turno && npm run test:facturacion-lambda && npx tsc --noEmit`
Expected: PASS y sin errores.

- [ ] **Step 9: Actualizar `docs/FACTURACION.md` y la spec de facturación** como indica Files.

- [ ] **Step 10: Commit**

```bash
git add lib/facturacion/lambda.ts lib/facturacion/lambda.test.ts package.json app/api/caja/route.ts lib/corte-turno-route.test.ts docs/FACTURACION.md docs/superpowers/specs/2026-12-09-facturacion-sri-aws-design.md
git commit -m "feat(facturacion): barrido al cerrar caja y cada hora en horario"
```

---

### Task 3: Cocina y admin sin llamadas automáticas

**Files:**

- Modify: `app/cocina/page.tsx`
- Modify: `app/admin/page.tsx:180-189` (borrar el `useEffect` del `setInterval` de 30 s)

**Interfaces:**

- Consumes: `useAuth` de `lib/auth.ts` (sin cambios).
- Produces: nada.

- [ ] **Step 1: Consultar Modern Web Guidance** (Node 22 de nvm) sobre botón de recarga manual accesible; aplicar lo que diga.

- [ ] **Step 2: Admin:** borrar el efecto de polling. El botón "Actualizar" existente (`setRecarga`) ya recarga día, stock y órdenes por aprobar.

- [ ] **Step 3: Cocina:**
  - Un solo `useEffect` que llama `cargarOrdenes()` una vez cuando hay `usuario`; sin `setInterval`.
  - Borrar el efecto de `EventSource` completo, el estado `notificacion`, `notificacionTimer`, `reproducirSonido` y el banner de nueva orden (todo dependía del SSE).
  - Dejar el ítem de menú "Activar notificaciones" (`lib/navegacion.ts:197`) y su `onAccion`: pedir el permiso no consulta la BD y servirá cuando vuelva el monitor.
  - `cargarOrdenes`: si `res.status === 401` → `router.replace('/login')` (o el `logout` de `useAuth`); si `!res.ok` → no tocar `ordenes` y registrar el error.
  - `cambiarEstado`: tras el `PATCH`, recargar con `cargarOrdenes()` en lugar del `fetch` duplicado.
  - Botón "Actualizar" en el encabezado del monitor que llama `cargarOrdenes()`, con estado "Cargando…" mientras dura (mismo estilo que el de admin, `app/admin/page.tsx:270-274`).

- [ ] **Step 4: Verificar tipos y lint**

Run: `npx tsc --noEmit && npx eslint app/cocina/page.tsx app/admin/page.tsx`
Expected: sin errores ni imports sin uso.

- [ ] **Step 5: Verificar en el navegador** (dev server, usuario cocina y usuario admin)
  - Abrir `/cocina` y `/admin`, esperar 70 s con DevTools → Network: después de la carga inicial no hay peticiones nuevas a `/api/ordenes`, `/api/ordenes/events` ni `/api/ordenes/aprobacion/pendientes`.
  - "Actualizar" en cocina hace una sola petición y refresca la lista.
  - Borrar la cookie `restaurant_pos_session` y pulsar "Actualizar" en cocina → redirige a `/login`.

- [ ] **Step 6: Commit**

```bash
git add app/cocina/page.tsx app/admin/page.tsx
git commit -m "perf(ui): cocina y admin sin consultas automáticas"
```

---

## Pendiente (fuera de este plan)

- Punto 6: propuesta del usuario para el agente de impresión, que podría cambiar cómo se resuelve el tiempo real en cocina y el barrido. Se diseña aparte cuando esté este plan.
