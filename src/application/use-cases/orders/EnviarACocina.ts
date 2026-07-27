import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { RealtimeNotifier } from "@/application/ports/RealtimeNotifier";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { MINUTOS_PREPARACION_DEFECTO } from "@/domain/menu/minutosPreparacion";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { estimarMinutosDePreparacion } from "./estimarPreparacion";
import { transicionarConHistorial } from "./transicionarOrden";

/** Canal de notificación del KDS (R14). */
const CANAL_ORDENES = "orders";

/**
 * Caso de uso `EnviarACocina` (R6.1, R24.2, R24.7).
 *
 * Transiciona una orden de `ABIERTA` a `ENVIADA_A_COCINA` y, en el mismo paso,
 * congela sus `minutosEstimados` a partir del catálogo y estampa
 * `enviadaACocinaEn`, que es el origen del cronómetro del KDS. Asienta el evento
 * en el historial dentro de la misma transacción (R23) y notifica al KDS para
 * que refresque su cola.
 *
 * El estimado se calcula **aquí y una sola vez**, no en cada render del KDS: es
 * la referencia contra la que se mide el retraso, así que tiene que ser estable
 * aunque el administrador cambie después el tiempo de un plato.
 */
export class EnviarACocina {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly notifier: RealtimeNotifier,
    /** Minutos por defecto para los platos sin tiempo definido (R24.6). */
    private readonly minutosPorDefecto: number = MINUTOS_PREPARACION_DEFECTO,
  ) {}

  async ejecutar(orderId: string, actor: SessionUser): Promise<Result<Order>> {
    try {
      const order = await transicionarConHistorial(this.tx, this.ids, this.clock, {
        orderId,
        actor,
        destino: OrderStatus.ENVIADA_A_COCINA,
        descripcion: "Enviada a cocina",
        transicionar: async (order, { menu }) => {
          const minutos = await estimarMinutosDePreparacion(
            order,
            menu,
            this.minutosPorDefecto,
          );
          order.registrarEnvioACocina(minutos, this.clock.now());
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
