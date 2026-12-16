/* eslint-disable @typescript-eslint/no-require-imports -- Este arnés usa CommonJS. */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { mock } = require('node:test');
const { LambdaClient } = require('@aws-sdk/client-lambda');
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
  const lecturaTardia = await crear('cobro-lectura-tardia');
  const acto = {
    ...cobro,
    orderId: lecturaTardia.id,
    idempotencyKey: randomUUID()
  };
  let avisarLectura;
  let liberarLectura;
  const llegoALectura = new Promise(resolve => {
    avisarLectura = resolve;
  });
  const lecturaLiberada = new Promise(resolve => {
    liberarLectura = resolve;
  });
  const prismaConLecturaTardia = prisma.$extends({
    query: {
      orden: {
        async findUnique({ args, query }) {
          if (args.where.id === lecturaTardia.id) {
            avisarLectura();
            await lecturaLiberada;
          }
          return query(args);
        }
      }
    }
  });
  const { collectOrderPayment: cobrarConLecturaTardia } = loader(
    prismaConLecturaTardia,
    () => actor
  )('lib/order-payment.ts');
  const atrasado = cobrarConLecturaTardia(acto);
  try {
    await llegoALectura;
    assert.equal((await collectOrderPayment(acto)).cobrada, true);
  } finally {
    liberarLectura();
  }
  assert.equal((await atrasado).cobrada, true);
  assert.equal(
    await prisma.cobro.count({ where: { ordenId: lecturaTardia.id } }),
    1
  );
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
  await prisma.factura.create({
    data: {
      ordenId: sinStock.id,
      ambiente: 'pruebas',
      estab: '001',
      ptoEmi: '002',
      tipoIdentificacion: '05',
      identificacion: '1710034065',
      razonSocial: 'Cliente de pruebas',
      correo: 'pruebas@example.com'
    }
  });
  actor = { id: 'admin', nombre: 'Admin', rol: 'admin' };
  const rechazar = load('app/api/ordenes/aprobacion/rechazar/route.ts');
  const rechazo = await rechazar.POST(
    new Request('http://test', {
      method: 'POST',
      body: JSON.stringify({ ordenId: sinStock.id, razon: 'Sin stock' })
    })
  );
  assert.equal(rechazo.status, 200);
  assert.equal((await rechazo.json()).orden.estado, 'cancelada');
  const facturaRechazada = await prisma.factura.findUniqueOrThrow({
    where: { ordenId: sinStock.id }
  });
  assert.equal(facturaRechazada.estado, 'CANCELADA');
  assert.equal(facturaRechazada.secuencial, null);
  assert.equal(facturaRechazada.anularEnSri, false);
  const pagosRechazados = await prisma.cobro.findMany({
    where: { ordenId: sinStock.id }
  });
  assert.deepEqual(
    pagosRechazados.map(pago => [pago.estado, Number(pago.monto)]),
    [['REEMBOLSO_PENDIENTE', 8]]
  );
  await probarFacturacionAlCobrar(crear);
  await probarBloqueoFiscalCortesia(crear);

  console.log(
    `PostgreSQL: filtros, permisos, cobro sin impresión, avisos de transferencia, idempotencia, carrera, mixto y paginación OK. Consulta: ${explanation['Execution Time']} ms con 5000 órdenes históricas.`
  );
}

