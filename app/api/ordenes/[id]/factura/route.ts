import { NextResponse } from 'next/server';
import { getOrderDateKey } from '@/lib/daily-order-number';
import { prisma } from '@/lib/db';
import { validarComprador } from '@/lib/facturacion/comprador';
import type { CompradorFactura } from '@/lib/facturacion/contrato';
import {
  emitirDespuesDelCommit,
  solicitarFactura
} from '@/lib/facturacion/emision';
import { leerConfiguracionSri } from '@/lib/facturacion/lambda';
import { canCollectPayments, getAuthenticatedUser } from '@/lib/session';

type Contexto = { params: Promise<{ id: string }> };

async function actualizarFactura(request: Request, { params }: Contexto) {
  try {
    const usuario = await getAuthenticatedUser();
    if (!usuario) {
      return NextResponse.json({ error: 'Sesión requerida' }, { status: 401 });
    }
    if (!canCollectPayments(usuario)) {
      return NextResponse.json({ error: 'Rol no autorizado' }, { status: 403 });
    }

    let comprador: CompradorFactura | null = null;
    if (request.method === 'PUT') {
      const datos: unknown = await request.json().catch(() => null);
      const validacion = validarComprador(datos);
      if (!validacion.ok) {
        return NextResponse.json(
          { error: validacion.error, campo: validacion.campo },
          { status: 400 }
        );
      }
      comprador = validacion.comprador;
    }

    const { id } = await params;
    const resultado = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Orden" WHERE "id" = ${id} FOR UPDATE`;
      const orden = await tx.orden.findUnique({
        where: { id },
        select: {
          anulada: true,
          tipoOperacion: true,
          empleadoId: true,
          estado: true,
          cobrada: true,
          fechaCobro: true,
          factura: {
            select: {
              id: true,
              estado: true,
              ambiente: true,
              secuencial: true,
              claveAcceso: true
            }
          }
        }
      });
      if (!orden || orden.tipoOperacion !== 'VENTA_CLIENTE') {
        return { error: 'Orden no encontrada', status: 404 };
      }
      if (
        orden.factura &&
        (orden.factura.estado !== 'SOLICITADA' ||
          orden.factura.secuencial !== null ||
          orden.factura.claveAcceso !== null)
      ) {
        return { error: 'La factura ya no se puede modificar', status: 409 };
      }

      if (!comprador) {
        if (orden.factura) {
          await tx.factura.delete({ where: { id: orden.factura.id } });
        }
        return { estado: null, facturaId: null };
      }

      if (orden.anulada || orden.estado === 'cancelada') {
        return { error: 'La orden está anulada o cancelada', status: 409 };
      }
      if (orden.empleadoId) {
        return {
          error: 'La orden está cargada a la cuenta de un empleado',
          status: 409
        };
      }
      if (
        orden.cobrada &&
        (!orden.fechaCobro ||
          getOrderDateKey(orden.fechaCobro) !== getOrderDateKey(new Date()))
      ) {
        return { error: 'Solo se factura el mismo día del cobro', status: 409 };
      }
      const configuracion = leerConfiguracionSri();
      if (!configuracion) {
        return {
          error: 'La facturación electrónica no está disponible',
          status: 409
        };
      }
      if (orden.factura && orden.factura.ambiente !== configuracion.ambiente) {
        return {
          error: 'La solicitud de factura pertenece a otro ambiente',
          status: 409
        };
      }

      const facturaId = await solicitarFactura(tx, id, comprador, usuario.id);
      const factura = await tx.factura.findUniqueOrThrow({
        where: { ordenId: id },
        select: { estado: true }
      });
      return { estado: factura.estado, facturaId };
    });

    if ('error' in resultado) {
      return NextResponse.json(
        { error: resultado.error },
        { status: resultado.status }
      );
    }
    if (resultado.facturaId) {
      await emitirDespuesDelCommit(resultado.facturaId);
    }
    return NextResponse.json({ estado: resultado.estado });
  } catch (error) {
    console.error(
      'Error al actualizar la solicitud de factura:',
      error instanceof Error ? error.name : 'desconocido'
    );
    return NextResponse.json(
      { error: 'No se pudo actualizar la solicitud de factura' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request, contexto: Contexto) {
  return actualizarFactura(request, contexto);
}

export async function DELETE(request: Request, contexto: Contexto) {
  return actualizarFactura(request, contexto);
}
