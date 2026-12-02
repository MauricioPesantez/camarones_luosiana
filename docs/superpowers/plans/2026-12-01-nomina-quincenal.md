# Nómina quincenal — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El servidor calcula el neto quincenal de cada empleado (media quincena ± tiempo según horario fijo y novedades − los adelantos y consumos que el admin elige descontar) y registra su pago, mixto entre caja y fuera de caja, de forma atómica e idempotente.

**Architecture:** Cálculo puro en `lib/nomina/calculo.ts` (sin Prisma ni reloj). Un cargador del servidor arma sus entradas desde la base y un servicio transaccional registra y revierte pagos, reutilizando `RetiroCaja` (categoría `sueldo`), `LiquidacionEmpleado` y la cola de `PrintJob`. Nada se persiste como total vivo: solo fichas, novedades y pagos con snapshot.

**Tech Stack:** Next.js App Router, Prisma + PostgreSQL, `Prisma.Decimal`, pruebas `ts-node`/`node` con `node:assert` (estilo `test:*` de `package.json`).

**Spec:** `docs/superpowers/specs/2026-12-01-nomina-quincenal-design.md`

## Global Constraints

- Solo rol `admin` en todas las rutas de nómina (401 sin sesión, 403 otro rol).
- Valor hora = sueldo ÷ 240; valor día = sueldo ÷ 30; extra y descuento al valor hora normal, **sin recargo**.
- Bloques de 15 min completos en ambos sentidos: `floor(|dif| / 15) × 15`.
- Quincenas `YYYY-MM-1` (1–15) y `YYYY-MM-2` (16–fin de mes); fechas locales `America/Guayaquil` (`lib/fecha-ecuador.ts`).
- Dinero con `Prisma.Decimal`; cada línea total se redondea una vez a 2 decimales `ROUND_HALF_UP`; neto = suma de líneas redondeadas.
- Registros financieros inmutables: corregir es agregar. Migración aditiva nueva; no editar migraciones aplicadas; no `db push` ni reset.
- Orden de candados: caja (`bloquearCajaAbierta`) antes que empleado (`lockEmployeeAccount`).
- La UI no calcula montos; solo muestra lo que devuelve la API.
- Antes de cualquier UI: consultar el plugin Modern Web Guidance con Node 22 de nvm.
- Textos de comprobante: líneas ASCII ≤ 42 caracteres (lo exige `buildEmployeeReceiptPayload`).

## Review Focus

1. **Turno nocturno:** horario 18:00–02:00 con salida real 03:15 → +75 min extra; no −1365.
2. **Hora mal tipeada:** una novedad cuyo tiempo trabajado resulta ≤ 0 o > 16 h (p. ej. entrada 12:00, salida "11:00" leída como día siguiente) se rechaza con 400 al anotarla, no produce 23 h extra.
3. **Doble clic / dos pestañas pagando:** el mismo `clientRequestId` devuelve el mismo pago; otro `clientRequestId` para el mismo periodo da 409; nunca dos retiros.
4. **Caja cerrada o sin abrir:** con `montoCaja > 0` → 409 claro; con `montoCaja = 0` el pago funciona sin caja.
5. **Deuda mayor que lo ganado o saldo a favor:** la selección por defecto descuenta documentos completos del más antiguo al más nuevo hasta cubrir lo ganado (el que no entra completo, parcial); neto $0 y pago de $0 permitido; una selección que supera lo ganado → 409; saldo a favor → no hay documentos pendientes.

Cada punto tiene su prueba en la tarea dueña (marcada **[RF n]**).

---

## Mapa historias → tareas

Historias: `docs/superpowers/plans/Storys__nomina-quincenal.md`. El plan va por capas; cada historia queda lista cuando terminan sus tareas.

| Historia                                  | Tareas           |
| ----------------------------------------- | ---------------- |
| 1 Ficha inicial                           | 4, 6, 8          |
| 2 Neto estimado                           | 1, 2, 3, 6, 8    |
| 3 Cambios de condiciones (incluye salida) | 2, 6, 8          |
| 4 Novedades                               | 1, 6, 8          |
| 5 Corregir novedades                      | 6, 8             |
| 6 Confirmar pago                          | 3, 5, 7, 8       |
| 6b Elegir qué deudas descontar            | 2, 3, 5, 6, 7, 8 |
| 7 Revertir pago                           | 5, 7, 8          |
| 8 Ajuste tardío                           | 2, 6, 7, 8       |
| 9 Comprobante                             | 4, 5, 7          |

## Estructura de archivos

| Archivo                                            | Responsabilidad                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| `lib/nomina/tipos.ts`                              | Tipos compartidos (ficha, horario, novedad, resultado).             |
| `lib/nomina/calculo.ts`                            | Periodos, cálculo por día, totales de quincena y ajustes. Puro.     |
| `lib/nomina/calculo.test.ts`                       | Pruebas del cálculo.                                                |
| `lib/nomina/validacion.ts`                         | Validación de cuerpos de fichas, novedades y pagos.                 |
| `lib/nomina/validacion.test.ts`                    | Pruebas de validación.                                              |
| `lib/nomina/servidor.ts`                           | Carga desde Prisma y llama al cálculo; hash del cálculo.            |
| `lib/nomina/pago.ts`                               | `registrarPagoQuincena` y `revertirPagoQuincena` (transaccionales). |
| `lib/nomina/comprobante.ts`                        | Líneas del comprobante de pago.                                     |
| `lib/nomina/pago.test.cjs`                         | Pruebas del servicio de pago con transacción simulada.              |
| `lib/employee-debt.ts`                             | Deuda pendiente por documento (adelanto, consumo, apertura). Puro.  |
| `lib/employee-settlement.ts`                       | Cuerpo extraído de la liquidación (descuento de sueldo).            |
| `app/api/admin/nomina/**`                          | Rutas finas.                                                        |
| `app/admin/nomina/page.tsx`, `components/nomina/*` | UI.                                                                 |

---

### Task 1: Periodos y cálculo por día

**Files:**

- Create: `lib/nomina/tipos.ts`, `lib/nomina/calculo.ts`, `lib/nomina/calculo.test.ts`
- Modify: `package.json` (script `test:nomina-calculo`)

**Interfaces:**

