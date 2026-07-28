import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderItem } from "@/domain/order/OrderItem";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { validarDatosDeCanal } from "./datosDeCanal";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/** Línea del carrito enviada al crear la orden. */
export interface CrearOrdenItemInput {
  menuItemId: string;
  cantidad: number;
  /** Indicación de preparación de la línea (R19.1). */
  observacion?: string | null;
}

/**
 * Datos de entrada para crear una orden ya con sus ítems (R4, R5).
 *
 * A diferencia de `CrearOrden` (que crea una orden vacía y luego se van
 * agregando ítems uno a uno), este caso de uso persiste el canal y todos los
 * ítems en una sola operación: el mesero arma la orden completa en pantalla y
 * la crea al final.
 */
export interface CrearOrdenConItemsInput {
  canal: OrderChannel;
  /** Autor, de la sesión firmada: creador de la orden y autor del evento (R23.6). */
  actor: SessionUser;
  mesa?: number | null;
  clienteNombre?: string | null;
  clienteDireccion?: string | null;
  clienteTelefono?: string | null;
  /** Valor de la carrera (solo DELIVERY); en otros canales se ignora. */
  envio?: Money;
  /** Ítems del carrito. Puede venir vacío (orden en blanco). */
  items: CrearOrdenItemInput[];
  /** Indicación de preparación para la orden completa (R19.2). */
  observacion?: string | null;
}

/**
 * Caso de uso `CrearOrdenConItems` (R4, R5.1, R8).
 *
 * Operación **transaccional** (Property 7): valida los datos requeridos por
 * canal, crea la orden en estado `ABIERTA`, y por cada ítem verifica
 * disponibilidad y decrementa el `stockDelDia` (con auto-86 al llegar a 0)
 * agregando el `OrderItem` con snapshot de nombre y precio. Recalcula totales y
 * persiste todo junto: o se crea la orden con su stock descontado, o no se
 * crea nada.
 *
 * Como el stock no se reserva plato por plato (a diferencia de
 * `AgregarItemAOrden`), si dos órdenes compiten por el último plato, la
 * segunda falla aquí con `MENU_ITEM_STOCK_INSUFICIENTE` y la transacción se
 * revierte sin dejar la orden a medias.
 */
export class CrearOrdenConItems {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async ejecutar(input: CrearOrdenConItemsInput): Promise<Result<Order>> {
    try {
      validarDatosDeCanal(input);

      const creada = await this.tx.run(async ({ orders, menu, historial }) => {
        const order = Order.crear({
          id: this.ids.generate(),
          // El número real lo asigna la persistencia (autoincrement).
          numero: 0,
          canal: input.canal,
          creadoPorId: input.actor.id,
          mesa: input.canal === OrderChannel.SALON ? input.mesa ?? null : null,
          clienteNombre: input.clienteNombre ?? null,
          clienteDireccion: input.clienteDireccion ?? null,
          clienteTelefono: input.clienteTelefono ?? null,
          observacion: input.observacion ?? null,
        });

        // Registra la carrera antes de recalcular para reflejarla en el total.
        if (input.canal === OrderChannel.DELIVERY && input.envio) {
          order.establecerEnvio(input.envio);
        }

        for (const linea of input.items) {
          const plato = await menu.obtener(linea.menuItemId);
          if (!plato) {
            throw new DomainError(
              `No existe el plato ${linea.menuItemId}`,
              "MENU_ITEM_NO_ENCONTRADO",
            );
          }
          if (!plato.disponible) {
            throw new DomainError(
              `El plato ${plato.nombre} no está disponible`,
              "MENU_ITEM_NO_DISPONIBLE",
            );
          }

          // Decrementa el stock de forma atómica (lanza si es insuficiente y
          // aplica auto-86 cuando llega a 0).
          await menu.ajustarStock(linea.menuItemId, -linea.cantidad);

          order.agregarItem(
            OrderItem.crear({
              id: this.ids.generate(),
              menuItemId: plato.id,
              nombrePlato: plato.nombre,
              precioUnit: plato.precio,
              cantidad: linea.cantidad,
              observacion: linea.observacion,
            }),
          );
        }

        order.recalcular();
        const persistida = await orders.crear(order);

        await registrarEvento(
          {
            historial,
            ids: this.ids,
            orderId: persistida.id,
            actor: input.actor,
            timestamp: this.clock.now(),
          },
          {
            tipo: OrdenEventoTipo.CREACION,
            descripcion: descripcionCreacion(persistida, input.items.length),
            despues: persistida.estado,
            impacto: persistida.total,
          },
        );

        return persistida;
      });

      return ok(creada);
    } catch (error) {
      if (error instanceof DomainError) {
        return err(error);
      }
      throw error;
    }
  }

}

/** Texto de creación para el historial: canal, referencia y número de ítems. */
function descripcionCreacion(order: Order, numItems: number): string {
  const referencia =
    order.canal === OrderChannel.SALON
      ? order.mesa != null
        ? `mesa ${order.mesa}`
        : "salón"
      : order.clienteNombre || order.canal.toLowerCase();
  const unidad = numItems === 1 ? "ítem" : "ítems";
  return `Orden creada (${referencia}) con ${numItems} ${unidad}`;
}
