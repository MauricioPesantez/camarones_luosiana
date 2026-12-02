import type { Prisma } from '@prisma/client';

export type PendienteDocumento = {
  movimientoId: string;
  tipo: 'APERTURA' | 'ADELANTO' | 'CONSUMO';
  fecha: string;
  descripcion: string;
  montoOriginal: Prisma.Decimal;
  pendiente: Prisma.Decimal;
};
