import { OrderStatus } from "@/domain/order/OrderStatus";
import { cn } from "@/presentation/components/ui/utils";

import { clasesTono, etiquetaEstado, tonoEstado } from "./estadoOrden";

export interface EstadoBadgeProps {
  readonly estado: OrderStatus;
  readonly className?: string;
}

/**
 * Badge del estado de una orden (R17.9). Presentacional puro.
 *
 * Existe para que el marcado del badge esté escrito una sola vez: antes se
 * repetía literal en la lista de órdenes activas y en la cabecera de la orden
 * abierta, y ambos imprimían el identificador interno del enum.
 */
export function EstadoBadge({ estado, className }: EstadoBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-xs font-medium",
        clasesTono(tonoEstado(estado)),
        className,
      )}
    >
      {etiquetaEstado(estado)}
    </span>
  );
}
