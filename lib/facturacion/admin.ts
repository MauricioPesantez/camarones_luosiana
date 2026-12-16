import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import {
  moverFecha,
  obtenerFechaEcuador,
  obtenerRangoEcuador
} from '../fecha-ecuador';
import type { CompradorFactura } from './contrato';
import { FacturaAdminError, solicitarFactura } from './emision';
import { accionSri } from './estado';
import { leerConfiguracionSri } from './lambda';

export type AccionFacturaAdmin =
  'reintentar' | 'reenviarCorreo' | 'corregir' | 'marcarAnulada';

const ESTADOS_ATENCION = [
  'NO_EMITIDA',
  'DEVUELTA',
  'NO_AUTORIZADA',
  'DISCREPANCIA'
];
const SIN_ORDEN_COBRADA_HOY = 'No hay una orden cobrada hoy con ese número';

export async function listarFacturas(desde: string | null, atencion: boolean) {
  // Sin fecha, "requieren atención" no se limita por antigüedad: las pendientes no caducan.
  const inicio =
    desde || (atencion ? null : moverFecha(obtenerFechaEcuador(), -29));
  const rango = inicio ? obtenerRangoEcuador(inicio) : null;
  if (inicio && !rango) throw new FacturaAdminError('Fecha inválida', 400);

  const ambiente = leerConfiguracionSri()?.ambiente;
  const filtro: Prisma.FacturaWhereInput = {
    ...(rango && { createdAt: { gte: rango.inicio } }),
    ...(atencion && {
      OR: [
        { estado: { in: ESTADOS_ATENCION } },
        { anularEnSri: true, anuladaEnSriAt: null },
        {
          estado: 'AUTORIZADA',
          correoEstado: 'FALLIDO',
          anularEnSri: false,
          anuladaEnSriAt: null
        }
      ]
    })
  };
  const facturas = await prisma.factura.findMany({
    where: filtro,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      ambiente: true,
      estab: true,
      ptoEmi: true,
      secuencial: true,
      claveAcceso: true,
      tipoIdentificacion: true,
      identificacion: true,
      razonSocial: true,
      correo: true,
      direccion: true,
      telefono: true,
      importeTotal: true,
      estado: true,
      correoEstado: true,
      correoError: true,
      anularEnSri: true,
      anuladaEnSriAt: true,
      ultimoError: true,
      createdAt: true,
      orden: {
        select: {
          numeroDiario: true,
          total: true,
          tipoOrden: true,
          costoEnvio: true,
          anulada: true,
          estado: true,
          cobrada: true
        }
      }
    }
  });

  return facturas.map(factura => {
    const acciones: AccionFacturaAdmin[] = [];
    const autorizada = factura.estado === 'AUTORIZADA';
    const anulada =
      factura.orden.anulada || factura.orden.estado === 'cancelada';
    const puedeInvocar = ambiente === factura.ambiente;
    const anulacionPendiente =
      autorizada && factura.anularEnSri && !factura.anuladaEnSriAt;
    const envio =
      factura.orden.tipoOrden === 'domicilio' ? factura.orden.costoEnvio : null;
    const importe =
      factura.importeTotal ?? factura.orden.total.minus(envio ?? 0);
    if (puedeInvocar) {
      if (
        accionSri(factura.estado) ||
        (factura.estado === 'NO_EMITIDA' &&
          !anulada &&
          factura.orden.cobrada &&
          factura.secuencial === null &&
          factura.claveAcceso === null)
      )
        acciones.push('reintentar');
      if (factura.estado === 'DEVUELTA' && !anulada) acciones.push('corregir');
      if (
        autorizada &&
        !anulada &&
        !factura.anularEnSri &&
        !factura.anuladaEnSriAt
      )
        acciones.push('reenviarCorreo');
    }
    if (anulacionPendiente) acciones.push('marcarAnulada');

    return {
      id: factura.id,
      numero:
        factura.secuencial === null
          ? null
          : `${factura.estab}-${factura.ptoEmi}-${String(factura.secuencial).padStart(9, '0')}`,
      ordenNumero: factura.orden.numeroDiario,
      comprador: {
        tipoIdentificacion:
          factura.tipoIdentificacion as CompradorFactura['tipoIdentificacion'],
        identificacion: factura.identificacion,
        razonSocial: factura.razonSocial,
        correo: factura.correo,
        direccion: factura.direccion,
        telefono: factura.telefono
      },
      ambiente: factura.ambiente,
      importeTotal: importe.toFixed(2),
      importeEstimado: factura.importeTotal === null,
      estado: factura.estado,
      correoEstado: factura.correoEstado,
      correoError: factura.correoError,
      anularEnSri: factura.anularEnSri,
      estadoAnulacion: factura.anuladaEnSriAt
        ? 'Anulada en SRI'
        : anulacionPendiente
          ? 'Pendiente de anulación fiscal'
          : null,
      ultimoError: factura.ultimoError,
      createdAt: factura.createdAt.toISOString(),
      acciones,
      xmlDisponible: autorizada,
      rideDisponible: autorizada && puedeInvocar
    };
  });
}