- Produces (en `tipos.ts`):
  ```ts
  export type HorarioDia = {
    entrada: string;
    salida: string;
    almuerzoMin: number;
  } | null; // "HH:MM"
  export type HorarioSemanal = [
    HorarioDia,
    HorarioDia,
    HorarioDia,
    HorarioDia,
    HorarioDia,
    HorarioDia,
    HorarioDia
  ]; // 0 = domingo … 6 = sábado
  export type FichaVersion = {
    id: string;
    vigenteDesde: string;
    sueldoMensual: Prisma.Decimal;
    horario: HorarioSemanal;
    activa: boolean;
  };
  export type TipoNovedad = 'HORARIO' | 'FALTA' | 'ANULACION';
  export type Novedad = {
    id: string;
    fecha: string;
    tipo: TipoNovedad;
    entradaReal: string | null;
    salidaReal: string | null;
    createdAt: Date;
  };
  export type DiaCalculado = {
    fecha: string;
    contratado: boolean;
    laborable: boolean;
    falta: boolean;
    minutosJornada: number;
    minutosTrabajados: number;
    minutosExtra: number;
    minutosDescontados: number;
    novedadId: string | null;
  };
  ```
- Produces (en `calculo.ts`):
  - `rangoPeriodo(periodo: string): { desde: string; hasta: string; dias: string[] }`: lanza `Error('Periodo inválido')` si no calza `^\d{4}-(0[1-9]|1[0-2])-[12]$`.
  - `periodoDeFecha(fecha: string): string`
  - `fichaVigente(fichas: FichaVersion[], fecha: string): FichaVersion | null`: la de mayor `vigenteDesde ≤ fecha`.
  - `novedadVigente(novedades: Novedad[], fecha: string): Novedad | null`: la de mayor `createdAt` de esa fecha; si es `ANULACION` devuelve `null`.
  - `minutosTrabajados(entrada: string, salida: string, almuerzoMin: number): number`: si salida ≤ entrada suma 1440.
  - `calcularDia(fecha: string, ficha: FichaVersion | null, novedad: Novedad | null): DiaCalculado`

Reglas de `calcularDia`:

- Sin ficha o `activa=false` → `contratado=false`, todo en 0.
- `laborable` = horario del día de la semana (`new Date(fecha+'T12:00:00Z').getUTCDay()`) no es `null`.
- `FALTA` → `falta=true`, minutos en 0.
- Día laborable: jornada = `minutosTrabajados(h.entrada, h.salida, h.almuerzoMin)`; trabajado = `minutosTrabajados(nov.entradaReal ?? h.entrada, nov.salidaReal ?? h.salida, h.almuerzoMin)`; dif = trabajado − jornada; positivo → `minutosExtra = floor(dif/15)*15`; negativo → `minutosDescontados = floor(-dif/15)*15`.
- Día de descanso con `HORARIO` → jornada 0; almuerzo = el `almuerzoMin` más largo entre los días laborables del horario; todo el bloque trabajado es extra (redondeado a 15).

- [ ] **Step 1: Escribir las pruebas que fallan** en `lib/nomina/calculo.test.ts` (estilo `lib/employee-account.test.ts`: `main()` + `node:assert/strict`):
  ```ts
  const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
  const semana: HorarioSemanal = [null, H, H, H, H, H, H]; // descansa domingo
  const ficha = { id: 'f1', vigenteDesde: '2026-01-01', sueldoMensual: new Prisma.Decimal(480), horario: semana, activa: true };
  assert.deepEqual(rangoPeriodo('2026-12-1'), { desde: '2026-12-01', hasta: '2026-12-15', dias: /* 15 fechas */ });
  assert.equal(rangoPeriodo('2026-02-2').dias.length, 13);
  assert.equal(rangoPeriodo('2026-12-2').dias.length, 16);
  assert.throws(() => rangoPeriodo('2026-13-1'));
  assert.equal(periodoDeFecha('2026-12-16'), '2026-12-2');
  assert.equal(calcularDia('2026-12-01', ficha, null).minutosExtra, 0);               // martes normal
  assert.equal(calcularDia('2026-12-01', ficha, nov({ salidaReal: '23:30' })).minutosExtra, 150);
  assert.equal(calcularDia('2026-12-01', ficha, nov({ salidaReal: '21:14' })).minutosExtra, 0);      // 14 min no cuenta
  assert.equal(calcularDia('2026-12-01', ficha, nov({ salidaReal: '20:44' })).minutosDescontados, 15); // 16 min → 15
  assert.equal(calcularDia('2026-12-01', ficha, nov({ entradaReal: '13:00', salidaReal: '22:00' })).minutosExtra, 0);
  assert.equal(calcularDia('2026-12-01', ficha, nov({ salidaReal: '00:15' })).minutosExtra, 195);     // cruza medianoche
  // [RF 1] turno nocturno
  const noche = { ...ficha, horario: [null, ...Array(6).fill({ entrada: '18:00', salida: '02:00', almuerzoMin: 0 })] as HorarioSemanal };
  assert.equal(calcularDia('2026-12-01', noche, nov({ salidaReal: '03:15' })).minutosExtra, 75);
  assert.equal(calcularDia('2026-12-06', ficha, nov({ entradaReal: '12:00', salidaReal: '16:00' })).minutosExtra, 180); // domingo de descanso, −60 almuerzo
  const mixta = { ...ficha, horario: [null, H, H, H, H, H, { ...H, almuerzoMin: 30 }] as HorarioSemanal };
  assert.equal(calcularDia('2026-12-06', mixta, nov({ entradaReal: '12:00', salidaReal: '16:00' })).minutosExtra, 180); // usa el almuerzo más largo (60)
  assert.equal(calcularDia('2026-12-01', ficha, nov({ tipo: 'FALTA' })).falta, true);
  assert.equal(novedadVigente([nov({ createdAt: t1 }), nov({ tipo: 'ANULACION', createdAt: t2 })], '2026-12-01'), null);
  assert.equal(calcularDia('2026-12-01', { ...ficha, activa: false }, null).contratado, false);
  ```
  (`nov(...)` es un helper local que arma una `Novedad` `HORARIO` del 2026-12-01.)
- [ ] **Step 2: Correr y verificar que falla.** Agregar a `package.json`: `"test:nomina-calculo": "ts-node --compiler-options '{\"module\":\"CommonJS\",\"moduleResolution\":\"node\"}' lib/nomina/calculo.test.ts"`. Correr `npm run test:nomina-calculo`. Esperado: error de módulo/función inexistente.
- [ ] **Step 3: Implementar** `tipos.ts` y las funciones de arriba en `calculo.ts`.
- [ ] **Step 4: Correr** `npm run test:nomina-calculo`. Esperado: `nomina calculo tests passed`.
- [ ] **Step 5: Commit** `feat(nomina): calculo por dia y periodos quincenales`.

---

### Task 2: Totales de quincena y ajustes

**Files:**

- Modify: `lib/nomina/calculo.ts`, `lib/nomina/calculo.test.ts`, `lib/nomina/tipos.ts`

**Interfaces:**

