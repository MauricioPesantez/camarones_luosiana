import { Prisma, type PagoQuincena } from '@prisma/client';
import { CajaNoDisponibleError, bloquearCajaAbierta } from '../caja';
import { obtenerDatosCuadre, resumirDatosCuadre } from '../cuadre-server';
import {
  AccountError,
  appendEmployeeMovement,
  lockEmployeeAccount,
  requestHash,
  type AccountActor,
  type AccountTx
} from '../employee-account';
import { enqueueEmployeeReceipt } from '../employee-print';
import { createEmployeeSettlement } from '../employee-settlement';
import { CATEGORIA_SUELDO } from '../../types/retiro';
import { primerDiaPagable } from './calculo';
import { buildPagoQuincenaLines } from './comprobante';
import {
  cargarFichas,
  cargarQuincena,
  quincenaPendienteAnterior,
  snapshotDePago
} from './servidor';
import type { validarPago } from './validacion';

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const TRABAJOS_ABIERTOS = [
  'PENDING',
  'RETRY',
  'NEEDS_REVIEW',
  'FAILED',
  'PROCESSING'
] as const;

export async function registrarPagoQuincena(
  tx: AccountTx,
  input: ReturnType<typeof validarPago> & { actor: AccountActor; hoy: string }
): Promise<{ pago: PagoQuincena; created: boolean; lines: string[] }> {
  const {
    empleadoId,
    periodo,
    calculoHash,
    montoCaja,
    montoFuera,
    notaFuera,
    seleccion,
    clientRequestId,
    actor,
    hoy
  } = input;
  const caja = D(montoCaja);
  const fuera = D(montoFuera);

  const idempotencyKey = `nomina:${clientRequestId}`;
  const hash = requestHash({
    empleadoId,
    periodo,
    calculoHash,
    montoCaja,
    montoFuera,
    notaFuera,
    seleccion
  });
  const repetido = async () => {
    const previo = await tx.pagoQuincena.findUnique({
      where: { idempotencyKey }
    });
    if (!previo) return null;
    if (previo.requestHash !== hash)
      throw new AccountError(
        'El identificador ya fue utilizado con otros datos',
        409
      );
    return {
      pago: previo,
      created: false,
      lines: buildPagoQuincenaLines(previo)
    };
  };

  // Un reintento de un pago ya hecho responde igual aunque la caja ya se haya cerrado.
  const antes = await repetido();
  if (antes) return antes;

  // Orden de candados: caja antes que empleado.
  if (caja.gt(0)) {
    try {
      await bloquearCajaAbierta(tx);
    } catch (e) {
      if (e instanceof CajaNoDisponibleError)
        throw new AccountError(e.message, 409);
      throw e;
    }
  }
  const empleado = await lockEmployeeAccount(tx, empleadoId, false);
  // Otro reintento pudo terminar mientras esperábamos los candados.
  const despues = await repetido();
  if (despues) return despues;

  if (hoy < primerDiaPagable(await cargarFichas(tx, empleadoId), periodo))
    throw new AccountError('La quincena se paga desde su último día', 409);
  const anterior = await quincenaPendienteAnterior(tx, empleadoId, periodo);
  if (anterior)
    throw new AccountError(
      `Primero paga la quincena que se cobra el ${anterior}`,
      409
    );

  const carga = await cargarQuincena(tx, empleadoId, periodo, seleccion);
  if (carga.pago) throw new AccountError('Esta quincena ya está pagada', 409);
  if (carga.calculoHash !== calculoHash)
    throw new AccountError('La quincena cambió, revisa antes de pagar', 409);
  const r = carga.resultado;
  if (!r.pagable)
    throw new AccountError(
      r.motivoNoPagable ?? 'La quincena no se puede pagar',
      409
    );

  if (!caja.plus(fuera).equals(r.neto))
    throw new AccountError('Caja y fuera de caja deben sumar el neto a pagar');
  if (caja.gt(0)) {
    const datos = await obtenerDatosCuadre(hoy, tx);
    const disponible = D(
      datos ? resumirDatosCuadre(datos).efectivoEnCaja : 0
    ).toDecimalPlaces(2);
    if (caja.gt(disponible))
      throw new AccountError(
        `No hay suficiente efectivo en caja ($${disponible.toFixed(2)} disponible)`,
        409
      );
  }

  let liquidacionId: string | null = null;
  if (r.descuentoDeuda.gt(0)) {
    const liquidacion = await createEmployeeSettlement(tx, {
      empleado,
      actor,
      cents: r.descuentoDeuda.mul(100).toNumber(),
      fecha: hoy,
      idempotencyKey,
      requestHash: hash,
      imprimir: false,
      asignacion: r.deudas
        .filter(d => d.descontar.gt(0))
        .map(d => ({
          movimientoId: d.movimientoId,
          monto: d.descontar.toFixed(2)
        }))
    });
    liquidacionId = liquidacion.id;
  }

  let retiroId: string | null = null;
  if (caja.gt(0)) {
    const retiro = await tx.retiroCaja.create({
      data: {
        monto: caja,
        categoria: CATEGORIA_SUELDO,
        motivo: `Pago quincena ${periodo}`,
        usuarioId: actor.id,
        usuarioNombre: actor.nombre,
        usuarioRol: actor.rol,
        beneficiarioId: empleadoId,
        beneficiarioNombre: empleado.nombre,
        clientRequestId: idempotencyKey
      }
    });
    retiroId = retiro.id;
  }

  const pago = await tx.pagoQuincena.create({
    data: {
      empleadoId,
      empleadoNombre: empleado.nombre,
      periodo,
      base: r.lineas.base,
      extras: r.lineas.extras,
      tiempoDescontado: r.lineas.tiempoDescontado,
      faltas: r.lineas.faltas,
      totalAjustes: r.totalAjustes,
      descuentoDeuda: r.descuentoDeuda,
      neto: r.neto,
      montoCaja: caja,
      montoFuera: fuera,
      notaFuera,
      snapshot: snapshotDePago(r) as unknown as Prisma.InputJsonValue,
      calculoHash,
      liquidacionId,
      retiroId,
      autorId: actor.id,
      autorNombre: actor.nombre,
      idempotencyKey,
      requestHash: hash
    }
  });
  const lines = buildPagoQuincenaLines(pago);
  await enqueueEmployeeReceipt(tx, {
    documentId: pago.id,
    pagoQuincenaId: pago.id,
    lines
  });
  return { pago, created: true, lines };
}

