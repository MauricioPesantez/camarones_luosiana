import type {
  HorarioDia,
  HorarioSemanal,
  SeleccionDeuda,
  TipoNovedad
} from './tipos';

export class NominaValidationError extends Error {}

import { cobroAnterior, siguienteCobro, type Calendario } from './calculo';
import { moverFecha } from '../fecha-ecuador';

const fail = (m: string): never => {
  throw new NominaValidationError(m);
};
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DINERO = /^\d+(\.\d{1,2})?$/;

function obj(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return fail('El cuerpo de la petición es inválido');
  return body as Record<string, unknown>;
}
function texto(v: unknown, campo: string, max = 500): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max)
    return fail(`${campo} es obligatorio`);
  return v.trim();
}
function textoOpcional(v: unknown, campo: string): string | null {
  return v === undefined || v === null || v === '' ? null : texto(v, campo);
}
export function fechaValida(v: unknown, campo = 'La fecha'): string {
  const f = texto(v, campo);
  const d = new Date(`${f}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(f) ||
    Number.isNaN(d.getTime()) ||
    d.toISOString().slice(0, 10) !== f
  )
    return fail(`${campo} es inválida`);
  return f;
}
const periodo = (v: unknown) => fechaValida(v, 'El periodo');
function hora(v: unknown, campo: string): string {
  return typeof v === 'string' && HORA.test(v)
    ? v
    : fail(`${campo} debe ser HH:MM`);
}
/** Dinero como texto con hasta 2 decimales; sin signo. */
function dinero(
  v: unknown,
  campo: string,
  { max = 99999999.99, positivo = false } = {}
): string {
  const s = typeof v === 'number' ? String(v) : v;
  if (
    typeof s !== 'string' ||
    !DINERO.test(s) ||
    Number(s) > max ||
    (positivo && Number(s) <= 0)
  )
    return fail(`${campo} no es válido`);
  return s;
}

export function validarFicha(body: unknown): {
  empleadoId: string;
  vigenteDesde: string;
  sueldoMensual: string;
  horario: HorarioSemanal;
  activa: boolean;
} {
  const b = obj(body);
  const sueldoMensual = dinero(b.sueldoMensual, 'El sueldo', {
    max: 9999.99,
    positivo: true
  });
  if (!Array.isArray(b.horario) || b.horario.length !== 7)
    return fail('El horario debe tener 7 días');
  const horario = b.horario.map((d: unknown, i): HorarioDia => {
    if (d === null) return null;
    const x = obj(d);
    const almuerzoMin = x.almuerzoMin;
    if (
      typeof almuerzoMin !== 'number' ||
      !Number.isInteger(almuerzoMin) ||
      almuerzoMin < 0 ||
      almuerzoMin > 180
    )
      return fail(`Almuerzo inválido en el día ${i}`);
    return {
      entrada: hora(x.entrada, 'La entrada'),
      salida: hora(x.salida, 'La salida'),
      almuerzoMin
    };
  }) as HorarioSemanal;
  if (horario.every(d => d === null))
    return fail('El horario necesita al menos un día laborable');
  return {
    empleadoId: texto(b.empleadoId, 'El empleado'),
    vigenteDesde: fechaValida(b.vigenteDesde, 'La fecha de vigencia'),
    sueldoMensual,
    horario,
    activa: b.activa === undefined ? true : b.activa === true
  };
}

/** Salida de un empleado: el último día trabajado. La ruta guarda la ficha inactiva desde el día siguiente. */
export function validarSalida(body: unknown): {
  empleadoId: string;
  ultimoDia: string;
} {
  const b = obj(body);
  return {
    empleadoId: texto(b.empleadoId, 'El empleado'),
    ultimoDia: fechaValida(b.ultimoDia, 'El último día trabajado')
  };
}

export function validarNovedad(body: unknown, hoy: string) {
  const b = obj(body);
  const fecha = fechaValida(b.fecha);
  if (fecha > hoy)
    return fail('No se puede anotar una novedad en una fecha futura');
  const tipo = b.tipo;
  if (tipo !== 'HORARIO' && tipo !== 'FALTA' && tipo !== 'ANULACION')
    return fail('Tipo de novedad inválido');
  const opc = (v: unknown, c: string) =>
    v === undefined || v === null || v === '' ? null : hora(v, c);
  const entradaReal =
    tipo === 'HORARIO' ? opc(b.entradaReal, 'La entrada real') : null;
  const salidaReal =
    tipo === 'HORARIO' ? opc(b.salidaReal, 'La salida real') : null;
  if (tipo === 'HORARIO' && !entradaReal && !salidaReal)
    return fail('Anota al menos la entrada o la salida real');
  return {
    empleadoId: texto(b.empleadoId, 'El empleado'),
    fecha,
    tipo: tipo as TipoNovedad,
    entradaReal,
    salidaReal,
    motivo: textoOpcional(b.motivo, 'El motivo'),
    reemplazaId: textoOpcional(b.reemplazaId, 'La novedad'),
    clientRequestId: texto(b.clientRequestId, 'El identificador')
  };
}

function seleccion(v: unknown): SeleccionDeuda[] {
  if (!Array.isArray(v))
    return fail('La selección de deudas debe ser un arreglo');
  const vistos = new Set<string>();
  return v.map(x => {
    const s = obj(x);
    const movimientoId = texto(s.movimientoId, 'La deuda');
    if (vistos.has(movimientoId)) return fail('Deuda repetida en la selección');
    vistos.add(movimientoId);
    return {
      movimientoId,
      monto: dinero(s.monto, 'El monto de la deuda', { positivo: true })
    };
  });
}

export function validarPago(body: unknown) {
  const b = obj(body);
  return {
    empleadoId: texto(b.empleadoId, 'El empleado'),
    periodo: periodo(b.periodo),
    calculoHash: texto(b.calculoHash, 'El cálculo'),
    montoCaja: dinero(b.montoCaja, 'El monto en caja'),
    montoFuera: dinero(b.montoFuera, 'El monto fuera de caja'),
    notaFuera: textoOpcional(b.notaFuera, 'La nota'),
    seleccion: seleccion(b.seleccion),
    clientRequestId: texto(b.clientRequestId, 'El identificador')
  };
}

export function validarPrevisualizar(body: unknown): {
  periodo: string;
  seleccion: SeleccionDeuda[];
  montoCaja: string | null;
} {
  const b = obj(body);
  return {
    periodo: periodo(b.periodo),
    seleccion: seleccion(b.seleccion),
    montoCaja:
      b.montoCaja === undefined || b.montoCaja === null
        ? null
        : dinero(b.montoCaja, 'El monto en caja')
  };
}

export const validarPeriodo = periodo;

export function validarReverso(body: unknown): {
  razon: string;
  clientRequestId: string;
} {
  const b = obj(body);
  return {
    razon: texto(b.razon, 'La razón'),
    clientRequestId: texto(b.clientRequestId, 'El identificador')
  };
}

/** Lanzamiento limpio: la primera ficha no puede empezar antes de la quincena vigente (evita exigir quincenas históricas). */
export function validarInicioPrimeraFicha(
  vigenteDesde: string,
  hoy: string,
  cal: Calendario
) {
  if (
    vigenteDesde <= cobroAnterior(siguienteCobro(moverFecha(hoy, -1), cal), cal)
  )
    fail(
      'La primera ficha debe regir desde el inicio de la quincena actual o después'
    );
}

function diaDelMes(v: unknown, campo: string): number {
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31
    ? (v as number)
    : fail(`${campo} debe ser un día del 1 al 31`);
}

/** Días de cobro (el menor primero) y último cobro opcional, que no puede ser futuro. */
export function validarCalendario(body: unknown, hoy: string) {
  const b = obj(body);
  const dia1 = diaDelMes(b.dia1, 'El primer día de cobro');
  const dia2 = diaDelMes(b.dia2, 'El segundo día de cobro');
  if (dia1 >= dia2)
    fail('El primer día de cobro debe ser menor que el segundo');
  const ultimoCobro =
    b.ultimoCobro === undefined ||
    b.ultimoCobro === null ||
    b.ultimoCobro === ''
      ? null
      : fechaValida(b.ultimoCobro, 'El último cobro');
  if (ultimoCobro && ultimoCobro > hoy)
    fail('El último cobro no puede ser una fecha futura');
  return { dia1, dia2, ultimoCobro };
}
