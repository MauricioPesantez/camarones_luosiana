import { fichaVigente } from './calculo';

export const MENSAJE_EN_NOMINA =
  'Este empleado está en nómina: el descuento se aplica al pagar la quincena';

/** Un empleado está en nómina si su ficha vigente hoy está activa. */
export function enNominaHoy(
  fichas: { vigenteDesde: string; activa: boolean }[],
  hoy: string
): boolean {
  return fichaVigente(fichas, hoy)?.activa === true;
}
