"use client";

import { OrderChannel } from "@/domain/order/OrderChannel";
import type { OrderDTO } from "@/presentation/http/dto";

import { EstadoBadge } from "./EstadoBadge";
import { puedeEntregar } from "./orderTaking";

const money = (n: number) => `$${n.toFixed(2)}`;

const ETIQUETA_CANAL: Record<OrderChannel, string> = {
  SALON: "Salón",
  DELIVERY: "Delivery",
  RETIRAR: "Retirar",
};

export interface OrdenesActivasListProps {
  readonly orders: readonly OrderDTO[];
  readonly onReabrir: (order: OrderDTO) => void;
  /** Despacha la orden al cliente; solo se ofrece en estado `LISTA` (R6.4). */
  readonly onEntregar: (order: OrderDTO) => void;
}

/** Descripción corta del canal (mesa o cliente) para identificar la orden. */
function descripcion(order: OrderDTO): string {
  if (order.canal === OrderChannel.SALON) {
    return order.mesa != null ? `Mesa ${order.mesa}` : "Salón";
  }
  if (order.canal === OrderChannel.DELIVERY) {
    return order.clienteNombre || order.clienteDireccion || "Delivery";
  }
  return ETIQUETA_CANAL[order.canal as OrderChannel] ?? order.canal;
}

/**
 * Lista de órdenes activas para reabrir y editar (running tab). Presentacional
 * puro; muestra número, canal, estado y total, y emite `onReabrir`. Cada fila
 * ofrece además las acciones habilitadas por el estado de la orden (R6.9).
 */
export function OrdenesActivasList({
  orders,
  onReabrir,
  onEntregar,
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
      {ordenadas.map((order) => (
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
                {ETIQUETA_CANAL[order.canal as OrderChannel] ?? order.canal}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <EstadoBadge estado={order.estado} />
              <span className="text-sm text-muted-foreground">
                {money(order.total)}
              </span>
            </span>
          </button>
          {puedeEntregar(order) && (
            <button
              type="button"
              onClick={() => onEntregar(order)}
              aria-label={`Entregar orden #${order.numero || "—"}`}
              className="min-h-[44px] shrink-0 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Entregar
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
