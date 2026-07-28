"use client";

import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

import {
  anchoBarra,
  clasesBarraUrgencia,
  clasesUrgencia,
  etiquetaCanal,
  etiquetaUrgencia,
  puedeIniciar,
  puedeMarcarLista,
  referenciaOrden,
  sinAtender,
  urgenciaDe,
} from "./kds";

export interface OrderCardProps {
  readonly order: OrderDTO;
  /** Instante de referencia del cronómetro; lo provee el container (R24.3). */
  readonly ahora: Date;
  readonly onIniciar: (order: OrderDTO) => void;
  readonly onMarcarLista: (order: OrderDTO) => void;
}

/**
 * Tarjeta de una orden en el KDS. Presentacional puro: pinta ítems, el semáforo
 * de tiempo (R24.3, R24.4) y expone la acción según el estado (iniciar / marcar
 * lista). Las órdenes sin atender llevan un badge destacado (R14.3).
 */
export function OrderCard({
  order,
  ahora,
  onIniciar,
  onMarcarLista,
}: OrderCardProps) {
  const destacada = sinAtender(order);
  const urgencia = urgenciaDe(order, ahora);

  return (
    <article
      className={
        destacada
          ? "flex flex-col gap-4 rounded-lg border-2 border-primary bg-primary/5 p-5 shadow-sm"
          : "flex flex-col gap-4 rounded-lg border-2 border-border bg-card p-5 shadow-sm"
      }
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full bg-secondary px-3 py-1 text-base font-bold uppercase tracking-wide text-secondary-foreground"
              data-testid="canal"
            >
              {etiquetaCanal(order.canal)}
            </span>
            {destacada ? (
              <span className="rounded-full bg-primary px-3 py-1 text-base font-bold text-primary-foreground">
                Nueva
              </span>
            ) : order.estado === OrderStatus.LISTA ? (
              <span className="rounded-full bg-muted px-3 py-1 text-base font-bold text-muted-foreground">
                Lista
              </span>
            ) : null}
            {/* R9.7: la orden se cobró por anticipado y sigue en producción.
                Cocina tiene que saberlo para no retenerla esperando al cajero.
                Va en contorno, no en relleno: el verde relleno ya es "A tiempo"
                en esta misma tarjeta, y el texto acompaña siempre al tono. */}
            {order.pagada && (
              <span
                className="rounded-full border-2 border-success px-3 py-1 text-base font-bold text-success"
                data-testid="orden-pagada"
              >
                Pagada
              </span>
            )}
          </div>
          <h2
            className="truncate text-3xl font-bold leading-tight text-foreground"
            data-testid="referencia-orden"
          >
            {referenciaOrden(order)}
          </h2>
          <p
            className="text-lg font-semibold text-muted-foreground"
            data-testid="mesero"
          >
            Mesero: {order.creadoPorNombre || "Sin identificar"}
          </p>
        </div>
        <span
          className="shrink-0 text-2xl font-bold tabular-nums text-foreground"
          aria-label={`Orden número ${order.numero}`}
        >
          #{order.numero}
        </span>
      </header>

      {/* R24.3/R24.4: minutos transcurridos, barra de progreso y nivel. La
          etiqueta acompaña al color para que el nivel no dependa solo del tono
          (y se lea igual en la pantalla lavada de la cocina). Se omite entera
          cuando la orden no tiene cronómetro, en vez de fingir un 0 %.

          El bloque va en `text-lg`, al nivel del número de orden: cocina lee la
          pantalla a más de un metro y la urgencia es el dato que hay que
          resolver de un vistazo, no el identificador, que ya se conoce.
          `tabular-nums` evita que la cifra baile en cada tic del cronómetro. */}
      {urgencia && (
        <div className="flex flex-col gap-1.5" data-testid="urgencia">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-lg font-bold tabular-nums text-foreground"
              data-testid="urgencia-minutos"
            >
              {urgencia.transcurridos} / {urgencia.estimados} min
            </span>
            <span
              className={`rounded-full px-3 py-1 text-lg font-bold leading-none ${clasesUrgencia(
                urgencia.nivel,
              )}`}
              data-testid="urgencia-nivel"
              data-nivel={urgencia.nivel}
            >
              {etiquetaUrgencia(urgencia.nivel)}
            </span>
          </div>
          <div
            className="h-3 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label={`Tiempo consumido de la orden #${order.numero}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={anchoBarra(urgencia.porcentaje)}
            /* El ancho se recorta al 100 %, el anuncio no: una orden al doble de
               su estimado no debe leerse igual que una que acaba de agotarlo. */
            aria-valuetext={`${Math.round(urgencia.porcentaje)} % · ${etiquetaUrgencia(
              urgencia.nivel,
            )}`}
          >
            <div
              className={`h-full rounded-full ${clasesBarraUrgencia(urgencia.nivel)}`}
              style={{ width: `${anchoBarra(urgencia.porcentaje)}%` }}
            />
          </div>
        </div>
      )}

      {/* R22.4: la comanda impresa ya no coincide con lo que hay que cocinar.
          Va arriba de los ítems porque es la advertencia de leerlos de nuevo. */}
      {order.modificada && (
        <p
          className="rounded-md border-2 border-destructive bg-destructive/10 px-4 py-3 text-lg font-bold text-destructive"
          data-testid="orden-modificada"
        >
          Modificada · revisa los ítems
        </p>
      )}

      {/* R21.7: producir con aprobación pese a faltar stock; cocina hace lo que
          alcance. Se distingue de "modificada" en texto y en tono. */}
      {order.aprobadaSinStock && (
        <p
          className="rounded-md border-2 border-primary bg-primary/10 px-4 py-3 text-lg font-bold text-foreground"
          data-testid="orden-aprobada-sin-stock"
        >
          Aprobada sin stock · prepara lo disponible
        </p>
      )}

      {order.observacion && (
        <div
          className="rounded-md border-l-8 border-primary bg-muted px-4 py-3 text-foreground"
          data-testid="observacion-orden"
        >
          <p className="text-base font-bold uppercase tracking-wide">
            Observación general
          </p>
          <p className="text-2xl font-bold leading-snug">{order.observacion}</p>
        </div>
      )}

      <ul className="flex flex-col gap-3">
        {order.items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col gap-1 rounded-md bg-muted/60 px-4 py-3 text-foreground"
            data-testid="orden-item"
          >
            <span className="flex items-baseline gap-3 text-2xl font-bold leading-tight">
              <span className="shrink-0 text-3xl tabular-nums">
                {item.cantidad}×
              </span>
              <span>{item.nombrePlato}</span>
            </span>
            {/* R19.3: la indicación va pegada a su ítem y se distingue del
                nombre del plato para que no se lea como parte del pedido. */}
            {item.observacion && (
              <span
                className="ml-10 border-l-4 border-primary pl-3 text-xl font-semibold leading-snug text-foreground"
                data-testid="observacion-item"
              >
                Nota: {item.observacion}
              </span>
            )}
          </li>
        ))}
      </ul>

      {puedeIniciar(order) && (
        <button
          type="button"
          onClick={() => onIniciar(order)}
          className="min-h-[52px] rounded-md bg-primary px-4 text-lg font-bold text-primary-foreground hover:bg-primary/90"
        >
          Iniciar preparación
        </button>
      )}
      {puedeMarcarLista(order) && (
        <button
          type="button"
          onClick={() => onMarcarLista(order)}
          className="min-h-[52px] rounded-md bg-primary px-4 text-lg font-bold text-primary-foreground hover:bg-primary/90"
        >
          Marcar lista
        </button>
      )}
    </article>
  );
}
