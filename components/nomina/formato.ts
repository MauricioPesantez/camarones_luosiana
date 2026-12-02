/** "12,5" o "12.50" → "12.50"; null si no es un monto con hasta 2 decimales. Solo da formato, no calcula. */
export function montoATexto(entrada: string): string | null {
  const t = entrada.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [e, d = ''] = t.split('.');
  return `${Number(e)}.${d.padEnd(2, '0')}`;
}

/** Quincena anterior (-1) o siguiente (+1) de un periodo `YYYY-MM-1|2`. */
export function periodoVecino(periodo: string, delta: 1 | -1): string {
  const [y, m, q] = periodo.split('-').map(Number);
  const idx = y * 24 + (m - 1) * 2 + (q - 1) + delta;
  const anio = Math.floor(idx / 24);
  const resto = idx - anio * 24;
  return `${anio}-${String(Math.floor(resto / 2) + 1).padStart(2, '0')}-${(resto % 2) + 1}`;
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
/** "1 – 15 dic 2026". */
export const rangoLegible = (desde: string, hasta: string) =>
  `${Number(desde.slice(8, 10))} – ${diaCorto(hasta)} ${hasta.slice(0, 4)}`;
export const diaSemana = (f: string) =>
  DIAS_SEMANA[new Date(`${f}T12:00:00Z`).getUTCDay()];
