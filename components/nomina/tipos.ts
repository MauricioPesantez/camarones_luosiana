// Forma de las respuestas de /api/admin/nomina. Todos los montos llegan como texto "0.00": la UI no calcula.
export type Linea = {
  base: string;
  extras: string;
  tiempoDescontado: string;
  faltas: string;
};
export type Dia = {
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
export type Deuda = {
  movimientoId: string;
  tipo: 'APERTURA' | 'ADELANTO' | 'CONSUMO';
  fecha: string;
  descripcion: string;
  montoOriginal: string;
  pendiente: string;
  descontar: string;
};
export type Resultado = {
  periodo: string;
  desde: string;
  hasta: string;
  dias: Dia[];
  lineas: Linea;
  ajustes: { periodo: string; monto: string }[];
  totalAjustes: string;
  bruto: string;
  deudas: Deuda[];
  descuentoDeuda: string;
  pendienteTotal: string;
  quedaPendiente: string;
  neto: string;
  pagable: boolean;
  motivoNoPagable: string | null;
};
export type FilaEmpleado = {
  empleadoId: string;
  nombre: string;
  estado: 'abierta' | 'pagada';
  sePuedePagar: boolean;
  resultado: Resultado;
  calculoHash: string;
  pagoId: string | null;
};
/** Cada empleado viene con su propio periodo: el más antiguo sin pagar o el que está en curso. */
export type ListaQuincena = {
  hoy: string;
  totales: {
    porPagar: string;
    listos: number;
    total: number;
    deudaQueda: string;
  };
  empleados: FilaEmpleado[];
};
export type HorarioDia = {
  entrada: string;
  salida: string;
  almuerzoMin: number;
} | null;
export type Ficha = {
  id: string;
  vigenteDesde: string;
  sueldoMensual: string;
  horario: HorarioDia[];
  activa: boolean;
};
export type NovedadFila = {
  id: string;
  fecha: string;
  tipo: 'HORARIO' | 'FALTA' | 'ANULACION';
  entradaReal: string | null;
  salidaReal: string | null;
  motivo: string | null;
  autorNombre: string;
  createdAt: string;
};
export type DetalleEmpleado = FilaEmpleado & {
  periodo: string;
  desde: string;
  hasta: string;
  hoy: string;
  sePuedePagar: boolean;
  /** Lo que se pagaría si el empleado se fuera hoy; solo con la quincena en curso. */
  saleHoy: Resultado | null;
  fichas: Ficha[];
  novedades: NovedadFila[];
  efectivoEnCaja: string | null;
  /** Periodos vecinos de este empleado para navegar; null si no hay anterior. */
  anterior: string | null;
  siguiente: string;
  calendario: CalendarioCobro;
};
export type CalendarioCobro = {
  dia1: number;
  dia2: number;
  ultimoCobro: string | null;
};
export type Previsualizacion = {
  resultado: Resultado;
  calculoHash: string;
  montoFuera: string | null;
  errores: string[];
};
export type PersonaEquipo = { id: string; nombre: string; activo: boolean };