- Consumes: Task 1. Crea en `lib/employee-debt.ts` solo el tipo `PendienteDocumento` (ver Task 3), que la Task 3 completa con la función. En las pruebas, `pend(id, tipo, fecha, monto)` es un helper local que arma un `PendienteDocumento` con `pendiente = montoOriginal`.
- Produces (en `tipos.ts`):
  ```ts
  export type LineasTiempo = {
    base: Prisma.Decimal;
    extras: Prisma.Decimal;
    tiempoDescontado: Prisma.Decimal;
    faltas: Prisma.Decimal;
  };
  export type PagoPrevio = {
    id: string;
    periodo: string;
    lineas: LineasTiempo;
    ajustesAplicados: Record<string, string>;
  }; // periodo → monto string
  export type AjustePeriodo = { periodo: string; monto: Prisma.Decimal };
  export type SeleccionDeuda = { movimientoId: string; monto: string }; // "0.00"
  export type DeudaEnPago = PendienteDocumento & { descontar: Prisma.Decimal }; // PendienteDocumento viene de lib/employee-debt.ts (Task 3)
  export type ResultadoQuincena = {
    periodo: string;
    desde: string;
    hasta: string;
    dias: DiaCalculado[];
    lineas: LineasTiempo;
    ajustes: AjustePeriodo[];
    totalAjustes: Prisma.Decimal;
    bruto: Prisma.Decimal;
    deudas: DeudaEnPago[]; // todos los documentos pendientes, con lo que se descuenta de cada uno
    descuentoDeuda: Prisma.Decimal;
    quedaPendiente: Prisma.Decimal;
    neto: Prisma.Decimal;
    pagable: boolean;
    motivoNoPagable: string | null;
  };
  ```
- Produces (en `calculo.ts`):
  - `calcularLineasTiempo(periodo: string, fichas: FichaVersion[], novedades: Novedad[]): { dias: DiaCalculado[]; lineas: LineasTiempo }`
  - `calcularQuincena(input: { periodo: string; fichas: FichaVersion[]; novedades: Novedad[]; pendientes: PendienteDocumento[]; seleccion?: SeleccionDeuda[]; pagosPrevios: PagoPrevio[] }): ResultadoQuincena`. Lanza `NominaCalculoError(mensaje, status)` ante una selección inválida.
  - `netoTiempo(l: LineasTiempo): Prisma.Decimal` = base + extras − tiempoDescontado − faltas.

Fórmulas (por día contratado `d`, sueldo `S_d` de su ficha vigente, `N` = días del periodo), acumuladas exactas y redondeadas una vez al final:

- base = Σ `S_d / (2N)`
- extras = Σ `minutosExtra_d × S_d / 14400`
- tiempoDescontado = Σ `minutosDescontados_d × S_d / 14400`
- faltas = Σ (falta) `S_d / 30`
- Por cada `PagoPrevio` con `periodo < input.periodo`: ajuste = `netoTiempo(calcularLineasTiempo(prev.periodo, fichas, novedades).lineas) − netoTiempo(prev.lineas) − Σ ajustesAplicados[prev.periodo]` de todos los `pagosPrevios`; se incluye solo si ≠ 0.
- bruto = netoTiempo(lineas) + totalAjustes. Si bruto < 0 → `pagable=false`, `motivoNoPagable='Las faltas y descuentos superan lo ganado en la quincena'`, descuentoDeuda = 0, neto = bruto.
- **Sin `seleccion`** (propuesta por defecto): recorrer `pendientes` del más antiguo al más nuevo y marcar cada uno completo mientras quepa en el bruto; el primero que no cabe se descuenta parcial hasta llegar al bruto; los siguientes quedan en 0. Si todo cabe, todos quedan marcados completos.
- **Con `seleccion`**: cada `movimientoId` debe estar en `pendientes` (si no, 409 `'La deuda cambió, revisa antes de pagar'`); cada monto > 0, con 2 decimales y ≤ su pendiente (si no, 400); la suma ≤ bruto (si no, 409 `'El descuento supera lo ganado en la quincena'`). Lo no seleccionado queda en 0.
- descuentoDeuda = Σ descontar; quedaPendiente = Σ pendiente − descuentoDeuda; neto = bruto − descuentoDeuda.

