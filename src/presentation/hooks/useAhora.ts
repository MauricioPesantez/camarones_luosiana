"use client";

import { useEffect, useState } from "react";

import { INTERVALO_CRONOMETRO_MS } from "@/presentation/components/presenters/kds/kds";

/**
 * Hora actual que avanza sola, para los cronómetros del KDS (R24.3).
 *
 * El KDS ya se refresca por polling cada 4s, pero eso solo trae datos nuevos: si
 * el tiempo transcurrido se derivara del render provocado por el poll, quedaría
 * atado a que el servidor responda. Aquí el reloj es local y solo depende de
 * `enviadaACocinaEn`, así que la cuenta sigue subiendo incluso mientras la red
 * falla y el KDS muestra "Reconectando…".
 *
 * Devuelve una `Date` nueva en cada tick, de modo que los `useMemo` que dependen
 * de ella recalculen la cola y los niveles de urgencia.
 */
export function useAhora(intervaloMs: number = INTERVALO_CRONOMETRO_MS): Date {
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setAhora(new Date()), intervaloMs);
    return () => clearInterval(timer);
  }, [intervaloMs]);

  return ahora;
}
