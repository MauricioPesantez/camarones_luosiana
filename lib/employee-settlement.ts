import { Prisma } from '@prisma/client';
import type { AccountActor, AccountTx } from './employee-account';
import {
  AccountError,
  accountBalance,
  appendEmployeeMovement
} from './employee-account';
import {
  buildEmployeeSettlementLines,
  enqueueEmployeeReceipt
} from './employee-print';
import type { SeleccionDeuda } from './nomina/tipos';

/**
 * Cuerpo de un descuento de sueldo: valida saldo, congela el snapshot, crea la
 * liquidación, asienta el movimiento y encola el comprobante. La búsqueda
 * idempotente y la revisión esperada quedan en quien llama.
 */
export async function createEmployeeSettlement(
  tx: AccountTx,
  input: {
    empleado: { id: string; nombre: string; cuentaRevision: number };
    actor: AccountActor;
    cents: number;
    fecha: string;
    idempotencyKey: string;
    requestHash: string;
    imprimir?: boolean;
    asignacion?: SeleccionDeuda[];
  }
) {
  const {
    empleado,
    actor,
    cents,
    fecha,
    idempotencyKey: key,
    requestHash: hash,
    asignacion
  } = input;
  const id = empleado.id;
  const date = new Date(`${fecha}T12:00:00.000Z`);
  const monto = new Prisma.Decimal(cents).div(100);
  if (asignacion) {
    const suma = asignacion.reduce(
      (a, s) => a.plus(s.monto),
      new Prisma.Decimal(0)
    );
    if (!suma.equals(monto))
      throw new AccountError(
        'La asignación de deudas no coincide con el descuento'
      );
  }
  const balance = await accountBalance(tx, id);
  if (new Prisma.Decimal(cents).greaterThan(balance.decimal.mul(100)))
    throw new AccountError('El descuento supera el saldo pendiente', 409);
  const anterior = await tx.liquidacionEmpleado.findFirst({
    where: { empleadoId: id },
    orderBy: { corteSecuencia: 'desc' }
  });
  // El movimiento del cierre anterior ocupa corteSecuencia + 1; su efecto
  // ya está incluido en saldoPosterior y no debe sumarse otra vez.
  const movimientos = await tx.movimientoCuentaEmpleado.findMany({
    where: {
      empleadoId: id,
      secuencia: {
        gt: anterior ? anterior.corteSecuencia + 1 : 0,
        lte: empleado.cuentaRevision
      }
    },
    orderBy: { secuencia: 'asc' }
  });
  const snapshot = JSON.parse(
    JSON.stringify({
      version: 1,
      empleado: { id, nombre: empleado.nombre },
      autor: actor,
      fechaDescuento: fecha,
      corteSecuencia: empleado.cuentaRevision,
      liquidacionAnteriorId: anterior?.id ?? null,
      saldoArrastrado: anterior?.saldoPosterior.toNumber() ?? 0,
      saldoAnterior: balance.saldo,
      montoAplicado: cents / 100,
      saldoPosterior: balance.decimal.minus(monto).toNumber(),
      movimientos
    })
  );
  const result = await tx.liquidacionEmpleado.create({
    data: {
      empleadoId: id,
      empleadoNombre: empleado.nombre,
      autorId: actor.id,
      autorNombre: actor.nombre,
      autorRol: actor.rol,
      fechaDescuento: date,
      saldoAnterior: balance.decimal,
      montoAplicado: monto,
      saldoPosterior: balance.decimal.minus(monto),
      corteSecuencia: empleado.cuentaRevision,
      snapshot,
      idempotencyKey: key,
      requestHash: hash
    }
  });
  await appendEmployeeMovement(tx, {
    empleadoId: id,
    tipo: 'DESCUENTO_SUELDO',
    monto: monto.negated(),
    motivo: 'Descuento de sueldo',
    autor: actor,
    origenClave: `liquidacion:${result.id}`,
    idempotencyKey: `liquidacion:${key}`,
    liquidacionId: result.id,
    fechaHecho: date,
    requireActive: false,
    ...(asignacion ? { detalle: { asignacion } } : {})
  });
  if (input.imprimir !== false)
    await enqueueEmployeeReceipt(tx, {
      documentId: result.id,
      liquidacionId: result.id,
      lines: buildEmployeeSettlementLines(result)
    });
  return result;
}
