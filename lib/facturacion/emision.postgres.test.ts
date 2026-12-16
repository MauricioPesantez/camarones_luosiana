import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { PrismaClient } from '@prisma/client';
import { register } from 'tsconfig-paths';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { getOrderDateKey } from '../daily-order-number';
import { obtenerFechaEcuador } from '../fecha-ecuador';
import { validarComprador } from './comprador';
import type {
  RespuestaSri,
  SolicitudEmision,
  SolicitudFactura
} from './contrato';

const testUrl = process.env.FACTURACION_TEST_DATABASE_URL;
if (!testUrl) {
  throw new Error(
    'Configura FACTURACION_TEST_DATABASE_URL con una base local de pruebas.'
  );
}
const url = new URL(testUrl);
if (
  !/^postgres(ql)?:$/.test(url.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
  !/^\/[\w]+_test$/.test(url.pathname) ||
  testUrl === process.env.DATABASE_URL
) {
  throw new Error(
    'FACTURACION_TEST_DATABASE_URL debe ser local y apuntar a una base con sufijo _test.'
  );
}

const schema = `facturacion_test_${randomUUID().replaceAll('-', '')}`;
url.searchParams.set('schema', schema);
const prisma = new PrismaClient({
  datasources: { db: { url: url.toString() } }
});
const punto = { ambiente: 'pruebas', estab: '001', ptoEmi: '002' };
const comprador = {
  tipoIdentificacion: '05',
  identificacion: '1710034065',
  razonSocial: 'Comprador de pruebas',
  correo: 'comprador@example.com'
} as const;

async function crearVenta(
  productoId: string,
  variante?: 'cortesia' | 'invalida' | 'sin-cobrar'
) {
  const cortesia = variante === 'cortesia';
  const total = cortesia ? '0.00' : '10.75';
  return prisma.orden.create({
    data: {
      mesero: 'Mesero de pruebas',
      cobrada: variante !== 'sin-cobrar',
      total,
      items: {
        create: {
          productoId,
          cantidad: 1,
          precioUnitario: total,
          subtotal: total,
          esCortesia: cortesia
        }
      },
      pagos:
        cortesia || variante === 'sin-cobrar'
          ? undefined
          : {
              create: {
                metodoPago: 'efectivo',
                monto: variante === 'invalida' ? '10.00' : total,
                montoTotal: total,
                cobradoPorNombre: 'Mesero de pruebas',
                cobradoPorRol: 'mesero',
                origen: 'lista',
                idempotencyKey: randomUUID()
              }
            }
    },
    select: { id: true }
  });
}

async function pruebas() {
  execFileSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    {
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: 'pipe'
    }
  );
  Object.assign(process.env, {
    DATABASE_URL: url.toString(),
    FACTURACION_ENABLED: 'true',
    SRI_LAMBDA_NOMBRE: 'sri-facturacion-dev',
    SRI_AWS_REGION: 'us-east-1',
    SRI_AMBIENTE: punto.ambiente,
    SRI_ESTAB: punto.estab,
    SRI_PTO_EMI: punto.ptoEmi
  });
  const emision = await import('./emision');
  const { facturacionHabilitada } = await import('./lambda');
  const { prepararFacturaAlCobrar, solicitarFactura } = emision;
  const producto = await prisma.producto.create({
    data: { nombre: 'Combo camarón', categoria: 'Combos', precio: '10.75' }
  });
  const leerFactura = (ordenId: string) =>
    prisma.factura.findUniqueOrThrow({ where: { ordenId } });
  const preparar = (id: string) =>
    prisma.$transaction(tx => prepararFacturaAlCobrar(tx, id));
  const solicitar = (id: string) =>
    prisma.$transaction(tx => solicitarFactura(tx, id, comprador, null));

  assert.equal(facturacionHabilitada(), true);
  for (const [variable, invalido] of [
    ['FACTURACION_ENABLED', 'false'],
    ['SRI_AMBIENTE', 'otro'],
    ['SRI_ESTAB', '1'],
    ['SRI_PTO_EMI', '0A2'],
    ['SRI_LAMBDA_NOMBRE', ' '],
    ['SRI_AWS_REGION', ' ']
  ]) {
    const original = process.env[variable];
    process.env[variable] = invalido;
    try {
      assert.equal(facturacionHabilitada(), false, variable);
    } finally {
      process.env[variable] = original;
    }
  }
  const sinConfiguracion = await crearVenta(producto.id, 'sin-cobrar');
  delete process.env.SRI_ESTAB;
  try {
    await prisma.$transaction(async tx => {
      await tx.orden.update({
        where: { id: sinConfiguracion.id },
        data: { cobrada: true }
      });
      assert.equal(
        await solicitarFactura(tx, sinConfiguracion.id, comprador, null),
        null
      );
    });
  } finally {
    process.env.SRI_ESTAB = punto.estab;
  }
  assert.equal(
    (
      await prisma.orden.findUniqueOrThrow({
        where: { id: sinConfiguracion.id }
      })
    ).cobrada,
    true
  );
  assert.equal(
    await prisma.factura.count({ where: { ordenId: sinConfiguracion.id } }),
    0
  );

  const venta = await crearVenta(producto.id);
  assert.equal(await preparar(venta.id), null);
  await prisma.factura.create({
    data: { ordenId: venta.id, ...punto, ...comprador }
  });
  const primeraReserva = await Promise.all([
    preparar(venta.id),
    preparar(venta.id)
  ]);
  const factura = await leerFactura(venta.id);
  assert.deepEqual(primeraReserva.filter(Boolean), [factura.id]);
  assert.equal(factura.estado, 'PENDIENTE');
  assert.equal(factura.secuencial, 1);
  assert.equal(factura.fechaEmision, getOrderDateKey(new Date()));
  assert.match(factura.codigoNumerico ?? '', /^\d{8}$/);
  const solicitud = factura.solicitud as unknown as SolicitudEmision;
  assert.equal(solicitud.secuencial, '000000001');
  assert.equal(solicitud.lineas[0].descripcion, 'Combo camarón');
  assert.deepEqual(solicitud.pagos, [{ formaPago: '01', total: '10.75' }]);
  await prisma.cobro.updateMany({
    where: { ordenId: venta.id },
    data: { metodoPago: 'transferencia' }
  });
  assert.equal(await preparar(venta.id), null);
  assert.deepEqual((await leerFactura(venta.id)).solicitud, solicitud);

  const cortesia = await crearVenta(producto.id, 'cortesia');
  const cortesiaId = await solicitar(cortesia.id);
  const facturaCortesia = await leerFactura(cortesia.id);
  assert.equal(cortesiaId, facturaCortesia.id);
  assert.equal(facturaCortesia.secuencial, 2);
  assert.deepEqual(
    (facturaCortesia.solicitud as unknown as SolicitudEmision).lineas[0],
    {
      codigo: producto.id,
      descripcion: 'Combo camarón',
      cantidad: '1',
      precioUnitario: '10.75',
      descuento: '10.75'
    }
  );

  const invalida = await crearVenta(producto.id, 'invalida');
  assert.equal(await solicitar(invalida.id), null);
  const sinEmitir = await leerFactura(invalida.id);
  assert.equal(sinEmitir.estado, 'NO_EMITIDA');
  assert.equal(sinEmitir.secuencial, null);
  assert.match(sinEmitir.ultimoError ?? '', /cobros confirmados/i);
  const contador = await prisma.secuencialFactura.findUniqueOrThrow({
    where: { ambiente_estab_ptoEmi: punto }
  });
  assert.equal(contador.ultimo, 2);

  const empleado = await prisma.usuario.create({
    data: { nombre: 'Empleado de pruebas', rol: 'mesero' }
  });
  const consumo = await prisma.orden.create({
    data: {
      mesero: empleado.nombre,
      tipoOperacion: 'CONSUMO_EMPLEADO',
      empleadoId: empleado.id,
      empleadoNombre: empleado.nombre,
      consumoRequestId: randomUUID()
    }
  });
  await prisma.factura.create({
    data: { ordenId: consumo.id, ...punto, ...comprador }
  });
  assert.equal(await preparar(consumo.id), null);
  const sinCobrar = await crearVenta(producto.id, 'sin-cobrar');
  assert.equal(await solicitar(sinCobrar.id), null);
  assert.equal(await preparar(sinCobrar.id), null);
  assert.equal((await leerFactura(sinCobrar.id)).estado, 'SOLICITADA');

  await prisma.factura.update({
    where: { id: factura.id },
    data: { estado: 'AUTORIZADA' }
  });
  await assert.rejects(solicitar(venta.id), /estado actual/i);

  const ventaRevertida = await crearVenta(producto.id);
  await assert.rejects(
    prisma.$transaction(async tx => {
      assert.ok(await solicitarFactura(tx, ventaRevertida.id, comprador, null));
      throw new Error('Revertir la transacción de prueba.');
    }),
    /Revertir/
  );
  assert.equal(
    await prisma.factura.count({ where: { ordenId: ventaRevertida.id } }),
    0
  );
  const despuesDeRevertir = await prisma.secuencialFactura.findUniqueOrThrow({
    where: { ambiente_estab_ptoEmi: punto }
  });
  assert.equal(despuesDeRevertir.ultimo, 2);

  const ventasConcurrentes = await Promise.all([
    crearVenta(producto.id),
    crearVenta(producto.id)
  ]);
  const ids = await Promise.all(
    ventasConcurrentes.map(orden => solicitar(orden.id))
  );
  assert.ok(ids.every(Boolean));
  const facturasConcurrentes = await prisma.factura.findMany({
    where: { ordenId: { in: ventasConcurrentes.map(orden => orden.id) } },
    orderBy: { secuencial: 'asc' }
  });
  assert.deepEqual(
    facturasConcurrentes.map(factura => factura.secuencial),
    [3, 4]
  );
  assert.equal(await solicitar(invalida.id), null);
  assert.equal((await leerFactura(invalida.id)).secuencial, null);
  await prisma.cobro.updateMany({
    where: { ordenId: invalida.id },
    data: { monto: '10.75' }
  });
  assert.equal(await solicitar(invalida.id), sinEmitir.id);
  const corregida = await leerFactura(invalida.id);
  assert.equal(corregida.estado, 'PENDIENTE');
  assert.equal(corregida.secuencial, 5);
  assert.equal(corregida.ultimoError, null);
  await pruebasProcesamiento(producto.id, corregida.id, emision);
  await probarAdministracion(producto.id);
}

