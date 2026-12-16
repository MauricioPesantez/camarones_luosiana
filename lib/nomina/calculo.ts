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

export type Calendario = { dia1: number; dia2: number };
/** Sin calendario guardado: 15 y fin de mes. */
export const CALENDARIO_DEFECTO: Calendario = { dia1: 15, dia2: 31 };

/** Rango de un periodo. `diasNominales` = días entre el cobro anterior y este; la base reparte medio sueldo entre ellos. */
export type RangoPeriodo = {
  periodo: string; // = hasta: el día de cobro
  desde: string;
  hasta: string;
  diasNominales: number;
};

/** Lo que define los periodos de un empleado: sus días de cobro, hasta dónde ya está cobrado y los periodos ya pagados (o revertidos). */
export type LineaCobro = {
  calendario: Calendario;
  ancla: string | null;
  conocidos: RangoPeriodo[];
};

function cobrosDelMes(y: number, m: number, cal: Calendario): string[] {
  const norm = new Date(Date.UTC(y, m - 1, 1));
  const [yy, mm] = [norm.getUTCFullYear(), norm.getUTCMonth() + 1];
  const ultimo = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const dias = [...new Set([cal.dia1, cal.dia2].map(d => Math.min(d, ultimo)))];
  return dias.sort((a, b) => a - b).map(d => `${yy}-${pad(mm)}-${pad(d)}`);
}

/** Primer día de cobro estrictamente después de `fecha`. */
export function siguienteCobro(fecha: string, cal: Calendario): string {
  const [y, m] = fecha.split('-').map(Number);
  for (let k = 0; k < 3; k++) {
    const c = cobrosDelMes(y, m + k, cal).find(d => d > fecha);
    if (c) return c;
  }
  throw new Error('Calendario de cobro inválido');
}

/** Último día de cobro estrictamente antes de `fecha`. */
export function cobroAnterior(fecha: string, cal: Calendario): string {
  const [y, m] = fecha.split('-').map(Number);
  for (let k = 0; k < 3; k++) {
    const c = cobrosDelMes(y, m - k, cal)
      .reverse()
      .find(d => d < fecha);
    if (c) return c;
  }
  throw new Error('Calendario de cobro inválido');
}

const diasEntre = (desde: string, hasta: string) =>
  Math.round(
    (Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) /
      86400000
  ) + 1;

export function diasDeRango(desde: string, hasta: string): string[] {
  return Array.from({ length: diasEntre(desde, hasta) }, (_, i) =>
    moverFecha(desde, i)
  );
}

/** Rango del periodo que se cobra el día `periodo`; un periodo ya pagado conserva el rango con que se pagó. */
export function rangoPeriodo(periodo: string, linea: LineaCobro): RangoPeriodo {
  const conocido = linea.conocidos.find(p => p.periodo === periodo);
  if (conocido) return conocido;
  const { calendario: cal, ancla } = linea;
  if (
    (ancla && periodo <= ancla) ||
    siguienteCobro(moverFecha(periodo, -1), cal) !== periodo
  )
    throw new NominaCalculoError(
      'Esa fecha no es un día de cobro del empleado',
      400
    );
  const anterior = cobroAnterior(periodo, cal);
  const inicio = ancla && ancla > anterior ? ancla : anterior;
  return {
    periodo,
    desde: moverFecha(inicio, 1),
    hasta: periodo,
    diasNominales: diasEntre(moverFecha(anterior, 1), periodo)
  };
}

/** Periodo al que pertenece `fecha`. */
export function periodoDeFecha(fecha: string, linea: LineaCobro): string {
  const conocido = linea.conocidos.find(
    p => p.desde <= fecha && fecha <= p.hasta
  );
  if (conocido) return conocido.periodo;
  const { calendario: cal, ancla } = linea;
  return siguienteCobro(
    moverFecha(ancla && ancla >= fecha ? moverFecha(ancla, 1) : fecha, -1),
    cal
  );
}

/** Periodo anterior y siguiente para navegar; null si no hay. */
export function periodosVecinos(periodo: string, linea: LineaCobro) {
  const { calendario: cal, ancla, conocidos } = linea;
  const antes = conocidos.map(p => p.periodo).filter(p => p < periodo);
  if (!ancla || periodo > ancla) {
    const gen = cobroAnterior(periodo, cal);
    if (!ancla || gen > ancla) antes.push(gen);
  }
  const despues = conocidos.map(p => p.periodo).filter(p => p > periodo);
  despues.push(siguienteCobro(ancla && ancla > periodo ? ancla : periodo, cal));
  return {
    anterior: antes.sort().at(-1) ?? null,
    siguiente: despues.sort()[0]
  };
}

/** Periodos sin pagar anteriores a `periodo`, en orden: los revertidos sin volver a pagar y los que siguen al ancla. */
export function periodosSinPagarAntes(
  periodo: string,
  linea: LineaCobro,
  pagados: Set<string>,
  primeraFicha: string
): string[] {
  const { calendario: cal, ancla, conocidos } = linea;
  const out = conocidos
    .map(p => p.periodo)
    .filter(p => p < periodo && !pagados.has(p));
  let p = ancla
    ? siguienteCobro(ancla, cal)
    : periodoDeFecha(primeraFicha, linea);
  for (; p < periodo; p = siguienteCobro(p, cal)) out.push(p);
  return [...new Set(out)].sort();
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
  rango: Pick<RangoPeriodo, 'desde' | 'hasta' | 'diasNominales'>,
  fichas: FichaVersion[],
  novedades: Novedad[],
  extraHoraFija: number | null = EXTRA_HORA_FIJA
): { dias: DiaCalculado[]; lineas: LineasTiempo } {
  const fechas = diasDeRango(rango.desde, rango.hasta);
  const n = rango.diasNominales;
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
  hasta: string
): string {
  const ultima = fichas.reduce<(typeof fichas)[number] | null>(
    (m, f) => (!m || f.vigenteDesde > m.vigenteDesde ? f : m),
    null
  );
  if (!ultima || ultima.activa) return hasta;
  const ultimoDia = moverFecha(ultima.vigenteDesde, -1);
  return ultimoDia < hasta ? ultimoDia : hasta;
}

export function calcularQuincena(input: {
  rango: RangoPeriodo;
  fichas: FichaVersion[];
  novedades: Novedad[];
  pendientes: PendienteDocumento[];
  seleccion?: SeleccionDeuda[];
  pagosPrevios: PagoPrevio[];
  extraHoraFija?: number | null;
}): ResultadoQuincena {
  const { rango, fichas, novedades, pendientes, seleccion, pagosPrevios } =
    input;
  const { periodo, desde, hasta, diasNominales } = rango;
  const extraHoraFija =
    input.extraHoraFija === undefined ? EXTRA_HORA_FIJA : input.extraHoraFija;
  const { dias, lineas } = calcularLineasTiempo(
    rango,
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
      calcularLineasTiempo(prev, fichas, novedades, extraHoraFija).lineas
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
    diasNominales,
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
