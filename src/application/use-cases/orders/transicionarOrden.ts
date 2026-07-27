import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

export interface TransicionInput {
  orderId: string;
  /** Autor de la transición, de la sesión firmada (R23.6). */
  actor: SessionUser;
  /** Estado destino de la máquina de estados (R6). */
  destino: OrderStatus;
  /** Texto para la línea de tiempo, p. ej. "Enviada a cocina". */
  descripcion: string;
}

/**
 * Ejecuta una transición simple de la máquina de estados y asienta su evento de
 * historial **en la misma transacción** (R6, R23).
 *
 * Las cuatro transiciones de cocina (`EnviarACocina`, `IniciarPreparacion`,
 * `MarcarOrdenLista`, `EntregarOrden`) solo se diferencian en el estado destino
 * y en su texto; toda la mecánica —cargar, `transicionarA`, guardar, registrar
 * el `CAMBIO_ESTADO` con el estado antes y después— vive aquí una sola vez. La
 * notificación al KDS queda en cada caso de uso porque es un efecto posterior al
 * commit, no parte de la unidad de trabajo.
 *
 * Lanza `DomainError` si la transición no está permitida (R6.7); el caso de uso
 * lo traduce a `Result`.
 */
export async function transicionarConHistorial(
  tx: TransactionRunner,
  ids: IdGenerator,
  clock: Clock,
  input: TransicionInput,
): Promise<Order> {
  return tx.run(async ({ orders, historial }) => {
    const order = await orders.obtener(input.orderId);
    if (!order) {
      throw new DomainError(
        `No existe la orden ${input.orderId}`,
        "ORDER_NO_ENCONTRADA",
      );
    }

    const antes = order.estado;
    order.transicionarA(input.destino);
    await orders.guardar(order);

    await registrarEvento(
      { historial, ids, orderId: order.id, actor: input.actor, timestamp: clock.now() },
      {
        tipo: OrdenEventoTipo.CAMBIO_ESTADO,
        descripcion: input.descripcion,
        antes,
        despues: order.estado,
      },
    );

    return order;
  });
}