- [ ] **Step 1: Pruebas que fallan** (agregar al mismo archivo):
  ```ts
  const r = calcularQuincena({ periodo: '2026-12-1', fichas: [ficha], novedades: [], pendientes: [], pagosPrevios: [] });
  assert.equal(r.lineas.base.toFixed(2), '240.00');
  const r16 = calcularQuincena({ periodo: '2026-12-2', fichas: [{ ...ficha, sueldoMensual: D(450) }], novedades: [], pendientes: [], pagosPrevios: [] });
  assert.equal(r16.lineas.base.toFixed(2), '225.00');                   // 16 días, sin error de redondeo
  assert.equal(calcularQuincena({ periodo: '2026-02-2', /* 13 días */ ... }).lineas.base.toFixed(2), '240.00');
  // extras: 150 min con 480 → 150 × 480 / 14400 = 5.00
  assert.equal(conNovedad({ salidaReal: '23:30' }).lineas.extras.toFixed(2), '5.00');
  assert.equal(conNovedad({ tipo: 'FALTA' }).lineas.faltas.toFixed(2), '16.00');
  // cambio de sueldo el 2026-12-08 (480 → 600): base = 7×480/30 + 8×600/30 = 112 + 160 = 272.00
  assert.equal(calcularQuincena({ periodo: '2026-12-1', fichas: [ficha, { ...ficha, id: 'f2', vigenteDesde: '2026-12-08', sueldoMensual: D(600) }], ... }).lineas.base.toFixed(2), '272.00');
  // ingreso 2026-12-11: 5 días × 480/30 = 80.00
  assert.equal(calcularQuincena({ periodo: '2026-12-1', fichas: [{ ...ficha, vigenteDesde: '2026-12-11' }], ... }).lineas.base.toFixed(2), '80.00');
  // deudas: por defecto todas marcadas si caben
  const adel = pend('m1', 'ADELANTO', '2026-12-03', '100.00'), c1 = pend('m2', 'CONSUMO', '2026-12-05', '6.75'), c2 = pend('m3', 'CONSUMO', '2026-12-09', '43.25'), adel2 = pend('m4', 'ADELANTO', '2026-12-13', '40.00');
  const todas = calcularQuincena({ ..., pendientes: [adel, c1, c2, adel2] });
  assert.equal(todas.descuentoDeuda.toFixed(2), '190.00'); assert.equal(todas.neto.toFixed(2), '50.00'); assert.equal(todas.quedaPendiente.toFixed(2), '0.00');
  // el admin desmarca el adelanto del 13: se descuentan 150, quedan 40 para la próxima
  const elegido = calcularQuincena({ ..., pendientes: [adel, c1, c2, adel2], seleccion: [{ movimientoId: 'm1', monto: '100.00' }, { movimientoId: 'm2', monto: '6.75' }, { movimientoId: 'm3', monto: '43.25' }] });
  assert.equal(elegido.descuentoDeuda.toFixed(2), '150.00'); assert.equal(elegido.quedaPendiente.toFixed(2), '40.00'); assert.equal(elegido.neto.toFixed(2), '90.00');
  // descuento parcial de un solo adelanto de 150: solo 100 esta quincena
  assert.equal(calcularQuincena({ ..., pendientes: [pend('m5', 'ADELANTO', '2026-12-02', '150.00')], seleccion: [{ movimientoId: 'm5', monto: '100.00' }] }).quedaPendiente.toFixed(2), '50.00');
  assert.throws(() => calcularQuincena({ ..., pendientes: [adel], seleccion: [{ movimientoId: 'm1', monto: '100.01' }] }));
  assert.throws(() => calcularQuincena({ ..., pendientes: [adel], seleccion: [{ movimientoId: 'otro', monto: '1.00' }] }));
  // [RF 5] deuda mayor que lo ganado (240): el adelanto de 300 entra parcial por 240, neto 0
  const grande = calcularQuincena({ ..., pendientes: [pend('m6', 'ADELANTO', '2026-12-02', '300.00'), c1] });
  assert.equal(grande.deudas[0].descontar.toFixed(2), '240.00'); assert.equal(grande.deudas[1].descontar.toFixed(2), '0.00'); assert.equal(grande.neto.toFixed(2), '0.00');
  assert.throws(() => calcularQuincena({ ..., pendientes: [pend('m6', 'ADELANTO', '2026-12-02', '300.00')], seleccion: [{ movimientoId: 'm6', monto: '250.00' }] }));
  // bruto negativo: en quincena de 16 días la base diaria (480/32 = 15) es menor que una falta (480/30 = 16)
  const malo = calcularQuincena({ periodo: '2026-12-2', fichas: [{ ...ficha, vigenteDesde: '2026-12-31' }], novedades: [falta('2026-12-31')], ... });
  assert.equal(malo.bruto.toFixed(2), '-1.00'); assert.equal(malo.pagable, false);
  // ajuste: Q1 pagada con base 240 y sin extras; luego se anota +150 min el 2026-12-01
  const previo = { id: 'p1', periodo: '2026-12-1', lineas: { base: D(240), extras: D(0), tiempoDescontado: D(0), faltas: D(0) }, ajustesAplicados: {} };
  const q2 = calcularQuincena({ periodo: '2026-12-2', fichas: [ficha], novedades: [nov({ salidaReal: '23:30' })], pendientes: [], pagosPrevios: [previo] });
  assert.deepEqual(q2.ajustes.map(a => [a.periodo, a.monto.toFixed(2)]), [['2026-12-1', '5.00']]);
  // ya aplicado en un pago posterior → no se repite
  const yaAplicado = { id: 'p2', periodo: '2026-12-2', lineas: q2.lineas, ajustesAplicados: { '2026-12-1': '5.00' } };
  assert.equal(calcularQuincena({ periodo: '2027-01-1', ..., pagosPrevios: [previo, yaAplicado] }).ajustes.length, 0);
  // Q1 revertida y vuelta a pagar ya con la novedad (extras 5): el +5 pagado en Q2 vuelve como −5
  const repago = { id: 'p3', periodo: '2026-12-1', lineas: { ...previo.lineas, extras: D(5) }, ajustesAplicados: {} };
  assert.deepEqual(calcularQuincena({ periodo: '2027-01-1', ..., pagosPrevios: [repago, yaAplicado] }).ajustes.map(a => [a.periodo, a.monto.toFixed(2)]), [['2026-12-1', '-5.00']]);
  // empleado que salió: sin días contratados, solo el ajuste
  const salio = calcularQuincena({ periodo: '2026-12-2', fichas: [ficha, { ...ficha, id: 'f9', vigenteDesde: '2026-12-16', activa: false }], novedades: [nov({ salidaReal: '23:30' })], pendientes: [], pagosPrevios: [previo] });
  assert.equal(salio.lineas.base.toFixed(2), '0.00'); assert.equal(salio.neto.toFixed(2), '5.00'); assert.equal(salio.pagable, true);
  ```
- [ ] **Step 2: Correr** `npm run test:nomina-calculo`. Esperado: FAIL (`calcularQuincena` no existe).
- [ ] **Step 3: Implementar** `calcularLineasTiempo`, `netoTiempo` y `calcularQuincena`; redondeo `toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)` solo al cerrar cada línea y cada ajuste.
- [ ] **Step 4: Correr** `npm run test:nomina-calculo`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(nomina): totales de quincena, deuda y ajustes`.

---

### Task 3: Deuda pendiente por documento

**Files:**

- Create: `lib/employee-debt.ts`, `lib/employee-debt.test.ts`
- Modify: `package.json` (`test:employee-debt`)

**Interfaces:**

- Produces:
  ```ts
  export type MovimientoDeuda = {
    id: string;
    secuencia: number;
    tipo: string;
    monto: Prisma.Decimal;
    movimientoOrigenId: string | null;
    detalle: unknown;
    fecha: string;
    descripcion: string;
  };
  export type PendienteDocumento = {
    movimientoId: string;
    tipo: 'APERTURA' | 'ADELANTO' | 'CONSUMO';
    fecha: string;
    descripcion: string;
    montoOriginal: Prisma.Decimal;
    pendiente: Prisma.Decimal;
  };
  export function pendientesPorDocumento(
    movimientos: MovimientoDeuda[]
  ): PendienteDocumento[];
  ```
  Devuelve solo documentos con pendiente > 0, ordenados por `secuencia`.

Hoy la cuenta es un saldo corrido: no sabe cuánto queda de cada adelanto o consumo. Esta función lo reconstruye de forma determinista, recorriendo por `secuencia`:

- Cargos-documento: `APERTURA`, `ADELANTO`, `CONSUMO` → abren un pendiente igual a su monto.
- `REVERSO_ADELANTO` / `REVERSO_CONSUMO` con `movimientoOrigenId` → restan del documento de origen. Sin origen → se aplican como abono por antigüedad.
- `DESCUENTO_SUELDO` que tiene un `REVERSO_LIQUIDACION` posterior apuntándolo (`movimientoOrigenId`) → se ignoran los dos.
- `DESCUENTO_SUELDO` con `detalle.asignacion: SeleccionDeuda[]` (los que crea Nómina) → resta exactamente esos montos de esos documentos.
- `DESCUENTO_SUELDO` sin asignación (descuentos manuales anteriores) → abono por antigüedad: cubre primero el documento pendiente más antiguo.
- Un abono que sobra queda como crédito y cubre cargos posteriores por antigüedad (saldo a favor).

Invariante: Σ pendiente = max(saldo de la cuenta, 0).

- [ ] **Step 1: Pruebas que fallan** en `lib/employee-debt.test.ts`:
  - adelanto 100 + consumo 6.75 → dos pendientes de 100 y 6.75;
  - descuento manual de 50 sin asignación → el adelanto queda en 50 y el consumo en 6.75;
  - descuento con asignación `[{ m2, 6.75 }]` → el consumo desaparece y el adelanto sigue en 100;
  - descuento revertido → se restauran los pendientes;
  - `REVERSO_CONSUMO` con origen → ese consumo baja; sin origen → abono por antigüedad;
  - abono de 120 con 106.75 de deuda, luego un consumo de 20 → solo quedan 6.75 de ese consumo;
  - en cada caso, Σ pendiente = max(Σ monto, 0).
- [ ] **Step 2: Correr** `npm run test:employee-debt` (script `ts-node` como `test:employee-account`). Esperado: FAIL.
- [ ] **Step 3: Implementar** `pendientesPorDocumento` con `Prisma.Decimal`.
- [ ] **Step 4: Correr** `npm run test:employee-debt`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(empleados): deuda pendiente por documento`.

