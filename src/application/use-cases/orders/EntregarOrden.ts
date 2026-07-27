import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { RealtimeNotifier } from "@/application/ports/RealtimeNotifier";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { transicionarConHistorial } from "./transicionarOrden";

/** Canal de notificación del KDS (R14). */
const CANAL_ORDENES = "orders";

/**
 * Caso de uso `EntregarOrden` (R6.4).
 *
 * Transiciona una orden de `LISTA` a `ENTREGADA`, asienta el evento en el
 * historial dentro de la misma transacción (R23) y notifica al KDS para que la
 * retire de la cola de pendientes. A partir de `ENTREGADA` la orden funciona
 * como cuenta abierta (running tab) hasta el cobro.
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
        descripcion: "Entregada al cliente",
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