async function probarAdministracion(productoId: string) {
  const { agregarFacturaDeOrden, listarFacturas } = await import('./admin');
  const { corregirFacturaDevuelta } = await import('./emision');
  const admin = await prisma.usuario.create({
    data: { nombre: 'Admin de facturas', rol: 'admin' }
  });
  const { id } = await crearVenta(productoId);
  const ordenNumero = 9001;
  await prisma.orden.update({
    where: { id },
    data: {
      numeroDiario: ordenNumero,
      fechaCobro: new Date(Date.now() - 86_400_000),
      tipoOrden: 'domicilio',
      metodoPagoPrevisto: 'efectivo',
      costoEnvio: '1.25',
      total: '12.00',
      pagos: {
        updateMany: {
          where: {},
          data: { monto: '12.00', montoTotal: '12.00' }
        }
      }
    }
  });
  await assert.rejects(
    agregarFacturaDeOrden(ordenNumero, comprador, admin.id),
    /No hay una orden cobrada hoy con ese número/
  );
  assert.equal(await prisma.factura.count({ where: { ordenId: id } }), 0);

  await prisma.orden.update({
    where: { id },
    data: { cobrada: false, fechaCobro: null }
  });
  await assert.rejects(
    agregarFacturaDeOrden(ordenNumero, comprador, admin.id),
    /No hay una orden cobrada hoy con ese número/
  );

  await prisma.orden.update({
    where: { id },
    data: { cobrada: true, fechaCobro: new Date() }
  });
  const resultado = await agregarFacturaDeOrden(
    ordenNumero,
    comprador,
    admin.id
  );
  assert.equal(resultado.estado, 'PENDIENTE');
  const buscarFila = async (desde: string | null, atencion = false) =>
    (await listarFacturas(desde, atencion)).find(
      fila => fila.id === resultado.id
    );
  const pendiente = await buscarFila(null);
  assert.equal(pendiente?.importeTotal, '10.75');
  assert.equal(pendiente?.importeEstimado, true);
  assert.equal(pendiente?.xmlDisponible, false);

  const fechaAnterior = new Date(Date.now() - 45 * 86_400_000);
  await prisma.factura.update({
    where: { id: resultado.id },
    data: { createdAt: fechaAnterior }
  });
  assert.equal(await buscarFila(null), undefined);
  assert.ok(await buscarFila(obtenerFechaEcuador(fechaAnterior)));

  const leer = () =>
    prisma.factura.findUniqueOrThrow({ where: { ordenId: id } });
  const claveAcceso = '9'.repeat(49);
  await prisma.factura.update({
    where: { ordenId: id },
    data: {
      estado: 'AUTORIZADA',
      claveAcceso,
      anularEnSri: true,
      importeTotal: '10.70',
      createdAt: new Date()
    }
  });
  const autorizada = await buscarFila(null, true);
  assert.equal(autorizada?.estadoAnulacion, 'Pendiente de anulación fiscal');
  assert.equal(autorizada?.importeTotal, '10.70');
  assert.equal(autorizada?.importeEstimado, false);
  assert.equal(autorizada?.xmlDisponible, true);

  // Una anulación fiscal pendiente no caduca a los 30 días.
  const vieja = await crearVenta(productoId);
  const facturaVieja = await prisma.factura.create({
    data: {
      ordenId: vieja.id,
      ...punto,
      ...comprador,
      secuencial: 987654,
      claveAcceso: '8'.repeat(49),
      estado: 'AUTORIZADA',
      anularEnSri: true,
      anuladaEnSriAt: null,
      createdAt: new Date(Date.now() - 40 * 86_400_000)
    }
  });
  const hay = async (atencion: boolean) =>
    (await listarFacturas(null, atencion)).some(f => f.id === facturaVieja.id);
  assert.equal(await hay(true), true);
  assert.equal(await hay(false), false);
  const nuevoComprador = {
    ...comprador,
    razonSocial: 'Comprador corregido',
    correo: 'corregido@example.com',
    direccion: 'Av. Loja 1-23',
    telefono: '0991234567'
  };
  await assert.rejects(
    corregirFacturaDevuelta(resultado.id, nuevoComprador),
    /devuelta/i
  );

  const devuelta = await prisma.factura.update({
    where: { ordenId: id },
    data: {
      estado: 'DEVUELTA',
      anularEnSri: false,
      ultimoError: 'Datos del comprador inválidos'
    }
  });
  await corregirFacturaDevuelta(devuelta.id, nuevoComprador);
  const actualizada = await leer();
  assert.equal(actualizada.estado, 'PENDIENTE');
  assert.equal(actualizada.secuencial, devuelta.secuencial);
  assert.equal(actualizada.claveAcceso, claveAcceso);
  assert.equal(actualizada.codigoNumerico, devuelta.codigoNumerico);
  assert.equal(actualizada.correo, nuevoComprador.correo);
  assert.equal(actualizada.direccion, nuevoComprador.direccion);
  assert.equal(actualizada.telefono, nuevoComprador.telefono);
  assert.deepEqual(actualizada.solicitud, {
    ...(devuelta.solicitud as SolicitudEmision),
    comprador: nuevoComprador
  });
  await prisma.factura.update({
    where: { ordenId: id },
    data: { estado: 'DEVUELTA' }
  });
  await prisma.orden.update({ where: { id }, data: { anulada: true } });
  await assert.rejects(
    corregirFacturaDevuelta(devuelta.id, comprador),
    /anulada/i
  );
  assert.equal((await leer()).estado, 'DEVUELTA');
}