async function probarFacturacionAlCobrar(crear) {
  const punto = { ambiente: 'pruebas', estab: '001', ptoEmi: '002' };
  const configuracion = {
    FACTURACION_ENABLED: 'true',
    SRI_AMBIENTE: punto.ambiente,
    SRI_ESTAB: punto.estab,
    SRI_PTO_EMI: punto.ptoEmi,
    SRI_LAMBDA_NOMBRE: 'sri-facturacion-dev',
    SRI_AWS_REGION: 'us-east-1'
  };
  const entornoOriginal = Object.entries(configuracion).map(([clave]) => [
    clave,
    process.env[clave]
  ]);
  const crearConFactura = async (id, cambios = {}) => {
    const orden = await crear(id, cambios);
    await prisma.factura.create({
      data: {
        ordenId: orden.id,
        ...punto,
        tipoIdentificacion: '05',
        identificacion: '1710034065',
        razonSocial: 'Cliente de pruebas',
        correo: 'pruebas@example.com'
      }
    });
    return orden;
  };
  const leerFactura = ordenId =>
    prisma.factura.findUniqueOrThrow({
      where: { ordenId }
    });
  const invocaciones = [];
  const transporte = mock.method(
    LambdaClient.prototype,
    'send',
    async comando => {
      const solicitud = JSON.parse(
        Buffer.from(comando.input.Payload).toString()
      );
      const factura = await prisma.factura.findFirstOrThrow({
        where: { ...punto, secuencial: Number(solicitud.secuencial) },
        include: { orden: { include: { pagos: true } } }
      });
      invocaciones.push({ solicitud, factura });
      if (factura.orden.origenCobro === 'qr')
        throw new Error('Lambda fuera de servicio');
      const total = solicitud.pagos.reduce(
        (suma, pago) => suma + Number(pago.total),
        0
      );
      return {
        StatusCode: 200,
        Payload: Buffer.from(
          JSON.stringify({
            estado: 'AUTORIZADO',
            enviado: false,
            claveAcceso: solicitud.secuencial.padStart(49, '0'),
            fechaAutorizacion: new Date().toISOString(),
            xmlAutorizado: '<autorizacion />',
            importeTotal: total.toFixed(2)
          })
        )
      };
    }
  );

  try {
    Object.assign(process.env, configuracion);
    for (const [origen, estadoFactura, secuencial] of [
      ['lista', 'AUTORIZADA', 1],
      ['qr', 'PENDIENTE', 2]
    ]) {
      const orden = await crearConFactura(`factura-${origen}`);
      const acto = {
        orderId: orden.id,
        partes: presentarCobro(orden).partesEfectivo,
        expectedRevision: orden.printRevision,
        idempotencyKey: randomUUID(),
        origen,
        user: ana
      };
      assert.equal((await collectOrderPayment(acto)).cobrada, true);
      const factura = await leerFactura(orden.id);
      assert.equal(factura.estado, estadoFactura);
      assert.equal(factura.secuencial, secuencial);

      const envio = invocaciones.at(-1);
      assert.equal(envio.factura.orden.id, orden.id);
      assert.equal(envio.factura.estado, 'PENDIENTE');
      assert.equal(envio.factura.orden.cobrada, true);
      assert.equal(envio.factura.orden.pagos.length, 1);
      assert.equal(envio.factura.orden.pagos[0].estado, 'CONFIRMADO');
      assert.deepEqual(envio.solicitud, factura.solicitud);
      assert.deepEqual(envio.solicitud.pagos, [
        { formaPago: '01', total: '16.00' }
      ]);
      assert.equal(factura.correoEstado, 'PENDIENTE');

      assert.equal((await collectOrderPayment(acto)).cobrada, true);
      assert.equal(invocaciones.length, secuencial);
      assert.equal(
        await prisma.cobro.count({ where: { ordenId: orden.id } }),
        1
      );
    }

    await probarOtrosDisparosFiscales(
      crearConFactura,
      leerFactura,
      invocaciones
    );
    const totalInvocaciones = invocaciones.length;
    const sinConfiguracion = await crearConFactura('factura-config-incompleta');
    delete process.env.SRI_AWS_REGION;
    const cobrada = await collectOrderPayment({
      orderId: sinConfiguracion.id,
      partes: presentarCobro(sinConfiguracion).partesEfectivo,
      expectedRevision: sinConfiguracion.printRevision,
      idempotencyKey: randomUUID(),
      origen: 'lista',
      user: ana
    });
    assert.equal(cobrada.cobrada, true);
    const factura = await leerFactura(sinConfiguracion.id);
    assert.equal(factura.estado, 'SOLICITADA');
    assert.equal(factura.secuencial, null);
    assert.equal(invocaciones.length, totalInvocaciones);
    console.log(
      'Facturación en cobros: QR, lista, commit, idempotencia y configuración incompleta OK.'
    );
  } finally {
    transporte.mock.restore();
    for (const [clave, valor] of entornoOriginal) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  }
}

