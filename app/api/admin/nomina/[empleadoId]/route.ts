import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { obtenerDatosCuadre, resumirDatosCuadre } from '@/lib/cuadre-server';
import { obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import {
  periodoDeFecha,
  periodosVecinos,
  primerDiaPagable,
  rangoPeriodo
} from '@/lib/nomina/calculo';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import {
  cargarQuincena,
  lineaDeCobro,
  proyeccionSalidaHoy,
  serializarResultado
} from '@/lib/nomina/servidor';
import { validarPeriodo } from '@/lib/nomina/validacion';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ empleadoId: string }> }
) {
  const { error } = await exigirAdmin();
  if (error) return error;
  try {
    const { empleadoId } = await params;
    const hoy = obtenerFechaEcuador();
    const param = new URL(request.url).searchParams.get('periodo');
    const { linea, calendario } = await lineaDeCobro(prisma, empleadoId);
    const periodo = param ? validarPeriodo(param) : periodoDeFecha(hoy, linea);
    const { desde, hasta } = rangoPeriodo(periodo, linea);
    const empleado = await prisma.usuario.findUnique({
      where: { id: empleadoId },
      select: { nombre: true }
    });
    if (!empleado)
      return NextResponse.json(
        { error: 'Empleado no encontrado' },
        { status: 404 }
      );
    const [
      { resultado, calculoHash, pago },
      fichas,
      novedades,
      datos,
      saleHoy
    ] = await Promise.all([
      cargarQuincena(prisma, empleadoId, periodo),
      prisma.fichaNomina.findMany({
        where: { empleadoId },
        orderBy: { vigenteDesde: 'asc' }
      }),
      prisma.novedadAsistencia.findMany({
        where: { empleadoId, fecha: { gte: desde, lte: hasta } },
        orderBy: { createdAt: 'asc' }
      }),
      obtenerDatosCuadre(hoy),
      proyeccionSalidaHoy(prisma, empleadoId, periodo, hoy)
    ]);
    const efectivoEnCaja =
      datos?.caja?.estado === 'abierta'
        ? resumirDatosCuadre(datos).efectivoEnCaja.toFixed(2)
        : null;
    return NextResponse.json({
      periodo,
      desde,
      hasta,
      hoy,
      sePuedePagar: hoy >= primerDiaPagable(fichas, periodo),
      ...periodosVecinos(periodo, linea),
      calendario,
      saleHoy: pago ? null : saleHoy,
      empleadoId,
      nombre: empleado.nombre,
      estado: pago ? 'pagada' : 'abierta',
      resultado: serializarResultado(resultado),
      calculoHash,
      pagoId: pago?.id ?? null,
      fichas,
      novedades,
      efectivoEnCaja
    });
  } catch (e) {
    return responderError(e, 'Error al consultar la nómina del empleado');
  }
}
