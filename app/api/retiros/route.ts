import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { PrinterService } from '@/lib/printer';
import {
  buildWithdrawalPrintPayload,
  enqueueWithdrawalPrintJob,
  getWithdrawalPrintMode
} from '@/lib/withdrawal-print';
import {
  bloquearCajaAbierta,
  CajaNoDisponibleError,
  obtenerCajaDeHoy
} from '@/lib/caja';
import { obtenerRangoEcuador } from '@/lib/fecha-ecuador';
import { RETIRO_SELECT, serializarRetiro } from '@/lib/retiros';
import { validarRetiroNuevo } from '@/lib/retiros-validaciones';
import { getAuthenticatedUser } from '@/lib/session';
import { CATEGORIA_ADELANTO, METODO_RETIRO_EFECTIVO } from '@/types/retiro';
import { ESTADO_CAJA_ABIERTA } from '@/types/caja';
import {
  AccountError,
  appendEmployeeMovement,
  lockEmployeeAccount
} from '@/lib/employee-account';

export async function GET(request: Request) {
  try {
    const usuario = await getAuthenticatedUser();
    if (!usuario) {
      return NextResponse.json({ error: 'Sesion requerida' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const fecha = searchParams.get('fecha');

    if (!fecha) {
      return NextResponse.json({ error: 'Fecha requerida' }, { status: 400 });
    }

    const rango = obtenerRangoEcuador(fecha);
    if (!rango) {
      return NextResponse.json({ error: 'Fecha inválida' }, { status: 400 });
    }

    // Solo el admin ve los retiros de todos; el resto ve unicamente los suyos.
    const retiros = await prisma.retiroCaja.findMany({
      where: {
        createdAt: { gte: rango.inicio, lt: rango.fin },
        ...(usuario.rol === 'admin' ? {} : { usuarioId: usuario.id })
      },
      select: RETIRO_SELECT,
      orderBy: { createdAt: 'desc' }
    });

    return NextResponse.json({
      fecha,
      retiros: retiros.map(serializarRetiro)
    });
  } catch (error) {
    console.error('Error al obtener retiros:', error);
    return NextResponse.json(
      { error: 'Error al obtener los retiros' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    // La autoria sale de la sesion firmada, no del cuerpo: nadie puede registrar
    // una salida de dinero a nombre de otro.
    const usuario = await getAuthenticatedUser();
    if (!usuario) {
      return NextResponse.json({ error: 'Sesion requerida' }, { status: 401 });
    }

    const validacion = validarRetiroNuevo(await request.json(), usuario.rol);

    if (!validacion.ok) {
      return NextResponse.json({ error: validacion.error }, { status: 400 });
    }

    const datos = validacion.data;
    const esEfectivo = datos.metodoPago === METODO_RETIRO_EFECTIVO;

    // Reintento de una salida ya registrada: debe ser idempotente incluso si
    // la caja se cerro entre la respuesta original y el reintento de red.
    const retiroExistente = await prisma.retiroCaja.findUnique({
      where: { clientRequestId: datos.clientRequestId },
      select: RETIRO_SELECT
    });
    if (retiroExistente) {
      if (
        retiroExistente.usuarioId !== usuario.id ||
        retiroExistente.categoria !== datos.categoria ||
        retiroExistente.motivo !== datos.motivo ||
        !retiroExistente.monto.equals(
          new Prisma.Decimal(datos.monto.toFixed(2))
        ) ||
        retiroExistente.beneficiarioId !== datos.beneficiarioId ||
        retiroExistente.metodoPago !== datos.metodoPago
      ) {
        return NextResponse.json(
          { error: 'El identificador del envio ya fue utilizado' },
          { status: 409 }
        );
      }
      return NextResponse.json(serializarRetiro(retiroExistente));
    }

    if (esEfectivo) {
      const caja = await obtenerCajaDeHoy();
      if (!caja) {
        return NextResponse.json(
          {
            error:
              'La caja de hoy no ha sido iniciada. Registra el fondo inicial primero.'
          },
          { status: 409 }
        );
      }
      if (caja.estado !== ESTADO_CAJA_ABIERTA) {
        return NextResponse.json(
          { error: 'La caja de hoy ya fue cerrada' },
          { status: 409 }
        );
      }
    }

    let beneficiario: { id: string; nombre: string } | null = null;

    if (datos.categoria === CATEGORIA_ADELANTO && datos.beneficiarioId) {
      beneficiario = await prisma.usuario.findFirst({
        where: { id: datos.beneficiarioId, activo: true },
        select: { id: true, nombre: true }
      });

      if (!beneficiario) {
        return NextResponse.json(
          { error: 'El beneficiario del adelanto no existe o está inactivo' },
          { status: 400 }
        );
      }
    }

    const printMode = getWithdrawalPrintMode(new Date());
    try {
      const retiro = await prisma.$transaction(async tx => {
        if (esEfectivo) await bloquearCajaAbierta(tx);
        if (beneficiario) await lockEmployeeAccount(tx, beneficiario.id);
        const registrado = await tx.retiroCaja.create({
          data: {
            monto: new Prisma.Decimal(datos.monto.toFixed(2)),
            categoria: datos.categoria,
            metodoPago: datos.metodoPago,
            motivo: datos.motivo,
            usuarioId: usuario.id,
            usuarioNombre: usuario.nombre,
            usuarioRol: usuario.rol,
            beneficiarioId: beneficiario?.id ?? null,
            beneficiarioNombre: beneficiario?.nombre ?? null,
            clientRequestId: datos.clientRequestId
          },
          select: RETIRO_SELECT
        });
        if (beneficiario)
          await appendEmployeeMovement(tx, {
            empleadoId: beneficiario.id,
            tipo: 'ADELANTO',
            monto: new Prisma.Decimal(datos.monto.toFixed(2)),
            motivo: datos.motivo,
            autor: usuario,
            origenClave: `retiro:${registrado.id}`,
            idempotencyKey: `retiro:${registrado.id}`,
            retiroId: registrado.id
          });
        if (printMode === 'queue')
          await enqueueWithdrawalPrintJob(tx, registrado);
        return registrado;
      });

      // El retiro ya fue confirmado: un fallo de impresora nunca pide registrar dinero otra vez.
      let directResult: { success: boolean } | null = null;
      if (printMode === 'direct') {
        try {
          directResult = await new PrinterService().imprimirRetiro(
            buildWithdrawalPrintPayload(retiro)
          );
        } catch (error) {
          console.error('Error al enviar comprobante del retiro:', error);
          directResult = { success: false };
        }
      }
      return NextResponse.json(
        {
          ...serializarRetiro(retiro),
          estadoImpresion: printMode === 'queue' ? 'PENDING' : null,
          impresionEnCola: printMode === 'queue',
          impresionEnviada: directResult?.success === true,
          impresionError:
            printMode === 'disabled'
              ? 'No hay un mecanismo de impresion activo'
              : directResult && !directResult.success
                ? 'No se pudo enviar el comprobante a la impresora'
                : null
        },
        { status: 201 }
      );
    } catch (error) {
      // Reintento o doble clic del mismo envio: se devuelve el retiro que ya
      // quedo registrado en vez de sacar el dinero dos veces.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existente = await prisma.retiroCaja.findUnique({
          where: { clientRequestId: datos.clientRequestId },
          select: RETIRO_SELECT
        });

        if (existente) {
          if (
            existente.usuarioId !== usuario.id ||
            existente.categoria !== datos.categoria ||
            existente.motivo !== datos.motivo ||
            !existente.monto.equals(
              new Prisma.Decimal(datos.monto.toFixed(2))
            ) ||
            existente.beneficiarioId !== datos.beneficiarioId ||
            existente.metodoPago !== datos.metodoPago
          ) {
            return NextResponse.json(
              { error: 'El identificador del envio ya fue utilizado' },
              { status: 409 }
            );
          }
          return NextResponse.json(serializarRetiro(existente));
        }
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof AccountError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    if (error instanceof CajaNoDisponibleError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error('Error al registrar el retiro:', error);
    return NextResponse.json(
      { error: 'Error al registrar el retiro' },
      { status: 500 }
    );
  }
}
