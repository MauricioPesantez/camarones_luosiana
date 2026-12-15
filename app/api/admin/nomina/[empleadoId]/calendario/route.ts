import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { validarCalendario } from '@/lib/nomina/validacion';

/** Guarda los días de cobro y el último cobro del empleado. Los periodos ya pagados no cambian. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ empleadoId: string }> }
) {
  const { actor, error } = await exigirAdmin();
  if (error) return error;
  try {
    const { empleadoId } = await params;
    const datos = validarCalendario(
      await request.json(),
      obtenerFechaEcuador()
    );
    const empleado = await prisma.usuario.findUnique({
      where: { id: empleadoId },
      select: { id: true }
    });
    if (!empleado)
      return NextResponse.json(
        { error: 'Empleado no encontrado' },
        { status: 404 }
      );
    const autor = { autorId: actor.id, autorNombre: actor.nombre };
    const calendario = await prisma.calendarioCobro.upsert({
      where: { empleadoId },
      create: { empleadoId, ...datos, ...autor },
      update: { ...datos, ...autor }
    });
    return NextResponse.json(calendario);
  } catch (e) {
    return responderError(e, 'Error al guardar las fechas de cobro');
  }
}
