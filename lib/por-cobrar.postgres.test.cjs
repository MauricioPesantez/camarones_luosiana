const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const { loader } = require('./por-cobrar.test-loader.cjs');

const configured =
  process.env.EMPLOYEE_TEST_DATABASE_URL ||
  readFileSync('.env.test.local', 'utf8').match(
    /^EMPLOYEE_TEST_DATABASE_URL=(.+)$/m
  )?.[1];
assert.ok(configured, 'Falta EMPLOYEE_TEST_DATABASE_URL');
const url = new URL(configured);
assert.ok(
  ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    /test/i.test(url.pathname),
  'Solo se permite PostgreSQL local de pruebas'
);
const schema = `por_cobrar_${randomUUID().replaceAll('-', '')}`;
url.searchParams.set('schema', schema);
const prisma = new PrismaClient({
  datasources: { db: { url: url.toString() } }
});
const ana = { id: 'ana', nombre: 'Ana', rol: 'mesero' };
let actor = ana;
const load = loader(prisma, () => actor);
const { listarPorCobrar, leerCursor } = load('lib/ordenes-por-cobrar.ts');
const { collectOrderPayment } = load('lib/order-payment.ts');
const { obtenerFechaEcuador, obtenerRangoEcuador } = load(
  'lib/fecha-ecuador.ts'
);
const { presentarCobro, previsualizarMixto } = load(
  'lib/presentacion-cobro.ts'
);
const { hashPaymentToken } = load('lib/payment-link.ts');
const { crearOrden } = load('lib/order-creation.ts');
const { ORIGEN_TRANSFERENCIA_PARCIAL } = load('types/cobro.ts');

Object.assign(process.env, {
  DIRECT_PRINT_ENABLED: 'false',
  WHATSAPP_ENABLED: 'true',
  WHATSAPP_WEBHOOK_SECRET: 's'.repeat(32),
  WHATSAPP_SESSION_ID: 'pruebas',
  WHATSAPP_OPERATOR_IDS: 'operador@c.us',
  WHATSAPP_OPERATOR_USER_ID: 'digital',
  WHATSAPP_GROUP_CHAT_ID: 'pedidos@g.us',
  WHATSAPP_MOTOS_CHAT_ID: 'motos@g.us'
});

