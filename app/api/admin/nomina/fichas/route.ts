import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { moverFecha, obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import { fichaVigente } from '@/lib/nomina/calculo';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { cargarCalendario, cargarFichas } from '@/lib/nomina/servidor';
import {
  validarFicha,
  validarInicioPrimeraFicha,
  validarSalida
} from '@/lib/nomina/validacion';

export async function GET(request: Request) {
  const { error } = await exigirAdmin();
  if (error) return error;
  const empleadoId = new URL(request.url).searchParams.get('empleadoId');
  const fichas = await prisma.fichaNomina.findMany({
    where: empleadoId ? { empleadoId } : {},
    orderBy: [{ empleadoId: 'asc' }, { vigenteDesde: 'asc' }]
  });
  return NextResponse.json({ fichas });
}

/** Crea una versión de ficha, o registra la salida (`ultimoDia`) como versión inactiva desde el día siguiente. */
export async function POST(request: Request) {
  const { actor, error } = await exigirAdmin();
  if (error) return error;
  try {
    const body = await request.json();
    const esSalida = body && typeof body === 'object' && 'ultimoDia' in body;
    let datos;
    if (esSalida) {
      const { empleadoId, ultimoDia } = validarSalida(body);
      const vigente = fichaVigente(
        await cargarFichas(prisma, empleadoId),
        ultimoDia
      );
      if (!vigente?.activa)
        return NextResponse.json(
          { error: 'El empleado no tiene una ficha activa ese día' },
          { status: 409 }
        );
      datos = {
        empleadoId,
        vigenteDesde: moverFecha(ultimoDia, 1),
        sueldoMensual: vigente.sueldoMensual.toFixed(2),
        horario: vigente.horario,
        activa: false
      };
    } else {
      datos = validarFicha(body);
    }
    const empleado = await prisma.usuario.findUnique({
      where: { id: datos.empleadoId },
      select: { id: true }
    });
    if (!empleado)
      return NextResponse.json(
        { error: 'Empleado no encontrado' },
        { status: 404 }
      );
    if (
      !esSalida &&
      !(await prisma.fichaNomina.count({
        where: { empleadoId: datos.empleadoId }
      }))
    )
      validarInicioPrimeraFicha(
        datos.vigenteDesde,
        obtenerFechaEcuador(),
        await cargarCalendario(prisma, datos.empleadoId)
      );
    const ultimoPago = await prisma.pagoQuincena.findFirst({
      where: { empleadoId: datos.empleadoId, estado: 'pagado' },
      orderBy: { periodo: 'desc' },
      select: { periodo: true }
    });
    if (ultimoPago && datos.vigenteDesde <= ultimoPago.periodo) {
      return NextResponse.json(
        {
          error:
            'No se puede cambiar una ficha dentro de una quincena ya pagada'
        },
        { status: 409 }
      );
    }
    const ficha = await prisma.fichaNomina.create({
      data: { ...datos, autorId: actor.id, autorNombre: actor.nombre }
    });
    return NextResponse.json(ficha, { status: 201 });
  } catch (e) {
    return responderError(e, 'Error al guardar la ficha');
  }
}
