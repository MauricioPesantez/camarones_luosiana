import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { AuditEntry } from "@/domain/audit/AuditEntry";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/** Acción registrada en auditoría al rechazar una orden sin stock (R21.8). */
export const ACCION_RECHAZAR_SIN_STOCK = "RECHAZAR_ORDEN_SIN_STOCK";

export interface RechazarOrdenInput {
  orderId: string;
  /** Administrador que rechaza, de la sesión firmada (R21.5, R21.6, R23.6). */
  actor: SessionUser;
  /** Razón del rechazo, obligatoria (R21.8). */
  razon: string;
}

/**
 * Caso de uso `RechazarOrdenSinStock` (R21.5, R21.6, R21.8).
 *
 * Operación **transaccional**: transiciona la orden de `PENDIENTE_APROBACION` a
 * `CANCELADA` **sin alterar el stock** (R21.5) —nunca se descontó, así que no hay
 * nada que restaurar— y asienta el evento en auditoría y en el historial. La
 * regla de que solo un admin cancela desde este estado la hace cumplir
 * `Order.transicionarA` (R21.6), reforzada por la comprobación explícita.
 */
export class RechazarOrdenSinStock {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async ejecutar(input: RechazarOrdenInput): Promise<Result<Order>> {
    const esAdmin = input.actor.roles.includes(Role.ADMIN);
    if (!esAdmin) {
      return err(
        new DomainError(
          "Solo un administrador puede rechazar órdenes sin stock",
          "APROBACION_REQUIERE_ADMIN",
        ),
      );
    }
    const razon = input.razon?.trim();
    if (!razon) {
      return err(
        new DomainError(
          "El rechazo requiere una razón",
          "APROBACION_RAZON_REQUERIDA",
        ),
      );
    }

    try {
      const order = await this.tx.run(async ({ orders, audit, historial }) => {
        const order = await orders.obtener(input.orderId);
        if (!order) {
          throw new DomainError(
            `No existe la orden ${input.orderId}`,
            "ORDER_NO_ENCONTRADA",
          );
        }
        if (order.estado !== OrderStatus.PENDIENTE_APROBACION) {
          throw new DomainError(
            `La orden ${input.orderId} no está pendiente de aprobación`,
            "ORDER_NO_PENDIENTE_APROBACION",
          );
        }

        // Rechazar es cancelar desde PENDIENTE_APROBACION (requiere admin, R21.6).
        // No se toca el stock: nunca se consumió (R21.5).
        order.transicionarA(OrderStatus.CANCELADA, { esAdmin });
        await orders.guardar(order);

        await audit.registrar(
          AuditEntry.crear({
            id: this.ids.generate(),
            usuarioId: input.actor.id,
            accion: ACCION_RECHAZAR_SIN_STOCK,
            entidadTipo: "Order",
            entidadId: order.id,
            detalle: { razon, rol: [...input.actor.roles] },
            timestamp: this.clock.now(),
          }),
        );

        await registrarEvento(
          {
            historial,
            ids: this.ids,
            orderId: order.id,
            actor: input.actor,
            timestamp: this.clock.now(),
          },
          {
            tipo: OrdenEventoTipo.APROBACION_RECHAZADA,
            descripcion: "Rechazada por falta de stock",
            antes: OrderStatus.PENDIENTE_APROBACION,
            despues: order.estado,
            razon,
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