---

### Task 4: Esquema y migración

**Files:**

- Modify: `prisma/schema.prisma`, `types/retiro.ts`
- Create: `prisma/migrations/20261201000000_nomina_quincenal/migration.sql`

**Interfaces:**

- Produces modelos Prisma:
  - `FichaNomina { id, empleadoId → Usuario (Restrict), vigenteDesde String @db.VarChar(10), sueldoMensual Decimal(10,2), horario Json, activa Boolean, autorId, autorNombre, createdAt; @@unique([empleadoId, vigenteDesde]); @@index([empleadoId]) }`
  - `NovedadAsistencia { id, empleadoId → Usuario (Restrict), fecha String @db.VarChar(10), tipo String, entradaReal String? @db.VarChar(5), salidaReal String? @db.VarChar(5), motivo String?, reemplazaId String? (self-relation), autorId, autorNombre, idempotencyKey String @unique, createdAt; @@index([empleadoId, fecha]) }`
  - `PagoQuincena { id, empleadoId → Usuario (Restrict), empleadoNombre, periodo String @db.VarChar(10), base, extras, tiempoDescontado, faltas, totalAjustes, descuentoDeuda, neto, montoCaja, montoFuera (todos Decimal(10,2)), notaFuera String?, snapshot Json, calculoHash String, liquidacionId String? @unique → LiquidacionEmpleado (Restrict), retiroId String? @unique → RetiroCaja (Restrict), estado String @default("pagado"), autorId, autorNombre, idempotencyKey String @unique, requestHash String, revertidoPorNombre String?, razonReverso String?, revertidoAt DateTime?, createdAt; @@index([empleadoId, periodo]) }`
  - `PrintJob.pagoQuincenaId String?` → `PagoQuincena` (Restrict) + `@@index([pagoQuincenaId, createdAt])`.
- Produces en `types/retiro.ts`: `export const CATEGORIA_SUELDO = 'sueldo';` y `obtenerEtiquetaCategoriaRetiro('sueldo') === 'Pago de sueldo'`. **No** agregar `sueldo` a `CATEGORIAS_RETIRO` (es la lista del formulario del mesero).

- [ ] **Step 1: Editar `schema.prisma`** con los modelos y relaciones inversas en `Usuario`, `LiquidacionEmpleado`, `RetiroCaja`.
- [ ] **Step 2: Escribir `migration.sql`** a mano. Generar la base con `git show HEAD:prisma/schema.prisma > /tmp/old.prisma` y `npx prisma migrate diff --from-schema-datamodel /tmp/old.prisma --to-schema-datamodel prisma/schema.prisma --script`; agregar a mano:
  ```sql
  CREATE UNIQUE INDEX "PagoQuincena_empleado_periodo_pagado" ON "PagoQuincena"("empleadoId", "periodo") WHERE "estado" = 'pagado';
  ALTER TABLE "PrintJob" DROP CONSTRAINT "PrintJob_origen_check";
  ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_origen_check" CHECK (
    num_nonnulls("ordenId", "retiroId", "liquidacionId", "pagoQuincenaId") = 1
    AND ("retiroId" IS NULL OR "type"::text = 'CASH_WITHDRAWAL')
    AND ("ordenId" IS NULL OR "type"::text <> 'CASH_WITHDRAWAL')
    AND ("liquidacionId" IS NULL OR "type"::text = 'EMPLOYEE_RECEIPT')
    AND ("pagoQuincenaId" IS NULL OR "type"::text = 'EMPLOYEE_RECEIPT'));
  ```
  (Las tres primeras cláusulas equivalen a la restricción vigente de `20261104000000_employee_accounts`.)
- [ ] **Step 3: Verificar** `npx prisma validate && npx prisma generate && npx tsc --noEmit`. Esperado: sin errores. **No** aplicar la migración a ninguna base: aplicarla a develop lo decide el dueño.
- [ ] **Step 4: Commit** `feat(nomina): esquema de fichas, novedades y pagos`.

---

### Task 5: Extraer liquidación y cerrar caminos sueltos

**Files:**

- Create: `lib/employee-settlement.ts`
- Modify: `app/api/empleados/[id]/liquidaciones/route.ts`, `app/api/empleados/[id]/liquidaciones/[liquidacionId]/revertir/route.ts`, `app/api/retiros/[id]/anular/route.ts`, `app/api/empleados/cuentas/route.ts`, `components/empleados/CuentasEmpleados.tsx`, `lib/employee-account-routes.test.cjs`

**Interfaces:**

- Consumes: Task 4 (modelos `FichaNomina`, `PagoQuincena`).
- Produces: `createEmployeeSettlement(tx: AccountTx, input: { empleado: { id: string; nombre: string; cuentaRevision: number }; actor: AccountActor; cents: number; fecha: string; idempotencyKey: string; requestHash: string; imprimir?: boolean; asignacion?: SeleccionDeuda[] }): Promise<LiquidacionEmpleado>`. Si llega `asignacion`, su suma debe ser igual a `cents` y se guarda en el `detalle` del movimiento `DESCUENTO_SUELDO` como `{ asignacion }` (lo lee `pendientesPorDocumento`). `imprimir` vale `true` por defecto; el pago de quincena pasa `false` para que salga un solo ticket. Es el cuerpo actual desde la validación de saldo hasta `enqueueEmployeeReceipt`, inclusive (anterior, snapshot, create, `appendEmployeeMovement` `DESCUENTO_SUELDO`, encolado). No incluye la búsqueda idempotente ni la verificación de `expectedRevision`: quedan en la ruta.

