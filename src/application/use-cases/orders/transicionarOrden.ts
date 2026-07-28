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

import {
  type DatosEvento,
  OrdenEventoTipo,
  registrarEvento,
} from "./registrarEvento";

/**
 * Dato de la transición que depende de la orden concreta (su canal, si ya está
 * pagada). Se resuelve **con la orden ya cargada**, dentro de la transacción:
 * el caso de uso no la tiene cuando construye el input.
 */
type SegunOrden<T> = T | ((order: Order) => T);

/** Resuelve un dato que puede venir fijo o como función de la orden. */
function resolver<T>(valor: SegunOrden<T>, order: Order): T {
  return typeof valor === "function"
    ? (valor as (o: Order) => T)(order)
    : valor;
}

/**
 * Segunda transición, condicional, dentro de la **misma** transacción.
 *
 * Existe por el cobro anticipado (R9.6): una orden ya pagada que se entrega
 * tiene que cerrar su ciclo en el mismo acto, porque el cierre de caja solo
 * recoge órdenes `COBRADA`. Emite su propio evento de historial —dos hechos,
 * dos asientos— en vez de esconder el cierre dentro del evento de la entrega.
 */
export interface TransicionEncadenada {
  /** Se ejecuta solo si esto es cierto sobre la orden ya transicionada. */
  cuando: (order: Order) => boolean;
  destino: OrderStatus;
  descripcion: string;
  /** Cómo transicionar; por defecto `transicionarA(destino)`. */
  transicionar?: (order: Order) => void;
}

export interface TransicionInput {
  orderId: string;
  /** Autor de la transición, de la sesión firmada (R23.6). */
  actor: SessionUser;
  /** Estado destino de la máquina de estados (R6). */
  destino: SegunOrden<OrderStatus>;
  /** Texto para la línea de tiempo, p. ej. "Enviada a cocina". */
  descripcion: SegunOrden<string>;
  /** Transición adicional condicional, en la misma unidad de trabajo. */
  encadenada?: TransicionEncadenada;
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

    const destino = resolver(input.destino, order);
    const antes = order.estado;
    if (input.transicionar) {
      await input.transicionar(order, repos);
      if (order.estado !== destino) {
        throw new DomainError(
          `La transición a ${destino} no dejó la orden en ese estado`,
          "ORDER_TRANSICION_INCOMPLETA",
        );
      }
    } else {
      order.transicionarA(destino);
    }

    const contexto = {
      historial,
      ids,
      orderId: order.id,
      actor: input.actor,
      timestamp: clock.now(),
    };

    // La orden se guarda una sola vez, al final: las dos transiciones son la
    // misma unidad de trabajo, y la encadenada solo decide sobre el estado que
    // la primera acaba de dejar.
    const eventos: DatosEvento[] = [
      {
        tipo: OrdenEventoTipo.CAMBIO_ESTADO,
        descripcion: resolver(input.descripcion, order),
        antes,
        despues: order.estado,
      },
    ];

    if (input.encadenada?.cuando(order)) {
      const { destino: siguiente, descripcion, transicionar } = input.encadenada;
      const antesDeEncadenar = order.estado;
      if (transicionar) {
        transicionar(order);
        if (order.estado !== siguiente) {
          throw new DomainError(
            `La transición a ${siguiente} no dejó la orden en ese estado`,
            "ORDER_TRANSICION_INCOMPLETA",
          );
        }
      } else {
        order.transicionarA(siguiente);
      }
      eventos.push({
        tipo: OrdenEventoTipo.CAMBIO_ESTADO,
        descripcion,
        antes: antesDeEncadenar,
        despues: order.estado,
      });
    }

    await orders.guardar(order);
    for (const evento of eventos) {
      await registrarEvento(contexto, evento);
    }

    return order;
  });
}
