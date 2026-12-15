/* eslint-disable @typescript-eslint/no-require-imports -- inject dependencies before loading the actual service */
// Run with: npm run test:nomina-pago
require('tsconfig-paths').register({
  baseUrl: process.cwd(),
  paths: { '@/*': ['*'] }
});
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const D = v => new Prisma.Decimal(v);
const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
const semana = [null, H, H, H, H, H, H];

let state;
let efectivo;
let cajaAbierta;
let bloqueos;
let seq = 0;
const mov = (i, tipo, monto) => ({
  id: `m${i}`,
  empleadoId: 'e1',
  secuencia: i,
  tipo,
  monto: D(monto),
  motivo: tipo,
  movimientoOrigenId: null,
  detalle: null,
  ordenId: null,
  retiroId: null,
  createdAt: new Date('2026-12-02T12:00:00Z'),
  fechaHecho: null
});
function nuevo({ movs = [], sueldo = 480 } = {}) {
  state = {
    users: {
      e1: {
        id: 'e1',
        nombre: 'Ana',
        activo: true,
        cuentaActivadaAt: new Date(),
        cuentaRevision: movs.length
      }
    },
    fichas: [
      {
        id: 'f1',
        empleadoId: 'e1',
        vigenteDesde: '2026-12-01',
        sueldoMensual: D(sueldo),
        horario: semana,
        activa: true
      }
    ],
    novedades: [],
    pagos: [],
    retiros: [],
    settlements: [],
    jobs: [],
    movements: movs.map(([tipo, monto], i) => mov(i + 1, tipo, monto))
  };
  efectivo = 1000;
  cajaAbierta = true;
  bloqueos = 0;
}
const clone = s => ({
  calendarios: { ...s.calendarios },
  users: Object.fromEntries(
    Object.entries(s.users).map(([k, u]) => [k, { ...u }])
  ),
  ...Object.fromEntries(
    [
      'fichas',
      'novedades',
      'pagos',
      'retiros',
      'settlements',
      'jobs',
      'movements'
    ].map(k => [k, s[k].map(x => ({ ...x }))])
  )
});

