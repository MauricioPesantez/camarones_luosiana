"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { OrderDTO } from "@/presentation/http/dto";
import { ApiError } from "@/presentation/api/client";
import {
  aprobarOrden,
  pendientesAprobacion,
  rechazarOrden,
} from "@/presentation/api/orders";
import { useUI } from "@/presentation/components/ui";
import { useAdminGuard } from "@/presentation/hooks/useAdminGuard";
import { AprobacionesPanel } from "@/presentation/components/presenters/admin/AprobacionesPanel";

import { AdminGate } from "./AdminGate";

const MENSAJE_ERROR_GENERICO = "Ocurrió un error. Intenta de nuevo.";

/** Refresco de la lista de pendientes; alineado con el polling del KDS. */
const INTERVALO_POLLING_MS = 4000;

/**
 * Container del panel de aprobaciones de stock (R21.3–R21.8). Solo admin: el
 * endpoint lo restringe y aquí se revalida.
 *
 * Hace polling de las órdenes pendientes (otro terminal puede resolverlas) y
 * ejecuta aprobar/rechazar con la razón obligatoria capturada por orden. Tras
 * cada decisión refresca la lista.
 */
export function AprobacionesContainer() {
  const guard = useAdminGuard();
  const { toast } = useUI();
  const [ordenes, setOrdenes] = useState<OrderDTO[]>([]);
  const [razones, setRazones] = useState<Record<string, string>>({});
  const [enProceso, setEnProceso] = useState<string | null>(null);
  const montado = useRef(true);

  const mostrarError = useCallback(
    (e: unknown) =>
      toast(e instanceof ApiError ? e.message : MENSAJE_ERROR_GENERICO),
    [toast],
  );

  const refrescar = useCallback(async () => {
    try {
      const pendientes = await pendientesAprobacion();
      if (montado.current) setOrdenes(pendientes);
    } catch (e) {
      mostrarError(e);
    }
  }, [mostrarError]);

  useEffect(() => {
    montado.current = true;
    if (!guard.esAdmin) return;
    void refrescar();
    const id = setInterval(() => void refrescar(), INTERVALO_POLLING_MS);
    return () => {
      montado.current = false;
      clearInterval(id);
    };
  }, [guard.esAdmin, refrescar]);

  const setRazon = useCallback((orderId: string, razon: string) => {
    setRazones((prev) => ({ ...prev, [orderId]: razon }));
  }, []);

  const decidir = useCallback(
    async (
      orden: OrderDTO,
      accion: (id: string, razon: string) => Promise<OrderDTO>,
      exito: string,
    ) => {
      const razon = (razones[orden.id] ?? "").trim();
      if (razon === "") return;
      setEnProceso(orden.id);
      try {
        await accion(orden.id, razon);
        toast(exito);
        setRazones(({ [orden.id]: _, ...resto }) => resto);
        await refrescar();
      } catch (e) {
        mostrarError(e);
      } finally {
        if (montado.current) setEnProceso(null);
      }
    },
    [razones, toast, refrescar, mostrarError],
  );

  const aprobar = useCallback(
    (orden: OrderDTO) =>
      decidir(orden, aprobarOrden, `Orden #${orden.numero || "—"} aprobada`),
    [decidir],
  );

  const rechazar = useCallback(
    (orden: OrderDTO) =>
      decidir(orden, rechazarOrden, `Orden #${orden.numero || "—"} rechazada`),
    [decidir],
  );

  return (
    <AdminGate guard={guard} titulo="Aprobaciones de stock">
      <AprobacionesPanel
        ordenes={ordenes}
        razones={razones}
        onRazon={setRazon}
        onAprobar={aprobar}
        onRechazar={rechazar}
        enProceso={enProceso}
      />
    </AdminGate>
  );
}
