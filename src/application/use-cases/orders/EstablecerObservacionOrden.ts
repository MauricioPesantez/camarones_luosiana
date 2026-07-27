import type { OrderRepository } from "@/application/ports/OrderRepository";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

/** Estados terminales: una orden cerrada o cancelada ya no se anota. */
const ESTADOS_TERMINALES: readonly OrderStatus[] = [
  OrderStatus.CERRADA,
  OrderStatus.CANCELADA,
];

/**
 * Caso de uso `EstablecerObservacionOrden` (R19.2).
 *
 * Registra o borra la indicación de preparación de la orden completa. No toca
 * stock ni montos, así que no necesita transacción: es una sola escritura.
 */
export class EstablecerObservacionOrden {
  constructor(private readonly orders: OrderRepository) {}

  async ejecutar(
    orderId: string,
    observacion: string | null,
  ): Promise<Result<Order>> {
    const order = await this.orders.obtener(orderId);
    if (!order) {
      return err(
        new DomainError(`No existe la orden ${orderId}`, "ORDER_NO_ENCONTRADA"),
      );
    }

    if (ESTADOS_TERMINALES.includes(order.estado)) {
      return err(
        new DomainError(
          `No se puede anotar una orden en estado ${order.estado}`,
          "ORDER_ESTADO_NO_PERMITE_EDITAR",
        ),
      );
    }

    try {
      order.cambiarObservacion(observacion);
    } catch (e) {
      if (e instanceof DomainError) {
        return err(e);
      }
      throw e;
    }

    await this.orders.guardar(order);
    return ok(order);
  }
}
