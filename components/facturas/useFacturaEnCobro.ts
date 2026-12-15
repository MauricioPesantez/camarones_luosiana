'use client';

import { useRef, useState } from 'react';
import type { CompradorFactura } from '@/lib/facturacion/contrato';
import type { ErrorDatosFactura } from './DatosFacturaForm';

export function useFacturaEnCobro() {
  const [valor, setValor] = useState<CompradorFactura | null>(null);
  const [error, setError] = useState<ErrorDatosFactura | null>(null);
  const guardado = useRef<CompradorFactura | null>(null);
  const seIntentoGuardar = useRef(false);

  function cambiar(comprador: CompradorFactura | null) {
    setValor(comprador);
    setError(null);
  }

  function reiniciar() {
    cambiar(null);
    guardado.current = null;
    seIntentoGuardar.current = false;
  }

  async function preparar(ordenId: string, sinFactura: boolean) {
    const comprador = sinFactura ? null : valor;
    if (
      comprador
        ? comprador === guardado.current
        : !sinFactura && !seIntentoGuardar.current
    ) {
      return true;
    }
    setError(null);
    try {
      if (comprador) seIntentoGuardar.current = true;
      const response = await fetch(
        `/api/ordenes/${encodeURIComponent(ordenId)}/factura`,
        {
          method: comprador ? 'PUT' : 'DELETE',
          headers: comprador
            ? { 'Content-Type': 'application/json' }
            : undefined,
          body: comprador ? JSON.stringify(comprador) : undefined
        }
      );
      if (!response.ok) {
        const datos: Partial<ErrorDatosFactura> = await response
          .json()
          .catch(() => ({}));
        setError({
          error:
            datos.error || 'No se pudo actualizar la solicitud de factura.',
          campo: datos.campo
        });
        return false;
      }
      guardado.current = comprador;
      seIntentoGuardar.current = comprador !== null;
      if (sinFactura) setValor(null);
      return true;
    } catch {
      setError({
        error:
          'No se pudo confirmar el cambio en la solicitud de factura. Intenta de nuevo.'
      });
      return false;
    }
  }

  return { valor, error, cambiar, reiniciar, preparar };
}
