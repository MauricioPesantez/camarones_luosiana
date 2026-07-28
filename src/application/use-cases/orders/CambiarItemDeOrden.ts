import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import type { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { permiteAgregarSinRazon } from "./AgregarItemAOrden";
import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/*
 * Qué órdenes admiten editar líneas **sin razón** (R5.1, R5.5) es exactamente el
 * mismo corte que para agregarlas —`ABIERTA` y el running tab de `SALON` en
 * `LISTA`—, así que se reutiliza `permiteAgregarSinRazon` en vez de mantener dos
 * listas que pueden divergir. Una vez la orden salió a cocina, cambiar
 * cantidades es una modificación auditada y pasa por `ModificarOrdenEnCocina`
 * (R22.1, R22.2).
 */

/**
 * Cambios a aplicar sobre una línea. Cada campo es opcional: se aplica solo el
 * presente. `observacion` admite `null` explícito para borrarla, por lo que se
 * distingue de "ausente".
 */
export interface CambiarItemInput {
  orderId: string;
  /** Autor, de la sesión firmada; queda en el historial (R23.6). */
  actor: SessionUser;
  orderItemId: string;
  /**
   * Cantidad **absoluta**, no un incremento.
   *
   * Es deliberado: el stepper de la interfaz agrupa varios toques en una sola
   * petición, y con semántica absoluta dos peticiones en vuelo se resuelven con
   * "la última gana" en vez de descontar stock dos veces. El delta contra la
   * cantidad guardada se calcula aquí dentro, en la misma transacción.
   */
  cantidad?: number;
  observacion?: string | null;
}

/**
 * Caso de uso `CambiarItemDeOrden` (R5.6, R5.8, R19.1).
 *
 * Operación **transaccional**: ajusta el `stockDelDia` por la **diferencia**
 * entre la cantidad guardada y la nueva, cambia la línea, recalcula los totales
 * conservando Recargo_Envases y Envio (R5.8), y persiste. Si el stock no
 * alcanza para subir la cantidad, se revierte todo y la línea queda como estaba
 * (Property 7).
 *
 * Cambiar la cantidad a 0 se rechaza: R5.6 exige modificar la cantidad **sin
 * eliminar la línea**, y quitarla es una acción distinta (`QuitarItem`) que ya
 * restaura el stock completo.
 */
export class CambiarItemDeOrden {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async ejecutar(input: CambiarItemInput): Promise<Result<Order>> {
    if (input.cantidad === undefined && input.observacion === undefined) {
      return err(
        new DomainError(
          "No se indicó ningún cambio para la línea",
          "ORDER_ITEM_SIN_CAMBIOS",
        ),
      );
    }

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
            `No se pueden editar los ítems de una orden de canal ${order.canal} en estado ${order.estado}`,
            "ORDER_ESTADO_NO_PERMITE_EDITAR",
          );
        }

        const item = order.itemPorId(input.orderItemId);
        if (!item) {
          throw new DomainError(
            `La orden no tiene el ítem ${input.orderItemId}`,
            "ORDER_ITEM_NO_ENCONTRADO",
          );
        }

        // Se valida todo antes de mutar nada. Si la cantidad fuera inválida
        // después de haber movido el stock, o la observación excediera el
        // límite después de haber cambiado la cantidad, el agregado quedaría a
        // medias en memoria aunque la transacción revirtiera la base.
        if (
          input.cantidad !== undefined &&
          !OrderItem.esCantidadValida(input.cantidad)
        ) {
          throw new DomainError(
            "La cantidad debe ser un entero mayor que cero",
            "ORDER_ITEM_CANTIDAD_INVALIDA",
          );
        }
        // R22.3 × R5.5: en el running tab de `LISTA` la cantidad solo puede
        // subir. La comida ya está hecha; bajarla aquí sería ofrecer por la
        // puerta de atrás justo lo que la modificación auditada niega, y sin
        // dejar motivo.
        if (
          order.estado === OrderStatus.LISTA &&
          input.cantidad !== undefined &&
          input.cantidad < item.cantidad
        ) {
          throw new DomainError(
            "Con la orden lista la cantidad solo puede aumentar; reducirla es una modificación con motivo",
            "ORDER_LISTA_NO_REDUCE",
          );
        }

        const observacion =
          input.observacion === undefined
            ? undefined
            : OrderItem.normalizarObservacion(input.observacion);

        // Valores previos para el asiento del historial (R23.2).
        const cantidadAntes = item.cantidad;
        const importeAntes = item.importe();

        if (input.cantidad !== undefined) {
          const delta = item.cantidad - input.cantidad;
          if (delta !== 0) {
            // Negativo consume stock (y puede fallar por insuficiente);
            // positivo lo devuelve. Va antes de mutar la línea porque es la
            // única operación de este bloque que puede fallar.
            await menu.ajustarStock(item.menuItemId, delta);
          }
          item.cambiarCantidad(input.cantidad);
        }

        if (observacion !== undefined) {
          item.cambiarObservacion(observacion);
        }

        order.recalcular();

        // R6.10: unidades nuevas sobre una orden ya lista la devuelven a la
        // cola de cocina, igual que agregar una línea. Solo puede subir (arriba
        // se rechaza lo contrario), así que basta con detectar el cambio.
        const estadoPrevio = order.estado;
        if (estadoPrevio === OrderStatus.LISTA && item.cantidad > cantidadAntes) {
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

        await registrarEvento(
          contexto,
          eventoDeCambio(item, cantidadAntes, importeAntes, input),
        );

        if (order.estado !== estadoPrevio) {
          await registrarEvento(contexto, {
            tipo: OrdenEventoTipo.CAMBIO_ESTADO,
            descripcion: "Devuelta a cocina por unidades nuevas",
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

/**
 * Arma el evento de historial de un cambio de línea (R23.2). El texto distingue
 * los tres casos —solo cantidad, solo observación, ambos— y el `impacto` es la
 * diferencia de importe de la línea (cero cuando solo cambió la observación).
 */
function eventoDeCambio(
  item: OrderItem,
  cantidadAntes: number,
  importeAntes: Money,
  input: CambiarItemInput,
): Parameters<typeof registrarEvento>[1] {
  const cambioCantidad =
    input.cantidad !== undefined && input.cantidad !== cantidadAntes;
  const cambioObs = input.observacion !== undefined;

  const descripcion = cambioCantidad
    ? `Cambió ${item.nombrePlato} de ${cantidadAntes} a ${item.cantidad}`
    : `Actualizó la indicación de ${item.nombrePlato}`;

  return {
    tipo: OrdenEventoTipo.ITEM_CANTIDAD,
    descripcion,
    itemAfectado: item.nombrePlato,
    antes: cambioCantidad ? String(cantidadAntes) : undefined,
    despues: cambioCantidad ? String(item.cantidad) : undefined,
    razon: cambioObs ? item.observacion : undefined,
    impacto: cambioCantidad ? item.importe().resta(importeAntes) : undefined,
  };
}
