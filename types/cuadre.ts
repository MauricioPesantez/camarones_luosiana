import {
  calcularLiquidacionDomicilio,
  calcularSaldo,
  esMetodoPago,
  obtenerCostoEnvio
} from './orden';
import { ESTADO_RETIRO_ANULADO, METODO_RETIRO_TRANSFERENCIA } from './retiro';
import { ORIGEN_TRANSFERENCIA_PARCIAL } from './cobro';

export interface PagoParaCuadre {
  metodoPago: string;
  monto: number | string;
  /** Si la fecha del pago cae dentro del rango del cierre. Lo decide la ruta. */
  enRango: boolean;
  /** Estado del `Cobro`: "CONFIRMADO" | "REEMBOLSO_PENDIENTE" | "REEMBOLSADO". */
  estado?: string | null;
  origen?: string | null;
}

export interface OrdenParaCuadre {
  tipoOperacion?: string;
  /** Orden cargada a la cuenta de un empleado: no entra dinero al local. */
  empleadoId?: string | null;
  cobrada: boolean;
  tipoOrden?: string | null;
  total: number | string;
  costoEnvio?: number | string | null;
  montoPagado?: number | string | null;
  /** Metodo resumido. Solo se usa como fallback de ordenes sin filas de pago. */
  metodoPago?: string | null;
  estado?: string | null;
  origenCobro?: string | null;
  estadoCobro?: string | null;
  /** Anulada logicamente: se sigue viendo, pero no cuenta como venta. */
  anulada?: boolean | null;
  pagos?: readonly PagoParaCuadre[];
}

export interface RetiroParaCuadre {
  monto: number | string;
  estado: string;
  metodoPago?: string | null;
}

export interface ResumenCuadre {
  /** Efectivo registrado al iniciar la jornada. */
  fondoInicial: number;
  /** Ordenes que cuentan: las anuladas quedan fuera de este total. */
  totalOrdenes: number;
  ordenesCobradas: number;
  ordenesSinCobrar: number;
  /** Ordenes anuladas por un admin. Se informan, no se suman. */
  ordenesAnuladas: number;
  /** Venta que se perdio al anular, sin el envio. Solo informativa. */
  ventasAnuladas: number;
  /** Venta del local: totales sin el envio, cobradas y no cobradas. */
  ventasTotales: number;
  ventasSinCobrar: number;
  /** Venta que todavia falta recibir: la de las no cobradas menos sus abonos del rango. */
  ventaPorCobrar: number;
  ventasCobradas: number;
  efectivoVentasDirectas: number;
  efectivoCobradoMotorizados: number;
  efectivoEntregadoMotorizados: number;
  efectivoEnCaja: number;
  /** Venta propia cobrada por transferencia, sin el envio. */
  transferenciasVentas: number;
  /** Lo que realmente llego al banco: incluye el envio que se devuelve. */
  depositosRecibidos: number;
  /** Dinero del motorizado que paso por las ordenes cobradas. No es ingreso. */
  enviosMotorizados: number;
  /** Efectivo que los empleados sacaron de la caja. Los anulados no cuentan. */
  retirosEfectivo: number;
  cantidadRetiros: number;
  /** Adelantos que salieron del banco. Los anulados no cuentan. */
  adelantosTransferencia: number;
  cantidadAdelantosTransferencia: number;
  /**
   * Deuda con el cliente, no una venta: es lo que el cliente pago y todavia hay
   * que devolverle, asi que va en bruto e incluye el envio.
   */
  montoReembolsoPendiente: number;
  /**
   * Ordenes que recibieron algun pago pero todavia deben. Aparecen cuando una
   * orden ya pagada crece. No se puede cerrar el dia con ninguna: es la red
   * que evita que un cobro cruce a la caja del dia siguiente.
   */
  ordenesConSaldoPendiente: number;
  montoSaldoPendiente: number;
}

/**
 * Orden que alguien todavia puede cobrar: el mismo criterio con el que el
 * aviso al grupo (`/api/admin/ordenes/por-cobrar`) arma su lista.
 */
export function estaPorCobrar(orden: {
  cobrada: boolean;
  anulada?: boolean | null;
  empleadoId?: string | null;
  estado: string;
}): boolean {
  return (
    !orden.cobrada &&
    !orden.anulada &&
    !orden.empleadoId &&
    orden.estado !== 'cancelada' &&
    orden.estado !== 'pendiente_aprobacion_stock'
  );
}

