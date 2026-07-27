"use client";

import { useCallback, useEffect, useState } from "react";

import type { OrdenEventoDTO, OrderDTO } from "@/presentation/http/dto";
import { ApiError } from "@/presentation/api/client";
import { listarHistorial, ordenesActivas } from "@/presentation/api/orders";
import { useUI } from "@/presentation/components/ui";
import { useAdminGuard } from "@/presentation/hooks/useAdminGuard";
import { EstadoBadge } from "@/presentation/components/presenters/order/EstadoBadge";
import { HistorialTimeline } from "@/presentation/components/presenters/admin/HistorialTimeline";

import { AdminGate } from "./AdminGate";

const MENSAJE_ERROR_GENERICO = "Ocurrió un error. Intenta de nuevo.";

/**
 * Container del historial de la orden (R23.3, R23.4). Solo admin: el endpoint lo
 * restringe y aquí se revalida para la UI.
 *
 * Lista las órdenes activas como selector y, al elegir una, carga su línea de
 * tiempo. Las órdenes ya cerradas quedan fuera del selector porque todavía no
 * hay un endpoint que las liste; ese listado llega con los reportes (F4). El
 * timeline en sí ya sirve cualquier orderId.
 */
export function HistorialOrdenContainer() {
  const guard = useAdminGuard();
  const { toast } = useUI();
  const [ordenes, setOrdenes] = useState<OrderDTO[]>([]);
  const [seleccionada, setSeleccionada] = useState<OrderDTO | null>(null);
  const [eventos, setEventos] = useState<OrdenEventoDTO[]>([]);
  const [cargando, setCargando] = useState(false);

  const mostrarError = useCallback(
    (e: unknown) =>
      toast(e instanceof ApiError ? e.message : MENSAJE_ERROR_GENERICO),
    [toast],
  );

  useEffect(() => {
    if (!guard.esAdmin) return;
    ordenesActivas().then(setOrdenes).catch(mostrarError);
  }, [guard.esAdmin, mostrarError]);

  const abrir = useCallback(
    async (orden: OrderDTO) => {
      setSeleccionada(orden);
      setCargando(true);
      try {
        setEventos(await listarHistorial(orden.id));
      } catch (e) {
        mostrarError(e);
      } finally {
        setCargando(false);
      }
    },
    [mostrarError],
  );

  return (
    <AdminGate guard={guard} titulo="Historial de órdenes">
      <div className="grid gap-6 md:grid-cols-[18rem_1fr]">
        <aside className="flex flex-col gap-2">
          <h2 className="font-semibold text-foreground">Órdenes activas</h2>
          {ordenes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay órdenes activas.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {[...ordenes]
                .sort((a, b) => a.numero - b.numero)
                .map((orden) => (
                  <li key={orden.id}>
                    <button
                      type="button"
                      onClick={() => void abrir(orden)}
                      aria-current={seleccionada?.id === orden.id}
                      className={
                        seleccionada?.id === orden.id
                          ? "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-primary bg-muted px-3 text-left"
                          : "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-input px-3 text-left hover:bg-muted"
                      }
                    >
                      <span className="font-medium text-foreground">
                        #{orden.numero || "—"}
                      </span>
                      <EstadoBadge estado={orden.estado} />
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </aside>

        <section className="min-w-0">
          {seleccionada === null ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Elige una orden para ver su línea de tiempo.
            </p>
          ) : (
            <>
              <h2 className="mb-4 font-semibold text-foreground">
                Orden #{seleccionada.numero || "—"}
              </h2>
              {cargando ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Cargando…
                </p>
              ) : (
                <HistorialTimeline eventos={eventos} />
              )}
            </>
          )}
        </section>
      </div>
    </AdminGate>
  );
}
