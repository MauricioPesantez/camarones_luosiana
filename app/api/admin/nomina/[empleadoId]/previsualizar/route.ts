import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { NominaCalculoError } from '@/lib/nomina/calculo';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { cargarQuincena, serializarResultado } from '@/lib/nomina/servidor';
import { validarPrevisualizar } from '@/lib/nomina/validacion';

/** Calcula con la selección dada y devuelve `montoFuera`; no escribe nada. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ empleadoId: string }> }
) {
  const { error } = await exigirAdmin();
  if (error) return error;
  try {
    const { empleadoId } = await params;
    const { periodo, seleccion, montoCaja } = validarPrevisualizar(
      await request.json()
    );
    const errores: string[] = [];
    let carga;
    try {
      carga = await cargarQuincena(prisma, empleadoId, periodo, seleccion);
    } catch (e) {
      if (!(e instanceof NominaCalculoError)) throw e;
      errores.push(e.message);
      carga = await cargarQuincena(prisma, empleadoId, periodo);
    }
    const { resultado, calculoHash } = carga;
    if (!resultado.pagable && resultado.motivoNoPagable)
      errores.push(resultado.motivoNoPagable);
    let montoFuera: string | null = null;
    if (montoCaja !== null) {
      const fuera = resultado.neto.minus(new Prisma.Decimal(montoCaja));
      if (fuera.isNegative())
        errores.push('El monto en caja supera el neto a pagar');
      else montoFuera = fuera.toFixed(2);
    }
    return NextResponse.json({
      resultado: serializarResultado(resultado),
      calculoHash,
      montoFuera,
      errores
    });
  } catch (e) {
    return responderError(e, 'Error al previsualizar el pago');
  }
}
