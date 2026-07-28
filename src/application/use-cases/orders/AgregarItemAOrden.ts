import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/**
 * ¿Se pueden agregar ítems a esta orden **sin razón**? (R5.1, R5.5).
 *
 * `ABIERTA` es antes de cocina. El running tab (R5.5) vive ahora en `LISTA` de
 * `SALON`: la mesa sigue pidiendo mientras come, y pedir otra cerveza devuelve
 * la orden a `EN_PREPARACION` (R6.10) porque alguien tiene que servirla. Antes
 * vivía en el autolazo `ENTREGADA → ENTREGADA`, una arista muerta que nada
 * recorría —agregar ítems no es un cambio de estado— y que además `SALON` ya no
 * alcanza.
 *
 * `ENVIADA_A_COCINA` y `EN_PREPARACION` van por `ModificarOrdenEnCocina`, que
 * exige razón y deja rastro (R22.2): si se admitieran aquí, cualquiera
 * esquivaría el motivo usando este endpoint. R22.1 deja el running tab fuera de
 * su alcance, así que la excepción solo se muda de `ENTREGADA` a `LISTA`.
 */
export function permiteAgregarSinRazon(order: Order): boolean {
  if (order.estado === OrderStatus.ABIERTA) {
    return true;
  }
  return (
    order.estado === OrderStatus.LISTA && order.canal === OrderChannel.SALON
  );
}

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
 * Permitido en `ABIERTA` y en `LISTA` de `SALON` (running tab, R5.5), donde
 * además devuelve la orden a `EN_PREPARACION` (R6.10). En cocina, agregar pasa
 * por `ModificarOrdenEnCocina`, que exige razón (R22).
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

        if (!permiteAgregarSinRazon(order)) {
          throw new DomainError(
            `No se pueden agregar ítems a una orden de canal ${order.canal} en estado ${order.estado}`,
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

        // R6.10: la orden que ya estaba lista vuelve a la cola de cocina, que es
        // lo que hace real al running tab: pedir otra cerveza significa que
        // alguien tiene que servirla.
        const estadoPrevio = order.estado;
        if (estadoPrevio === OrderStatus.LISTA) {
          order.transicionarA(OrderStatus.EN_PREPARACION);
        }

        await orders.guardar(order);

        const contexto = {
          historial,
          ids: this.ids,
          orderId: order.id,
          actor: input.actor,
          timestamp: this.clock.now(),
        };

        await registrarEvento(contexto, {
          tipo: OrdenEventoTipo.ITEM_AGREGADO,
          descripcion: `Agregó ${input.cantidad}× ${plato.nombre}`,
          itemAfectado: plato.nombre,
          despues: String(linea.cantidad),
          impacto: plato.precio.multiplica(input.cantidad),
        });

        if (order.estado !== estadoPrevio) {
          await registrarEvento(contexto, {
            tipo: OrdenEventoTipo.CAMBIO_ESTADO,
            descripcion: "Devuelta a cocina por ítems nuevos",
            antes: estadoPrevio,
            despues: order.estado,
          });
        }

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