export type FacturaAdminFila = Awaited<
  ReturnType<typeof listarFacturas>
>[number];

export async function agregarFacturaDeOrden(
  ordenNumero: number,
  comprador: CompradorFactura,
  usuarioId: string
) {
  if (!leerConfiguracionSri())
    throw new FacturaAdminError(
      'La facturación electrónica no está disponible'
    );
  const hoy = obtenerFechaEcuador();
  const rango = obtenerRangoEcuador(hoy)!;
  return prisma.$transaction(async tx => {
    const candidatas = await tx.orden.findMany({
      where: {
        numeroDiario: ordenNumero,
        tipoOperacion: 'VENTA_CLIENTE',
        empleadoId: null,
        cobrada: true,
        fechaCobro: { gte: rango.inicio, lt: rango.fin },
        anulada: false,
        estado: { not: 'cancelada' }
      },
      select: { id: true },
      take: 2
    });
    if (candidatas.length > 1)
      throw new FacturaAdminError(
        'Hay más de una orden cobrada hoy con ese número'
      );
    const ordenId = candidatas[0]?.id;
    if (!ordenId) throw new FacturaAdminError(SIN_ORDEN_COBRADA_HOY);
    await tx.$queryRaw`SELECT "id" FROM "Orden" WHERE "id" = ${ordenId} FOR UPDATE`;
    const orden = await tx.orden.findUniqueOrThrow({
      where: { id: ordenId },
      select: {
        fechaCobro: true,
        cobrada: true,
        anulada: true,
        estado: true,
        tipoOperacion: true,
        empleadoId: true,
        factura: { select: { id: true } }
      }
    });
    if (
      !orden.cobrada ||
      !orden.fechaCobro ||
      obtenerFechaEcuador(orden.fechaCobro) !== obtenerFechaEcuador()
    )
      throw new FacturaAdminError(SIN_ORDEN_COBRADA_HOY);
    if (
      orden.anulada ||
      orden.estado === 'cancelada' ||
      orden.tipoOperacion !== 'VENTA_CLIENTE' ||
      orden.empleadoId
    )
      throw new FacturaAdminError('La orden ya no se puede facturar');
    if (orden.factura)
      throw new FacturaAdminError('La orden ya tiene una factura');

    await solicitarFactura(tx, ordenId, comprador, usuarioId);
    return tx.factura.findUniqueOrThrow({
      where: { ordenId },
      select: { id: true, estado: true, ultimoError: true }
    });
  });
}

export async function confirmarAnulacionSri(id: string, usuarioId: string) {
  const { count } = await prisma.factura.updateMany({
    where: {
      id,
      estado: 'AUTORIZADA',
      anularEnSri: true,
      anuladaEnSriAt: null
    },
    data: {
      anularEnSri: false,
      anuladaEnSriAt: new Date(),
      anuladaEnSriPor: usuarioId
    }
  });
  if (!count)
    throw new FacturaAdminError(
      'La factura no tiene una anulación fiscal pendiente'
    );
}
