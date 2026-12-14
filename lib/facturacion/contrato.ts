export interface CompradorFactura {
  tipoIdentificacion: '04' | '05' | '06';
  identificacion: string;
  razonSocial: string;
  correo: string;
}

export interface LineaFactura {
  codigo: string;
  descripcion: string;
  cantidad: string;
  precioUnitario: string;
  descuento: string;
}

export interface PagoFactura {
  formaPago: '01' | '20';
  total: string;
}

export interface SolicitudFactura {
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
}

export type EstadoSri =
  'AUTORIZADO' | 'DEVUELTA' | 'NO_AUTORIZADO' | 'EN_PROCESO' | 'DISCREPANCIA';

export interface ErrorLambda {
  tipo: 'validacion' | 'transitorio' | 'configuracion';
  mensaje: string;
}

export interface MensajeSri {
  identificador: string;
  tipo: string;
  mensaje: string;
  informacionAdicional: string;
}

export interface RespuestaSri {
  estado: EstadoSri | '';
  claveAcceso?: string;
  importeTotal?: string;
  mensajes?: MensajeSri[];
  xmlAutorizado?: string;
  fechaAutorizacion?: string;
  enviado: boolean;
  error?: ErrorLambda;
}
