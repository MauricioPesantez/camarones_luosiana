import { PUBLIC_PRODUCT_SELECT } from '@/lib/product-select';
import { Prisma } from '@prisma/client';

import { parseComprobanteKey } from '@/lib/comprobantes';
import {
  bloquearCajaAbierta,
  CajaNoDisponibleError,
  exigirCajaAbierta
} from '@/lib/caja';
import { prisma } from '@/lib/db';
import {
  emitirDespuesDelCommit,
  prepararFacturaAlCobrar
} from '@/lib/facturacion/emision';
import { facturacionHabilitada } from '@/lib/facturacion/lambda';
import {
  ActoDeCobroInvalido,
  derivarClaveIdempotencia,
  validarActoDeCobro
} from '@/lib/order-payment-validaciones';
import { getSignedReadUrl, objectExists } from '@/lib/storage';
import { canCollectPayments, type AuthenticatedUser } from '@/lib/session';
import { dinero } from '@/lib/whatsapp-mensajes';
import { leerConfiguracion } from '@/lib/whatsapp-webhook';
import {
  aCentavos,
  aDolares,
  calcularMovimientosPago,
  ORIGEN_TRANSFERENCIA_PARCIAL,
  resumirMetodoPago,
  type PartePago
} from '@/types/cobro';
import { calcularSaldo } from '@/types/orden';
import { payableStates, paymentBlockReason } from './payment-policy';

export class PaymentConflictError extends Error {}
export class PaymentValidationError extends Error {}
export class PaymentNotFoundError extends Error {}
export class PaymentForbiddenError extends Error {}

const ORDER_WITH_ITEMS = {
  items: { include: { producto: { select: PUBLIC_PRODUCT_SELECT } } }
} satisfies Prisma.OrdenInclude;
const VIGENCIA_COMPROBANTE_WHATSAPP_SEGUNDOS = 24 * 60 * 60;

// El cobro no depende de quién creó la orden: cualquier rol habilitado para cobrar
// puede cerrar el pago de cualquier orden (turnos, relevos, caja compartida).
export function canUserCollectOrder(user: AuthenticatedUser): boolean {
  return canCollectPayments(user);
}

// Modificar los items de una orden sí sigue reservado a su creador (o al admin):
// editar productos de una orden ajena es una acción distinta a cobrarla.
export function canUserModifyOrder(
  user: AuthenticatedUser,
  order: { creadorId?: string | null; mesero: string }
): boolean {
  return (
    user.rol === 'admin' ||
    order.creadorId === user.id ||
    (!order.creadorId && order.mesero === user.nombre)
  );
}

function validateOrderCanBePaid(
  order: {
    anulada: boolean;
    tipoOperacion?: string;
    estado: string;
    tipoOrden: string;
    printRevision: number;
    total: Prisma.Decimal;
    montoPagado: Prisma.Decimal;
  },
  expectedRevision: number,
  origen: 'qr' | 'lista'
): void {
  const motivo = paymentBlockReason(order, origen);
  if (motivo === 'Esta orden ya fue cobrada')
    throw new PaymentConflictError(motivo);
  if (motivo) throw new PaymentValidationError(motivo);
  if (order.printRevision !== expectedRevision) {
    throw new PaymentConflictError(
      'La orden cambió. Recárgala y confirma el total actualizado.'
    );
  }
}

