import { Prisma } from '@prisma/client';

export type MovimientoDeuda = {
  id: string;
  secuencia: number;
  tipo: string;
  monto: Prisma.Decimal;
  movimientoOrigenId: string | null;
  detalle: unknown;
  fecha: string;
  descripcion: string;
};

export type PendienteDocumento = {
  movimientoId: string;
  tipo: 'APERTURA' | 'ADELANTO' | 'CONSUMO';
  fecha: string;
  descripcion: string;
  montoOriginal: Prisma.Decimal;
  pendiente: Prisma.Decimal;
};

const CARGOS = ['APERTURA', 'ADELANTO', 'CONSUMO'] as const;

function asignacionDe(
  detalle: unknown
): { movimientoId: string; monto: Prisma.Decimal }[] {
  const a = (detalle as { asignacion?: unknown } | null)?.asignacion;
  if (!Array.isArray(a)) return [];
  return a.map(x => ({
    movimientoId: String(x.movimientoId),
    monto: new Prisma.Decimal(x.monto)
  }));
}

/**
 * Reconstruye cuánto queda de cada adelanto, consumo o apertura a partir del
 * libro de la cuenta. Invariante: Σ pendiente = max(saldo, 0).
 */
export function pendientesPorDocumento(
  movimientos: MovimientoDeuda[]
): PendienteDocumento[] {
  const ordenados = [...movimientos].sort((a, b) => a.secuencia - b.secuencia);
  // Descuentos revertidos: ni ellos ni su reverso cuentan.
  const ignorados = new Set<string>();
  for (const m of ordenados) {
    if (m.tipo === 'REVERSO_LIQUIDACION' && m.movimientoOrigenId) {
      ignorados.add(m.id);
      ignorados.add(m.movimientoOrigenId);
    }
  }

  const docs: PendienteDocumento[] = [];
  let credito = new Prisma.Decimal(0);

  // Abono por antigüedad: cubre primero el documento pendiente más viejo; lo que sobra es crédito.
  const abonar = (monto: Prisma.Decimal) => {
    let resto = monto;
    for (const d of docs) {
      if (resto.lte(0)) break;
      const cubre = Prisma.Decimal.min(d.pendiente, resto);
      d.pendiente = d.pendiente.minus(cubre);
      resto = resto.minus(cubre);
    }
    credito = credito.plus(resto);
  };
  const abonarDoc = (id: string, monto: Prisma.Decimal): Prisma.Decimal => {
    const d = docs.find(x => x.movimientoId === id);
    if (!d) return monto;
    const cubre = Prisma.Decimal.min(d.pendiente, monto);
    d.pendiente = d.pendiente.minus(cubre);
    return monto.minus(cubre);
  };

  for (const m of ordenados) {
    if (ignorados.has(m.id)) continue;
    if ((CARGOS as readonly string[]).includes(m.tipo)) {
      docs.push({
        movimientoId: m.id,
        tipo: m.tipo as PendienteDocumento['tipo'],
        fecha: m.fecha,
        descripcion: m.descripcion,
        montoOriginal: m.monto,
        pendiente: m.monto
      });
      const c = credito;
      credito = new Prisma.Decimal(0);
      if (c.gt(0)) abonar(c);
    } else if (m.tipo === 'REVERSO_ADELANTO' || m.tipo === 'REVERSO_CONSUMO') {
      const monto = m.monto.abs();
      abonar(
        m.movimientoOrigenId ? abonarDoc(m.movimientoOrigenId, monto) : monto
      );
    } else if (m.tipo === 'DESCUENTO_SUELDO') {
      let resto = m.monto.abs();
      for (const a of asignacionDe(m.detalle)) {
        const sobra = abonarDoc(a.movimientoId, a.monto);
        resto = resto.minus(a.monto).plus(sobra);
      }
      if (resto.gt(0)) abonar(resto);
    }
  }
  return docs.filter(d => d.pendiente.gt(0));
}
