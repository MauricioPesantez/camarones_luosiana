import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { obtenerFechaEcuador } from '@/lib/fecha-ecuador';
import {
  fichaVigente,
  minutosTrabajados,
  novedadVigente
} from '@/lib/nomina/calculo';
import { exigirAdmin, responderError } from '@/lib/nomina/ruta';
import { cargarFichas, cargarNovedades } from '@/lib/nomina/servidor';
import { validarNovedad } from '@/lib/nomina/validacion';

const MAX_TRABAJADO_MIN = 960;
const conflicto = (error: string) =>
  NextResponse.json({ error }, { status: 409 });

export async function POST(request: Request) {
  const { actor, error } = await exigirAdmin();
  if (error) return error;
  try {
    const n = validarNovedad(await request.json(), obtenerFechaEcuador());
    const idempotencyKey = `novedad:${n.clientRequestId}`;
    const previa = await prisma.novedadAsistencia.findUnique({
      where: { idempotencyKey }
    });
    if (previa) {
      const igual =
        previa.empleadoId === n.empleadoId &&
        previa.fecha === n.fecha &&
        previa.tipo === n.tipo &&
        previa.entradaReal === n.entradaReal &&
        previa.salidaReal === n.salidaReal &&
        previa.motivo === n.motivo;
      return igual
        ? NextResponse.json(previa)
        : conflicto('El identificador ya fue utilizado con otros datos');
    }

    const [fichas, novedades] = await Promise.all([
      cargarFichas(prisma, n.empleadoId),
      cargarNovedades(prisma, n.empleadoId)
    ]);
    const ficha = fichaVigente(fichas, n.fecha);
    if (!ficha?.activa)
      return conflicto('El empleado no tiene una ficha activa ese día');
    const horario = ficha.horario[new Date(`${n.fecha}T12:00:00Z`).getUTCDay()];
    const delDia = novedades
      .filter(x => x.fecha === n.fecha)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (n.tipo === 'FALTA' && !horario)
      return conflicto('Solo se puede anotar una falta en un día laborable');
    if (n.tipo === 'ANULACION' && !novedadVigente(novedades, n.fecha))
      return conflicto('No hay novedad que anular ese día');
    if (n.tipo === 'HORARIO') {
      if (!horario && !(n.entradaReal && n.salidaReal))
        return conflicto(
          'En un día de descanso hay que anotar entrada y salida'
        );
      // [RF 2] hora mal tipeada: 12:00 → "11:00" se leería como 23 h.
      const almuerzo =
        horario?.almuerzoMin ??
        Math.max(0, ...ficha.horario.map(d => d?.almuerzoMin ?? 0));
      const trabajado = minutosTrabajados(
        n.entradaReal ?? horario!.entrada,
        n.salidaReal ?? horario!.salida,
        almuerzo
      );
      if (trabajado <= 0 || trabajado > MAX_TRABAJADO_MIN)
        return NextResponse.json(
          { error: 'La hora no es válida: revisa entrada y salida' },
          { status: 400 }
        );
    }
    if (n.reemplazaId && !delDia.some(x => x.id === n.reemplazaId))
      return conflicto('La novedad a reemplazar no es de ese día');

    const creada = await prisma.novedadAsistencia.create({
      data: {
        empleadoId: n.empleadoId,
        fecha: n.fecha,
        tipo: n.tipo,
        entradaReal: n.entradaReal,
        salidaReal: n.salidaReal,
        motivo: n.motivo,
        reemplazaId: n.reemplazaId ?? delDia[0]?.id ?? null,
        autorId: actor.id,
        autorNombre: actor.nombre,
        idempotencyKey
      }
    });
    return NextResponse.json(creada, { status: 201 });
  } catch (e) {
    return responderError(e, 'Error al guardar la novedad');
  }
}
