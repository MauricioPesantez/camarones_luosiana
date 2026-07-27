"use client";

import { OrderChannel } from "@/domain/order/OrderChannel";
import type { OrderDTO } from "@/presentation/http/dto";

const money = (n: number) => `$${n.toFixed(2)}`;

const ETIQUETA_CANAL: Record<OrderChannel, string> = {
  SALON: "Salón",
  DELIVERY: "Delivery",
  RETIRAR: "Retirar",
};

export interface AprobacionesPanelProps {
  readonly ordenes: readonly OrderDTO[];
  /** Razón en edición por orden (controlada por el container). */
  readonly razones: Readonly<Record<string, string>>;
  readonly onRazon: (orderId: string, razon: string) => void;
  readonly onAprobar: (orden: OrderDTO) => void;
  readonly onRechazar: (orden: OrderDTO) => void;
  /** Orden con una decisión en vuelo; bloquea sus controles. */
  readonly enProceso: string | null;
}

/** Referencia corta para identificar la orden (mesa o cliente). */
function referencia(orden: OrderDTO): string {
  if (orden.canal === OrderChannel.SALON) {
    return orden.mesa != null ? `Mesa ${orden.mesa}` : "Salón";
  }
  return orden.clienteNombre || ETIQUETA_CANAL[orden.canal as OrderChannel];
}

/**
 * Panel de órdenes pendientes de aprobación por falta de stock (R21.3).
 * Presentacional puro: pinta cada orden con su detalle de faltantes y exige una
 * razón antes de habilitar aprobar o rechazar (R21.4, R21.8). No hace fetching.
 */
export function AprobacionesPanel({
  ordenes,
  razones,
  onRazon,
  onAprobar,
  onRechazar,
  enProceso,
}: AprobacionesPanelProps) {
  if (ordenes.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No hay órdenes pendientes de aprobación.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {ordenes.map((orden) => {
        const razon = razones[orden.id] ?? "";
        const bloqueada = enProceso === orden.id;
        const sinRazon = razon.trim() === "";

        return (
          <li
            key={orden.id}
            className="flex flex-col gap-3 rounded-lg border border-border p-4"
          >
            <header className="flex items-center justify-between">
              <h2 className="font-semibold text-foreground">
                Orden #{orden.numero || "—"} · {referencia(orden)}
              </h2>
              <span className="text-sm text-muted-foreground">
                {money(orden.total)}
              </span>
            </header>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Faltantes
              </h3>
              <ul className="mt-1 flex flex-col divide-y divide-border rounded-md border border-input">
                {orden.faltantes.map((f) => (
                  <li
                    key={f.menuItemId}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                  >
                    <span className="font-medium text-foreground">
                      {f.nombre}
                    </span>
                    <span className="text-muted-foreground">
                      Pedido {f.solicitado} · Disponible {f.disponible} ·{" "}
                      <span className="font-medium text-destructive">
                        Faltan {f.solicitado - f.disponible}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
              Razón de la decisión
              <textarea
                value={razon}
                onChange={(e) => onRazon(orden.id, e.target.value)}
                rows={2}
                required
                aria-required="true"
                aria-label={`Razón para la orden #${orden.numero || "—"}`}
                placeholder="Ej.: reposición en camino, autorizo producir lo disponible"
                className="min-h-[44px] resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal text-foreground"
              />
            </label>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => onRechazar(orden)}
                disabled={bloqueada || sinRazon}
                className="min-h-[44px] rounded-md border border-destructive px-4 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
              >
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => onAprobar(orden)}
                disabled={bloqueada || sinRazon}
                className="min-h-[44px] rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {bloqueada ? "Procesando…" : "Aprobar"}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
