import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { listarQuincena, totalesQuincena } from '@/lib/nomina/servidor';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { error } = await exigirAdmin();
  if (error) return error;
  try {
    const hoy = obtenerFechaEcuador();
    const empleados = await listarQuincena(prisma, hoy);
    return NextResponse.json({
      hoy,
      totales: totalesQuincena(empleados),
      empleados
    });
  } catch (e) {
    return responderError(e, 'Error al consultar la nómina');
  }
}
