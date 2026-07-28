import { MetodoPago } from "@/domain/order/MetodoPago";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

/**
 * Lógica de vista pura de la pantalla de cobro (R9).
 *
 * Sin React ni fetching: qué órdenes son cobrables, etiquetas de método,
 * mensajes de confirmación/toast y formato de monto. Aislado para probarlo en
 * Node; el container y los presenters solo consumen estas funciones.
 */

export const ETIQUETA_METODO: Record<MetodoPago, string> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
};

/**
 * Estados cobrables por canal (R9.2, R9.6). Espejo cliente de
 * `Order.ESTADOS_COBRABLES`; el servidor sigue siendo la autoridad.
 *
 * `DELIVERY` y `RETIRAR` cobran desde que la orden entra a cocina —el cliente
 * paga por transferencia antes de que el pedido salga—; `SALON` cobra en
 * `LISTA`, que es su último paso antes de `COBRADA`.
 */
const ESTADOS_COBRABLES: Record<OrderChannel, readonly OrderStatus[]> = {
  [OrderChannel.SALON]: [OrderStatus.LISTA],
  [OrderChannel.RETIRAR]: [
    OrderStatus.ENVIADA_A_COCINA,
    OrderStatus.EN_PREPARACION,
    OrderStatus.LISTA,
    OrderStatus.ENTREGADA,
  ],
  [OrderChannel.DELIVERY]: [
    OrderStatus.ENVIADA_A_COCINA,
    OrderStatus.EN_PREPARACION,
    OrderStatus.LISTA,
    OrderStatus.EN_CAMINO,
    OrderStatus.ENTREGADA,
  ],
};

/** Una orden es cobrable si su canal admite el estado y no está pagada (R9.6). */
export function esCobrable(order: OrderDTO): boolean {
  return !order.pagada && ESTADOS_COBRABLES[order.canal].includes(order.estado);
}

/**
 * Una orden ya pagada que sigue produciéndose (R9.6, R9.7): el dinero entró,
 * pero la comida no ha salido. El cajero necesita verlas para no volver a
 * cobrarlas ni preguntarse por qué no están en su lista.
 */
export function pagadaEnProduccion(order: OrderDTO): boolean {
  return order.pagada && order.estado !== OrderStatus.COBRADA;
}

/** Filtra las órdenes cobrables de la lista de activas. */
export function ordenesCobrables(orders: readonly OrderDTO[]): OrderDTO[] {
  return orders.filter(esCobrable).sort((a, b) => a.numero - b.numero);
}

/** Filtra las órdenes ya pagadas que siguen en producción, para mostrarlas aparte. */
export function ordenesPagadasEnProduccion(
  orders: readonly OrderDTO[],
): OrderDTO[] {
  return orders.filter(pagadaEnProduccion).sort((a, b) => a.numero - b.numero);
}

/** Formatea un monto como moneda: `$12.50`. */
export function formatMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** Mensaje del modal de confirmación de cobro (R9.4). */
export function mensajeConfirmarCobro(
  total: number,
  metodo: MetodoPago,
): string {
  return `¿Registrar el cobro de ${formatMoney(total)} en ${ETIQUETA_METODO[metodo]}?`;
}

/** Toast tras registrar el cobro (R9.4). */
export function mensajeCobroRegistrado(numero: number): string {
  return `Cobro registrado · orden #${numero}`;
}

/** Toast al cargar el comprobante de transferencia (R9.5). */
export const MENSAJE_COMPROBANTE_CARGADO = "Comprobante cargado";

/**
 * Un cobro es enviable si hay orden cobrable y, en transferencia, comprobante
 * cargado (R9.3). En efectivo no requiere adjunto.
 */
export function puedeRegistrarCobro(
  order: OrderDTO | null,
  metodo: MetodoPago,
  tieneComprobante: boolean,
): boolean {
  if (!order || !esCobrable(order)) return false;
  if (metodo === MetodoPago.TRANSFERENCIA) return tieneComprobante;
  return true;
}