function aCentavos(valor: number | string | null | undefined): number {
  return Math.round(Number(valor ?? 0) * 100);
}

function aDolares(centavos: number): number {
  return centavos / 100;
}

/**
 * Resume el dinero del dia.
 *
 * Regla que manda sobre todo lo demas: el costo de envio no es del local, asi
 * que no entra en ninguna cifra de venta. Se descuenta de toda orden a
 * domicilio, sin importar el metodo de pago ni si la orden es anterior a que
 * se registrara la modalidad.
 *
 * De ahi se desprende la liquidacion con el motorizado:
 * - efectivo: el motorizado cobra el total al cliente y entrega al local la
 *   venta propia; el envio nunca toca la caja;
 * - transferencia: el cliente deposita el total, asi que el banco recibe el
 *   envio y el local se lo devuelve al motorizado en efectivo.
 *
 * Los retiros son la otra mitad de la caja: gastos que los empleados pagan con
 * el efectivo del dia. Solo tocan `efectivoEnCaja`; no son una venta ni una
 * venta negativa, asi que ninguna cifra de venta los mira.
 *
 * Una orden anulada se trata igual que un retiro anulado: se recibe, se informa
 * aparte y no entra en ninguna cifra. Que el dato llegue y se descarte aqui (en
 * vez de filtrarse en la consulta) es lo que permite mostrarla tachada en la
 * pantalla sin arriesgar que alguna cifra la sume por descuido.
 */