async function pruebasProcesamiento(
  productoId: string,
  facturaReintentadaId: string,
  emision: typeof import('./emision')
) {
  const { invocarSri, LambdaNoDisponibleError } = await import('./lambda');
  const limpiarAlias = register({
    baseUrl: process.cwd(),
    paths: { '@/*': ['./*'] }
  });
  const { POST } = await import('../../app/api/facturas/barrido/route').finally(
    limpiarAlias
  );
  await prisma.factura.updateMany({
    where: { id: { not: facturaReintentadaId } },
    data: { estado: 'CANCELADA' }
  });
  const crearPendiente = async () => {
    const { id } = await crearVenta(productoId);
    const facturaId = await prisma.$transaction(tx =>
      emision.solicitarFactura(tx, id, comprador, null)
    );
    assert.ok(facturaId);
    return { ordenId: id, facturaId };
  };
  const leer = (id: string) =>
    prisma.factura.findUniqueOrThrow({ where: { id } });
  const envejecer = (id: string, edad = 120_000) =>
    prisma.factura.update({
      where: { id },
      data: { updatedAt: new Date(Date.now() - edad) }
    });
  const xml = '<autorizacion><estado>AUTORIZADO</estado></autorizacion>';
  const autorizacion = (clave = '1'.repeat(49)): RespuestaSri => ({
    estado: 'AUTORIZADO',
    claveAcceso: clave,
    xmlAutorizado: xml,
    fechaAutorizacion: '2026-12-14T10:53:25-05:00',
    importeTotal: '10.75',
    enviado: false
  });
  const enviado: RespuestaSri = { estado: '', enviado: true };
  const peticiones: SolicitudFactura[] = [];
  const plazoLambda = mock.method(AbortSignal, 'timeout');
  let responder: (
    solicitud: SolicitudFactura
  ) => RespuestaSri | Promise<RespuestaSri> = () => autorizacion();
  const transporte = mock.method(
    LambdaClient.prototype,
    'send',
    async (comando: InvokeCommand, opciones: { abortSignal?: AbortSignal }) => {
      assert.equal(comando.input.FunctionName, 'sri-facturacion-dev');
      assert.equal(comando.input.InvocationType, 'RequestResponse');
      assert.ok(opciones.abortSignal);
      const evento = JSON.parse(
        Buffer.from(comando.input.Payload as Uint8Array).toString()
      );
      peticiones.push(evento);
      return {
        StatusCode: 200,
        Payload: Buffer.from(JSON.stringify(await responder(evento)))
      };
    }
  );

  try {
    // El reintento desde NO_EMITIDA culmina en autorización y entrega.
    responder = evento =>
      evento.accion === 'entregar' ? enviado : autorizacion('4'.repeat(49));
    await emision.emitirFactura(facturaReintentadaId);
    const reintentada = await leer(facturaReintentadaId);
    assert.equal(reintentada.estado, 'AUTORIZADA');
    assert.equal(reintentada.secuencial, 5);
    assert.equal(reintentada.ultimoError, null);
    assert.equal(reintentada.xmlAutorizado, xml);
    assert.equal(reintentada.correoEstado, 'ENVIADO');
    assert.deepEqual(
      peticiones.map(({ accion }) => accion),
      ['emitir', 'entregar']
    );
    const solicitudCorregida = peticiones[0];
    assert.ok(solicitudCorregida?.accion === 'emitir');
    assert.equal(solicitudCorregida.secuencial, '000000005');
    assert.deepEqual(solicitudCorregida.pagos, [
      { formaPago: '01', total: '10.75' }
    ]);

    const venta = await crearPendiente();
    await prisma.cobro.updateMany({
      where: { ordenId: venta.ordenId },
      data: { metodoPago: 'transferencia' }
    });
    responder = () => {
      throw new Error('AWS fuera de servicio');
    };
    await assert.rejects(
      invocarSri({ accion: 'ride', xmlAutorizado: xml }, 1000),
      LambdaNoDisponibleError
    );
    peticiones.length = 0;
    await emision.emitirFactura(venta.facturaId);
    let factura = await leer(venta.facturaId);
    assert.equal(factura.estado, 'PENDIENTE');
    assert.equal(factura.intentos, 1);
    assert.equal(factura.reservadaHasta, null);
    assert.deepEqual((peticiones.at(-1) as SolicitudEmision).pagos, [
      { formaPago: '01', total: '10.75' }
    ]);

    const reservaVencida = await emision.reclamarFactura(venta.facturaId);
    assert.ok(reservaVencida);
    assert.equal(await emision.reclamarFactura(venta.facturaId), null);
    await emision.emitirFactura(venta.facturaId);
    assert.equal(peticiones.length, 1);
    await prisma.factura.update({
      where: { id: venta.facturaId },
      data: { reservadaHasta: new Date(0) }
    });
    const reservaActiva = await emision.reclamarFactura(venta.facturaId, 90);
    assert.ok(reservaActiva);
    await emision.liberarFactura(venta.facturaId, reservaVencida);
    assert.deepEqual(
      (await leer(venta.facturaId)).reservadaHasta,
      reservaActiva
    );
    await emision.liberarFactura(venta.facturaId, reservaActiva);

    responder = () => ({ estado: 'EN_PROCESO', enviado: false });
    await emision.emitirFactura(venta.facturaId);
    assert.equal((await leer(venta.facturaId)).estado, 'EN_PROCESO');
    responder = () => {
      throw new Error('Respuesta de autorización perdida');
    };
    await emision.emitirFactura(venta.facturaId);
    assert.equal((await leer(venta.facturaId)).estado, 'EN_PROCESO');
    assert.equal(peticiones.at(-1)?.accion, 'consultar');
    const falloCorreo: RespuestaSri = {
      estado: '',
      enviado: false,
      error: { tipo: 'transitorio', mensaje: 'SMTP ocupado' }
    };
    responder = evento =>
      evento.accion === 'entregar' ? falloCorreo : autorizacion();
    await emision.emitirDespuesDelCommit(venta.facturaId);
    factura = await leer(venta.facturaId);
    assert.equal(factura.estado, 'AUTORIZADA');
    assert.equal(factura.xmlAutorizado, xml);
    assert.equal(factura.correoEstado, 'PENDIENTE');
    assert.equal(factura.correoIntentos, 0);
    assert.equal(peticiones.at(-1)?.accion, 'consultar');
    const plazoCobro = plazoLambda.mock.calls.at(-1)?.arguments[0] ?? 0;
    assert.ok(
      plazoCobro > 8_000 && plazoCobro <= 10_000,
      `plazo del cobro: ${plazoCobro}`
    );
    await emision.entregarFactura(venta.facturaId);
    factura = await leer(venta.facturaId);
    assert.equal(factura.correoEstado, 'FALLIDO');
    assert.equal(factura.correoIntentos, 1);
    assert.equal(factura.correoError, 'SMTP ocupado');
    assert.deepEqual(peticiones.at(-1), {
      accion: 'entregar',
      correo: comprador.correo,
      xmlAutorizado: xml
    });

    for (const estado of ['SOLICITADA', 'NO_EMITIDA'] as const) {
      const pendiente = await crearPendiente();
      await prisma.factura.update({
        where: { id: pendiente.facturaId },
        data: { estado }
      });
      await prisma.$transaction(tx =>
        emision.marcarFacturaPorAnulacion(tx, pendiente.ordenId)
      );
      assert.equal((await leer(pendiente.facturaId)).estado, 'CANCELADA');
    }
    for (const final of ['AUTORIZADO', 'DEVUELTA', 'NO_AUTORIZADO'] as const) {
      const pendiente = await crearPendiente();
      const anteriores: number = peticiones.length;
      responder = async () => {
        await prisma.$transaction(tx =>
          emision.marcarFacturaPorAnulacion(tx, pendiente.ordenId)
        );
        return final === 'AUTORIZADO'
          ? autorizacion('2'.repeat(49))
          : { estado: final, enviado: false };
      };
      await emision.emitirFactura(pendiente.facturaId);
      const actual = await leer(pendiente.facturaId);
      assert.equal(
        actual.estado,
        final === 'AUTORIZADO'
          ? 'AUTORIZADA'
          : final === 'DEVUELTA'
            ? 'DEVUELTA'
            : 'NO_AUTORIZADA'
      );
      assert.equal(actual.anularEnSri, final === 'AUTORIZADO');
      assert.equal(actual.correoIntentos, 0);
      assert.equal(peticiones.length, anteriores + 1);
    }

    const [primera, segunda] = await Promise.all([
      crearPendiente(),
      crearPendiente()
    ]);
    await prisma.$transaction(tx =>
      emision.marcarFacturaPorAnulacion(tx, primera.ordenId)
    );
    await envejecer(primera.facturaId, 180_000);
    await envejecer(segunda.facturaId);
    await envejecer(venta.facturaId);
    responder = evento =>
      evento.accion === 'entregar'
        ? enviado
        : { estado: 'DEVUELTA', enviado: false };

    const token = 'f'.repeat(32);
    process.env.PRINT_AGENT_TOKEN = 'p'.repeat(32);
    delete process.env.FACTURAS_BARRIDO_TOKEN;
    const request = (credencial: string) =>
      new Request('http://localhost/api/facturas/barrido', {
        method: 'POST',
        headers: { authorization: `Bearer ${credencial}` }
      });
    assert.equal(
      (await POST(request(process.env.PRINT_AGENT_TOKEN))).status,
      503
    );
    process.env.FACTURAS_BARRIDO_TOKEN = token;
    assert.equal(
      (await POST(request(process.env.PRINT_AGENT_TOKEN))).status,
      401
    );
    const primeraRespuesta = await POST(request(token));
    assert.equal(primeraRespuesta.status, 200);
    assert.deepEqual(await primeraRespuesta.json(), {
      procesada: primera.facturaId,
      quedan: true
    });
    assert.deepEqual(await emision.barrerUnaFactura(), {
      procesada: segunda.facturaId,
      quedan: true
    });
    assert.deepEqual(await emision.barrerUnaFactura(), {
      procesada: venta.facturaId,
      quedan: false
    });
    factura = await leer(venta.facturaId);
    assert.equal(factura.correoEstado, 'ENVIADO');
    assert.equal(factura.correoIntentos, 2);
    assert.equal(factura.correoError, null);
    assert.ok(factura.correoEnviadoAt);

    const permanente = await crearPendiente();
    responder = evento =>
      evento.accion === 'entregar'
        ? {
            estado: '',
            enviado: false,
            error: { tipo: 'validacion', mensaje: 'Buzón inexistente' }
          }
        : autorizacion('3'.repeat(49));
    await emision.emitirFactura(permanente.facturaId);
    const [plazoEmision, plazoEntrega] = plazoLambda.mock.calls
      .slice(-2)
      .map(llamada => llamada.arguments[0]);
    assert.ok(
      plazoEmision > 23_000 && plazoEmision <= 25_000,
      `plazo de emisión: ${plazoEmision}`
    );
    assert.ok(
      plazoEntrega > 8_000 && plazoEntrega <= 10_000,
      `plazo de entrega: ${plazoEntrega}`
    );
    await envejecer(permanente.facturaId);
    assert.deepEqual(await emision.barrerUnaFactura(), {
      procesada: null,
      quedan: false
    });
    assert.equal((await leer(permanente.facturaId)).correoIntentos, 1);

    await prisma.factura.update({
      where: { id: venta.facturaId },
      data: { correoEstado: 'FALLIDO', correoIntentos: 5 }
    });
    await envejecer(venta.facturaId);
    assert.deepEqual(await emision.barrerUnaFactura(), {
      procesada: null,
      quedan: false
    });
    const previamente = peticiones.length;
    await emision.entregarFactura(venta.facturaId);
    assert.equal(peticiones.length, previamente);

    const otraRama = await crearPendiente();
    await prisma.factura.update({
      where: { id: otraRama.facturaId },
      data: { ambiente: 'produccion' }
    });
    await envejecer(otraRama.facturaId);
    assert.deepEqual(await emision.barrerUnaFactura(), {
      procesada: null,
      quedan: false
    });
    await emision.emitirFactura(otraRama.facturaId);
    assert.equal(peticiones.length, previamente);

    responder = evento =>
      evento.accion === 'entregar' ? enviado : autorizacion('6'.repeat(49));
    await probarSolicitudEnOrden(productoId, emision);
  } finally {
    transporte.mock.restore();
    plazoLambda.mock.restore();
  }
}