- [ ] **Step 1: Pruebas que fallan** en `lib/employee-account-routes.test.cjs`. Ampliar el `fakeTx` con `fichaNomina.findFirst`, `pagoQuincena.findFirst` y `retiroCaja.findUnique` según haga falta:
  - descuento suelto a un empleado con ficha **vigente hoy** (activa, `vigenteDesde` ≤ hoy) → 409 y mensaje `'Este empleado está en nómina: el descuento se aplica al pagar la quincena'`. Con ficha que rige desde mañana, el descuento suelto sigue funcionando.
  - reverso suelto de una liquidación referenciada por un `PagoQuincena` → 409 `'Este descuento pertenece a un pago de quincena: revierte el pago'`.
  - anular retiro `categoria: 'sueldo'` → 409 `'Este retiro es un pago de quincena: revierte el pago desde Nómina'` (en una prueba de la ruta de anular, o en el mismo archivo con su stub).
  - las pruebas existentes de liquidación siguen pasando sin cambios.
- [ ] **Step 2: Correr** `npm run test:employee-account-routes`. Esperado: fallan solo las nuevas.
- [ ] **Step 3: Implementar** `createEmployeeSettlement` y usarlo en la ruta; agregar las tres guardas; en `GET /api/empleados/cuentas` agregar `enNomina: boolean` por empleado (ficha activa con `vigenteDesde` ≤ hoy, usando `fichaVigente` de la Task 1); en `CuentasEmpleados.tsx` ocultar "Registrar descuento de sueldo" cuando `enNomina`, con el texto "Se descuenta al pagar la quincena en Nómina".
- [ ] **Step 4: Correr** `npm run test:employee-account-routes && npm run test:employee-account && npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `refactor(empleados): extraer liquidacion y bloquear caminos sueltos para nomina`.

---

### Task 6: Validación, cargador y rutas de fichas, novedades y consulta

**Files:**

- Create: `lib/nomina/validacion.ts`, `lib/nomina/validacion.test.ts`, `lib/nomina/servidor.ts`, `app/api/admin/nomina/route.ts`, `app/api/admin/nomina/[empleadoId]/route.ts`, `app/api/admin/nomina/fichas/route.ts`, `app/api/admin/nomina/novedades/route.ts`
- Modify: `package.json` (`test:nomina-validacion`)

**Interfaces:**

- Consumes: Tasks 1–4.
- Produces:
  - `validarFicha(body: unknown): { empleadoId: string; vigenteDesde: string; sueldoMensual: string; horario: HorarioSemanal; activa: boolean }`
  - `validarNovedad(body: unknown, hoy: string): { empleadoId: string; fecha: string; tipo: TipoNovedad; entradaReal: string | null; salidaReal: string | null; motivo: string | null; reemplazaId: string | null; clientRequestId: string }`
  - `validarPago(body: unknown): { empleadoId: string; periodo: string; calculoHash: string; montoCaja: string; montoFuera: string; notaFuera: string | null; seleccion: SeleccionDeuda[]; clientRequestId: string }`
  - Todas lanzan `NominaValidationError` (400).
  - `cargarQuincena(db: Prisma.TransactionClient, empleadoId: string, periodo: string, seleccion?: SeleccionDeuda[]): Promise<{ resultado: ResultadoQuincena; calculoHash: string; pago: PagoQuincena | null }>`. Arma `pendientes` con `pendientesPorDocumento` sobre todos los movimientos del empleado; la descripción sale del consumo (productos de la orden) o del adelanto (motivo del retiro). Si existe un pago `pagado` del periodo, `resultado` sale de su `snapshot`. `calculoHash = requestHash({ lineas, ajustes, pendientes })` (de `lib/employee-account.ts`): **no** incluye la selección, que es decisión del admin, pero sí todo lo que puede cambiar por detrás.
  - `serializarResultado(r: ResultadoQuincena)`: Decimals → strings `"0.00"`.

Reglas de validación:

- `HH:MM` 00:00–23:59. Sueldo > 0 y ≤ 9999.99. `almuerzoMin` entero 0–180. Al menos un día laborable.
- Novedad: `fecha ≤ hoy` (fecha futura → 400). `HORARIO` requiere al menos `entradaReal` o `salidaReal`. **[RF 2]** Rechazar si el tiempo trabajado resultante es ≤ 0 o > 960 min (`'La hora no es válida: revisa entrada y salida'`); el chequeo usa el horario vigente y vive en la ruta, porque necesita la ficha.
- En la ruta: `FALTA` solo en día laborable; día sin ficha activa → 409; `HORARIO` en descanso requiere entrada y salida.
- Salida: la UI pide el "último día trabajado" y la ruta guarda una versión `activa: false` con `vigenteDesde` = ese día + 1 (`moverFecha`).
- Ficha: `vigenteDesde` posterior al `hasta` del último periodo con pago `pagado` del empleado; si no, 409 `'No se puede cambiar una ficha dentro de una quincena ya pagada'`.

Rutas (todas solo admin):

- `GET /api/admin/nomina?periodo=` → `{ periodo, desde, hasta, sePuedePagar: hoy >= hasta, empleados: [{ empleadoId, nombre, estado: 'abierta' | 'pagada', resultado, calculoHash, pagoId }] }` para empleados con días contratados en el periodo **o** con ajustes pendientes ≠ 0 en un periodo posterior a su salida (liquidación final). Además produce en `servidor.ts`: `quincenaPendienteAnterior(db, empleadoId: string, periodo: string): Promise<string | null>` = el periodo más antiguo, anterior a `periodo`, con días contratados y sin pago `pagado`.
- `GET /api/admin/nomina/[empleadoId]?periodo=` → lo mismo para uno, más `fichas`, `novedades` del periodo (todas, con historial) y `efectivoEnCaja: string | null` (null si la caja de hoy no está abierta; usa `obtenerDatosCuadre` + `resumirDatosCuadre`).
- `POST /api/admin/nomina/[empleadoId]/previsualizar` → `{ periodo, seleccion, montoCaja? }` devuelve el `resultado` con esa selección, más `montoFuera = neto − montoCaja` calculado en el servidor y `errores` si la selección no es válida (sin lanzar). La UI lo llama en cada cambio de selección, monto parcial o monto de caja (con debounce de 250 ms). No escribe nada.
- `GET/POST /api/admin/nomina/fichas`, `POST /api/admin/nomina/novedades`: idempotencia por `idempotencyKey`, igual que liquidaciones.

- [ ] **Step 1: Pruebas que fallan** en `validacion.test.ts`: hora `24:00` rechazada; sueldo `0` rechazado; horario de siete `null` rechazado; novedad de mañana rechazada; `HORARIO` sin horas rechazado; periodo `2026-12-3` rechazado; `montoCaja: '-1'` rechazado; montos con 3 decimales rechazados; `seleccion` con un `movimientoId` repetido rechazada; `seleccion` que no es un arreglo rechazada.
- [ ] **Step 2: Correr** `npm run test:nomina-validacion`. Esperado: FAIL.
- [ ] **Step 3: Implementar** validación, `cargarQuincena` y las rutas.
- [ ] **Step 4: Correr** `npm run test:nomina-validacion && npx tsc --noEmit && npm run lint`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(nomina): fichas, novedades y consulta de quincena`.

