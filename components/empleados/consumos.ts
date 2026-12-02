import { enRango } from './etiquetas';

export type Periodo = 'hoy' | '7' | '30';

const DIAS_ATRAS: Record<Periodo, number> = { hoy: 0, '7': 6, '30': 29 };
const diaEcuador = (fecha: Date) =>
  fecha.toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });

// La API ya trae 30 días; el filtro es del lado del cliente, por día de Ecuador y por empleado (vacío = todos).
export function filtrarConsumos<
  T extends { createdAt: string; empleadoId: string }
>(
  consumos: T[],
  periodo: Periodo,
  empleadoId: string,
  ahora = new Date()
): T[] {
  const desde = diaEcuador(
    new Date(ahora.getTime() - DIAS_ATRAS[periodo] * 86_400_000)
  );
  const hasta = diaEcuador(ahora);
  return consumos.filter(
    c =>
      enRango(c.createdAt, desde, hasta) &&
      (!empleadoId || c.empleadoId === empleadoId)
  );
}

// Importe de las líneas devueltas (precio unitario × cantidad), en centavos para no arrastrar error flotante.
// No incluye el envase: lo decide el servidor según "devolverEnvase".
export function montoDevolucion(
  items: { id: string; precioUnitario: number; cantidad: number }[],
  devoluciones: Record<string, { cantidad: string }>
): number {
  const centavos = items.reduce(
    (suma, i) =>
      suma +
      Math.round(i.precioUnitario * 100) *
        Math.min(
          Math.max(Number(devoluciones[i.id]?.cantidad) || 0, 0),
          i.cantidad
        ),
    0
  );
  return centavos / 100;
}
