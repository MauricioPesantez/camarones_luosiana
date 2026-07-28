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
 * Caso de uso `DespacharOrden` (R6.4): la orden sale a reparto,
 * `LISTA → EN_CAMINO`.
 *
 * Solo prospera en canal `DELIVERY`: la máquina de estados es quien lo hace
 * cumplir (`EN_CAMINO` no está en la ruta de `SALON` ni de `RETIRAR`), así que
 * este caso de uso no repite la regla y no puede desincronizarse de ella.
 *
 * Es el paso que producción no tenía: `ENTREGADA` aplastaba dos momentos que el
 * cliente vive como distintos —la moto salió, la moto llegó— y el seguimiento
 * decía "entregado" con el pedido todavía en la avenida.
 */
export class DespacharOrden {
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
        destino: OrderStatus.EN_CAMINO,
        descripcion: "En camino",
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
