import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/**
 * Estados en los que se permite quitar ítems **sin razón** (R5.1).
 *
 * Solo `ABIERTA`: en `ENTREGADA` una cuenta abierta (running tab) únicamente
 * acumula ítems hasta el cobro, y desde `ENVIADA_A_COCINA` en adelante quitar es
 * una modificación auditada que pasa por `ModificarOrdenEnCocina` (R22.2).
 */
const ESTADOS_PERMITEN_QUITAR: readonly OrderStatus[] = [OrderStatus.ABIERTA];

/** Datos de entrada para quitar un ítem de una orden. */
export interface QuitarItemInput {
  orderId: string;
  /** Autor, de la sesión firmada; queda en el historial (R23.6). */
  actor: SessionUser;
  orderItemId: string;
}

/**
 * Caso de uso `QuitarItem` (R5.1, R5.2).
 *
 * Operación **transaccional**: quita el `OrderItem`, restaura (incrementa) el
 * `stockDelDia` del plato en la cantidad devuelta, recalcula los totales y
 * persiste la orden. El incremento de stock no reactiva la disponibilidad
 * automáticamente (decisión del administrador).
 */
export class QuitarItem {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async ejecutar(input: QuitarItemInput): Promise<Result<Order>> {
    try {
      const order = await this.tx.run(async ({ orders, menu, historial }) => {
        const order = await orders.obtener(input.orderId);
        if (!order) {
          throw new DomainError(
            `No existe la orden ${input.orderId}`,
            "ORDER_NO_ENCONTRADA",
          );
        }

        if (!ESTADOS_PERMITEN_QUITAR.includes(order.estado)) {
          throw new DomainError(
            `No se pueden quitar ítems de una orden en estado ${order.estado}`,
            "ORDER_ESTADO_NO_PERMITE_QUITAR",
          );
        }

        const removido = order.quitarItem(input.orderItemId);
        if (!removido) {
          throw new DomainError(
            `La orden no contiene el ítem ${input.orderItemId}`,
            "ORDER_ITEM_NO_ENCONTRADO",
          );
        }

        // Restaura el stock de la cantidad devuelta.
        await menu.ajustarStock(removido.menuItemId, removido.cantidad);

        order.recalcular();
        await orders.guardar(order);

        await registrarEvento(
          {
            historial,
            ids: this.ids,
            orderId: order.id,
            actor: input.actor,
            timestamp: this.clock.now(),
          },
          {
            tipo: OrdenEventoTipo.ITEM_QUITADO,
            descripcion: `Quitó ${removido.cantidad}× ${removido.nombrePlato}`,
            itemAfectado: removido.nombrePlato,
            antes: String(removido.cantidad),
            despues: "0",
            impacto: removido.importe().negativo(),
          },
        );

        return order;
      });

      return ok(order);
    } catch (error) {
      if (error instanceof DomainError) {
        return err(error);
      }
      throw error;
    }
  }
}
