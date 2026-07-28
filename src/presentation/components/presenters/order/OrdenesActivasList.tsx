"use client";

import { OrderChannel } from "@/domain/order/OrderChannel";
import type { OrderDTO } from "@/presentation/http/dto";

import { EstadoBadge } from "./EstadoBadge";
import {
  ETIQUETA_DESPACHAR,
  etiquetaEntregar,
  etiquetaListaHace,
  minutosListaHace,
  puedeDespachar,
  puedeEntregar,
} from "./orderTaking";

const money = (n: number) => `$${n.toFixed(2)}`;

const ETIQUETA_CANAL: Record<OrderChannel, string> = {
  SALON: "Salón",
  DELIVERY: "Delivery",
  RETIRAR: "Retirar",
};

export interface OrdenesActivasListProps {
  readonly orders: readonly OrderDTO[];
  readonly onReabrir: (order: OrderDTO) => void;
  /** Marca la orden como entregada; el canal decide desde qué estado (R6.4). */
  readonly onEntregar: (order: OrderDTO) => void;
  /** Saca la orden a reparto: `LISTA → EN_CAMINO`, solo `DELIVERY` (R6.4). */
  readonly onDespachar: (order: OrderDTO) => void;
  /** Instante de referencia del "Lista hace N min"; lo provee el container. */
  readonly ahora: Date;
}

/** Descripción corta del canal (mesa o cliente) para identificar la orden. */
function descripcion(order: OrderDTO): string {
  if (order.canal === OrderChannel.SALON) {
    return order.mesa != null ? `Mesa ${order.mesa}` : "Salón";
  }
  if (order.canal === OrderChannel.DELIVERY) {
    return order.clienteNombre || order.clienteDireccion || "Delivery";
  }
  return order.clienteNombre || ETIQUETA_CANAL[order.canal] || order.canal;
}

/**
 * Lista de órdenes activas para reabrir y editar (running tab). Presentacional
 * puro; muestra número, canal, estado y total, y emite `onReabrir`. Cada fila
 * ofrece además la acción que su canal habilita en ese estado (R6.9).
 *
 * Las órdenes de salón no tienen acción de entrega —el mesero sirve y cobra— y
 * a cambio muestran cuánto llevan esperando en el pase: sin clic no hay dato,
 * pero sí hay tiempo.
 */
export function OrdenesActivasList({
  orders,
  onReabrir,
  onEntregar,
  onDespachar,
  ahora,
}: OrdenesActivasListProps) {
  if (orders.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No hay órdenes activas.
      </p>
    );
  }

  const ordenadas = [...orders].sort((a, b) => a.numero - b.numero);

  return (
    <ul className="flex flex-col gap-2">
      {ordenadas.map((order) => {
        const minutosEnPase = minutosListaHace(order, ahora);
        return (
          <li key={order.id} className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => onReabrir(order)}
              className="flex min-h-[44px] flex-1 items-center justify-between gap-3 rounded-md border border-input px-4 py-2 text-left hover:bg-muted"
            >
              <span className="flex flex-col">
                <span className="font-medium text-foreground">
                  #{order.numero || "—"} · {descripcion(order)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {ETIQUETA_CANAL[order.canal] ?? order.canal}
                  {minutosEnPase !== null && (
                    <> · {etiquetaListaHace(minutosEnPase)}</>
                  )}
                </span>
              </span>
              <span className="flex items-center gap-3">
                {order.pagada && (
                  <span className="rounded-full border border-success px-2 py-0.5 text-xs font-semibold text-success">
                    Pagada
                  </span>
                )}
                <EstadoBadge estado={order.estado} />
                <span className="text-sm text-muted-foreground">
                  {money(order.total)}
                </span>
              </span>
            </button>
            {puedeDespachar(order) && (
              <button
                type="button"
                onClick={() => onDespachar(order)}
                aria-label={`Marcar en camino la orden #${order.numero || "—"}`}
                className="min-h-[44px] shrink-0 rounded-md bg-transito px-4 text-sm font-medium text-transito-foreground hover:bg-transito/90"
              >
                {ETIQUETA_DESPACHAR}
              </button>
            )}
            {puedeEntregar(order) && (
              <button
                type="button"
                onClick={() => onEntregar(order)}
                aria-label={`Entregar orden #${order.numero || "—"}`}
                className="min-h-[44px] shrink-0 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                {etiquetaEntregar(order.canal)}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
