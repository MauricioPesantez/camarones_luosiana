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
 * Caso de uso `MarcarOrdenLista` (R6.3, R15.1).
 *
 * Transiciona una orden de `EN_PREPARACION` a `LISTA`, asienta el evento en el
 * historial dentro de la misma transacción (R23) y notifica al KDS para que la
 * mueva a la columna de listas. Marca la orden **completa**: no hay estaciones
 * ni preparación parcial (R15.1), de modo que una sola cocina decide cuándo el
 * pedido entero está terminado.
 *
 * La regla de qué transiciones son válidas (solo desde `EN_PREPARACION`) la hace
 * cumplir `Order.transicionarA`, que lanza `DomainError` (`ORDER_TRANSICION_INVALIDA`)
 * y conserva el estado si la orden no está en preparación (R6.7). Así, marcar
 * lista una orden ya `LISTA` o en cualquier otro estado se rechaza sin efecto.
 *
 * La confirmación modal y el toast de "Orden #N lista" (R15.2, R15.3) viven en
 * la capa de presentación (KDS); este caso de uso solo orquesta la transición,
 * el historial y la notificación.
 */
export class MarcarOrdenLista {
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
        destino: OrderStatus.LISTA,
        descripcion: "Marcada lista",
        // Estampa "lista desde" dentro de la transición, igual que el envío a
        // cocina estampa su cronómetro (R24.7): una transición rechazada no
        // puede dejar la marca, o la lista de activas mentiría.
        transicionar: async (order) => order.registrarListo(this.clock.now()),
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
