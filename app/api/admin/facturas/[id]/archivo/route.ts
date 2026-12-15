import { prisma } from '@/lib/db';
import { FacturaAdminError } from '@/lib/facturacion/emision';
import { invocarSri, leerConfiguracionSri } from '@/lib/facturacion/lambda';
import { conAdminFacturas } from '../../respuesta';

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return conAdminFacturas(async () => {
    const tipo = new URL(request.url).searchParams.get('tipo');
    if (tipo !== 'xml' && tipo !== 'pdf')
      throw new FacturaAdminError('Selecciona XML o PDF', 400);

    const { id } = await params;
    const factura = await prisma.factura.findUnique({
      where: { id },
      select: {
        estado: true,
        xmlAutorizado: true,
        ambiente: true,
        claveAcceso: true
      }
    });
    if (factura?.estado !== 'AUTORIZADA' || !factura.xmlAutorizado)
      throw new FacturaAdminError('No hay un XML autorizado disponible', 404);

    const archivo = /^\d{49}$/.test(factura.claveAcceso ?? '')
      ? factura.claveAcceso
      : 'factura';
    const headers = {
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${archivo}.${tipo}"`,
      'X-Content-Type-Options': 'nosniff'
    };
    if (tipo === 'xml')
      return new Response(factura.xmlAutorizado, {
        headers: {
          ...headers,
          'Content-Type': 'application/xml; charset=utf-8'
        }
      });

    if (factura.ambiente !== leerConfiguracionSri()?.ambiente)
      throw new FacturaAdminError(
        'La función de RIDE no está disponible para este ambiente'
      );
    const respuesta = await invocarSri(
      { accion: 'ride', xmlAutorizado: factura.xmlAutorizado },
      10_000
    );
    if (respuesta.error || !respuesta.rideBase64)
      throw new FacturaAdminError(
        respuesta.error?.mensaje ?? 'La Lambda no devolvió el RIDE',
        502
      );
    const pdf = Buffer.from(respuesta.rideBase64, 'base64');
    if (pdf.toString('ascii', 0, 5) !== '%PDF-')
      throw new FacturaAdminError('La Lambda no devolvió un PDF válido', 502);
    return new Response(new Uint8Array(pdf), {
      headers: { ...headers, 'Content-Type': 'application/pdf' }
    });
  });
}
