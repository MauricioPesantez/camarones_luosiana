import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { RealtimeNotifier } from "@/application/ports/RealtimeNotifier";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { AuditEntry } from "@/domain/audit/AuditEntry";
import { MINUTOS_PREPARACION_DEFECTO } from "@/domain/menu/minutosPreparacion";
import { Order } from "@/domain/order/Order";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { estimarMinutosDePreparacion } from "./estimarPreparacion";
import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/** Acción registrada en auditoría al aprobar una orden sin stock (R21.8). */
export const ACCION_APROBAR_SIN_STOCK = "APROBAR_ORDEN_SIN_STOCK";

/** Canal de notificación del KDS (R14). */
const CANAL_ORDENES = "orders";

export interface AprobarOrdenInput {
  orderId: string;
  /** Administrador autorizante, de la sesión firmada (R21.4, R21.6, R23.6). */
  actor: SessionUser;
  /** Razón de la aprobación, obligatoria (R21.4). */
  razon: string;
}

/**
 * Caso de uso `AprobarOrdenSinStock` (R21.4, R21.8, R21.9).
 *
 * Operación **transaccional**: consume el stock disponible de cada plato **sin
 * bajar de 0** (R21.9, corrige el bug de producción donde aprobar dejaba stock
 * negativo), marca la orden como aprobada sin stock, la transiciona a
 * `ENVIADA_A_COCINA`, y asienta el evento en auditoría y en el historial. Todo se
 * confirma o se revierte junto.
 *
 * El faltante no se "cubre": se consume lo que hay y el resto queda registrado
 * como evidencia en el snapshot de `faltantes` congelado al solicitar (R21.9).
 * Notifica al KDS para que la orden aparezca en la cola (R21.4); la impresión de
 * la comanda es de la fase de impresión (F2).
 */
export class AprobarOrdenSinStock {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly notifier: RealtimeNotifier,
    /** Minutos por defecto para los platos sin tiempo definido (R24.6). */
    private readonly minutosPorDefecto: number = MINUTOS_PREPARACION_DEFECTO,
  ) {}

  async ejecutar(input: AprobarOrdenInput): Promise<Result<Order>> {
    // R21.6: solo un administrador aprueba (defensa en profundidad sobre el
    // endpoint, que ya exige admin).
    if (!input.actor.roles.includes(Role.ADMIN)) {
      return err(
        new DomainError(
          "Solo un administrador puede aprobar órdenes sin stock",
          "APROBACION_REQUIERE_ADMIN",
        ),
      );
    }
    const razon = input.razon?.trim();
    if (!razon) {
      return err(
        new DomainError(
          "La aprobación requiere una razón",
          "APROBACION_RAZON_REQUERIDA",
        ),
      );
    }

    try {
      const order = await this.tx.run(async ({ orders, menu, audit, historial }) => {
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

        // Consume lo disponible de cada plato, nunca por debajo de 0 (R21.9).
        for (const item of order.items) {
          const plato = await menu.obtener(item.menuItemId);
          const disponible = plato?.stockDelDia ?? 0;
          const consumir = Math.min(item.cantidad, disponible);
          if (consumir > 0) {
            await menu.ajustarStock(item.menuItemId, -consumir);
          }
        }

        // La orden aprobada entra a la cola con cronómetro y estimado, igual que
        // cualquier otra (R24.2, R24.7): si entrara sin ellos, el semáforo la
        // trataría como "a tiempo" para siempre y cocina perdería justo la orden
        // que ya llegó con problemas.
        const minutos = await estimarMinutosDePreparacion(
          order,
          menu,
          this.minutosPorDefecto,
        );
        order.registrarEnvioACocina(minutos, this.clock.now());
        order.marcarAprobadaSinStock();
        await orders.guardar(order);

        await audit.registrar(
          AuditEntry.crear({
            id: this.ids.generate(),
            usuarioId: input.actor.id,
            accion: ACCION_APROBAR_SIN_STOCK,
            entidadTipo: "Order",
            entidadId: order.id,
            detalle: {
              razon,
              rol: [...input.actor.roles],
              faltantes: order.faltantes.map((f) => ({ ...f })),
            },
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
            tipo: OrdenEventoTipo.APROBACION_CONCEDIDA,
            descripcion: "Aprobada pese a faltar stock",
            antes: OrderStatus.PENDIENTE_APROBACION,
            despues: order.estado,
            razon,
          },
        );

        return order;
      });

      // Efecto posterior al commit: la orden ya puede aparecer en el KDS (R21.4).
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
