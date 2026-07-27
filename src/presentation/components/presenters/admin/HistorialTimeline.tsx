"use client";

import type { OrdenEventoDTO } from "@/presentation/http/dto";

import {
  HISTORIAL_VACIO,
  etiquetaTipo,
  fechaHora,
  impactoTexto,
  tonoDe,
  transicionTexto,
  type TonoEvento,
} from "./historial";

export interface HistorialTimelineProps {
  readonly eventos: readonly OrdenEventoDTO[];
}

/** Clase del punto de la línea según el tono del evento. */
const PUNTO: Record<TonoEvento, string> = {
  neutro: "bg-muted-foreground",
  avance: "bg-primary",
  dinero: "bg-primary",
  alerta: "bg-destructive",
};

/** Clase del importe según su signo. */
const impactoClase = (impacto: number | null): string =>
  impacto !== null && impacto < 0 ? "text-destructive" : "text-foreground";

/**
 * Línea de tiempo del historial de una orden (R23.3). Presentacional puro: pinta
 * los eventos ya ordenados cronológicamente que le pasa el container. Cada
 * asiento muestra qué pasó, quién lo hizo (usuario y rol), cuándo, y —cuando
 * aplica— la transición de estado, la razón y el impacto económico (R23.2).
 */
export function HistorialTimeline({ eventos }: HistorialTimelineProps) {
  if (eventos.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {HISTORIAL_VACIO}
      </p>
    );
  }

  return (
    <ol className="flex flex-col">
      {eventos.map((evento, i) => {
        const transicion = transicionTexto(evento);
        const impacto = impactoTexto(evento.impacto);
        const ultimo = i === eventos.length - 1;

        return (
          <li key={evento.id} className="flex gap-3">
            {/* Riel: punto del evento y línea que conecta con el siguiente. */}
            <div className="flex flex-col items-center">
              <span
                className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${PUNTO[tonoDe(evento.tipo)]}`}
                aria-hidden="true"
              />
              {!ultimo && <span className="w-px flex-1 bg-border" aria-hidden="true" />}
            </div>

            <div className="flex-1 pb-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {etiquetaTipo(evento.tipo)}
                </span>
                <time className="text-xs text-muted-foreground">
                  {fechaHora(evento.timestamp)}
                </time>
              </div>

              <p className="text-sm text-foreground">{evento.descripcion}</p>

              {transicion && (
                <p className="text-sm text-muted-foreground">{transicion}</p>
              )}

              {evento.razon && (
                <p className="mt-1 border-l-2 border-primary pl-2 text-sm italic text-muted-foreground">
                  {evento.razon}
                </p>
              )}

              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs">
                <span className="text-muted-foreground">
                  {evento.rol} · {evento.usuarioId}
                </span>
                {impacto && (
                  <span className={`font-medium ${impactoClase(evento.impacto)}`}>
                    {impacto}
                  </span>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
