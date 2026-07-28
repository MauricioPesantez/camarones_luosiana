import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { RealtimeNotifier } from "@/application/ports/RealtimeNotifier";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { transicionarConHistorial } from "./transicionarOrden";

/** Canal de notificación del KDS (R14). */
const CANAL_ORDENES = "orders";

/**
 * Descripción de la entrega según el canal (R6.4).
 *
 * "Entregar" son dos acciones físicas distintas y compartían un solo texto: en
 * `RETIRAR` el pedido lo recoge el cliente en el local; en `DELIVERY` llega a su
 * destino. `SALON` no pasa por aquí —no tiene paso de entrega— pero el `Record`
 * es exhaustivo a propósito: un canal nuevo no compila hasta tener su texto.
 */
const DESCRIPCION_ENTREGA: Record<OrderChannel, string> = {
  [OrderChannel.SALON]: "Entregada en mesa",
  [OrderChannel.RETIRAR]: "Retirada por el cliente",
  [OrderChannel.DELIVERY]: "Entregada al cliente",
};

/**
 * Caso de uso `EntregarOrden` (R6.4, R9.6).
 *
 * Transiciona la orden a `ENTREGADA` —desde `LISTA` en `RETIRAR`, desde
 * `EN_CAMINO` en `DELIVERY`—, asienta el evento en el historial dentro de la
 * misma transacción (R23) y notifica al KDS.
 *
 * **Cierra el ciclo si la orden ya venía pagada** (cobro anticipado, R9.6): en
 * la misma transacción la pasa a `COBRADA`, con su propio evento. Sin esto una
 * orden pagada por adelantado se quedaría en `ENTREGADA` para siempre: el cierre
 * de caja solo recoge órdenes `COBRADA`, así que nunca cerraría, y seguiría
 * figurando entre las activas y entre las cobrables como si debiera dinero.
 */
export class EntregarOrden {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly notifier: RealtimeNotifier,
  ) {}

  async ejecutar(orderId: string, actor: SessionUser): Promise<Result<Order>> {
    try {
      const order = await transicionarConHistorial(this.tx, this.ids, this.clock, {
        orderId,
        actor,
        destino: OrderStatus.ENTREGADA,
        descripcion: (o) => DESCRIPCION_ENTREGA[o.canal],
        encadenada: {
          cuando: (o) => o.pagada,
          destino: OrderStatus.COBRADA,
          descripcion: "Ciclo cerrado (cobro anticipado)",
          transicionar: (o) => o.cerrarCicloPagado(),
        },
      });
      await this.notifier.notificarCambio(CANAL_ORDENES);
      return ok(order);
    } catch (error) {
      if (error instanceof DomainError) {
        return err(error);
      }
      throw error;
    }
  }
}
