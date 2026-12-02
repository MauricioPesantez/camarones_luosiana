import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { sendEmployeeReceiptAfterCommit } from '@/lib/employee-print';
import { obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import { registrarPagoQuincena } from '@/lib/nomina/pago';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { validarPago } from '@/lib/nomina/validacion';

export async function POST(request: Request) {
  const { actor, error } = await exigirAdmin();
  if (error) return error;
  try {
    const datos = validarPago(await request.json());
    const resultado = await prisma.$transaction(tx =>
      registrarPagoQuincena(tx, { ...datos, actor, hoy: obtenerFechaEcuador() })
    );
    // Impresión después del commit, igual que las liquidaciones.
    const impresion = resultado.created
      ? await sendEmployeeReceiptAfterCommit({
          documentId: resultado.pago.id,
          lines: resultado.lines
        })
      : { impresionEnviada: false, impresionError: null };
    return NextResponse.json(
      { ...resultado.pago, ...impresion },
      { status: resultado.created ? 201 : 200 }
    );
  } catch (e) {
    // Índice único parcial: otro pago de la misma quincena ganó la carrera.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
      return NextResponse.json(
        { error: 'Esta quincena ya está pagada' },
        { status: 409 }
      );
    return responderError(e, 'Error al registrar el pago');
  }
}