export async function revertirPagoQuincena(
  tx: AccountTx,
  input: {
    pagoId: string;
    razon: string;
    clientRequestId: string;
    actor: AccountActor;
  }
): Promise<{ pago: PagoQuincena; created: boolean }> {
  const { pagoId, razon, clientRequestId, actor } = input;
  const pago = await tx.pagoQuincena.findUnique({ where: { id: pagoId } });
  if (!pago) throw new AccountError('Pago no encontrado', 404);
  await lockEmployeeAccount(tx, pago.empleadoId, false);

  const marcado = await tx.pagoQuincena.updateMany({
    where: { id: pagoId, estado: 'pagado' },
    data: {
      estado: 'revertido',
      revertidoPorNombre: actor.nombre,
      razonReverso: razon,
      revertidoAt: new Date()
    }
  });
  if (marcado.count !== 1)
    throw new AccountError('Este pago ya fue revertido', 409);

  if (pago.liquidacionId) {
    const original = await tx.movimientoCuentaEmpleado.findFirst({
      where: {
        empleadoId: pago.empleadoId,
        liquidacionId: pago.liquidacionId,
        tipo: 'DESCUENTO_SUELDO'
      }
    });
    if (!original)
      throw new AccountError('Descuento del pago no encontrado', 404);
    await appendEmployeeMovement(tx, {
      empleadoId: pago.empleadoId,
      tipo: 'REVERSO_LIQUIDACION',
      monto: original.monto.negated(),
      motivo: razon,
      autor: actor,
      origenClave: `reverso-liquidacion:${pago.liquidacionId}`,
      idempotencyKey: `reverso-liquidacion:nomina:${clientRequestId}`,
      liquidacionId: pago.liquidacionId,
      movimientoOrigenId: original.id,
      requireActive: false
    });
  }
  if (pago.retiroId) {
    const anulado = await tx.retiroCaja.updateMany({
      where: { id: pago.retiroId, estado: 'registrado' },
      data: {
        estado: 'anulado',
        anuladoPorId: actor.id,
        anuladoPorNombre: actor.nombre,
        razonAnulacion: razon,
        anuladoAt: new Date()
      }
    });
    if (anulado.count !== 1)
      throw new AccountError('El retiro del pago ya estaba anulado', 409);
  }
  await tx.printJob.updateMany({
    where: { pagoQuincenaId: pagoId, status: { in: [...TRABAJOS_ABIERTOS] } },
    data: {
      status: 'DISCARDED',
      reviewedAt: new Date(),
      reviewedBy: actor.nombre,
      reviewReason: `Pago revertido: ${razon}`
    }
  });
  return {
    pago: await tx.pagoQuincena.findUniqueOrThrow({ where: { id: pagoId } }),
    created: true
  };
}