---

### Task 7: Pago, reverso y comprobante

**Files:**

- Create: `lib/nomina/pago.ts`, `lib/nomina/comprobante.ts`, `lib/nomina/pago.test.cjs`, `app/api/admin/nomina/pagos/route.ts`, `app/api/admin/nomina/pagos/[id]/revertir/route.ts`
- Modify: `lib/employee-print.ts` (aceptar `pagoQuincenaId?` en `enqueueEmployeeReceipt`), `package.json` (`test:nomina-pago`, estilo `test:employee-account-routes`)

**Interfaces:**

- Consumes: `cargarQuincena`, `validarPago` (Task 6), `createEmployeeSettlement` (Task 5), `bloquearCajaAbierta`, `obtenerDatosCuadre`, `resumirDatosCuadre`, `lockEmployeeAccount`, `appendEmployeeMovement`, `enqueueEmployeeReceipt`.
- Produces:
  - `registrarPagoQuincena(tx: AccountTx, input: ReturnType<typeof validarPago> & { actor: AccountActor; hoy: string }): Promise<{ pago: PagoQuincena; created: boolean; lines: string[] }>`
  - `revertirPagoQuincena(tx: AccountTx, input: { pagoId: string; razon: string; clientRequestId: string; actor: AccountActor }): Promise<{ pago: PagoQuincena; created: boolean }>`
  - `buildPagoQuincenaLines(pago: PagoQuincena): string[]`: base, extras, descuentos, faltas, ajustes, una línea por documento descontado (fecha, tipo y monto), `Queda pendiente: $X`, neto, caja/fuera, `'Firma: ____________________'`.

Orden de `registrarPagoQuincena`:

1. Si `montoCaja > 0`, `bloquearCajaAbierta(tx)`.
2. `lockEmployeeAccount(tx, empleadoId, false)`.
3. Idempotencia: buscar `PagoQuincena` por `idempotencyKey`. Si existe con el mismo `requestHash`, devolverlo con `created=false`; si existe con otro hash, 409.
4. `hoy < hasta` → 409 `'La quincena se paga desde su último día'`. Si `quincenaPendienteAnterior` devuelve un periodo → 409 `'Primero paga la quincena <periodo>'`.
5. Pago `pagado` del periodo ya existente → 409 `'Esta quincena ya está pagada'`.
6. `cargarQuincena(tx, empleadoId, periodo, seleccion)`. Hash distinto → 409 `'La quincena cambió, revisa antes de pagar'`. `!pagable` → 409 con `motivoNoPagable`.
7. Exigir `montoCaja + montoFuera === neto` (Decimal `equals`), si no 400. Exigir `montoCaja ≤ efectivoEnCaja`, si no 409 `'No hay suficiente efectivo en caja ($X disponible)'`.
8. Si `descuentoDeuda > 0`: `createEmployeeSettlement` con `idempotencyKey: 'nomina:' + clientRequestId`, `fecha: hoy`, `imprimir: false` y `asignacion` = la selección (solo montos > 0).
9. Si `montoCaja > 0`: crear `RetiroCaja` con `categoria: CATEGORIA_SUELDO`, el beneficiario, `motivo: 'Pago quincena ' + periodo`, `clientRequestId: 'nomina:' + clientRequestId` y el actor como usuario. **Sin** movimiento de cuenta.
10. Crear `PagoQuincena`. Su `snapshot` guarda `{ version: 1, resultado: serializarResultado(r), ajustesAplicados: { [periodo]: monto } }`; `resultado.deudas` ya guarda qué se descontó de cada documento y qué quedó pendiente.
11. `enqueueEmployeeReceipt(tx, { documentId: pago.id, pagoQuincenaId: pago.id, lines })`.

La ruta imprime después del commit con `sendEmployeeReceiptAfterCommit`, como liquidaciones.

`revertirPagoQuincena`:

- Bloquea al empleado y cambia `estado` `pagado → revertido` con `updateMany` (`count ≠ 1` → 409).
- Si hay liquidación: `appendEmployeeMovement` `REVERSO_LIQUIDACION` con `origenClave: 'reverso-liquidacion:' + liquidacionId` (la misma clave que usa el reverso suelto).
- Si hay retiro: lo marca `anulado` con la razón, como hace `retiros/[id]/anular`.
- Descarta los `PrintJob` pendientes del pago.

- [ ] **Step 1: Pruebas que fallan** en `pago.test.cjs`. Usar un `$transaction` simulado con candado y copia, como `employee-account-routes.test.cjs`; stubbear `./db`, `./session`, `./caja`, `./cuadre-server`, `./employee-print`.
  - Pago completo: neto 240, `montoCaja` 100, `montoFuera` 140. Crea un retiro `sueldo` de 100 y un pago `pagado`, y no agrega movimiento `ADELANTO`.
  - Con deuda: hay **un solo** `PrintJob`, el del pago (con `pagoQuincenaId`), ninguno con `liquidacionId`.
  - Pagar `2027-01-1` con `2026-12-2` sin pagar → 409 `'Primero paga la quincena 2026-12-2'`.
  - Con deuda 35.50: se crea la liquidación de 35.50 y el neto queda 204.50.
  - Selección que desmarca un adelanto de 40: la liquidación es de 150, el movimiento `DESCUENTO_SUELDO` lleva `detalle.asignacion` con los tres documentos, y al consultar la quincena siguiente `pendientes` contiene solo el adelanto de 40.
  - Selección que supera lo ganado → 409; con un documento que ya no está pendiente → 409, y no se crea nada.
  - Hash viejo → 409.
  - `montoCaja + montoFuera ≠ neto` → 400.
  - `montoCaja` 300 con 250 en caja → 409.
  - `hoy = '2026-12-14'` para `2026-12-1` → 409.
  - **[RF 3]** El mismo `clientRequestId` dos veces da un solo pago y un solo retiro, con `created=false` la segunda. Otro `clientRequestId` para el mismo periodo → 409.
  - **[RF 4]** `bloquearCajaAbierta` lanza `CajaNoDisponibleError` y `montoCaja` 50 → 409. Con `montoCaja` 0, `montoFuera` = neto, pasa sin llamar a `bloquearCajaAbierta`.
  - **[RF 5]** Neto 0 con `montoCaja` 0 y `montoFuera` 0 → pago creado.
  - Reverso: pago `revertido`, retiro `anulado`, movimiento `REVERSO_LIQUIDACION`. Un segundo reverso → 409. Tras revertir, la quincena se puede pagar de nuevo.
  - `buildPagoQuincenaLines`: todas las líneas ≤ 42 caracteres ASCII.
