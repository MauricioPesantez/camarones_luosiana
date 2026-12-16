import { NextResponse } from 'next/server';
import { agregarFacturaDeOrden, listarFacturas } from '@/lib/facturacion/admin';
import { validarComprador } from '@/lib/facturacion/comprador';
import { emitirFactura } from '@/lib/facturacion/emision';
import { conAdminFacturas } from './respuesta';

export function GET(request: Request) {
  return conAdminFacturas(async () => {
    const params = new URL(request.url).searchParams;
    const facturas = await listarFacturas(
      params.get('desde'),
      params.get('atencion') === '1'
    );
    return NextResponse.json(facturas, {
      headers: { 'Cache-Control': 'private, no-store' }
    });
  });
}

export function POST(request: Request) {
  return conAdminFacturas(async usuario => {
    const datos = await request.json().catch(() => null);
    const ordenNumero = datos?.ordenNumero;
    if (
      !Number.isSafeInteger(ordenNumero) ||
      ordenNumero < 1 ||
      ordenNumero > 2_147_483_647
    )
      return NextResponse.json(
        { error: 'Ingresa un número de orden válido', campo: 'ordenNumero' },
        { status: 400 }
      );
    const validacion = validarComprador(datos?.comprador);
    if (!validacion.ok)
      return NextResponse.json(
        { error: validacion.error, campo: validacion.campo },
        { status: 400 }
      );
    const factura = await agregarFacturaDeOrden(
      ordenNumero,
      validacion.comprador,
      usuario.id
    );
    if (factura.estado === 'PENDIENTE') await emitirFactura(factura.id);
    return NextResponse.json(factura, { status: 201 });
  });
}
