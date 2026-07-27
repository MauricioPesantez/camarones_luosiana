import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Order } from "@/domain/order/Order";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/**
 * Estados en los que se permite agregar ítems **sin razón** (R5.1, R5.5).
 *
 * `ABIERTA` es antes de cocina y `ENTREGADA` es la cuenta abierta (running tab),
 * que R22.1 deja fuera de su alcance. Los tres estados intermedios
 * (`ENVIADA_A_COCINA`, `EN_PREPARACION`, `LISTA`) van por
 * `ModificarOrdenEnCocina`, que exige razón y deja rastro (R22.2): si se
 * admitieran también aquí, cualquiera esquivaría la razón usando este endpoint.
 */
const ESTADOS_PERMITEN_AGREGAR: readonly OrderStatus[] = [
  OrderStatus.ABIERTA,
  OrderStatus.ENTREGADA,
];

/** Datos de entrada para agregar un ítem a una orden. */
export interface AgregarItemInput {
  orderId: string;
  /** Autor, de la sesión firmada; queda en el historial (R23.6). */
  actor: SessionUser;
  menuItemId: string;
  cantidad: number;
  /** Indicación de preparación de la línea (R19.1). */
  observacion?: string | null;
}

/**
 * Caso de uso `AgregarItemAOrden` (R3.3, R3.4, R5.1, R5.5).
 *
 * Operación **transaccional**: verifica disponibilidad del plato, decrementa su
 * `stockDelDia` (con auto-86 al llegar a 0), agrega el `OrderItem` con snapshot
 * de nombre y precio, recalcula los totales y persiste la orden. Todo se
 * confirma o se revierte junto (Property 7): no se decrementa stock sin guardar
 * la orden.
 *
 * Permitido en `ABIERTA` y `ENTREGADA` (cuenta abierta / running tab). Una vez
 * la orden salió a cocina, agregar pasa por `ModificarOrdenEnCocina` (R22).
 *
 * Si la orden ya tiene una línea del mismo plato con la misma observación, el
 * dominio incrementa esa línea en vez de duplicarla (R5.7).
 */
export class AgregarItemAOrden {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async ejecutar(input: AgregarItemInput): Promise<Result<Order>> {
    try {
      const order = await this.tx.run(async ({ orders, menu, historial }) => {
        const order = await orders.obtener(input.orderId);
        if (!order) {
          throw new DomainError(
            `No existe la orden ${input.orderId}`,
            "ORDER_NO_ENCONTRADA",
          );
        }

        if (!ESTADOS_PERMITEN_AGREGAR.includes(order.estado)) {
          throw new DomainError(
            `No se pueden agregar ítems a una orden en estado ${order.estado}`,
            "ORDER_ESTADO_NO_PERMITE_AGREGAR",
          );
        }

        const plato = await menu.obtener(input.menuItemId);
        if (!plato) {
          throw new DomainError(
            `No existe el plato ${input.menuItemId}`,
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
        await menu.ajustarStock(input.menuItemId, -input.cantidad);

        const item = OrderItem.crear({
          id: this.ids.generate(),
          menuItemId: plato.id,
          nombrePlato: plato.nombre,
          precioUnit: plato.precio,
          cantidad: input.cantidad,
          observacion: input.observacion,
        });
        // `agregarItem` fusiona con una línea igual (R5.7): la cantidad final de
        // la línea resultante es la que se registra, no siempre `input.cantidad`.
        const linea = order.agregarItem(item);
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
            tipo: OrdenEventoTipo.ITEM_AGREGADO,
            descripcion: `Agregó ${input.cantidad}× ${plato.nombre}`,
            itemAfectado: plato.nombre,
            despues: String(linea.cantidad),
            impacto: plato.precio.multiplica(input.cantidad),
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