async function probarOtrosDisparosFiscales(
  crearConFactura,
  leerFactura,
  invocaciones
) {
  await prisma.usuario.upsert({
    where: { id: actor.id },
    create: actor,
    update: {}
  });
  const aprobar = load('app/api/ordenes/aprobacion/aprobar/route.ts').POST;
  const rutas = {
    descuento: load('app/api/ordenes/[id]/descuento/route.ts').PATCH,
    items: load('app/api/ordenes/[id]/items/route.ts').PATCH,
    correccion: load('app/api/admin/ordenes/[id]/corregir-cobro/route.ts')
      .PATCH,
    metodo: load('app/api/admin/ordenes/[id]/metodo-pago/route.ts').PATCH,
    anular: load('app/api/ordenes/[id]/anular/route.ts').PATCH
  };
  const request = (method, body) =>
    new Request('http://test', { method, body: JSON.stringify(body) });
  const editar = (ruta, id, body) =>
    rutas[ruta](request('PATCH', body), { params: Promise.resolve({ id }) });
  const local = { tipoOrden: 'local', total: 16, costoEnvio: null };
  const descuentoCompleto = { descuento: { tipo: 'porcentaje', valor: 100 } };
  const autorizada = async (orden, respuesta, formaPago, total, antes) => {
    assert.equal(respuesta.status, 200, await respuesta.text());
    assert.equal(invocaciones.length, antes + 1);
    const envio = invocaciones.at(-1);
    assert.equal(envio.factura.orden.id, orden.id);
    assert.equal(envio.factura.orden.cobrada, true);
    assert.deepEqual(envio.solicitud.pagos, [{ formaPago, total }]);
    assert.equal((await leerFactura(orden.id)).estado, 'AUTORIZADA');
  };

  const porAprobar = await crearConFactura('factura-aprobacion', {
    estado: 'pendiente_aprobacion_stock',
    metodoPagoPrevisto: 'transferencia',
    transferenciaConfirmadaAlCrear: true
  });
  let antes = invocaciones.length;
  await autorizada(
    porAprobar,
    await aprobar(request('POST', { ordenId: porAprobar.id })),
    '20',
    '16.00',
    antes
  );
  assert.equal(invocaciones.at(-1).factura.orden.pagos[0].estado, 'CONFIRMADO');

  const conDescuento = await crearConFactura('factura-descuento', local);
  antes = invocaciones.length;
  await autorizada(
    conDescuento,
    await editar('descuento', conDescuento.id, descuentoCompleto),
    '01',
    '0.00',
    antes
  );

  const conItems = await crearConFactura('factura-items', local);
  const vendido = await prisma.item.findFirstOrThrow({
    where: { ordenId: conItems.id }
  });
  await prisma.item.create({
    data: {
      ordenId: conItems.id,
      productoId: 'p',
      cantidad: 1,
      precioUnitario: 0,
      subtotal: 0,
      esCortesia: true
    }
  });
  antes = invocaciones.length;
  await autorizada(
    conItems,
    await editar('items', conItems.id, {
      items: [{ accion: 'eliminar', itemId: vendido.id }],
      razon: 'Solo queda la cortesía',
      expectedRevision: conItems.printRevision
    }),
    '01',
    '0.00',
    antes
  );
  assert.equal(invocaciones.at(-1).solicitud.lineas[0].descuento, '16.00');

  const qr = await prisma.orden.findUniqueOrThrow({
    where: { id: 'factura-qr' }
  });
  const item = await prisma.item.findFirstOrThrow({
    where: { ordenId: qr.id }
  });
  antes = invocaciones.length;
  for (const [ruta, body] of [
    [
      'items',
      {
        items: [{ accion: 'modificar', itemId: item.id, cantidad: 2 }],
        razon: 'Aumentar cantidad',
        expectedRevision: qr.printRevision
      }
    ],
    ['descuento', descuentoCompleto],
    [
      'correccion',
      { metodoPago: 'transferencia', razon: 'Corrección de prueba' }
    ],
    ['metodo', { metodoPago: 'transferencia' }]
  ]) {
    const respuesta = await editar(ruta, qr.id, body);
    assert.equal(respuesta.status, 409, ruta);
    assert.deepEqual(await respuesta.json(), {
      error: 'La orden tiene factura emitida'
    });
  }

  for (const [ordenId, estado] of [
    [qr.id, 'PENDIENTE'],
    [porAprobar.id, 'AUTORIZADA']
  ]) {
    const respuesta = await editar('anular', ordenId, {
      razon: 'Anulación de prueba'
    });
    assert.equal(respuesta.status, 200, await respuesta.text());
    const factura = await leerFactura(ordenId);
    assert.equal(factura.estado, estado);
    assert.equal(factura.anularEnSri, true);
    const cobro = await prisma.cobro.findFirstOrThrow({ where: { ordenId } });
    assert.equal(cobro.estado, 'REEMBOLSO_PENDIENTE');
  }
  const sinEmitir = await crearConFactura('factura-anulada-sin-emitir', local);
  const respuesta = await editar('anular', sinEmitir.id, {
    razon: 'Anulación de prueba'
  });
  assert.equal(respuesta.status, 200, await respuesta.text());
  assert.equal((await leerFactura(sinEmitir.id)).estado, 'CANCELADA');
  assert.equal(invocaciones.length, antes);
  console.log(
    'Facturación en aprobación, descuento, ítems y anulación del POS OK.'
  );
}

