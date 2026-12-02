import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import { periodoDeFecha, rangoPeriodo } from '@/lib/nomina/calculo';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { listarQuincena, totalesQuincena } from '@/lib/nomina/servidor';
import { validarPeriodo } from '@/lib/nomina/validacion';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { error } = await exigirAdmin();
  if (error) return error;
  try {
    const hoy = obtenerFechaEcuador();
    const param = new URL(request.url).searchParams.get('periodo');
    const periodo = param ? validarPeriodo(param) : periodoDeFecha(hoy);
    const { desde, hasta } = rangoPeriodo(periodo);
    const empleados = await listarQuincena(prisma, periodo);
    return NextResponse.json({
      periodo,
      desde,
      hasta,
      sePuedePagar: hoy >= hasta,
      totales: totalesQuincena(empleados),
      empleados
    });
  } catch (e) {
    return responderError(e, 'Error al consultar la nómina');
  }
}
