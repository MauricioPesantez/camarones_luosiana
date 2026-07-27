"use client";

import { useEffect, useRef } from "react";

import type { FaltanteBorrador } from "./orderTaking";

export interface FaltantesModalProps {
  readonly faltantes: readonly FaltanteBorrador[];
  readonly onSolicitar: () => void;
  readonly onSeguirEditando: () => void;
  /** Bloquea los controles mientras la solicitud está en vuelo. */
  readonly enviando?: boolean;
}

/**
 * Modal que aparece al intentar enviar a cocina una orden cuyos ítems exceden el
 * stock (R21.1). Lista cada plato con lo pedido, lo disponible y el faltante, y
 * ofrece solicitar la Aprobacion_Stock o volver a editar el carrito.
 *
 * `role="alertdialog"`: interrumpe para pedir una decisión sobre una situación
 * excepcional, no un flujo normal. Foco inicial en la acción primaria.
 */
export function FaltantesModal({
  faltantes,
  onSolicitar,
  onSeguirEditando,
  enviando = false,
}: FaltantesModalProps) {
  const solicitarRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    solicitarRef.current?.focus();
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onSeguirEditando();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="faltantes-title"
        aria-describedby="faltantes-desc"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onSeguirEditando();
          }
        }}
        className="flex w-full max-w-md flex-col gap-4 rounded-lg bg-background p-6 shadow-lg"
      >
        <h2 id="faltantes-title" className="text-lg font-semibold text-foreground">
          Falta stock para esta orden
        </h2>
        <p id="faltantes-desc" className="text-sm text-muted-foreground">
          Estos platos superan el stock del día. Puedes pedir la aprobación de un
          administrador para tomar la orden igual.
        </p>

        <ul className="flex flex-col divide-y divide-border rounded-md border border-input">
          {faltantes.map((f) => (
            <li
              key={f.menuItemId}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <span className="font-medium text-foreground">{f.nombre}</span>
              <span className="text-muted-foreground">
                Pedido {f.solicitado} · Disponible {f.disponible} ·{" "}
                <span className="font-medium text-destructive">
                  Faltan {f.solicitado - f.disponible}
                </span>
              </span>
            </li>
          ))}
        </ul>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onSeguirEditando}
            className="min-h-[44px] rounded-md border border-input px-4 text-sm font-medium text-foreground hover:bg-muted"
          >
            Seguir editando
          </button>
          <button
            ref={solicitarRef}
            type="button"
            onClick={onSolicitar}
            disabled={enviando}
            className="min-h-[44px] rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {enviando ? "Enviando…" : "Solicitar aprobación"}
          </button>
        </div>
      </div>
    </div>
  );
}
