"use client";

import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

import { puedeIniciar, puedeMarcarLista, sinAtender } from "./kds";

export interface OrderCardProps {
  readonly order: OrderDTO;
  readonly onIniciar: (order: OrderDTO) => void;
  readonly onMarcarLista: (order: OrderDTO) => void;
}

const REFERENCIA_CANAL = (o: OrderDTO): string => {
  if (o.canal === "SALON") return o.mesa ? `Mesa ${o.mesa}` : "Salón";
  if (o.canal === "DELIVERY") return "Delivery";
  return "Retirar";
};

/**
 * Tarjeta de una orden en el KDS. Presentacional puro: pinta ítems y expone la
 * acción según el estado (iniciar / marcar lista). Las órdenes sin atender
 * llevan un badge destacado (R14.3).
 */
export function OrderCard({ order, onIniciar, onMarcarLista }: OrderCardProps) {
  const destacada = sinAtender(order);

  return (
    <article
      className={
        destacada
          ? "flex flex-col gap-3 rounded-lg border-2 border-primary bg-primary/5 p-4"
          : "flex flex-col gap-3 rounded-lg border border-border p-4"
      }
    >
      <header className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-foreground">#{order.numero}</h2>
        {destacada ? (
          <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
            Nueva
          </span>
        ) : order.estado === OrderStatus.LISTA ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            Lista
          </span>
        ) : null}
      </header>

      <p className="text-sm text-muted-foreground">{REFERENCIA_CANAL(order)}</p>

      {/* R22.4: la comanda impresa ya no coincide con lo que hay que cocinar.
          Va arriba de los ítems porque es la advertencia de leerlos de nuevo. */}
      {order.modificada && (
        <p
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm font-semibold text-destructive"
          data-testid="orden-modificada"
        >
          Modificada · revisa los ítems
        </p>
      )}

      {/* R21.7: producir con aprobación pese a faltar stock; cocina hace lo que
          alcance. Se distingue de "modificada" en texto y en tono. */}
      {order.aprobadaSinStock && (
        <p
          className="rounded-md border border-primary bg-primary/10 px-3 py-2 text-sm font-semibold text-foreground"
          data-testid="orden-aprobada-sin-stock"
        >
          Aprobada sin stock · prepara lo disponible
        </p>
      )}

      {order.observacion && (
        <p
          className="rounded-md border-l-4 border-primary bg-muted px-3 py-2 text-sm font-semibold text-foreground"
          data-testid="observacion-orden"
        >
          {order.observacion}
        </p>
      )}

      <ul className="flex flex-col gap-1">
        {order.items.map((item) => (
          <li key={item.id} className="flex flex-col text-foreground">
            <span className="flex gap-2">
              <span className="font-semibold">{item.cantidad}×</span>
              <span>{item.nombrePlato}</span>
            </span>
            {/* R19.3: la indicación va pegada a su ítem y se distingue del
                nombre del plato para que no se lea como parte del pedido. */}
            {item.observacion && (
              <span className="ml-6 border-l-2 border-primary pl-2 text-sm font-medium text-muted-foreground">
                {item.observacion}
              </span>
            )}
          </li>
        ))}
      </ul>

      {puedeIniciar(order) && (
        <button
          type="button"
          onClick={() => onIniciar(order)}
          className="min-h-[44px] rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90"
        >
          Iniciar preparación
        </button>
      )}
      {puedeMarcarLista(order) && (
        <button
          type="button"
          onClick={() => onMarcarLista(order)}
          className="min-h-[44px] rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90"
        >
          Marcar lista
        </button>
      )}
    </article>
  );
}
