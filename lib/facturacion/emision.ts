import { randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getOrderDateKey } from '../daily-order-number';
import { prisma } from '../db';
import { validarComprador } from './comprador';
import type {
  CompradorFactura,
  ErrorLambda,
  RespuestaSri,
  SolicitudEmision
} from './contrato';
import { accionSri, cambiosPorRespuesta } from './estado';
import {
  invocarSri,
  LambdaNoDisponibleError,
  leerConfiguracionSri
} from './lambda';
import { armarSolicitudFactura, SolicitudInvalidaError } from './solicitud';

const ESPERA_REINTENTO_MS = 60_000;
const INVOCACION_COBRO_MS = 10_000;
const INVOCACION_EMISION_MS = 25_000;
const INVOCACION_ENTREGA_MS = 10_000;
const MAX_INTENTOS_CORREO = 5;
const CORREO_PERMANENTE = 'Revisión requerida. ';
const ESTADOS_EMISION = ['PENDIENTE', 'EN_PROCESO'];
const FILTRO_ENTREGA: Prisma.FacturaWhereInput = {
  estado: 'AUTORIZADA',
  anularEnSri: false,
  anuladaEnSriAt: null,
  orden: { anulada: false, estado: { not: 'cancelada' } },
  xmlAutorizado: { not: null },
  NOT: { xmlAutorizado: '' }
};
const FILTRO_CORREO: Prisma.FacturaWhereInput = {
  ...FILTRO_ENTREGA,
  correoEstado: { in: ['PENDIENTE', 'FALLIDO'] },
  correoIntentos: { lt: MAX_INTENTOS_CORREO }
};

export class FacturaAdminError extends Error {
  constructor(
    mensaje: string,
    readonly status = 409
  ) {
    super(mensaje);
  }
}

export async function solicitarFactura(
  tx: Prisma.TransactionClient,
  ordenId: string,
  comprador: CompradorFactura,
  usuarioId: string | null
): Promise<string | null> {
  const configuracion = leerConfiguracionSri();
  if (!configuracion) return null;
  const { ambiente, estab, ptoEmi } = configuracion;
  const validacion = validarComprador(comprador);
  if (!validacion.ok) throw new SolicitudInvalidaError(validacion.error);

  // Serializa la solicitud con el cobro que actualiza esta misma orden.
  await tx.$queryRaw`SELECT "id" FROM "Orden" WHERE "id" = ${ordenId} FOR UPDATE`;
  const orden = await tx.orden.findUnique({
    where: { id: ordenId },
    select: {
      anulada: true,
      tipoOperacion: true,
      cobrada: true,
      factura: { select: { id: true } }
    }
  });
  if (!orden || orden.anulada || orden.tipoOperacion !== 'VENTA_CLIENTE')
    return null;

  const datos = {
    ...validacion.comprador,
    solicitadaPorId: usuarioId,
    estado: 'SOLICITADA',
    ultimoError: null
  };
  if (orden.factura) {
    const resultado = await tx.factura.updateMany({
      where: {
        id: orden.factura.id,
        ambiente,
        estado: { in: ['SOLICITADA', 'NO_EMITIDA'] },
        secuencial: null,
        claveAcceso: null
      },
      data: datos
    });
    if (!resultado.count)
      throw new Error('La factura no se puede solicitar en su estado actual.');
  } else {
    await tx.factura.create({
      data: { ambiente, estab, ptoEmi, ...datos, ordenId }
    });
  }

  return orden.cobrada ? prepararFacturaAlCobrar(tx, ordenId) : null;
}

