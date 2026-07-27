import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type {
  TransactionRunner,
  TransactionalRepositories,
} from "@/application/ports/TransactionRunner";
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
  /**
   * Reemplaza el `order.transicionarA(destino)` por defecto cuando la
   * transición arrastra datos propios del agregado y esos datos tienen que
   * quedar en la **misma** transacción (p. ej. `registrarEnvioACocina`, que
   * congela el estimado leyendo el menú, R24.2).
   *
   * Recibe los repositorios transaccionales para poder consultarlos. Debe dejar
   * la orden en `destino`; si no lo hace, se rechaza la operación en vez de
   * asentar un evento de historial que describa un cambio que no ocurrió.
   */
  transicionar?: (
    order: Order,
    repos: TransactionalRepositories,
  ) => Promise<void>;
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
  return tx.run(async (repos) => {
    const { orders, historial } = repos;
    const order = await orders.obtener(input.orderId);
    if (!order) {
      throw new DomainError(
        `No existe la orden ${input.orderId}`,
        "ORDER_NO_ENCONTRADA",
      );
    }

    const antes = order.estado;
    if (input.transicionar) {
      await input.transicionar(order, repos);
      if (order.estado !== input.destino) {
        throw new DomainError(
          `La transición a ${input.destino} no dejó la orden en ese estado`,
          "ORDER_TRANSICION_INCOMPLETA",
        );
      }
    } else {
      order.transicionarA(input.destino);
    }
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
