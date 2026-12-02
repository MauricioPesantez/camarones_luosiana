import type { DiaCalculado, FichaVersion, HorarioDia, Novedad } from './tipos';

const BLOQUE_MIN = 15;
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

export function fichaVigente(
  fichas: FichaVersion[],
  fecha: string
): FichaVersion | null {
  let mejor: FichaVersion | null = null;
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
