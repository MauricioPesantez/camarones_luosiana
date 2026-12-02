import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { revertirPagoQuincena } from '@/lib/nomina/pago';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { validarReverso } from '@/lib/nomina/validacion';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { actor, error } = await exigirAdmin();
  if (error) return error;
  try {
    const { id } = await params;
    const datos = validarReverso(await request.json());
    const { pago } = await prisma.$transaction(tx =>
      revertirPagoQuincena(tx, { pagoId: id, ...datos, actor })
    );
    return NextResponse.json(pago);
  } catch (e) {
    return responderError(e, 'Error al revertir el pago');
  }
}
