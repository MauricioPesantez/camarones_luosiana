import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db';
import { facturaBloqueaEdicion } from '@/lib/facturacion/estado';
import { getAuthenticatedUser } from '@/lib/session';
import { esMetodoPago } from '@/types/orden';

class MetodoPagoError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/**
 * Admin cambia el pago acordado de un domicilio (efectivo <-> transferencia)
 * antes de cobrarlo, p. ej. el cliente avisó que ahora transfiere. Solo cambia
 * el acuerdo: el dinero se registra después con el cobro normal.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await getAuthenticatedUser();
    if (!admin) {
      return NextResponse.json({ error: 'Sesion requerida' }, { status: 401 });
    }
    if (admin.rol !== 'admin') {
      return NextResponse.json(
        { error: 'Solo un administrador puede cambiar el método de pago' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = (await request.json().catch(() => null)) as {
      metodoPago?: unknown;
    } | null;
    const nuevo = body?.metodoPago;
    if (!esMetodoPago(nuevo)) {
      return NextResponse.json(
        { error: 'Método de pago no válido: efectivo o transferencia' },
        { status: 400 }
      );
    }

    const orden = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Orden" WHERE "id" = ${id} FOR UPDATE`;
      const actual = await tx.orden.findUnique({
        where: { id },
        select: {
          tipoOrden: true,
          anulada: true,
          estado: true,
          metodoPagoPrevisto: true,
          factura: { select: { estado: true } }
        }
      });
      if (!actual) throw new MetodoPagoError('Orden no encontrada', 404);
      if (facturaBloqueaEdicion(actual.factura?.estado)) {
        throw new MetodoPagoError('La orden tiene factura emitida', 409);
      }
      if (actual.tipoOrden !== 'domicilio') {
        throw new MetodoPagoError(
          'Solo los domicilios tienen un pago acordado; las demás órdenes eligen el método al cobrar',
          400
        );
      }
      if (actual.anulada || actual.estado === 'cancelada') {
        throw new MetodoPagoError('La orden está anulada o rechazada', 409);
      }
      if (actual.metodoPagoPrevisto === nuevo) {
        throw new MetodoPagoError(`La orden ya está en ${nuevo}`, 400);
      }

      // El filtro por `montoPagado: 0` cierra la carrera con un cobro simultáneo.
      const updated = await tx.orden.updateMany({
        where: {
          id,
          montoPagado: 0,
          anulada: false,
          metodoPagoPrevisto: actual.metodoPagoPrevisto
        },
        data: { metodoPagoPrevisto: nuevo }
      });
      if (updated.count !== 1) {
        throw new MetodoPagoError(
          'La orden ya tiene un pago registrado o cambió al mismo tiempo',
          409
        );
      }
      await tx.historialOrden.create({
        data: {
          ordenId: id,
          tipoAccion: 'metodo_pago_cambiado',
          descripcion: `Pago acordado cambiado de ${actual.metodoPagoPrevisto ?? 'sin definir'} a ${nuevo}`,
          datosAntes: { metodoPagoPrevisto: actual.metodoPagoPrevisto },
          datosDespues: { metodoPagoPrevisto: nuevo },
          usuarioNombre: admin.nombre,
          usuarioRol: admin.rol,
          diferenciaTotal: 0
        }
      });
      return { id, metodoPagoPrevisto: nuevo };
    });
    return NextResponse.json({ orden });
  } catch (error) {
    if (error instanceof MetodoPagoError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Error al cambiar método de pago:', error);
    return NextResponse.json(
      { error: 'Error al cambiar método de pago' },
      { status: 500 }
    );
  }
}