export function calcularResumenCuadre(
  ordenes: readonly OrdenParaCuadre[],
  retiros: readonly RetiroParaCuadre[] = [],
  fondoInicial: number | string = 0
): ResumenCuadre {
  ordenes = ordenes.filter(
    orden => orden.tipoOperacion !== 'CONSUMO_EMPLEADO' && !orden.empleadoId
  );
  const ordenesAnuladas = ordenes.filter(orden => orden.anulada === true);
  const ordenesVigentes = ordenes.filter(orden => orden.anulada !== true);
  const ventasAnuladas = ordenesAnuladas.reduce(
    (total, orden) =>
      total + aCentavos(orden.total) - aCentavos(obtenerCostoEnvio(orden)),
    0
  );

  const resumen = ordenesVigentes.reduce(
    (acumulado, orden) => {
      const total = aCentavos(orden.total);
      const costoEnvio = aCentavos(obtenerCostoEnvio(orden));
      const ventaPropia = total - costoEnvio;
      const pagos = orden.pagos ?? [];
      const mixtoRechazado =
        orden.estado === 'cancelada' &&
        orden.origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL;

      if (!mixtoRechazado) acumulado.ventasTotales += ventaPropia;

      // Una orden con algun pago pero todavia con deuda es una orden que
      // crecio despues de cobrada. Se cuenta aparte, aunque no este cerrada.
      const saldo = aCentavos(
        calcularSaldo({ total: orden.total, montoPagado: orden.montoPagado })
      );
      if (!mixtoRechazado && saldo > 0 && aCentavos(orden.montoPagado) > 0) {
        acumulado.ordenesConSaldoPendiente += 1;
        acumulado.montoSaldoPendiente += saldo;
      }

      // El dinero que entro se cuenta pago a pago, este la orden cerrada o no:
      // el efectivo de una orden a medio pagar ya esta en la caja.
      const pagosEnRango = pagos.filter(pago => pago.enRango);
      const efectivoEnRango = pagosEnRango
        .filter(pago => pago.metodoPago === 'efectivo')
        .reduce((suma, pago) => suma + aCentavos(pago.monto), 0);
      const transferenciaEnRango = pagosEnRango
        .filter(pago => pago.metodoPago === 'transferencia')
        .reduce((suma, pago) => suma + aCentavos(pago.monto), 0);

      if (pagos.length > 0) {
        if (orden.tipoOrden === 'domicilio') {
          // El deposito bancario se reconoce apenas llega, sin esperar a
          // que la orden cierre: es un hecho objetivo del dia (el banco
          // recibio ese dinero hoy), independiente de la liquidacion.
          acumulado.depositosRecibidos += transferenciaEnRango;

          // La liquidacion con el motorizado, en cambio, solo se reconoce
          // el dia en que el pago que CERRO la orden cae en este rango.
          // `orden.cobrada` ya llega resuelto a "el pago que cerro esta
          // orden cayo en este rango" (la ruta lo sobreescribe con
          // `cobradaEnFecha` antes de llamar aqui). Reconocerla antes -con
          // cualquier pago presente, sin importar la fecha- duplica el
          // credito: la misma orden puede aparecer en el reporte de dos
          // dias distintos (por `createdAt` un dia, por `pagos.some` otro),
          // y sin esta guardia cada aparicion volveria a sumar la
          // liquidacion completa.
          if (orden.cobrada) {
            // Sobre TODO el efectivo de la orden, no solo el de este
            // rango: el envio se liquida una sola vez, con la imagen
            // completa de cuanto efectivo entro en total.
            const efectivoTotal = pagos
              .filter(pago => pago.metodoPago === 'efectivo')
              .reduce((suma, pago) => suma + aCentavos(pago.monto), 0);
            const liquidacion = calcularLiquidacionDomicilio(
              orden,
              aDolares(efectivoTotal)
            );
            const entregaElLocal = aCentavos(liquidacion?.entregaElLocal ?? 0);
            const entregaElMotorizado = aCentavos(
              liquidacion?.entregaElMotorizado ?? 0
            );

            acumulado.efectivoCobradoMotorizados += entregaElMotorizado;
            acumulado.efectivoEntregadoMotorizados += entregaElLocal;
            acumulado.transferenciasVentas +=
              transferenciaEnRango - entregaElLocal;
          } else {
            // El anticipo de Digital ya entró al banco; la carrera se liquida al cerrar.
            acumulado.transferenciasVentas += pagosEnRango
              .filter(
                pago =>
                  pago.origen === ORIGEN_TRANSFERENCIA_PARCIAL &&
                  pago.metodoPago === 'transferencia'
              )
              .reduce((suma, pago) => suma + aCentavos(pago.monto), 0);
          }
          // Si todavia no cierra, la venta propia por transferencia de
          // este pago se difiere: no hay forma de saber cuanto de esta
          // transferencia es venta propia sin la liquidacion completa.
        } else {
          acumulado.efectivoVentasDirectas += efectivoEnRango;
          acumulado.transferenciasVentas += transferenciaEnRango;
          acumulado.depositosRecibidos += transferenciaEnRango;
        }
      }

      // El reembolso es lo que hay que devolverle al cliente: va en bruto,
      // porque el cliente pago el envio junto con el pedido. Con multipago
      // solo una parte puede estar pendiente de reembolso, asi que se suma
      // nada mas el monto de esa parte, no el total de la orden. El fallback
      // al total completo queda solo para ordenes historicas sin filas de
      // pago, donde no hay forma de saber cuanto de la orden esta pendiente.
      if (pagos.length > 0) {
        const reembolsoPendienteDeEstaOrden = pagos
          .filter(
            pago =>
              pago.estado === 'REEMBOLSO_PENDIENTE' &&
              (orden.cobrada ||
                (pago.enRango && pago.origen === ORIGEN_TRANSFERENCIA_PARCIAL))
          )
          .reduce((suma, pago) => suma + aCentavos(pago.monto), 0);
        acumulado.montoReembolsoPendiente += reembolsoPendienteDeEstaOrden;
      } else if (orden.cobrada && orden.estadoCobro === 'REEMBOLSO_PENDIENTE') {
        acumulado.montoReembolsoPendiente += total;
      }
      if (mixtoRechazado) return acumulado;

      if (!orden.cobrada) {
        acumulado.ordenesSinCobrar += 1;
        acumulado.ventasSinCobrar += ventaPropia;
        const tieneAnticipo = pagos.some(
          pago => pago.origen === ORIGEN_TRANSFERENCIA_PARCIAL
        );
        acumulado.ventaPorCobrar += tieneAnticipo
          ? Math.max(0, saldo - costoEnvio)
          : Math.max(0, ventaPropia - efectivoEnRango - transferenciaEnRango);
        return acumulado;
      }

      acumulado.ordenesCobradas += 1;
      acumulado.ventasCobradas += ventaPropia;
      acumulado.enviosMotorizados += costoEnvio;

      // Fallback historico: ordenes cobradas antes de que existieran las filas
      // de pago. Se leen por `metodoPago` con la logica de siempre.
      if (pagos.length > 0 || !esMetodoPago(orden.metodoPago)) {
        return acumulado;
      }

      if (orden.tipoOrden === 'domicilio') {
        if (orden.metodoPago === 'efectivo') {
          acumulado.efectivoCobradoMotorizados += ventaPropia;
        } else {
          acumulado.transferenciasVentas += ventaPropia;
          acumulado.depositosRecibidos += total;
          acumulado.efectivoEntregadoMotorizados += costoEnvio;
        }
        return acumulado;
      }

      if (orden.metodoPago === 'efectivo') {
        acumulado.efectivoVentasDirectas += ventaPropia;
      } else {
        acumulado.transferenciasVentas += ventaPropia;
        acumulado.depositosRecibidos += ventaPropia;
      }

      return acumulado;
    },
    {
      ordenesCobradas: 0,
      ordenesSinCobrar: 0,
      ventasTotales: 0,
      ventasSinCobrar: 0,
      ventaPorCobrar: 0,
      ventasCobradas: 0,
      efectivoVentasDirectas: 0,
      efectivoCobradoMotorizados: 0,
      efectivoEntregadoMotorizados: 0,
      transferenciasVentas: 0,
      depositosRecibidos: 0,
      enviosMotorizados: 0,
      montoReembolsoPendiente: 0,
      ordenesConSaldoPendiente: 0,
      montoSaldoPendiente: 0
    }
  );

  let retirosEfectivo = 0;
  let cantidadRetiros = 0;
  let adelantosTransferencia = 0;
  let cantidadAdelantosTransferencia = 0;

  for (const retiro of retiros) {
    if (retiro.estado === ESTADO_RETIRO_ANULADO) continue;

    const montoCentavos = aCentavos(retiro.monto);
    if (retiro.metodoPago === METODO_RETIRO_TRANSFERENCIA) {
      adelantosTransferencia += montoCentavos;
      cantidadAdelantosTransferencia += 1;
    } else {
      retirosEfectivo += montoCentavos;
      cantidadRetiros += 1;
    }
  }
  const fondoInicialCentavos = aCentavos(fondoInicial);

  return {
    fondoInicial: aDolares(fondoInicialCentavos),
    totalOrdenes: ordenesVigentes.length,
    ordenesCobradas: resumen.ordenesCobradas,
    ordenesSinCobrar: resumen.ordenesSinCobrar,
    ordenesAnuladas: ordenesAnuladas.length,
    ventasAnuladas: aDolares(ventasAnuladas),
    ventasTotales: aDolares(resumen.ventasTotales),
    ventasSinCobrar: aDolares(resumen.ventasSinCobrar),
    ventaPorCobrar: aDolares(resumen.ventaPorCobrar),
    ventasCobradas: aDolares(resumen.ventasCobradas),
    efectivoVentasDirectas: aDolares(resumen.efectivoVentasDirectas),
    efectivoCobradoMotorizados: aDolares(resumen.efectivoCobradoMotorizados),
    efectivoEntregadoMotorizados: aDolares(
      resumen.efectivoEntregadoMotorizados
    ),
    efectivoEnCaja: aDolares(
      fondoInicialCentavos +
        resumen.efectivoVentasDirectas +
        resumen.efectivoCobradoMotorizados -
        resumen.efectivoEntregadoMotorizados -
        retirosEfectivo
    ),
    transferenciasVentas: aDolares(resumen.transferenciasVentas),
    depositosRecibidos: aDolares(resumen.depositosRecibidos),
    enviosMotorizados: aDolares(resumen.enviosMotorizados),
    retirosEfectivo: aDolares(retirosEfectivo),
    cantidadRetiros,
    adelantosTransferencia: aDolares(adelantosTransferencia),
    cantidadAdelantosTransferencia,
    montoReembolsoPendiente: aDolares(resumen.montoReembolsoPendiente),
    ordenesConSaldoPendiente: resumen.ordenesConSaldoPendiente,
    montoSaldoPendiente: aDolares(resumen.montoSaldoPendiente)
  };
}