async function main() {
  const migration = spawnSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    {
      env: { ...process.env, DATABASE_URL: url.toString() },
      encoding: 'utf8'
    }
  );
  assert.equal(migration.status, 0, migration.stderr);
  await prisma.usuario.createMany({
    data: [
      ana,
      { id: 'otra', nombre: 'Ana', rol: 'mesero' },
      { id: 'digital', nombre: 'Digital', rol: 'digital' },
      { id: 'empleado', nombre: 'Empleado', rol: 'cocina' }
    ]
  });
  await prisma.producto.create({
    data: {
      id: 'p',
      nombre: 'Combo de prueba',
      categoria: 'combo',
      precio: 16,
      stock: 100
    }
  });
  const fecha = obtenerFechaEcuador();
  const { inicio, fin } = obtenerRangoEcuador(fecha);
  await prisma.sesionCaja.create({
    data: {
      fecha,
      montoInicial: 0,
      abiertaPorId: 'ana',
      abiertaPorNombre: 'Ana',
      abiertaPorRol: 'mesero'
    }
  });
  const crear = (id, extra = {}) =>
    prisma.orden.create({
      data: {
        id,
        creadorId: 'digital',
        mesero: 'Digital',
        tipoOrden: 'domicilio',
        metodoPagoPrevisto: 'efectivo',
        total: 18,
        costoEnvio: 2,
        estado: 'pendiente',
        impresa: false,
        createdAt: inicio,
        items: {
          create: {
            productoId: 'p',
            cantidad: 1,
            precioUnitario: 16,
            subtotal: 16
          }
        },
        ...extra
      }
    });
  const domicilio = await crear('domicilio');
  await crear('mesa', {
    creadorId: 'ana',
    mesero: 'nombre anterior',
    tipoOrden: 'local',
    numeroMesa: 3,
    estado: 'lista',
    total: 16,
    costoEnvio: null
  });
  await crear('mesa-ajena', {
    creadorId: 'otra',
    mesero: 'Ana',
    tipoOrden: 'local',
    estado: 'lista'
  });
  await crear('mesa-antigua', {
    creadorId: null,
    mesero: 'Ana',
    tipoOrden: 'local',
    estado: 'entregada'
  });
  const llevar = await crear('llevar-digital', {
    tipoOrden: 'para_llevar',
    creadorRol: 'digital',
    metodoPagoPrevisto: null,
    costoEnvio: null,
    total: 16
  });
  await crear('llevar-no-digital', {
    tipoOrden: 'para_llevar',
    creadorId: 'ana',
    creadorRol: 'mesero',
    mesero: 'Ana'
  });
  await crear('transferencia', { metodoPagoPrevisto: 'transferencia' });
  await crear('anulada', { anulada: true });
  await crear('cancelada', { estado: 'cancelada' });
  await crear('sin-aprobar', { estado: 'pendiente_aprobacion_stock' });
  await crear('empleado', {
    tipoOperacion: 'CONSUMO_EMPLEADO',
    empleadoId: 'empleado',
    empleadoNombre: 'Empleado',
    consumoRequestId: 'consumo-test',
    tipoOrden: 'para_llevar'
  });
  await crear('pagada', {
    total: 18,
    montoPagado: 18,
    cobrada: true,
    estado: 'cobrada'
  });
  await crear('reabierta', {
    total: 23,
    montoPagado: 18,
    cobrada: false,
    estado: 'cobrada'
  });
  await crear('desconocida', { metodoPagoPrevisto: null });
  await crear('pendiente-de-ayer', {
    createdAt: new Date(inicio.getTime() - 1)
  });
  await crear('pendiente-de-manana', { createdAt: fin });
  const lista = await listarPorCobrar(ana, null);
  assert.deepEqual(
    lista.ordenes.map(o => o.id).sort(),
    ['domicilio', llevar.id, 'mesa', 'mesa-antigua', 'reabierta'].sort()
  );
  assert.equal(lista.totalPendientes, 5);
  const tarjeta = lista.ordenes.find(o => o.id === 'domicilio');
  assert.equal(tarjeta.importeEfectivo, 16);
  assert.equal(tarjeta.destinoCobro, '/ordenes/domicilio/cobrar');
  assert.equal(tarjeta.puedeEditar, false);
  const tarjetaLlevar = lista.ordenes.find(o => o.id === llevar.id);
  assert.equal(tarjetaLlevar.destinoCobro, `/ordenes/${llevar.id}/cobrar`);
  assert.equal(tarjetaLlevar.puedeEditar, false);
  assert.equal(lista.ordenes.find(o => o.id === 'mesa').puedeEditar, true);
  assert.equal(
    lista.ordenes.find(o => o.id === 'reabierta').importeEfectivo,
    5
  );
  const { paginaCobro } = load('lib/cobro-page.tsx');
  for (const id of [domicilio.id, llevar.id]) {
    const page = await paginaCobro({ id }, true);
    assert.equal(page.props.endpoints.confirmar, `/api/ordenes/${id}/cobrar`);
    assert.equal(page.props.presentacion.efectivo, 16);
  }
  await assert.rejects(
    () => load('lib/cobro-page.tsx').paginaCobro({ id: 'mesa-ajena' }, true),
    /REDIRECT/
  );
  const detail = load('app/api/ordenes/[id]/route.ts');
  assert.equal(
    (
      await detail.GET(new Request('http://test'), {
        params: Promise.resolve({ id: 'domicilio' })
      })
    ).status,
    404
  );
  assert.equal(
    (
      await detail.GET(new Request('http://test'), {
        params: Promise.resolve({ id: 'mesa' })
      })
    ).status,
    200
  );

  const cobro = {
    orderId: domicilio.id,
    partes: presentarCobro(domicilio).partesEfectivo,
    expectedRevision: domicilio.printRevision,
    idempotencyKey: randomUUID(),
    origen: 'lista',
    user: ana
  };
  const resultados = await Promise.allSettled([
    collectOrderPayment(cobro),
    collectOrderPayment(cobro)
  ]);
  assert.ok(resultados.every(r => r.status === 'fulfilled'));
  assert.equal(
    await prisma.whatsappSalida.count({ where: { ordenId: domicilio.id } }),
    0
  );
  assert.equal(
    await prisma.cobro.count({ where: { ordenId: domicilio.id } }),
    1
  );
  assert.equal(
    (await prisma.orden.findUnique({ where: { id: domicilio.id } })).impresa,
    false
  );
  assert.ok(
    !(await listarPorCobrar(ana, null)).ordenes.some(o => o.id === domicilio.id)
  );
  assert.equal(
    await prisma.historialOrden.count({
      where: { ordenId: domicilio.id, tipoAccion: 'orden_cobrada' }
    }),
    1
  );
  const race = await crear('carrera');
  const carrera = await Promise.allSettled(
    [randomUUID(), randomUUID()].map(idempotencyKey =>
      collectOrderPayment({ ...cobro, orderId: race.id, idempotencyKey })
    )
  );
  assert.equal(carrera.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(await prisma.cobro.count({ where: { ordenId: race.id } }), 1);
  await assert.rejects(
    () =>
      collectOrderPayment({
        ...cobro,
        orderId: 'reabierta',
        partes: [{ metodoPago: 'efectivo', monto: 0.01 }],
        idempotencyKey: randomUUID()
      }),
    /sumar exactamente/
  );
  const mixta = await prisma.orden.findUnique({ where: { id: 'reabierta' } });
  const partes = previsualizarMixto(mixta, '2').partes;
  await collectOrderPayment({
    ...cobro,
    orderId: mixta.id,
    partes,
    idempotencyKey: randomUUID()
  });
  assert.equal(await prisma.cobro.count({ where: { ordenId: mixta.id } }), 2);
  const avisoSinFoto = await prisma.whatsappSalida.findFirstOrThrow({
    where: { ordenId: mixta.id }
  });
  assert.match(
    avisoSinFoto.texto,
    /Monto transferido: \$3\.00\nSin comprobante adjunto$/
  );

  const token = 'token_de_prueba_para_cobro_sin_papel';
  await crear('con-url', {
    tipoOrden: 'para_llevar',
    creadorRol: 'digital',
    metodoPagoPrevisto: null,
    costoEnvio: null,
    cobroUrl: `https://test.invalid/ordenes/cobrar/${token}`,
    cobroTokenHash: hashPaymentToken(token)
  });
  const compartida = (await listarPorCobrar(ana, null)).ordenes.find(
    o => o.id === 'con-url'
  );
  assert.equal(
    compartida.destinoCobro,
    `/ordenes/cobrar/${token}?origen=lista`
  );
  const previewRoute = load('lib/payment-preview.ts');
  const request = () =>
    new Request('http://test', {
      method: 'POST',
      body: JSON.stringify({ efectivo: '6', expectedRevision: 0 })
    });
  assert.equal(
    (await previewRoute.previewPayment(request(), { id: 'mesa-ajena' })).status,
    404
  );
  assert.equal(
    (await previewRoute.previewPayment(request(), { id: llevar.id })).status,
    200
  );
  assert.equal(
    (await previewRoute.previewPayment(request(), { token })).status,
    200
  );
  actor = { id: 'empleado', nombre: 'Empleado', rol: 'cocina' };
  assert.equal(
    (await previewRoute.previewPayment(request(), { token })).status,
    403
  );
  actor = ana;

  const confirmar = load('app/api/ordenes/[id]/cobrar/route.ts');
  const pagoLlevar = await confirmar.PATCH(
    new Request('http://test', {
      method: 'PATCH',
      body: JSON.stringify({
        partes: presentarCobro(llevar).partesEfectivo,
        expectedRevision: llevar.printRevision,
        idempotencyKey: randomUUID()
      })
    }),
    { params: Promise.resolve({ id: llevar.id }) }
  );
  assert.equal(pagoLlevar.status, 200);
  assert.equal((await pagoLlevar.json()).cobrada, true);
  assert.ok(
    !(await listarPorCobrar(ana, null)).ordenes.some(o => o.id === llevar.id)
  );

  // Saldo, OR de autoría y cursor se ejecutan realmente en PostgreSQL.
  await prisma.orden.createMany({
    data: Array.from({ length: 130 }, (_, i) => ({
      id: `pendiente-${String(i).padStart(3, '0')}`,
      creadorId: 'ana',
      mesero: 'Ana',
      tipoOrden: 'local',
      total: 10,
      estado: 'lista',
      createdAt: new Date(inicio.getTime() + 1)
    }))
  });
  const ids = [];
  let cursor = null;
  do {
    const page = await listarPorCobrar(ana, leerCursor(cursor));
    assert.equal(page.totalPendientes, 133);
    ids.push(...page.ordenes.map(o => o.id));
    cursor = page.siguienteCursor;
  } while (cursor);
  assert.equal(ids.length, 133);
  assert.equal(ids.length, new Set(ids).size);

  await prisma.orden.createMany({
    data: Array.from({ length: 5000 }, (_, i) => ({
      id: `historica-${i}`,
      creadorId: 'digital',
      mesero: 'Digital',
      tipoOrden: 'domicilio',
      metodoPagoPrevisto: 'efectivo',
      total: 18,
      montoPagado: 18,
      cobrada: true,
      estado: 'cobrada',
      createdAt: new Date(inicio.getTime() - 1)
    }))
  });
  await prisma.$executeRawUnsafe(`ANALYZE "${schema}"."Orden"`);
  const plan = await prisma.$queryRawUnsafe(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM "${schema}"."Orden" WHERE NOT anulada AND "tipoOperacion"='VENTA_CLIENTE' AND "empleadoId" IS NULL AND total > "montoPagado" AND estado IN ('pendiente','en_preparacion','lista','entregada','cobrada') AND (("tipoOrden"='local' AND ("creadorId"=$1 OR ("creadorId" IS NULL AND mesero=$2))) OR ("tipoOrden"='domicilio' AND "metodoPagoPrevisto"='efectivo') OR ("tipoOrden"='para_llevar' AND "creadorRol"='digital')) AND "createdAt" >= $3 AND "createdAt" < $4 ORDER BY "createdAt",id LIMIT 51`,
    ana.id,
    ana.nombre,
    inicio,
    fin
  );
  const explanation = plan[0]['QUERY PLAN'][0];

  // El token y la lista comparten la confirmación y la cola de avisos.
  const confirmarQr = load('app/api/cobros/[token]/route.ts');
  for (const mixto of [false, true]) {
    const ordenId = `c${randomUUID().replaceAll('-', '').slice(0, 24)}`;
    const tokenTransferencia = randomUUID();
    const orden = await crear(ordenId, {
      numeroDiario: 42,
      cobroTokenHash: hashPaymentToken(tokenTransferencia)
    });
    const key = `cobros/${ordenId}/${randomUUID()}.jpg`;
    const monto = mixto ? 10 : 18;
    const body = {
      partes: [
        ...(mixto ? [{ metodoPago: 'efectivo', monto: 8 }] : []),
        { metodoPago: 'transferencia', monto, comprobanteTransferenciaKey: key }
      ],
      expectedRevision: orden.printRevision,
      idempotencyKey: randomUUID()
    };
    const pagar = () => {
      const request = new Request('http://test', {
        method: 'PATCH',
        body: JSON.stringify(body)
      });
      return mixto
        ? confirmar.PATCH(request, { params: Promise.resolve({ id: ordenId }) })
        : confirmarQr.PATCH(request, {
            params: Promise.resolve({ token: tokenTransferencia })
          });
    };
    const respuestas = await Promise.all([pagar(), pagar()]);
    assert.deepEqual(
      respuestas.map(r => r.status),
      [200, 200]
    );

    const pago = await prisma.cobro.findFirstOrThrow({
      where: { ordenId, metodoPago: 'transferencia' }
    });
    assert.equal(pago.comprobanteTransferenciaKey, key);
    const avisos = await prisma.whatsappSalida.findMany({ where: { ordenId } });
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].tipo, 'COBRO_TRANSFERENCIA');
    assert.equal(avisos[0].estado, 'PENDIENTE');
    assert.equal(avisos[0].destino, 'pedidos@g.us');
    assert.equal(avisos[0].clave, `transferencia:${pago.id}`);
    assert.equal(
      avisos[0].texto,
      [
        'Transferencia confirmada · Orden #42',
        `Monto transferido: $${monto.toFixed(2)}`,
        `https://bucket.test/${key}?vigencia=86400`
      ].join('\n')
    );
  }

  const digital = { id: 'digital', nombre: 'Digital', rol: 'digital' };
  for (const tipoOrden of ['domicilio', 'para_llevar']) {
    const pedido = {
      tipoOrden,
      nombreCliente: 'Cliente mixto',
      ...(tipoOrden === 'domicilio' && {
        telefonoCliente: '0991234567',
        costoEnvio: 2,
        metodoPagoPrevisto: 'efectivo'
      }),
      items: [{ productoId: 'p', cantidad: 1, nivelPicante: 'leve' }],
      montoTransferenciaInicial: 8,
      transferenciaConfirmada: true,
      claveCreacionMixta: randomUUID()
    };
    const [registro, reintento] = await Promise.all([
      crearOrden(digital, pedido, 'http://localhost/api/ordenes'),
      crearOrden(digital, pedido, 'http://localhost/api/ordenes')
    ]);
    const orden = registro.orden;
    assert.equal(reintento.orden.id, orden.id);
    assert.equal(orden.cobrada, false);
    assert.equal(orden.origenCobro, ORIGEN_TRANSFERENCIA_PARCIAL);
    assert.equal(await prisma.cobro.count({ where: { ordenId: orden.id } }), 1);

    await prisma.orden.update({
      where: { id: orden.id },
      data: { createdAt: new Date(inicio.getTime() - 1000) }
    });
    const listado = await listarPorCobrar(ana, null);
    const pendiente = listado.ordenes.find(({ id }) => id === orden.id);
    assert.ok(pendiente);
    const saldo = Number(orden.total) - 8;
    assert.equal(pendiente.saldoPendiente, saldo);
    assert.equal(
      pendiente.importeEfectivo,
      saldo - (tipoOrden === 'domicilio' ? 2 : 0)
    );

    const baseCobro = {
      orderId: orden.id,
      expectedRevision: orden.printRevision,
      origen: 'lista',
      idempotencyKey: randomUUID(),
      user: ana
    };
    await assert.rejects(
      collectOrderPayment({
        ...baseCobro,
        partes: [{ metodoPago: 'transferencia', monto: saldo }]
      }),
      /se cobra en efectivo/
    );
    const cobrada = await collectOrderPayment({
      ...baseCobro,
      partes: [{ metodoPago: 'efectivo', monto: saldo }]
    });
    assert.equal(cobrada.cobrada, true);
    assert.equal(cobrada.metodoPago, 'mixto');
    assert.equal(Number(cobrada.montoPagado), Number(orden.total));
    assert.equal(await prisma.cobro.count({ where: { ordenId: orden.id } }), 2);
  }

  const { orden: sinStock } = await crearOrden(
    digital,
    {
      tipoOrden: 'para_llevar',
      nombreCliente: 'Pedido sin stock',
      items: [{ productoId: 'p', cantidad: 150, nivelPicante: 'leve' }],
      montoTransferenciaInicial: 8,
      transferenciaConfirmada: true,
      claveCreacionMixta: randomUUID(),
      solicitarAprobacion: true
    },
    'http://localhost/api/ordenes'
  );
  assert.equal(sinStock.estado, 'pendiente_aprobacion_stock');
  actor = { id: 'admin', nombre: 'Admin', rol: 'admin' };
  const rechazar = load('app/api/ordenes/aprobacion/rechazar/route.ts');
  const rechazo = await rechazar.POST(
    new Request('http://test', {
      method: 'POST',
      body: JSON.stringify({ ordenId: sinStock.id, razon: 'Sin stock' })
    })
  );
  assert.equal(rechazo.status, 200);
  const pagosRechazados = await prisma.cobro.findMany({
    where: { ordenId: sinStock.id }
  });
  assert.deepEqual(
    pagosRechazados.map(pago => [pago.estado, Number(pago.monto)]),
    [['REEMBOLSO_PENDIENTE', 8]]
  );

  console.log(
    `PostgreSQL: filtros, permisos, cobro sin impresión, avisos de transferencia, idempotencia, carrera, mixto y paginación OK. Consulta: ${explanation['Execution Time']} ms con 5000 órdenes históricas.`
  );
}
main()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma
      .$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
      .catch(() => {
        console.error(`No se pudo retirar el esquema de pruebas ${schema}`);
        process.exitCode = 1;
      });
    await prisma.$disconnect();
  });
