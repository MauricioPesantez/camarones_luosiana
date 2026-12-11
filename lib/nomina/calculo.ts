import { Prisma } from '@prisma/client';
import { moverFecha } from '../fecha-ecuador';
import type { PendienteDocumento } from '../employee-debt';
import type {
  AjustePeriodo,
  DeudaEnPago,
  DiaCalculado,
  FichaVersion,
  HorarioDia,
  LineasTiempo,
  Novedad,
  PagoPrevio,
  ResultadoQuincena,
  SeleccionDeuda
} from './tipos';

export class NominaCalculoError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);
const r2 = (d: Prisma.Decimal) =>
  d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

const BLOQUE_MIN = 15;

/**
 * Valor fijo de la hora extra, igual para todos los empleados (decisión temporal del dueño).
 * Con `null` vuelve el cálculo por sueldo (sueldo ÷ 240 por hora).
 */
export const EXTRA_HORA_FIJA: number | null = 2;
const pad = (n: number) => String(n).padStart(2, '0');

export function rangoPeriodo(periodo: string): {
  desde: string;
  hasta: string;
  dias: string[];
} {
  if (!/^\d{4}-(0[1-9]|1[0-2])-[12]$/.test(periodo))
    throw new Error('Periodo inválido');
  const [y, m, q] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const [ini, fin] = q === 1 ? [1, 15] : [16, ultimo];
  const dias = Array.from(
    { length: fin - ini + 1 },
    (_, i) => `${y}-${pad(m)}-${pad(ini + i)}`
  );
  return { desde: dias[0], hasta: dias[dias.length - 1], dias };
}

export function periodoDeFecha(fecha: string): string {
  return `${fecha.slice(0, 7)}-${Number(fecha.slice(8, 10)) <= 15 ? 1 : 2}`;
}

export function fichaVigente<T extends { vigenteDesde: string }>(
  fichas: T[],
  fecha: string
): T | null {
  let mejor: T | null = null;
  for (const f of fichas) {
    if (
      f.vigenteDesde <= fecha &&
      (!mejor || f.vigenteDesde > mejor.vigenteDesde)
    )
      mejor = f;
  }
  return mejor;
}

export function novedadVigente(
  novedades: Novedad[],
  fecha: string
): Novedad | null {
  let ultima: Novedad | null = null;
  for (const n of novedades) {
    if (n.fecha === fecha && (!ultima || n.createdAt > ultima.createdAt))
      ultima = n;
  }
  return ultima && ultima.tipo !== 'ANULACION' ? ultima : null;
}

const aMin = (hhmm: string) =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function minutosTrabajados(
  entrada: string,
  salida: string,
  almuerzoMin: number
): number {
  const e = aMin(entrada);
  let s = aMin(salida);
  if (s <= e) s += 1440;
  return s - e - almuerzoMin;
}

const bloques = (min: number) => Math.floor(min / BLOQUE_MIN) * BLOQUE_MIN;

