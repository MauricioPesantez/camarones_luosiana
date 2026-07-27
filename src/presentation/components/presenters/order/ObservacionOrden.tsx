"use client";

import { MAX_OBSERVACION } from "@/domain/order/OrderItem";

export interface ObservacionOrdenProps {
  readonly valor: string;
  readonly onCambio: (texto: string) => void;
}

/**
 * Indicación de preparación para la orden completa (R19.2). Presentacional
 * puro. Complementa a las observaciones por línea del carrito: aquí van las
 * indicaciones que aplican a todo el pedido ("todo sin picante").
 */
export function ObservacionOrden({ valor, onCambio }: ObservacionOrdenProps) {
  const restantes = MAX_OBSERVACION - valor.length;

  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
      Indicación para toda la orden
      <textarea
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        maxLength={MAX_OBSERVACION}
        rows={2}
        placeholder="Opcional. Ej.: todo sin picante"
        className="min-h-[44px] resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal text-foreground"
      />
      {restantes <= 40 && (
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {restantes} caracteres restantes
        </span>
      )}
    </label>
  );
}