function fakeTx(db) {
  return {
    $queryRaw: async (_s, id) => (db.users[id] ? [{ id }] : []),
    usuario: {
      findUniqueOrThrow: async ({ where }) => ({ ...db.users[where.id] }),
      update: async ({ where, data }) => Object.assign(db.users[where.id], data)
    },
    fichaNomina: {
      findMany: async ({ where }) =>
        db.fichas.filter(f => f.empleadoId === where.empleadoId)
    },
    novedadAsistencia: {
      findMany: async ({ where }) =>
        db.novedades.filter(n => n.empleadoId === where.empleadoId)
    },
    orden: { findMany: async () => [] },
    calendarioCobro: {
      findUnique: async ({ where }) =>
        (db.calendarios || {})[where.empleadoId] ?? null
    },
    pagoQuincena: {
      findMany: async ({ where }) =>
        db.pagos.filter(
          p =>
            p.empleadoId === where.empleadoId &&
            (!where.estado || p.estado === where.estado)
        ),
      findUnique: async ({ where }) =>
        db.pagos.find(p =>
          where.id
            ? p.id === where.id
            : p.idempotencyKey === where.idempotencyKey
        ) ?? null,
      findUniqueOrThrow: async ({ where }) =>
        db.pagos.find(p => p.id === where.id),
      create: async ({ data }) => {
        const p = {
          estado: 'pagado',
          revertidoAt: null,
          revertidoPorNombre: null,
          razonReverso: null,
          createdAt: new Date('2026-12-15T15:00:00Z'),
          ...data,
          id: `p${++seq}`
        };
        db.pagos.push(p);
        return p;
      },
      updateMany: async ({ where, data }) => {
        const p = db.pagos.find(
          x => x.id === where.id && x.estado === where.estado
        );
        if (p) Object.assign(p, data);
        return { count: p ? 1 : 0 };
      }
    },
    movimientoCuentaEmpleado: {
      findMany: async ({ where }) =>
        db.movements.filter(
          m =>
            m.empleadoId === where.empleadoId &&
            (!where.secuencia ||
              (m.secuencia > where.secuencia.gt &&
                m.secuencia <= where.secuencia.lte))
        ),
      findFirst: async ({ where }) =>
        db.movements.find(
          m =>
            m.empleadoId === where.empleadoId &&
            m.liquidacionId === where.liquidacionId &&
            m.tipo === where.tipo
        ) ?? null,
      findUnique: async ({ where }) =>
        db.movements.find(m =>
          where.origenClave
            ? m.origenClave === where.origenClave
            : m.idempotencyKey === where.idempotencyKey
        ) ?? null,
      aggregate: async ({ where }) => ({
        _sum: {
          monto: db.movements
            .filter(m => m.empleadoId === where.empleadoId)
            .reduce((a, m) => a.plus(m.monto), D(0))
        }
      }),
      create: async ({ data }) => {
        const m = {
          ...data,
          id: `m${db.movements.length + 1}`,
          createdAt: new Date('2026-12-15T15:00:00Z')
        };
        db.movements.push(m);
        return m;
      }
    },
    retiroCaja: {
      findMany: async () => [],
      create: async ({ data }) => {
        const r = {
          estado: 'registrado',
          ...data,
          id: `r${db.retiros.length + 1}`
        };
        db.retiros.push(r);
        return r;
      },
      updateMany: async ({ where, data }) => {
        const r = db.retiros.find(
          x => x.id === where.id && x.estado === where.estado
        );
        if (r) Object.assign(r, data);
        return { count: r ? 1 : 0 };
      }
    },
    liquidacionEmpleado: {
      findFirst: async ({ where }) =>
        db.settlements
          .filter(s => s.empleadoId === where.empleadoId)
          .sort((a, b) => b.corteSecuencia - a.corteSecuencia)[0] ?? null,
      create: async ({ data }) => {
        const s = { ...data, id: `l${db.settlements.length + 1}` };
        db.settlements.push(s);
        return s;
      }
    },
    printJob: {
      upsert: async ({ create }) => {
        db.jobs.push({ ...create, status: 'PENDING' });
      },
      updateMany: async ({ where, data }) => {
        for (const j of db.jobs)
          if (
            j.pagoQuincenaId === where.pagoQuincenaId &&
            where.status.in.includes(j.status)
          )
            Object.assign(j, data);
      }
    }
  };
}
function stub(path, exports) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
class CajaNoDisponibleError extends Error {}
stub('../caja', {
  CajaNoDisponibleError,
  bloquearCajaAbierta: async () => {
    bloqueos++;
    if (!cajaAbierta)
      throw new CajaNoDisponibleError('La caja de hoy ya fue cerrada');
  }
});
stub('../cuadre-server', {
  obtenerDatosCuadre: async () => ({ caja: { estado: 'abierta' } }),
  resumirDatosCuadre: () => ({ efectivoEnCaja: efectivo })
});
stub('../employee-print', {
  buildEmployeeSettlementLines: () => ['DOCUMENTO'],
  enqueueEmployeeReceipt: async (tx, input) =>
    tx.printJob.upsert({
      create: {
        liquidacionId: input.liquidacionId,
        pagoQuincenaId: input.pagoQuincenaId,
        documentId: input.documentId
      }
    })
});
const { registrarPagoQuincena, revertirPagoQuincena } = require('./pago');
const { cargarQuincena, cargarPendientes } = require('./servidor');
const { buildPagoQuincenaLines } = require('./comprobante');

const actor = { id: 'admin', nombre: 'Admin', rol: 'admin' };
let n = 0;
async function run(fn) {
  const copy = clone(state);
  const r = await fn(fakeTx(copy));
  state = copy;
  return r;
}
const hashDe = async (periodo = '2026-12-15') =>
  (await cargarQuincena(fakeTx(state), 'e1', periodo)).calculoHash;
async function pagar(o = {}) {
  const input = {
    empleadoId: 'e1',
    periodo: '2026-12-15',
    calculoHash: await hashDe(o.periodo),
    montoCaja: '100.00',
    montoFuera: '140.00',
    notaFuera: null,
    seleccion: [],
    clientRequestId: `k${++n}`,
    actor,
    hoy: '2026-12-15',
    ...o
  };
  return run(tx => registrarPagoQuincena(tx, input));
}
const falla = (p, status, msg) =>
  assert.rejects(
    p,
    e => e.status === status && (msg === undefined || e.message === msg)
  );

