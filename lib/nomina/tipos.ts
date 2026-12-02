import type { Prisma } from '@prisma/client';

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
