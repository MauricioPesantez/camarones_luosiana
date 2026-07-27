import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import type { Faltante } from "@/domain/order/Faltante";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/** Línea del carrito para la solicitud de aprobación. */
export interface SolicitarAprobacionItemInput {
  menuItemId: string;
  cantidad: number;
  observacion?: string | null;
}

export interface SolicitarAprobacionInput {
  canal: OrderChannel;
  /** Autor, de la sesión firmada (R23.6). */
  actor: SessionUser;
  mesa?: number | null;
  clienteNombre?: string | null;
  clienteDireccion?: string | null;
  clienteTelefono?: string | null;
  envio?: Money;
  items: SolicitarAprobacionItemInput[];
  observacion?: string | null;
}

/**
 * Caso de uso `SolicitarAprobacionStock` (R21.1, R21.2).
 *
 * Crea una orden **directamente** en `PENDIENTE_APROBACION` a partir del carrito
 * cuando la cantidad pedida de algún plato excede su `stockDelDia`. No decrementa
 * stock, no encola comanda y no entra al KDS (R21.2): la orden solo queda a la
 * espera de un administrador.
 *
 * Por qué se crea directamente en `PENDIENTE_APROBACION` y no `ABIERTA → pending`:
 * en este sistema agregar un ítem decrementa el stock (R3.3, Property 1). Una
 * orden `ABIERTA` ya consumió su stock, así que nunca podría "faltar". La orden
 * con faltantes tiene que nacer sin comprometer stock; por eso este caso de uso
 * es hermano de `CrearOrdenConItems`, no un paso posterior.
 *
 * Exige al menos un faltante real (`APROBACION_NO_REQUERIDA` si no lo hay): si el
 * stock alcanzara —p. ej. porque llegó reposición entre que el cliente compuso y
 * envió—, la orden debe crearse por la vía normal, no quedarse esperando un visto
 * bueno que no hace falta.
 */
export class SolicitarAprobacionStock {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async ejecutar(input: SolicitarAprobacionInput): Promise<Result<Order>> {
    try {
      validarDatosDeCanal(input);
      if (input.items.length === 0) {
        throw new DomainError(
          "La solicitud no tiene ítems",
          "ORDER_SIN_ITEMS",
        );
      }

      const creada = await this.tx.run(async ({ orders, menu, historial }) => {
        const order = Order.crear({
          id: this.ids.generate(),
          numero: 0,
          canal: input.canal,
          creadoPorId: input.actor.id,
          estado: OrderStatus.PENDIENTE_APROBACION,
          mesa: input.canal === OrderChannel.SALON ? input.mesa ?? null : null,
          clienteNombre: input.clienteNombre ?? null,
          clienteDireccion: input.clienteDireccion ?? null,
          clienteTelefono: input.clienteTelefono ?? null,
          observacion: input.observacion ?? null,
          faltantes: await this.calcularFaltantes(input.items, menu),
        });

        if (input.canal === OrderChannel.DELIVERY && input.envio) {
          order.establecerEnvio(input.envio);
        }

        // Se agregan los ítems con la cantidad pedida completa, **sin** tocar el
        // stock (R21.2): el descuento ocurre recién al aprobar.
        for (const linea of input.items) {
          const plato = await menu.obtener(linea.menuItemId);
          if (!plato) {
            throw new DomainError(
              `No existe el plato ${linea.menuItemId}`,
              "MENU_ITEM_NO_ENCONTRADO",
            );
          }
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
            tipo: OrdenEventoTipo.APROBACION_SOLICITADA,
            descripcion: `Solicitó aprobación por falta de stock (${persistida.faltantes.length} plato(s))`,
            despues: persistida.estado,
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

  /**
   * Suma la cantidad pedida por plato y la compara contra el stock del momento;
   * devuelve un faltante por cada plato cuya demanda excede el disponible. Lanza
   * `APROBACION_NO_REQUERIDA` si ninguno falta.
   */
  private async calcularFaltantes(
    items: readonly SolicitarAprobacionItemInput[],
    menu: { obtener(id: string): Promise<{ nombre: string; stockDelDia: number } | null> },
  ): Promise<Faltante[]> {
    const solicitadoPorPlato = new Map<string, number>();
    for (const it of items) {
      solicitadoPorPlato.set(
        it.menuItemId,
        (solicitadoPorPlato.get(it.menuItemId) ?? 0) + it.cantidad,
      );
    }

    const faltantes: Faltante[] = [];
    for (const [menuItemId, solicitado] of solicitadoPorPlato) {
      const plato = await menu.obtener(menuItemId);
      if (!plato) {
        throw new DomainError(
          `No existe el plato ${menuItemId}`,
          "MENU_ITEM_NO_ENCONTRADO",
        );
      }
      if (solicitado > plato.stockDelDia) {
        faltantes.push({
          menuItemId,
          nombre: plato.nombre,
          solicitado,
          disponible: plato.stockDelDia,
        });
      }
    }

    if (faltantes.length === 0) {
      throw new DomainError(
        "La orden no requiere aprobación: hay stock suficiente",
        "APROBACION_NO_REQUERIDA",
      );
    }
    return faltantes;
  }
}

/** Reglas de datos requeridos por canal (R4.4, R4.5). */
function validarDatosDeCanal(input: SolicitarAprobacionInput): void {
  if (input.canal === OrderChannel.SALON) {
    if (input.mesa == null || !Number.isInteger(input.mesa) || input.mesa <= 0) {
      throw new DomainError(
        "Una orden de salón requiere el número de mesa",
        "ORDER_SALON_SIN_MESA",
      );
    }
  }
  if (input.canal === OrderChannel.DELIVERY) {
    if (!input.clienteDireccion || input.clienteDireccion.trim() === "") {
      throw new DomainError(
        "Una orden de delivery requiere la dirección del cliente",
        "ORDER_DELIVERY_SIN_DIRECCION",
      );
    }
  }
}