- [ ] **Step 2: Correr** `npm run test:nomina-pago`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `pago.ts`, `comprobante.ts` y las dos rutas. Errores → `{ error }` con el status de `AccountError`; `P2002` del índice parcial → 409 `'Esta quincena ya está pagada'`.
- [ ] **Step 4: Correr** `npm run test:nomina-pago && npm run test:employee-print && npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(nomina): pago mixto caja/fuera, reverso y comprobante`.

---

### Task 8: Interfaz de Nómina

**Files:**

- Create: `app/admin/nomina/page.tsx`, `components/nomina/NominaQuincenal.tsx`, `components/nomina/DetalleQuincena.tsx`, `components/nomina/FichaNominaForm.tsx`, `components/nomina/PagoQuincenaDialog.tsx`
- Modify: `lib/navegacion.ts` (hijo `{ id: 'nomina', label: 'Nómina', emoji: '💵', href: '/admin/nomina' }` bajo "Empleados"), `lib/navegacion.test.ts:113` (esperado `["cuentas-empleados", "consumos-empleados", "nomina"]`)

**Interfaces:**

- Consumes: las rutas de las Tasks 6–7, con sus formas de respuesta. Boceto aprobado: `docs/superpowers/specs/mockups/nomina-quincenal.html`.

- [ ] **Step 1:** Consultar Modern Web Guidance (Node 22 vía nvm) para el diálogo de pago, la tabla y los inputs de hora. Seguir los patrones de `components/admin/ModalFormulario.tsx` y `components/empleados/ui.tsx`.
- [ ] **Step 2: Actualizar** `lib/navegacion.test.ts` y correr `npm run test:navegacion`. Esperado: FAIL. Agregar el ítem y volver a correr. Esperado: PASS.
- [ ] **Step 3: Implementar la UI:**
  - **Lista** (boceto, pantalla 1): navegación ‹ quincena ›, por defecto la que contiene hoy, con "Se paga desde el <día>". Tres totales arriba (por pagar, pagados X de Y, deuda que queda). Una fila por empleado: nombre, estado (Por pagar / Pagada / Ajuste), neto grande, "Ganado $X · Deuda −$Y" y botón **Pagar** o **Ver**. Sin tabla de nueve columnas: el desglose va en el detalle. En móvil es la misma lista.
  - **Detalle** (pantalla 2): chips de desglose (base, extras, tiempo, faltas), un solo botón **+ Anotar novedad** con selector de día, "Días con novedad" resaltados con efecto en tiempo y dinero, y los días normales plegados en "Ver los N días"; anotar entrada, salida, falta o anular; historial de cada día; aviso cuando la novedad cae en una quincena pagada ("Se aplicará como ajuste en la próxima quincena").
  - **Ficha:** sueldo, siete días (descanso o entrada/salida/almuerzo) y "rige desde".
  - **Pago** (pantalla 3, hoja completa en móvil):
    - "Ganado en la quincena" plegable, con su desglose.
    - **Qué le descuento:** todas las deudas pendientes como filas con casilla, marcadas según la propuesta del servidor. Cada fila es completa clicable (≥ 52 px de alto, casilla de 22 px), con tipo, descripción, fecha y monto, y "Descontar menos" para un monto parcial. Ese botón va fuera del `<label>`, como control propio de 44 px. Encabezado "N de M · pendiente total $X".
    - Resumen con ganado, descuento seleccionado, "Queda pendiente para la próxima" y **A pagar** en grande. Todos los números vienen de `previsualizar`.
    - **Cómo se paga:** segmento Caja / Fuera de caja / Mixto. En Mixto, un campo "Sale de la caja"; "Fuera de caja" lo devuelve el servidor. Se muestra "En caja hay $X" o "Caja cerrada", y con caja cerrada se deshabilitan Caja y Mixto.
    - Nota opcional. Botón **Pagar $X a <nombre>**, deshabilitado si `sePuedePagar` es falso, si hay `errores` o si hay una previsualización en curso. Ante 409 de hash: "Algo cambió (una novedad o un consumo nuevo). Revisa y vuelve a confirmar", y se recarga la propuesta.
    - Montos con coma decimal (`es-EC`) en los inputs, enviados como `"0.00"`.
  - Cada envío lleva `clientRequestId` de `crypto.randomUUID()`, que se reutiliza en reintentos del mismo envío.
- [ ] **Step 4: Verificar** con la vista previa (`preview_start`):
  - crear la ficha de un empleado de prueba;
  - anotar una salida tardía y comprobar que el extra mostrado coincide con la API;
  - desmarcar una deuda y comprobar que el neto y "queda pendiente" vienen del servidor (pestaña Network) y que en la quincena siguiente esa deuda sigue pendiente;
  - pagar mixto con caja abierta y ver el retiro "Pago de sueldo" en el cuadre;
  - revertir el pago;
  - revisar la consola sin errores y la vista móvil de 390 px.
- [ ] **Step 5: Commit** `feat(nomina): pantalla de nomina quincenal`.

---

### Task 9: Verificación final y documentación

**Files:**

- Modify: `docs/EMPLEADOS.md` (sección "Nómina quincenal": operación, reglas y que la migración se aplica con `prisma migrate deploy`)

- [ ] **Step 1:** Correr todo:
  ```bash
  npx prisma validate && npx tsc --noEmit && npm run lint
  for s in $(node -e "console.log(Object.keys(require('./package.json').scripts).filter(k=>k.startsWith('test:')&&!k.includes('postgres')&&k!=='test:whatsapp-agente').join(' '))"); do npm run -s $s || echo "FALLO $s"; done
  ```
  Esperado: ningún `FALLO`.
- [ ] **Step 2:** Documentar en `docs/EMPLEADOS.md`.
- [ ] **Step 3: Commit** `docs(nomina): operacion de nomina quincenal`.