(async () => {
  // pago completo, sin deuda
  nuevo();
  const r1 = await pagar();
  assert.equal(r1.created, true);
  assert.deepEqual(
    [state.pagos.length, state.pagos[0].estado, state.pagos[0].neto.toFixed(2)],
    [1, 'pagado', '240.00']
  );
  assert.deepEqual(
    [
      state.retiros.length,
      state.retiros[0].categoria,
      D(state.retiros[0].monto).toFixed(2)
    ],
    [1, 'sueldo', '100.00']
  );
  assert.equal(
    state.movements.length,
    0,
    'el retiro sueldo no genera cargo en la cuenta'
  );
  assert.equal(state.jobs.length, 1);

  // [RF 3] mismo clientRequestId: un solo pago y un solo retiro; otro id: 409
  nuevo();
  const a = await pagar({ clientRequestId: 'dup' });
  const b = await pagar({ clientRequestId: 'dup' });
  assert.deepEqual(
    [
      a.created,
      b.created,
      a.pago.id === b.pago.id,
      state.pagos.length,
      state.retiros.length
    ],
    [true, false, true, 1, 1]
  );
  await falla(
    pagar({ clientRequestId: 'otro' }),
    409,
    'Esta quincena ya está pagada'
  );

  // con deuda: un solo ticket (el del pago) y liquidación de 35.50
  nuevo({ movs: [['ADELANTO', '35.50']] });
  const c = await pagar({
    montoCaja: '100.00',
    montoFuera: '104.50',
    seleccion: [{ movimientoId: 'm1', monto: '35.50' }]
  });
  assert.equal(state.settlements.length, 1);
  assert.equal(state.settlements[0].montoAplicado.toFixed(2), '35.50');
  assert.equal(c.pago.neto.toFixed(2), '204.50');
  assert.equal(state.jobs.length, 1);
  assert.equal(state.jobs[0].pagoQuincenaId, c.pago.id);
  assert.ok(!state.jobs[0].liquidacionId);
  const lineas = buildPagoQuincenaLines(c.pago);
  assert.ok(
    lineas.every(l => l.length <= 42 && /^[\x20-\x7e]*$/.test(l)),
    'líneas ASCII ≤ 42'
  );
  assert.ok(lineas.includes('Queda pendiente: $0.00'));
  assert.ok(lineas.some(l => l.startsWith('Firma:')));

  // reverso: pago revertido, retiro anulado, REVERSO_LIQUIDACION, segundo reverso 409, se puede pagar de nuevo
  const rev = await run(tx =>
    revertirPagoQuincena(tx, {
      pagoId: c.pago.id,
      razon: 'Error',
      clientRequestId: 'rv1',
      actor
    })
  );
  assert.equal(rev.pago.estado, 'revertido');
  assert.equal(state.retiros[0].estado, 'anulado');
  assert.ok(state.movements.some(m => m.tipo === 'REVERSO_LIQUIDACION'));
  assert.equal(state.jobs[0].status, 'DISCARDED');
  await falla(
    run(tx =>
      revertirPagoQuincena(tx, {
        pagoId: c.pago.id,
        razon: 'Otra',
        clientRequestId: 'rv2',
        actor
      })
    ),
    409
  );
  const again = await pagar({
    montoCaja: '100.00',
    montoFuera: '104.50',
    seleccion: [{ movimientoId: 'm1', monto: '35.50' }]
  });
  assert.equal(again.created, true);

  // el admin desmarca un adelanto de 40: descuenta 150 y queda pendiente solo el de 40
  nuevo({
    movs: [
      ['ADELANTO', '100.00'],
      ['CONSUMO', '6.75'],
      ['CONSUMO', '43.25'],
      ['ADELANTO', '40.00']
    ]
  });
  await pagar({
    montoCaja: '90.00',
    montoFuera: '0.00',
    seleccion: [
      { movimientoId: 'm1', monto: '100.00' },
      { movimientoId: 'm2', monto: '6.75' },
      { movimientoId: 'm3', monto: '43.25' }
    ]
  });
  assert.equal(state.settlements[0].montoAplicado.toFixed(2), '150.00');
  const desc = state.movements.find(m => m.tipo === 'DESCUENTO_SUELDO');
  assert.equal(desc.detalle.asignacion.length, 3);
  const pend = await cargarPendientes(fakeTx(state), 'e1');
  assert.deepEqual(
    pend.map(p => [p.movimientoId, p.pendiente.toFixed(2)]),
    [['m4', '40.00']]
  );

  // selección inválida: supera lo ganado / documento que ya no está pendiente; no se crea nada
  nuevo({ movs: [['ADELANTO', '300.00']] });
  await falla(
    pagar({
      montoCaja: '0.00',
      montoFuera: '0.00',
      seleccion: [{ movimientoId: 'm1', monto: '250.00' }]
    }),
    409
  );
  await falla(
    pagar({
      montoCaja: '0.00',
      montoFuera: '240.00',
      seleccion: [{ movimientoId: 'zzz', monto: '1.00' }]
    }),
    409
  );
  assert.deepEqual(
    [state.pagos.length, state.retiros.length, state.settlements.length],
    [0, 0, 0]
  );

  // [RF 5] deuda mayor que lo ganado: neto 0 y pago de $0 permitido
  const cero = await pagar({
    montoCaja: '0.00',
    montoFuera: '0.00',
    seleccion: [{ movimientoId: 'm1', monto: '240.00' }]
  });
  assert.equal(cero.pago.neto.toFixed(2), '0.00');
  assert.equal(state.retiros.length, 0);

  // hash viejo, montos que no suman, antes del último día
  nuevo();
  await falla(
    pagar({ calculoHash: 'viejo' }),
    409,
    'La quincena cambió, revisa antes de pagar'
  );
  await falla(pagar({ montoCaja: '100.00', montoFuera: '100.00' }), 400);
  await falla(
    pagar({ hoy: '2026-12-14' }),
    409,
    'La quincena se paga desde su último día'
  );

  // empleado que se va a mitad de quincena: con su salida registrada se le paga hasta ese día
  state.fichas.push({
    ...state.fichas[0],
    id: 'f2',
    vigenteDesde: '2026-12-03',
    activa: false
  });
  await falla(
    pagar({ hoy: '2026-12-01', montoCaja: '32.00', montoFuera: '0.00' }),
    409,
    'La quincena se paga desde su último día'
  );
  const salio = await pagar({
    hoy: '2026-12-02',
    montoCaja: '32.00',
    montoFuera: '0.00'
  });
  assert.equal(salio.pago.neto.toFixed(2), '32.00');
  nuevo();

  // pago en orden
  await pagar();
  await falla(
    pagar({ periodo: '2027-01-15', hoy: '2027-01-15' }),
    409,
    'Primero paga la quincena que se cobra el 2026-12-31'
  );

  // efectivo insuficiente
  nuevo({ sueldo: 800 });
  efectivo = 250;
  await falla(
    pagar({ montoCaja: '300.00', montoFuera: '100.00' }),
    409,
    'No hay suficiente efectivo en caja ($250.00 disponible)'
  );

  // [RF 4] caja cerrada: con efectivo falla, sin efectivo pasa sin tocar la caja
  nuevo();
  cajaAbierta = false;
  await falla(pagar({ montoCaja: '50.00', montoFuera: '190.00' }), 409);
  assert.equal(state.pagos.length, 0);
  bloqueos = 0;
  await pagar({ montoCaja: '0.00', montoFuera: '240.00' });
  assert.equal(bloqueos, 0);
  assert.equal(state.retiros.length, 0);
  // [Final] reintento con la misma clave tras cerrar la caja: devuelve el pago, no 409
  nuevo();
  const h0 = await hashDe();
  const intento = () => pagar({ calculoHash: h0, clientRequestId: 'repite' });
  const primero = await intento();
  cajaAbierta = false;
  const repetido = await intento();
  assert.equal(repetido.created, false);
  assert.equal(repetido.pago.id, primero.pago.id);
  assert.equal(state.pagos.length, 1);

  // [Final] un ajuste pendiente en una quincena sin días contratados bloquea las siguientes
  nuevo();
  await pagar();
  state.fichas.push({
    id: 'f2',
    empleadoId: 'e1',
    vigenteDesde: '2026-12-16',
    sueldoMensual: D(480),
    horario: semana,
    activa: false
  });
  state.novedades.push({
    id: 'n1',
    empleadoId: 'e1',
    fecha: '2026-12-02',
    tipo: 'HORARIO',
    entradaReal: null,
    salidaReal: '23:00',
    createdAt: new Date('2026-12-20T12:00:00Z')
  });
  await falla(
    pagar({ periodo: '2027-01-15', hoy: '2027-01-15' }),
    409,
    'Primero paga la quincena que se cobra el 2026-12-31'
  );

  // calendario propio: cobra 12 y 26, último cobro fuera del sistema el 12 dic
  nuevo();
  state.calendarios = {
    e1: { dia1: 12, dia2: 26, ultimoCobro: '2026-12-12' }
  };
  await falla(
    pagar({ periodo: '2026-12-15' }),
    400,
    'Esa fecha no es un día de cobro del empleado'
  );
  await falla(
    pagar({ periodo: '2026-12-26', hoy: '2026-12-25' }),
    409,
    'La quincena se paga desde su último día'
  );
  const propio = await pagar({ periodo: '2026-12-26', hoy: '2026-12-26' });
  assert.deepEqual(
    [propio.pago.snapshot.desde, propio.pago.snapshot.diasNominales],
    ['2026-12-13', 14]
  );
  assert.equal(propio.pago.neto.toFixed(2), '240.00');
  console.log('nomina pago tests passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