export async function prepararFacturaAlCobrar(
  tx: Prisma.TransactionClient,
  ordenId: string
): Promise<string | null> {
  const configuracion = leerConfiguracionSri();
  if (!configuracion) return null;
  const [reserva] = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Factura" WHERE "ordenId" = ${ordenId}
      AND "estado" = 'SOLICITADA' AND "ambiente" = ${configuracion.ambiente}
      AND "secuencial" IS NULL AND "claveAcceso" IS NULL
    FOR UPDATE
  `;
  if (!reserva) return null;

  const factura = await tx.factura.findUniqueOrThrow({
    where: { id: reserva.id },
    include: {
      orden: {
        include: {
          items: {
            include: { producto: { select: { nombre: true, precio: true } } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
          },
          pagos: { where: { estado: 'CONFIRMADO' } }
        }
      }
    }
  });
  const { orden, ambiente, estab, ptoEmi } = factura;
  if (
    !orden.cobrada ||
    orden.anulada ||
    orden.tipoOperacion !== 'VENTA_CLIENTE'
  )
    return null;

  const fechaEmision = getOrderDateKey(new Date());
  const codigoNumerico = String(randomInt(100_000_000)).padStart(8, '0');
  let solicitud: SolicitudEmision;
  try {
    const validacion = validarComprador(factura);
    if (!validacion.ok) throw new SolicitudInvalidaError(validacion.error);

    solicitud = armarSolicitudFactura(
      {
        numeroDiario: orden.numeroDiario,
        tipoOrden: orden.tipoOrden,
        total: orden.total.toString(),
        descuento: orden.descuento.toString(),
        costoEnvio: orden.costoEnvio?.toString() ?? null,
        recargo: orden.recargo?.toString() ?? null,
        metodoPagoPrevisto: orden.metodoPagoPrevisto,
        items: orden.items.map(item => ({
          productoId: item.productoId,
          nombre: item.nombreProducto || item.producto.nombre,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario.toString(),
          precioCarta: (item.precioCarta ?? item.producto.precio).toString(),
          esCortesia: item.esCortesia
        })),
        cobros: orden.pagos.map(pago => ({
          metodoPago: pago.metodoPago,
          monto: pago.monto.toString(),
          estado: pago.estado
        }))
      },
      {
        estab,
        ptoEmi,
        secuencial: 1,
        fechaEmision,
        codigoNumerico,
        comprador: validacion.comprador
      }
    );
  } catch (error) {
    if (!(error instanceof SolicitudInvalidaError)) throw error;
    await tx.factura.update({
      where: { id: factura.id },
      data: { estado: 'NO_EMITIDA', ultimoError: error.message }
    });
    return null;
  }

  // ON CONFLICT incrementa el contador de forma atómica incluso al crear el primer secuencial.
  const [contador] = await tx.$queryRaw<{ ultimo: number }[]>`
    INSERT INTO "SecuencialFactura" ("ambiente", "estab", "ptoEmi", "ultimo", "updatedAt")
    VALUES (${ambiente}, ${estab}, ${ptoEmi}, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("ambiente", "estab", "ptoEmi") DO UPDATE
    SET "ultimo" = "SecuencialFactura"."ultimo" + 1, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "SecuencialFactura"."ultimo" < 999999999
    RETURNING "ultimo"
  `;
  if (!contador) {
    await tx.factura.update({
      where: { id: factura.id },
      data: {
        estado: 'NO_EMITIDA',
        ultimoError: 'Se agotaron los secuenciales del punto de emisión.'
      }
    });
    return null;
  }

  await tx.factura.update({
    where: { id: factura.id },
    data: {
      estado: 'PENDIENTE',
      secuencial: contador.ultimo,
      codigoNumerico,
      fechaEmision,
      solicitud: {
        ...solicitud,
        secuencial: String(contador.ultimo).padStart(9, '0')
      },
      ultimoError: null
    }
  });
  return factura.id;
}

export async function marcarFacturaPorAnulacion(
  tx: Prisma.TransactionClient,
  ordenId: string
): Promise<void> {
  await tx.factura.updateMany({
    where: { ordenId, estado: { in: ['SOLICITADA', 'NO_EMITIDA'] } },
    data: { estado: 'CANCELADA' }
  });
  await tx.factura.updateMany({
    where: { ordenId, estado: { in: [...ESTADOS_EMISION, 'AUTORIZADA'] } },
    data: { anularEnSri: true }
  });
}

function reservaDisponible(ahora: Date): Prisma.FacturaWhereInput {
  return { OR: [{ reservadaHasta: null }, { reservadaHasta: { lte: ahora } }] };
}

export async function reclamarFactura(
  facturaId: string,
  segundos = 60,
  filtro: Prisma.FacturaWhereInput = {}
): Promise<Date | null> {
  const ahora = new Date();
  const reservadaHasta = new Date(ahora.getTime() + segundos * 1000);
  const { count } = await prisma.factura.updateMany({
    where: { id: facturaId, AND: [filtro, reservaDisponible(ahora)] },
    data: { reservadaHasta }
  });
  return count === 1 ? reservadaHasta : null;
}

export async function liberarFactura(
  facturaId: string,
  reservadaHasta: Date
): Promise<void> {
  await prisma.factura.updateMany({
    where: { id: facturaId, reservadaHasta },
    data: { reservadaHasta: null }
  });
}

async function conReserva(
  facturaId: string,
  filtro: Prisma.FacturaWhereInput,
  plazo: number,
  trabajo: (reserva: Date) => Promise<void>
): Promise<boolean> {
  const configuracion = leerConfiguracionSri();
  const tiempo = plazo - Date.now();
  if (!configuracion || tiempo <= 0) return false;
  const reserva = await reclamarFactura(
    facturaId,
    Math.max(60, Math.ceil(tiempo / 1000) + 5),
    {
      AND: [{ ambiente: configuracion.ambiente }, filtro]
    }
  );
  if (!reserva) return false;

  try {
    await trabajo(reserva);
  } finally {
    await liberarFactura(facturaId, reserva);
  }
  return true;
}

function solicitudCongelada(
  valor: Prisma.JsonValue
): valor is SolicitudEmision {
  return (
    valor !== null &&
    typeof valor === 'object' &&
    !Array.isArray(valor) &&
    (valor.accion === 'emitir' || valor.accion === 'consultar') &&
    typeof valor.secuencial === 'string' &&
    Array.isArray(valor.lineas) &&
    Array.isArray(valor.pagos) &&
    typeof valor.comprador === 'object' &&
    valor.comprador !== null
  );
}

function verificarAmbiente(ambiente: string) {
  const configuracion = leerConfiguracionSri();
  if (!configuracion)
    throw new FacturaAdminError(
      'La facturación electrónica no está disponible'
    );
  if (ambiente !== configuracion.ambiente)
    throw new FacturaAdminError('La factura pertenece a otro ambiente');
}

async function bloquearOrdenDeFactura(
  tx: Prisma.TransactionClient,
  id: string
) {
  await tx.$queryRaw`
    SELECT o."id" FROM "Orden" o JOIN "Factura" f ON f."ordenId" = o."id"
    WHERE f."id" = ${id} FOR UPDATE OF o
  `;
  const factura = await tx.factura.findUnique({
    where: { id },
    include: {
      orden: { select: { anulada: true, estado: true, cobrada: true } }
    }
  });
  if (!factura) throw new FacturaAdminError('Factura no encontrada', 404);
  verificarAmbiente(factura.ambiente);
  return factura;
}

export async function corregirFacturaDevuelta(
  id: string,
  comprador: CompradorFactura
): Promise<void> {
  const validacion = validarComprador(comprador);
  if (!validacion.ok) throw new FacturaAdminError(validacion.error, 400);

  await prisma.$transaction(async tx => {
    const factura = await bloquearOrdenDeFactura(tx, id);
    if (factura.orden.anulada || factura.orden.estado === 'cancelada')
      throw new FacturaAdminError('La orden está anulada o cancelada');
    if (factura.estado !== 'DEVUELTA')
      throw new FacturaAdminError(
        'Solo se puede corregir una factura devuelta'
      );
    if (!solicitudCongelada(factura.solicitud))
      throw new FacturaAdminError('Falta la solicitud fiscal de la factura');
    const { count } = await tx.factura.updateMany({
      where: { id, estado: 'DEVUELTA', ...reservaDisponible(new Date()) },
      data: {
        ...validacion.comprador,
        solicitud: { ...factura.solicitud, comprador: validacion.comprador },
        estado: 'PENDIENTE',
        ultimoError: null
      }
    });
    if (!count) throw new FacturaAdminError('La factura se está procesando');
  });
}

export async function prepararReintentoFactura(
  id: string,
  usuarioId: string
): Promise<string | null> {
  return prisma.$transaction(async tx => {
    const factura = await bloquearOrdenDeFactura(tx, id);
    if (accionSri(factura.estado)) return id;
    if (factura.estado !== 'NO_EMITIDA')
      throw new FacturaAdminError(
        'La factura no se puede reintentar en su estado actual'
      );
    if (
      factura.orden.anulada ||
      factura.orden.estado === 'cancelada' ||
      !factura.orden.cobrada ||
      factura.secuencial !== null ||
      factura.claveAcceso !== null
    )
      throw new FacturaAdminError('La orden no permite preparar otra emisión');
    const validacion = validarComprador(factura);
    if (!validacion.ok) throw new FacturaAdminError(validacion.error);
    return solicitarFactura(
      tx,
      factura.ordenId,
      validacion.comprador,
      usuarioId
    );
  });
}

function falloDeInvocacion(error: unknown): ErrorLambda {
  return {
    tipo: 'transitorio',
    mensaje:
      error instanceof LambdaNoDisponibleError
        ? error.message
        : 'No se pudo procesar la solicitud en la Lambda de facturación.'
  };
}

async function procesarEmision(
  facturaId: string,
  plazo: number,
  filtro: Prisma.FacturaWhereInput = { estado: { in: ESTADOS_EMISION } }
): Promise<{ procesada: boolean; autorizada: boolean }> {
  let autorizada = false;
  const procesada = await conReserva(
    facturaId,
    filtro,
    plazo,
    async reservadaHasta => {
      const donde = { id: facturaId, reservadaHasta };
      const factura = await prisma.factura.findFirst({ where: donde });
      const accion = factura && accionSri(factura.estado);
      if (!factura || !accion) return;
      if (!solicitudCongelada(factura.solicitud)) {
        await prisma.factura.updateMany({
          where: donde,
          data: {
            ultimoError:
              'Falta una solicitud fiscal guardada para esta factura.'
          }
        });
        return;
      }

      const inicio = await prisma.factura.updateMany({
        where: { ...donde, estado: factura.estado },
        data: { intentos: { increment: 1 } }
      });
      if (!inicio.count) return;

      let respuesta: RespuestaSri;
      try {
        const restante = plazo - Date.now();
        if (restante <= 0) return;
        respuesta = await invocarSri(
          { ...factura.solicitud, accion },
          restante
        );
      } catch (error) {
        respuesta = {
          estado: '',
          enviado: false,
          error: falloDeInvocacion(error)
        };
      }

      const cambios = cambiosPorRespuesta(factura.estado, respuesta);
      const resultado = await prisma.factura.updateMany({
        where: { ...donde, estado: factura.estado },
        data: {
          ...cambios,
          ...(['DEVUELTA', 'NO_AUTORIZADA'].includes(cambios.estado) && {
            anularEnSri: false
          })
        }
      });
      autorizada = resultado.count === 1 && cambios.estado === 'AUTORIZADA';
    }
  );

  return { procesada, autorizada };
}

async function procesarEmisionYEntrega(
  facturaId: string,
  plazo: number,
  filtro?: Prisma.FacturaWhereInput
): Promise<boolean> {
  const { procesada, autorizada } = await procesarEmision(
    facturaId,
    plazo,
    filtro
  );
  if (autorizada)
    await procesarEntrega(facturaId, Date.now() + INVOCACION_ENTREGA_MS);
  return procesada;
}

async function procesarEntrega(
  facturaId: string,
  plazo: number,
  filtro: Prisma.FacturaWhereInput = FILTRO_CORREO,
  manual = false
): Promise<boolean> {
  return conReserva(facturaId, filtro, plazo, async reservadaHasta => {
    const donde = { id: facturaId, reservadaHasta };
    const factura = await prisma.factura.findFirst({ where: donde });
    if (!factura?.xmlAutorizado || plazo <= Date.now()) return;

    const inicio = await prisma.factura.updateMany({
      where: { ...donde, AND: [manual ? FILTRO_ENTREGA : FILTRO_CORREO] },
      data: { correoIntentos: manual ? 1 : { increment: 1 } }
    });
    if (!inicio.count) return;

    let fallo: ErrorLambda | undefined;
    try {
      const restante = plazo - Date.now();
      if (restante <= 0) return;
      const respuesta = await invocarSri(
        {
          accion: 'entregar',
          correo: factura.correo,
          xmlAutorizado: factura.xmlAutorizado
        },
        restante
      );
      fallo = respuesta.error;
      if (!fallo && !respuesta.enviado) {
        fallo = {
          tipo: 'transitorio',
          mensaje: 'La Lambda no confirmó el envío del correo.'
        };
      }
    } catch (error) {
      fallo = falloDeInvocacion(error);
    }

    await prisma.factura.updateMany({
      where: donde,
      data: fallo
        ? {
            correoEstado: 'FALLIDO',
            correoError:
              fallo.tipo === 'transitorio'
                ? fallo.mensaje
                : CORREO_PERMANENTE + fallo.mensaje
          }
        : {
            correoEstado: 'ENVIADO',
            correoEnviadoAt: new Date(),
            correoError: null
          }
    });
  });
}

function registrarFallo(facturaId: string, error: unknown) {
  console.error('Error al procesar la factura', {
    facturaId,
    error: error instanceof Error ? error.name : 'Error desconocido'
  });
}

export async function emitirFactura(
  facturaId: string,
  timeoutMs = INVOCACION_EMISION_MS
): Promise<void> {
  try {
    await procesarEmisionYEntrega(facturaId, Date.now() + timeoutMs);
  } catch (error) {
    registrarFallo(facturaId, error);
  }
}

export async function entregarFactura(facturaId: string): Promise<void> {
  try {
    await procesarEntrega(facturaId, Date.now() + INVOCACION_ENTREGA_MS);
  } catch (error) {
    registrarFallo(facturaId, error);
  }
}

export async function reenviarCorreoFactura(id: string): Promise<void> {
  const factura = await prisma.factura.findUnique({
    where: { id },
    select: { ambiente: true }
  });
  if (!factura) throw new FacturaAdminError('Factura no encontrada', 404);
  verificarAmbiente(factura.ambiente);
  const procesada = await procesarEntrega(
    id,
    Date.now() + INVOCACION_ENTREGA_MS,
    FILTRO_ENTREGA,
    true
  );
  if (!procesada)
    throw new FacturaAdminError(
      'La factura no está disponible para reenviar el correo'
    );
}

export async function emitirDespuesDelCommit(
  facturaId: string | null
): Promise<void> {
  if (!facturaId) return;
  try {
    await procesarEmision(facturaId, Date.now() + INVOCACION_COBRO_MS);
  } catch (error) {
    registrarFallo(facturaId, error);
  }
}

function filtrosBarrido(ahora: Date) {
  const limite = new Date(ahora.getTime() - ESPERA_REINTENTO_MS);
  return {
    emision: { estado: { in: ESTADOS_EMISION }, updatedAt: { lte: limite } },
    correo: {
      AND: [
        FILTRO_CORREO,
        {
          OR: [
            { correoEstado: 'PENDIENTE' },
            {
              correoEstado: 'FALLIDO',
              updatedAt: { lte: limite },
              OR: [
                { correoError: null },
                { correoError: { not: { startsWith: CORREO_PERMANENTE } } }
              ]
            }
          ]
        }
      ]
    }
  } satisfies Record<string, Prisma.FacturaWhereInput>;
}

async function buscarParaBarrido(ahora: Date, ambiente: string) {
  const filtros = filtrosBarrido(ahora);
  const disponible = {
    ambiente,
    ...reservaDisponible(ahora)
  };
  const orden: Prisma.FacturaOrderByWithRelationInput[] = [
    { updatedAt: 'asc' },
    { id: 'asc' }
  ];
  const buscar = (filtro: Prisma.FacturaWhereInput) =>
    prisma.factura.findFirst({
      where: { AND: [disponible, filtro] },
      orderBy: orden,
      select: { id: true }
    });
  const factura = await buscar(filtros.emision);
  if (factura)
    return {
      ...factura,
      filtro: filtros.emision,
      procesar: procesarEmisionYEntrega,
      timeoutMs: INVOCACION_EMISION_MS
    };
  const correo = await buscar(filtros.correo);
  return (
    correo && {
      ...correo,
      filtro: filtros.correo,
      procesar: procesarEntrega,
      timeoutMs: INVOCACION_ENTREGA_MS
    }
  );
}

export async function barrerUnaFactura(): Promise<{
  procesada: string | null;
  quedan: boolean;
}> {
  const configuracion = leerConfiguracionSri();
  if (!configuracion) {
    return { procesada: null, quedan: false };
  }
  const ahora = new Date();
  const pendiente = await buscarParaBarrido(ahora, configuracion.ambiente);
  if (!pendiente) return { procesada: null, quedan: false };
  const procesada = await pendiente.procesar(
    pendiente.id,
    Date.now() + pendiente.timeoutMs,
    pendiente.filtro
  );
  return {
    procesada: procesada ? pendiente.id : null,
    quedan: Boolean(await buscarParaBarrido(new Date(), configuracion.ambiente))
  };
}
