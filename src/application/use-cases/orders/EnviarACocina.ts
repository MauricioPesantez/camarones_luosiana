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
 * Caso de uso `EnviarACocina` (R6.1).
 *
 * Transiciona una orden de `ABIERTA` a `ENVIADA_A_COCINA`, asienta el evento en
 * el historial dentro de la misma transacción (R23) y notifica al KDS para que
 * refresque su cola.
 */
export class EnviarACocina {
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
        destino: OrderStatus.ENVIADA_A_COCINA,
        descripcion: "Enviada a cocina",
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
