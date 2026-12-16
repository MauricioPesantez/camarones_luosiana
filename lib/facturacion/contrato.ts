export type CompradorFactura = {
  tipoIdentificacion: '04' | '05' | '06';
  identificacion: string;
  razonSocial: string;
  correo: string;
  // Opcionales en la factura del SRI; null cuando el comprador no los da.
  direccion?: string | null;
  telefono?: string | null;
};

export type LineaFactura = {
  codigo: string;
  descripcion: string;
  cantidad: string;
  precioUnitario: string;
  descuento: string;
};

export type PagoFactura = {
  formaPago: '01' | '20';
  total: string;
};

export type SolicitudEmision = {
  accion: 'emitir' | 'consultar';
  estab: string;
  ptoEmi: string;
  secuencial: string;
  fechaEmision: string;
  codigoNumerico: string;
  comprador: CompradorFactura;
  lineas: LineaFactura[];
  pagos: PagoFactura[];
  infoAdicional?: Record<string, string>;
};

export type SolicitudFactura =
  | SolicitudEmision
  | { accion: 'entregar'; xmlAutorizado: string; correo: string }
  | { accion: 'ride'; xmlAutorizado: string };

export type EstadoSri =
  'AUTORIZADO' | 'DEVUELTA' | 'NO_AUTORIZADO' | 'EN_PROCESO' | 'DISCREPANCIA';

export interface ErrorLambda {
  tipo: 'validacion' | 'transitorio' | 'configuracion';
  mensaje: string;
}

export type MensajeSri = {
  identificador: string;
  tipo: string;
  mensaje: string;
  informacionAdicional: string;
};

export interface RespuestaSri {
  estado: EstadoSri | '';
  claveAcceso?: string;
  importeTotal?: string;
  mensajes?: MensajeSri[];
  xmlAutorizado?: string;
  fechaAutorizacion?: string;
  enviado: boolean;
  rideBase64?: string;
  error?: ErrorLambda;
}
