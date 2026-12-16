import type { MensajeSri, RespuestaSri } from './contrato';

const ESTADOS_QUE_BLOQUEAN = new Set([
  'PENDIENTE',
  'EN_PROCESO',
  'AUTORIZADA',
  'DEVUELTA',
  'NO_AUTORIZADA',
  'DISCREPANCIA'
]);

type CambiosFactura = {
  estado: string;
  claveAcceso?: string;
  xmlAutorizado?: string;
  fechaAutorizacion?: Date;
  importeTotal?: string;
  mensajesSri?: MensajeSri[];
  ultimoError: string | null;
};

export function facturaBloqueaEdicion(
  estado: string | null | undefined
): boolean {
  return typeof estado === 'string' && ESTADOS_QUE_BLOQUEAN.has(estado);
}

export function accionSri(estado: string): 'emitir' | 'consultar' | null {
  if (estado === 'PENDIENTE') return 'emitir';
  if (estado === 'EN_PROCESO') return 'consultar';
  return null;
}

export function cambiosPorRespuesta(
  actual: string,
  respuesta: RespuestaSri
): CambiosFactura {
  if (respuesta.error) {
    return {
      estado: respuesta.error.tipo === 'validacion' ? 'DEVUELTA' : actual,
      ultimoError: respuesta.error.mensaje
    };
  }

  const datos = {
    ...(respuesta.claveAcceso && { claveAcceso: respuesta.claveAcceso }),
    ...(respuesta.importeTotal && { importeTotal: respuesta.importeTotal }),
    ...(respuesta.mensajes && { mensajesSri: respuesta.mensajes })
  };
  const mensaje = respuesta.mensajes?.[0]?.mensaje;
  switch (respuesta.estado) {
    case 'AUTORIZADO': {
      const fecha = Date.parse(respuesta.fechaAutorizacion ?? '');
      if (
        !respuesta.claveAcceso ||
        !respuesta.xmlAutorizado ||
        !Number.isFinite(fecha)
      ) {
        return {
          ...datos,
          estado: 'EN_PROCESO',
          ultimoError: 'La autorización del SRI llegó incompleta.'
        };
      }
      return {
        ...datos,
        estado: 'AUTORIZADA',
        xmlAutorizado: respuesta.xmlAutorizado,
        fechaAutorizacion: new Date(fecha),
        ultimoError: null
      };
    }
    case 'EN_PROCESO':
      return { ...datos, estado: 'EN_PROCESO', ultimoError: null };
    case 'DEVUELTA':
      return {
        ...datos,
        estado: 'DEVUELTA',
        ultimoError: mensaje || 'El SRI devolvió la factura.'
      };
    case 'NO_AUTORIZADO':
      return {
        ...datos,
        estado: 'NO_AUTORIZADA',
        ultimoError: mensaje || 'El SRI no autorizó la factura.'
      };
    case 'DISCREPANCIA':
      return {
        ...datos,
        estado: 'DISCREPANCIA',
        ultimoError: mensaje || 'El SRI tiene otro comprobante con esta clave.'
      };
    default:
      return {
        estado: actual,
        ultimoError: 'La Lambda no informó el estado de la factura.'
      };
  }
}
