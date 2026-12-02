type Tono = 'cargo' | 'abono';

const MOVIMIENTOS: Record<string, { texto: string; tono: Tono }> = {
  APERTURA: { texto: 'Saldo de apertura', tono: 'cargo' },
  ADELANTO: { texto: 'Adelanto', tono: 'cargo' },
  CONSUMO: { texto: 'Consumo', tono: 'cargo' },
  REVERSO_LIQUIDACION: { texto: 'Reverso de descuento', tono: 'cargo' },
  DESCUENTO_SUELDO: { texto: 'Descuento de sueldo', tono: 'abono' },
  REVERSO_ADELANTO: { texto: 'Adelanto anulado', tono: 'abono' },
  REVERSO_CONSUMO: { texto: 'Devolución de consumo', tono: 'abono' }
};

export function etiquetaMovimiento(tipo: string): {
  texto: string;
  tono: Tono;
} {
  const conocida = MOVIMIENTOS[tipo];
  if (conocida) return conocida;
  const texto = tipo.replaceAll('_', ' ').toLowerCase();
  return {
    texto: texto.charAt(0).toUpperCase() + texto.slice(1),
    tono: 'cargo'
  };
}

export const refCorta = (id: string, numeroDiario?: number | null) =>
  numeroDiario ? `#${numeroDiario}` : id.slice(0, 8);

export function estadoConsumo(c: { anulada: boolean; estado: string }): {
  texto: string;
  clase: string;
} {
  const gris = 'bg-slate-100 text-slate-600';
  if (c.anulada) return { texto: 'Anulado', clase: gris };
  if (c.estado === 'entregada')
    return { texto: 'Entregado', clase: 'bg-green-100 text-green-800' };
  if (c.estado === 'cancelada' || c.estado === 'rechazada')
    return { texto: 'Cancelado', clase: gris };
  return { texto: 'Por regularizar', clase: 'bg-amber-100 text-amber-900' };
}

// Compara el día de Ecuador (YYYY-MM-DD) con los límites inclusivos; un límite vacío no filtra.
export function enRango(iso: string, desde: string, hasta: string): boolean {
  const dia = new Date(iso).toLocaleDateString('en-CA', {
    timeZone: 'America/Guayaquil'
  });
  return (!desde || dia >= desde) && (!hasta || dia <= hasta);
}
