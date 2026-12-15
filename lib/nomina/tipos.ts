import type { Prisma } from '@prisma/client';
import type { PendienteDocumento } from '../employee-debt';

export type HorarioDia = {
  entrada: string;
  salida: string;
  almuerzoMin: number;
} | null; // "HH:MM"
export type HorarioSemanal = [
  HorarioDia,
  HorarioDia,
  HorarioDia,
  HorarioDia,
  HorarioDia,
  HorarioDia,
  HorarioDia
]; // 0 = domingo … 6 = sábado

export type FichaVersion = {
  id: string;
  vigenteDesde: string;
  sueldoMensual: Prisma.Decimal;
  horario: HorarioSemanal;
  activa: boolean;
};

export type TipoNovedad = 'HORARIO' | 'FALTA' | 'ANULACION';

export type Novedad = {
  id: string;
  fecha: string;
  tipo: TipoNovedad;
  entradaReal: string | null;
  salidaReal: string | null;
  createdAt: Date;
};

export type DiaCalculado = {
  fecha: string;
  contratado: boolean;
  laborable: boolean;
  falta: boolean;
  minutosJornada: number;
  minutosTrabajados: number;
  minutosExtra: number;
  minutosDescontados: number;
  novedadId: string | null;
};

export type LineasTiempo = {
  base: Prisma.Decimal;
  extras: Prisma.Decimal;
  tiempoDescontado: Prisma.Decimal;
  faltas: Prisma.Decimal;
};

export type PagoPrevio = {
  id: string;
  periodo: string;
  desde: string;
  hasta: string;
  diasNominales: number;
  lineas: LineasTiempo;
  ajustesAplicados: Record<string, string>; // periodo → monto
};

export type AjustePeriodo = { periodo: string; monto: Prisma.Decimal };
export type SeleccionDeuda = { movimientoId: string; monto: string }; // "0.00"
export type DeudaEnPago = PendienteDocumento & { descontar: Prisma.Decimal };

export type ResultadoQuincena = {
  periodo: string;
  desde: string;
  hasta: string;
  diasNominales: number;
  dias: DiaCalculado[];
  lineas: LineasTiempo;
  ajustes: AjustePeriodo[];
  totalAjustes: Prisma.Decimal;
  bruto: Prisma.Decimal;
  deudas: DeudaEnPago[];
  descuentoDeuda: Prisma.Decimal;
  quedaPendiente: Prisma.Decimal;
  neto: Prisma.Decimal;
  pagable: boolean;
  motivoNoPagable: string | null;
};
