import type { PagoQuincena } from '@prisma/client';
import type { ResultadoSerializado } from './servidor';

const LARGO = 42;
const SEPARADOR = '-'.repeat(LARGO);
const ascii = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ');
const lineas = (t: string) =>
  ascii(t).match(new RegExp(`.{1,${LARGO}}`, 'g')) ?? [''];
const usd = (v: { toString(): string }) =>
  `$${Number(v.toString()).toFixed(2)}`;
const TIPO: Record<string, string> = {
  ADELANTO: 'Adelanto',
  CONSUMO: 'Consumo',
  APERTURA: 'Saldo inicial'
};

/** Líneas del comprobante de pago de quincena: ASCII de hasta 42 caracteres. */
export function buildPagoQuincenaLines(pago: PagoQuincena): string[] {
  const r = pago.snapshot as unknown as ResultadoSerializado;
  const descontadas = r.deudas.filter(d => Number(d.descontar) > 0);
  return [
    SEPARADOR,
    'PAGO DE QUINCENA',
    SEPARADOR,
    ...lineas(`Comprobante: ${pago.id}`),
    ...lineas(`Empleado: ${pago.empleadoNombre}`),
    ...lineas(`Quincena: ${pago.periodo} (${r.desde} a ${r.hasta})`),
    ...lineas(`Base: ${usd(pago.base)}`),
    ...lineas(`Horas extra: ${usd(pago.extras)}`),
    ...lineas(`Tiempo descontado: ${usd(pago.tiempoDescontado)}`),
    ...lineas(`Faltas: ${usd(pago.faltas)}`),
    ...lineas(`Ajustes quincenas anteriores: ${usd(pago.totalAjustes)}`),
    ...descontadas.flatMap(d =>
      lineas(`Desc. ${d.fecha} ${TIPO[d.tipo] ?? d.tipo}: ${usd(d.descontar)}`)
    ),
    ...lineas(`Deuda descontada: ${usd(pago.descuentoDeuda)}`),
    ...lineas(`Queda pendiente: ${usd(r.quedaPendiente)}`),
    ...lineas(`NETO A PAGAR: ${usd(pago.neto)}`),
    ...lineas(`En caja: ${usd(pago.montoCaja)}`),
    ...lineas(
      `Fuera de caja: ${usd(pago.montoFuera)}${pago.notaFuera ? ` (${pago.notaFuera})` : ''}`
    ),
    ...lineas(`Registrado por: ${pago.autorNombre}`),
    '',
    'Firma: ____________________',
    SEPARADOR
  ];
}
