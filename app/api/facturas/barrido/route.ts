import { NextResponse } from 'next/server';
import { barrerUnaFactura } from '@/lib/facturacion/emision';
import { authenticatePrintAgent } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = authenticatePrintAgent(
    request,
    process.env.FACTURAS_BARRIDO_TOKEN ?? ''
  );
  if (!auth.ok) {
    const error =
      auth.status === 503
        ? 'La credencial de barrido de facturas no está configurada.'
        : 'La credencial de barrido de facturas no es válida.';
    return NextResponse.json({ error }, { status: auth.status });
  }

  try {
    return NextResponse.json(await barrerUnaFactura());
  } catch (error) {
    console.error(
      'Error en el barrido de facturas',
      error instanceof Error ? error.name : 'Error desconocido'
    );
    return NextResponse.json(
      { error: 'No se pudo completar el barrido de facturas.' },
      { status: 500 }
    );
  }
}
