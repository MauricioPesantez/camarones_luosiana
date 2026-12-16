import { NextResponse } from 'next/server';
import { confirmarAnulacionSri } from '@/lib/facturacion/admin';
import { validarComprador } from '@/lib/facturacion/comprador';
import {
  corregirFacturaDevuelta,
  emitirFactura,
  prepararReintentoFactura,
  reenviarCorreoFactura
} from '@/lib/facturacion/emision';
import { conAdminFacturas } from '../respuesta';

export function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return conAdminFacturas(async usuario => {
    const { id } = await params;
    const datos = await request.json().catch(() => null);
    switch (datos?.accion) {
      case 'reintentar': {
        const emitirId = await prepararReintentoFactura(id, usuario.id);
        if (emitirId) await emitirFactura(emitirId);
        break;
      }
      case 'corregir': {
        const validacion = validarComprador(datos.comprador);
        if (!validacion.ok)
          return NextResponse.json(
            { error: validacion.error, campo: validacion.campo },
            { status: 400 }
          );
        await corregirFacturaDevuelta(id, validacion.comprador);
        await emitirFactura(id);
        break;
      }
      case 'reenviarCorreo':
        await reenviarCorreoFactura(id);
        break;
      case 'marcarAnulada':
        await confirmarAnulacionSri(id, usuario.id);
        break;
      default:
        return NextResponse.json(
          { error: 'Acción no válida' },
          { status: 400 }
        );
    }
    return NextResponse.json({ ok: true });
  });
}