export async function collectOrderPayment(input: {
  orderId: string;
  partes: readonly PartePago[];
  expectedRevision: number;
  idempotencyKey: string;
  origen: 'qr' | 'lista';
  user: AuthenticatedUser;
}) {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw new PaymentValidationError('La revisión esperada es requerida');
  }
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(input.idempotencyKey)) {
    throw new PaymentValidationError('La clave de idempotencia no es válida');
  }

  const claves = input.partes
    .filter(
      parte =>
        parte.metodoPago === 'efectivo' || parte.metodoPago === 'transferencia'
    )
    .map(parte =>
      derivarClaveIdempotencia(input.idempotencyKey, parte.metodoPago)
    );

  const buscarCobroRegistrado = async () => {
    if (!claves.length) return null;
    const yaRegistradas = await prisma.cobro.findMany({
      where: { idempotencyKey: { in: claves } },
      select: { ordenId: true }
    });
    if (!yaRegistradas.length) return null;
    if (yaRegistradas.some(cobro => cobro.ordenId !== input.orderId)) {
      throw new PaymentConflictError('La clave de cobro ya fue utilizada');
    }
    return prisma.orden.findUniqueOrThrow({
      where: { id: input.orderId },
      include: ORDER_WITH_ITEMS
    });
  };
  const registrada = await buscarCobroRegistrado();
  if (registrada) return registrada;

  // Todo pago pertenece a una jornada financiera. La comprobacion ocurre
  // despues de la idempotencia: un reintento de un cobro ya guardado sigue
  // respondiendo bien aunque el administrador haya cerrado la caja entretanto.
  try {
    await exigirCajaAbierta();
  } catch (error) {
    const registrada = await buscarCobroRegistrado();
    if (registrada) return registrada;
    throw new PaymentConflictError(
      error instanceof Error ? error.message : 'La caja no está disponible'
    );
  }

  const existing = await prisma.orden.findUnique({
    where: { id: input.orderId }
  });
  if (!existing) throw new PaymentNotFoundError('Orden no encontrada');
  if (!canUserCollectOrder(input.user)) {
    throw new PaymentForbiddenError('Tu rol no puede cobrar órdenes');
  }
  try {
    validateOrderCanBePaid(existing, input.expectedRevision, input.origen);
  } catch (error) {
    // El mismo cobro pudo confirmarse entre la comprobación y la lectura de la orden.
    if (error instanceof PaymentConflictError) {
      const registrada = await buscarCobroRegistrado();
      if (registrada) return registrada;
    }
    throw error;
  }
  if (
    existing.origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL &&
    (input.partes.length !== 1 || input.partes[0].metodoPago !== 'efectivo')
  ) {
    throw new PaymentValidationError(
      'El saldo de este pedido mixto se cobra en efectivo'
    );
  }

  const saldo = calcularSaldo({
    total: existing.total.toString(),
    montoPagado: existing.montoPagado.toString()
  });
  try {
    validarActoDeCobro({ saldo, partes: input.partes });
  } catch (error) {
    if (error instanceof ActoDeCobroInvalido) {
      throw new PaymentValidationError(error.message);
    }
    throw error;
  }

  const nuevoMontoPagado = aDolares(
    aCentavos(existing.montoPagado.toString()) + aCentavos(saldo)
  );
  const nuevoEstado =
    input.origen === 'qr' ||
    ['lista', 'entregada', 'cobrada'].includes(existing.estado)
      ? 'cobrada'
      : existing.estado;
  const estadosCobrables = payableStates(existing, input.origen);

  // `validarActoDeCobro` garantiza a lo sumo una parte por método en un mismo
  // acto, asi que nunca hay mas de una parte en transferencia que verificar aca.
  const parteTransferencia = input.partes.find(
    parte => parte.metodoPago === 'transferencia'
  );

  // La key nunca se acepta como viene: solo cuenta si es un string de verdad (no
  // un array ni un objeto que coincidiera con el regex al coercionar), recortado.
  // Vacío o de otro tipo se trata como ausente para no persistir "" en vez de null.
  // Este es el valor resuelto que se usa en el resto de la función, nunca el input.
  let comprobanteKey: string | null =
    typeof parteTransferencia?.comprobanteTransferenciaKey === 'string'
      ? parteTransferencia.comprobanteTransferenciaKey.trim() || null
      : null;

  // Tiene que tener la forma exacta que arma el servidor, apuntar a ESTA orden,
  // y el objeto tiene que existir de verdad. Se resuelve antes de entrar al
  // `$transaction`: es una llamada de I/O externa (S3), no debe mantener la
  // transacción de la base de datos abierta.
  if (comprobanteKey) {
    const parsed = parseComprobanteKey(comprobanteKey);
    if (!parsed || parsed.ordenId !== input.orderId) {
      throw new PaymentValidationError(
        'El comprobante no corresponde a esta orden'
      );
    }
    try {
      if (!(await objectExists(comprobanteKey))) {
        throw new PaymentValidationError(
          'El comprobante no se guardó, reintenta'
        );
      }
    } catch (error) {
      if (error instanceof PaymentValidationError) throw error;
      // El storage puede fallar por una causa que no es "el objeto no existe"
      // (credenciales vencidas, endpoint caído, permiso de solo escritura). El pago
      // nunca puede depender de esa disponibilidad: se deja constancia del error
      // para poder diagnosticar la caída y se sigue como si no hubiera llegado
      // ninguna key, igual que si el cliente nunca hubiera subido nada.
      console.error(
        'No se pudo verificar el comprobante en el storage, se cobra sin él:',
        error
      );
      comprobanteKey = null;
    }
  }

  // Se permite cobrar una transferencia sin comprobante, pero queda asentado en
  // el historial: usa el valor ya resuelto arriba, asi que una caida del storage
  // tambien cae en este camino.
  const sinComprobante = Boolean(parteTransferencia) && !comprobanteKey;
  const whatsapp = parteTransferencia ? leerConfiguracion(process.env) : null;
  let enlaceComprobante: string | null = null;
  if (whatsapp?.habilitado && comprobanteKey) {
    try {
      enlaceComprobante = await getSignedReadUrl(
        comprobanteKey,
        VIGENCIA_COMPROBANTE_WHATSAPP_SEGUNDOS
      );
    } catch (error) {
      console.error(
        'No se pudo firmar el enlace de WhatsApp para el comprobante:',
        error instanceof Error ? error.name : 'desconocido'
      );
    }
  }

  try {
    const { orden, facturaId } = await prisma.$transaction(async tx => {
      await bloquearCajaAbierta(tx);

      // El filtro por `montoPagado` es el candado optimista del dinero: si otro
      // cobrador cerro el saldo entre la lectura y esta escritura, no coincide.
      const updated = await tx.orden.updateMany({
        where: {
          id: input.orderId,
          anulada: false,
          printRevision: input.expectedRevision,
          montoPagado: existing.montoPagado,
          estado: { in: estadosCobrables }
        },
        data: {
          montoPagado: nuevoMontoPagado,
          cobrada: true,
          fechaCobro: new Date(),
          cobradaPor: input.user.nombre,
          cobradaPorId: input.user.id,
          origenCobro: input.origen,
          estado: nuevoEstado
        }
      });
      if (updated.count !== 1) {
        throw new PaymentConflictError(
          'La orden fue cobrada, anulada o modificada al mismo tiempo.'
        );
      }

      for (const parte of input.partes) {
        const cobro = await tx.cobro.create({
          data: {
            ordenId: input.orderId,
            metodoPago: parte.metodoPago,
            monto: parte.monto,
            montoTotal: existing.total,
            costoEnvio: existing.costoEnvio ?? 0,
            ...calcularMovimientosPago(parte),
            cobradoPorId: input.user.id,
            cobradoPorNombre: input.user.nombre,
            cobradoPorRol: input.user.rol,
            origen: input.origen,
            idempotencyKey: derivarClaveIdempotencia(
              input.idempotencyKey,
              parte.metodoPago
            ),
            comprobanteTransferenciaKey:
              parte.metodoPago === 'transferencia' ? comprobanteKey : null
          },
          select: { id: true, monto: true }
        });

        if (whatsapp?.habilitado && parte.metodoPago === 'transferencia') {
          await tx.whatsappSalida.create({
            data: {
              sessionId: whatsapp.sessionId,
              ordenId: input.orderId,
              tipo: 'COBRO_TRANSFERENCIA',
              destino: whatsapp.grupoChatId,
              clave: `transferencia:${cobro.id}`,
              texto: [
                `Transferencia confirmada · Orden #${existing.numeroDiario ?? existing.id.slice(-6)}`,
                `Monto transferido: ${dinero(cobro.monto)}`,
                enlaceComprobante ??
                  (comprobanteKey
                    ? 'Comprobante disponible en el POS'
                    : 'Sin comprobante adjunto')
              ].join('\n')
            }
          });
        }
      }

      // `Orden.metodoPago` es dato de presentacion: resume TODOS los pagos de la
      // orden, no solo los de este acto.
      const pagos = await tx.cobro.findMany({
        where: { ordenId: input.orderId },
        select: { metodoPago: true }
      });
      const metodoResumido = resumirMetodoPago(pagos);
      await tx.orden.update({
        where: { id: input.orderId },
        data: { metodoPago: metodoResumido }
      });

      const detallePartes = input.partes
        .map(parte => `${parte.metodoPago} $${Number(parte.monto).toFixed(2)}`)
        .join(' + ');
      await tx.historialOrden.create({
        data: {
          ordenId: input.orderId,
          tipoAccion: 'orden_cobrada',
          descripcion: `Cobro de $${saldo.toFixed(2)} por ${input.user.nombre}: ${detallePartes}${sinComprobante ? ' · sin comprobante de transferencia' : ''}`,
          datosAntes: {
            montoPagado: Number(existing.montoPagado),
            metodoPago: existing.metodoPago
          },
          datosDespues: {
            montoPagado: nuevoMontoPagado,
            metodoPago: metodoResumido,
            total: Number(existing.total),
            costoEnvio: Number(existing.costoEnvio ?? 0),
            partes: input.partes.map(parte => ({
              metodoPago: parte.metodoPago,
              monto: Number(parte.monto)
            }))
          },
          usuarioNombre: input.user.nombre,
          usuarioRol: input.user.rol,
          diferenciaTotal: 0
        }
      });

      const facturaId = facturacionHabilitada()
        ? await prepararFacturaAlCobrar(tx, input.orderId)
        : null;
      const orden = await tx.orden.findUniqueOrThrow({
        where: { id: input.orderId },
        include: ORDER_WITH_ITEMS
      });
      return { orden, facturaId };
    });
    await emitirDespuesDelCommit(facturaId);
    return orden;
  } catch (error) {
    if (
      error instanceof CajaNoDisponibleError ||
      error instanceof PaymentConflictError ||
      (error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002')
    ) {
      // Carrera resuelta por el otro lado: si las claves derivadas ya existen y
      // son de esta orden, el acto si se registro.
      const registrada = await buscarCobroRegistrado();
      if (registrada) return registrada;
      if (error instanceof CajaNoDisponibleError) {
        throw new PaymentConflictError(error.message);
      }
      if (error instanceof PaymentConflictError) throw error;
      throw new PaymentConflictError('La orden ya fue cobrada');
    }
    throw error;
  }
}