async function probarSolicitudEnOrden(
  productoId: string,
  emision: typeof import('./emision')
) {
  const { leerConfiguracionSri } = await import('./lambda');
  const usuario = await prisma.usuario.create({
    data: { nombre: 'Cajero de pruebas', rol: 'mesero' }
  });
  let actor: { id: string; rol: string } | null = null;
  const dependencias: Record<string, unknown> = {
    'next/server': { NextResponse: { json: Response.json } },
    '@/lib/db': { prisma },
    '@/lib/daily-order-number': { getOrderDateKey },
    '@/lib/facturacion/comprador': { validarComprador },
    '@/lib/facturacion/emision': emision,
    '@/lib/facturacion/lambda': { leerConfiguracionSri },
    '@/lib/session': {
      getAuthenticatedUser: async () => actor,
      canCollectPayments: (usuario: { rol: string }) => usuario.rol === 'mesero'
    }
  };
  const ruta = 'app/api/ordenes/[id]/factura/route.ts';
  const js = transpileModule(readFileSync(ruta, 'utf8'), {
    compilerOptions: {
      module: ModuleKind.CommonJS,
      target: ScriptTarget.ES2020
    }
  }).outputText;
  const modulo = { exports: {} };
  new Function('require', 'module', 'exports', js)(
    (nombre: string) => dependencias[nombre],
    modulo,
    modulo.exports
  );
  const handlers =
    modulo.exports as typeof import('../../app/api/ordenes/[id]/factura/route');
  const llamar = (metodo: 'PUT' | 'DELETE', id: string, datos = comprador) =>
    handlers[metodo](
      new Request('http://localhost/api/ordenes/orden/factura', {
        method: metodo,
        body: metodo === 'PUT' ? JSON.stringify(datos) : undefined
      }),
      { params: Promise.resolve({ id }) }
    );
  const sinCobrar = await crearVenta(productoId, 'sin-cobrar');
  assert.equal((await llamar('PUT', sinCobrar.id)).status, 401);
  actor = { ...usuario, rol: 'cocina' };
  assert.equal((await llamar('PUT', sinCobrar.id)).status, 403);
  actor = usuario;
  assert.deepEqual(await (await llamar('PUT', sinCobrar.id)).json(), {
    estado: 'SOLICITADA'
  });
  assert.equal((await llamar('DELETE', sinCobrar.id)).status, 200);
  assert.equal(
    await prisma.factura.count({ where: { ordenId: sinCobrar.id } }),
    0
  );

  const cobrada = await crearVenta(productoId);
  await prisma.orden.update({
    where: { id: cobrada.id },
    data: { fechaCobro: new Date(Date.now() - 24 * 60 * 60 * 1000) }
  });
  const anterior = await llamar('PUT', cobrada.id);
  assert.equal(anterior.status, 409);
  assert.deepEqual(await anterior.json(), {
    error: 'Solo se factura el mismo día del cobro'
  });
  assert.equal(
    await prisma.factura.count({ where: { ordenId: cobrada.id } }),
    0
  );

  await prisma.orden.update({
    where: { id: cobrada.id },
    data: { fechaCobro: new Date() }
  });
  assert.deepEqual(await (await llamar('PUT', cobrada.id)).json(), {
    estado: 'PENDIENTE'
  });
  const factura = await prisma.factura.findUniqueOrThrow({
    where: { ordenId: cobrada.id }
  });
  assert.equal(factura.estado, 'AUTORIZADA');
  assert.equal(factura.correoEstado, 'PENDIENTE');
  assert.equal((await emision.barrerUnaFactura()).procesada, factura.id);
  assert.equal(
    (await prisma.factura.findUniqueOrThrow({ where: { id: factura.id } }))
      .correoEstado,
    'ENVIADO'
  );
  assert.equal(factura.solicitadaPorId, usuario.id);
  assert.equal((await llamar('PUT', cobrada.id)).status, 409);
  assert.equal((await llamar('DELETE', cobrada.id)).status, 409);
}

pruebas()
  .then(() => {
    console.log('emision.postgres.test.ts OK');
  })
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await prisma.$executeRawUnsafe(
        `DROP SCHEMA IF EXISTS "${schema}" CASCADE`
      );
    } finally {
      await prisma.$disconnect();
      const { prisma: clientePos } = await import('../db');
      await clientePos.$disconnect();
    }
  });
