/** "12,5" o "12.50" → "12.50"; null si no es un monto con hasta 2 decimales. Solo da formato, no calcula. */
export function montoATexto(entrada: string): string | null {
  const t = entrada.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [e, d = ''] = t.split('.');
  return `${Number(e)}.${d.padEnd(2, '0')}`;
}

const MESES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic'
];
export const DIAS_SEMANA = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado'
];

/** "2026-12-01" → "1 dic". */
export const diaCorto = (f: string) =>
  `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1]}`;
/** "1 – 15 dic 2026"; si cruza de mes, "27 dic – 12 ene 2027". */
export const rangoLegible = (desde: string, hasta: string) =>
  `${desde.slice(0, 7) === hasta.slice(0, 7) ? Number(desde.slice(8, 10)) : diaCorto(desde)} – ${diaCorto(hasta)} ${hasta.slice(0, 4)}`;
/** Día de cobro del calendario: 31 se cobra el último día de cada mes. */
export const diaDeCobro = (d: number) => (d === 31 ? 'fin de mes' : `el ${d}`);
export const diaSemana = (f: string) =>
  DIAS_SEMANA[new Date(`${f}T12:00:00Z`).getUTCDay()];
