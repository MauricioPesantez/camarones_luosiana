import 'server-only';
import {
  aCentavos,
  aDolares,
  montoACobrarEnCaja,
  montoARepartirEnMixto,
  ORIGEN_TRANSFERENCIA_PARCIAL,
  partesDeCobroMixto
} from '../types/cobro';
import { calcularLiquidacionDomicilio, calcularSaldo } from '../types/orden';
import {
  validarActoDeCobro,
  ActoDeCobroInvalido
} from './order-payment-validaciones';
import type {
  PresentacionCobro,
  PrevisualizacionMixto
} from '../types/por-cobrar';

type Importe = number | string | { toString(): string };
export interface OrdenImportes {
  tipoOrden: string;
  total: Importe;
  montoPagado: Importe;
  costoEnvio: Importe | null;
  origenCobro?: string | null;
  items?: readonly { subtotal: Importe }[];
}

export function presentarCobro(order: OrdenImportes): PresentacionCobro {
  const saldo = calcularSaldo({
    total: order.total.toString(),
    montoPagado: order.montoPagado.toString()
  });
  const esPrimerPago = aCentavos(order.montoPagado.toString()) <= 0;
  const saldoSoloEfectivo = order.origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL;
  const costoEnvio = Number(order.costoEnvio ?? 0);
  const base = { tipoOrden: order.tipoOrden, saldo, costoEnvio, esPrimerPago };
  const liquidacion = saldoSoloEfectivo
    ? calcularLiquidacionDomicilio(
        { tipoOrden: order.tipoOrden, costoEnvio },
        saldo
      )
    : null;
  const efectivo =
    liquidacion?.entregaElMotorizado ??
    (esPrimerPago
      ? montoACobrarEnCaja({ ...base, total: saldo, metodoPago: 'efectivo' })
      : saldo);
  const mixto = montoARepartirEnMixto(base);
  const envioPendiente = aDolares(aCentavos(saldo) - aCentavos(mixto));
  const conEnvio =
    order.tipoOrden === 'domicilio' && esPrimerPago && costoEnvio > 0;
  return {
    saldo,
    saldoSoloEfectivo,
    subtotalProductos: aDolares(
      (order.items ?? []).reduce(
        (sum, item) => sum + aCentavos(item.subtotal.toString()),
        0
      )
    ),
    efectivo,
    transferencia: saldo,
    mixto,
    envioPendiente,
    explicacionEfectivo: liquidacion
      ? `El cliente paga $${saldo.toFixed(2)} en efectivo. ${
          liquidacion.entregaElLocal > 0
            ? `Caja le entrega $${liquidacion.entregaElLocal.toFixed(2)} al motorizado para completar la carrera.`
            : `El motorizado conserva $${costoEnvio.toFixed(2)} del envío y entrega $${efectivo.toFixed(2)} a Caja.`
        }`
      : conEnvio
        ? `El cliente paga $${saldo.toFixed(2)}; el motorizado entrega $${efectivo.toFixed(2)} al local y conserva $${costoEnvio.toFixed(2)} del envío.`
        : null,
    explicacionTransferencia: conEnvio
      ? `El local recibe $${saldo.toFixed(2)} por transferencia y entrega $${costoEnvio.toFixed(2)} del envío al motorizado.`
      : null,
    partesEfectivo: [{ metodoPago: 'efectivo', monto: saldo }],
    partesTransferencia: [{ metodoPago: 'transferencia', monto: saldo }]
  };
}

export function previsualizarMixto(
  order: OrdenImportes,
  valor: unknown
): PrevisualizacionMixto {
  if (typeof valor !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(valor)) {
    throw new ActoDeCobroInvalido(
      'Escribe un importe en efectivo válido, con hasta dos decimales'
    );
  }
  const vista = presentarCobro(order);
  if (vista.saldoSoloEfectivo) {
    throw new ActoDeCobroInvalido(
      'El saldo de este pedido mixto se cobra en efectivo'
    );
  }
  const partes = partesDeCobroMixto({
    tipoOrden: order.tipoOrden,
    saldo: vista.saldo,
    costoEnvio: Number(order.costoEnvio ?? 0),
    esPrimerPago: aCentavos(order.montoPagado.toString()) <= 0,
    efectivoEnCaja: valor
  });
  validarActoDeCobro({ saldo: vista.saldo, partes });
  return {
    partes,
    efectivo: aDolares(aCentavos(valor)),
    transferencia: partes[1].monto
  };
}
