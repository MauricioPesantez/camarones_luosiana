"use client";

import { OrderChannel } from "@/domain/order/OrderChannel";
import type { OrderDTO } from "@/presentation/http/dto";
import { EstadoBadge } from "@/presentation/components/presenters/order/EstadoBadge";

import { formatMoney } from "./cobro";

const ETIQUETA_CANAL: Record<OrderChannel, string> = {
  SALON: "Salón",
  DELIVERY: "Delivery",
  RETIRAR: "Retirar",
};

export interface OrdenesCobrablesListProps {
  readonly orders: readonly OrderDTO[];
  readonly selectedId: string | null;
  readonly onSelect: (order: OrderDTO) => void;
}

/**
 * Lista de órdenes pendientes de cobro (R9.2, R9.6). Presentacional puro;
 * resalta la seleccionada y emite `onSelect`.
 *
 * Muestra canal y estado en cada fila porque desde 1.7 el cajero ya no cobra
 * solo órdenes entregadas: una orden de delivery se cobra mientras sigue en la
 * plancha, y sin ese dato no sabría qué está cobrando.
 */
export function OrdenesCobrablesList({
  orders,
  selectedId,
  onSelect,
}: OrdenesCobrablesListProps) {
  if (orders.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No hay órdenes por cobrar.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {orders.map((order) => (
        <li key={order.id}>
          <button
            type="button"
            aria-pressed={selectedId === order.id}
            onClick={() => onSelect(order)}
            className={
              selectedId === order.id
                ? "flex min-h-[44px] w-full items-center justify-between gap-3 rounded-md border-2 border-primary bg-primary/5 px-4 py-2"
                : "flex min-h-[44px] w-full items-center justify-between gap-3 rounded-md border border-input px-4 py-2 hover:bg-muted"
            }
          >
            <span className="flex flex-col text-left">
              <span className="font-medium text-foreground">#{order.numero}</span>
              <span className="text-xs text-muted-foreground">
                {ETIQUETA_CANAL[order.canal] ?? order.canal}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <EstadoBadge estado={order.estado} />
              <span className="text-sm text-muted-foreground">
                {formatMoney(order.total)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export interface OrdenesPagadasListProps {
  readonly orders: readonly OrderDTO[];
}

/**
 * Órdenes ya pagadas que siguen produciéndose (R9.6, R9.7).
 *
 * El dinero entró pero la comida no ha salido: no son cobrables y aun así el
 * cajero tiene que verlas, o se preguntará por qué la orden que acaba de cobrar
 * desapareció de su pantalla mientras la cocina sigue trabajando en ella.
 *
 * Es una lista, no botones deshabilitados: un control que no hace nada tampoco
 * debería recibir el foco del teclado.
 */
export function OrdenesPagadasList({ orders }: OrdenesPagadasListProps) {
  if (orders.length === 0) {
    return null;
  }

  return (
    <section className="mt-6">
      <h2 className="mb-2 text-sm font-semibold text-muted-foreground">
        Ya pagadas · en producción
      </h2>
      <ul className="flex flex-col gap-2">
        {orders.map((order) => (
          <li
            key={order.id}
            className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border border-dashed border-border px-4 py-2"
          >
            <span className="flex flex-col">
              <span className="font-medium text-foreground">#{order.numero}</span>
              <span className="text-xs text-muted-foreground">
                {ETIQUETA_CANAL[order.canal] ?? order.canal}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <EstadoBadge estado={order.estado} />
              <span className="text-sm text-muted-foreground">
                {formatMoney(order.total)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