export function calcularDia(
  fecha: string,
  ficha: FichaVersion | null,
  novedad: Novedad | null
): DiaCalculado {
  const base: DiaCalculado = {
    fecha,
    contratado: false,
    laborable: false,
    falta: false,
    minutosJornada: 0,
    minutosTrabajados: 0,
    minutosExtra: 0,
    minutosDescontados: 0,
    novedadId: novedad?.id ?? null
  };
  if (!ficha || !ficha.activa) return base;

  const h: HorarioDia =
    ficha.horario[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
  const dia = { ...base, contratado: true, laborable: h !== null };
  if (!novedad) return dia;
  if (novedad.tipo === 'FALTA') return { ...dia, falta: true };
  if (novedad.tipo !== 'HORARIO') return dia;

  if (!h) {
    // Descanso trabajado: todo es extra; almuerzo = el más largo del horario.
    const almuerzo = Math.max(
      0,
      ...ficha.horario.map(d => d?.almuerzoMin ?? 0)
    );
    if (!novedad.entradaReal || !novedad.salidaReal) return dia;
    const trab = minutosTrabajados(
      novedad.entradaReal,
      novedad.salidaReal,
      almuerzo
    );
    return {
      ...dia,
      minutosTrabajados: trab,
      minutosExtra: bloques(Math.max(0, trab))
    };
  }

  const jornada = minutosTrabajados(h.entrada, h.salida, h.almuerzoMin);
  const trab = minutosTrabajados(
    novedad.entradaReal ?? h.entrada,
    novedad.salidaReal ?? h.salida,
    h.almuerzoMin
  );
  const dif = trab - jornada;
  return {
    ...dia,
    minutosJornada: jornada,
    minutosTrabajados: trab,
    minutosExtra: dif > 0 ? bloques(dif) : 0,
    minutosDescontados: dif < 0 ? bloques(-dif) : 0
  };
}

export function netoTiempo(l: LineasTiempo): Prisma.Decimal {
  return l.base.plus(l.extras).minus(l.tiempoDescontado).minus(l.faltas);
}

export function calcularLineasTiempo(
  periodo: string,
  fichas: FichaVersion[],
  novedades: Novedad[],
  extraHoraFija: number | null = EXTRA_HORA_FIJA
): { dias: DiaCalculado[]; lineas: LineasTiempo } {
  const { dias: fechas } = rangoPeriodo(periodo);
  const n = fechas.length;
  let base = D(0),
    extras = D(0),
    desc = D(0),
    faltas = D(0);
  const dias = fechas.map(fecha => {
    const ficha = fichaVigente(fichas, fecha);
    const dia = calcularDia(fecha, ficha, novedadVigente(novedades, fecha));
    if (ficha && dia.contratado) {
      const s = ficha.sueldoMensual;
      base = base.plus(s.div(2 * n));
      extras = extras.plus(
        extraHoraFija === null
          ? s.times(dia.minutosExtra).div(14400)
          : D(extraHoraFija).times(dia.minutosExtra).div(60)
      );
      desc = desc.plus(s.times(dia.minutosDescontados).div(14400));
      if (dia.falta) faltas = faltas.plus(s.div(30));
    }
    return dia;
  });
  return {
    dias,
    lineas: {
      base: r2(base),
      extras: r2(extras),
      tiempoDescontado: r2(desc),
      faltas: r2(faltas)
    }
  };
}

function asignarDeuda(
  pendientes: PendienteDocumento[],
  bruto: Prisma.Decimal,
  seleccion?: SeleccionDeuda[]
): Prisma.Decimal[] {
  if (!seleccion) {
    let resto = bruto;
    return pendientes.map(p => {
      const d = Prisma.Decimal.min(p.pendiente, Prisma.Decimal.max(resto, 0));
      resto = resto.minus(d);
      return d;
    });
  }
  const porId = new Map(pendientes.map((p, i) => [p.movimientoId, i]));
  const montos = pendientes.map(() => D(0));
  const vistos = new Set<string>();
  for (const s of seleccion) {
    const i = porId.get(s.movimientoId);
    if (i === undefined)
      throw new NominaCalculoError(
        'La deuda cambió, revisa antes de pagar',
        409
      );
    if (vistos.has(s.movimientoId))
      throw new NominaCalculoError('Deuda repetida en la selección', 400);
    vistos.add(s.movimientoId);
    if (!/^\d+(\.\d{1,2})?$/.test(s.monto) || D(s.monto).lte(0))
      throw new NominaCalculoError('Monto de deuda inválido', 400);
    if (D(s.monto).gt(pendientes[i].pendiente))
      throw new NominaCalculoError(
        'El monto supera lo pendiente de la deuda',
        400
      );
    montos[i] = D(s.monto);
  }
  if (montos.reduce((a, b) => a.plus(b), D(0)).gt(bruto)) {
    throw new NominaCalculoError(
      'El descuento supera lo ganado en la quincena',
      409
    );
  }
  return montos;
}

/** Fichas como quedarían si el empleado trabajara hasta `ultimoDia` y saliera; vacío si ese día no tenía ficha activa. */
export function conSalida(
  fichas: FichaVersion[],
  ultimoDia: string
): FichaVersion[] {
  const vigente = fichaVigente(fichas, ultimoDia);
  if (!vigente?.activa) return [];
  return [
    ...fichas.filter(f => f.vigenteDesde <= ultimoDia),
    {
      ...vigente,
      id: 'salida-proyectada',
      vigenteDesde: moverFecha(ultimoDia, 1),
      activa: false
    }
  ];
}

/** Primer día en que la quincena se puede pagar: su cierre, o el último día trabajado si el empleado ya tiene salida registrada dentro de ella. */
export function primerDiaPagable(
  fichas: { vigenteDesde: string; activa: boolean }[],
  periodo: string
): string {
  const { hasta } = rangoPeriodo(periodo);
  const ultima = fichas.reduce<(typeof fichas)[number] | null>(
    (m, f) => (!m || f.vigenteDesde > m.vigenteDesde ? f : m),
    null
  );
  if (!ultima || ultima.activa) return hasta;
  const ultimoDia = moverFecha(ultima.vigenteDesde, -1);
  return ultimoDia < hasta ? ultimoDia : hasta;
}

export function calcularQuincena(input: {
  periodo: string;
  fichas: FichaVersion[];
  novedades: Novedad[];
  pendientes: PendienteDocumento[];
  seleccion?: SeleccionDeuda[];
  pagosPrevios: PagoPrevio[];
  extraHoraFija?: number | null;
}): ResultadoQuincena {
  const { periodo, fichas, novedades, pendientes, seleccion, pagosPrevios } =
    input;
  const extraHoraFija =
    input.extraHoraFija === undefined ? EXTRA_HORA_FIJA : input.extraHoraFija;
  const { desde, hasta } = rangoPeriodo(periodo);
  const { dias, lineas } = calcularLineasTiempo(
    periodo,
    fichas,
    novedades,
    extraHoraFija
  );

  const aplicado = (p: string) =>
    pagosPrevios.reduce((a, pp) => a.plus(pp.ajustesAplicados[p] ?? 0), D(0));
  const ajustes: AjustePeriodo[] = [];
  const vistos = new Set<string>();
  for (const prev of pagosPrevios) {
    if (prev.periodo >= periodo || vistos.has(prev.periodo)) continue;
    vistos.add(prev.periodo);
    const hoy = netoTiempo(
      calcularLineasTiempo(prev.periodo, fichas, novedades, extraHoraFija)
        .lineas
    );
    const monto = r2(
      hoy.minus(netoTiempo(prev.lineas)).minus(aplicado(prev.periodo))
    );
    if (!monto.isZero()) ajustes.push({ periodo: prev.periodo, monto });
  }
  ajustes.sort((a, b) => a.periodo.localeCompare(b.periodo));

  const totalAjustes = ajustes.reduce((a, x) => a.plus(x.monto), D(0));
  const bruto = netoTiempo(lineas).plus(totalAjustes);
  const totalPendiente = pendientes.reduce((a, p) => a.plus(p.pendiente), D(0));
  const pagable = !bruto.isNegative();

  const montos = pagable
    ? asignarDeuda(pendientes, bruto, seleccion)
    : pendientes.map(() => D(0));
  const deudas: DeudaEnPago[] = pendientes.map((p, i) => ({
    ...p,
    descontar: montos[i]
  }));
  const descuentoDeuda = montos.reduce((a, b) => a.plus(b), D(0));

  return {
    periodo,
    desde,
    hasta,
    dias,
    lineas,
    ajustes,
    totalAjustes,
    bruto,
    deudas,
    descuentoDeuda,
    quedaPendiente: totalPendiente.minus(descuentoDeuda),
    neto: bruto.minus(descuentoDeuda),
    pagable,
    motivoNoPagable: pagable
      ? null
      : 'Las faltas y descuentos superan lo ganado en la quincena'
  };
}