async function probarBloqueoFiscalCortesia(crear) {
  const { POST } = load('app/api/ordenes/[id]/cortesia/route.ts');
  const registrarCortesia = id =>
    POST(
      new Request('http://test', {
        method: 'POST',
        body: JSON.stringify({ productoId: 'p', cantidad: 1 })
      }),
      { params: Promise.resolve({ id }) }
    );
  const obtenerStock = async () =>
    (await prisma.producto.findUniqueOrThrow({ where: { id: 'p' } })).stock;
  const stockInicial = await obtenerStock();
  for (const estado of ['PENDIENTE', 'AUTORIZADA', 'SOLICITADA']) {
    const bloqueada = estado !== 'SOLICITADA';
    const orden = await crear(`cortesia-factura-${estado}`, {
      estado: 'entregada',
      cobrada: bloqueada,
      montoPagado: bloqueada ? 18 : 0
    });
    await prisma.factura.create({
      data: {
        ordenId: orden.id,
        ambiente: 'pruebas',
        estab: '001',
        ptoEmi: '002',
        tipoIdentificacion: '05',
        identificacion: '1710034065',
        razonSocial: 'Cliente de pruebas',
        correo: 'pruebas@example.com',
        estado
      }
    });

    const respuesta = await registrarCortesia(orden.id);
    assert.equal(respuesta.status, bloqueada ? 409 : 200, estado);
    if (bloqueada) {
      assert.deepEqual(await respuesta.json(), {
        error: 'La orden tiene factura emitida'
      });
    }
    assert.equal(
      await prisma.item.count({
        where: { ordenId: orden.id, esCortesia: true }
      }),
      bloqueada ? 0 : 1
    );
    assert.equal(
      await prisma.historialOrden.count({
        where: { ordenId: orden.id, tipoAccion: 'cortesia_aplicada' }
      }),
      bloqueada ? 0 : 1
    );
    assert.equal(await obtenerStock(), stockInicial - (bloqueada ? 0 : 1));
  }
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
