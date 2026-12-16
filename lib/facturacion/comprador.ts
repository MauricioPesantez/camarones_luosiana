import type { CompradorFactura } from './contrato';

const CORREO =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export function esCedulaValida(cedula: string): boolean {
  if (!/^[0-9]{10}$/.test(cedula)) return false;

  const provincia = Number(cedula.slice(0, 2));
  if ((provincia < 1 || provincia > 24) && provincia !== 30) return false;
  if (Number(cedula[2]) >= 6) return false;

  let suma = 0;
  for (let indice = 0; indice < 9; indice++) {
    const digito = Number(cedula[indice]) * (indice % 2 === 0 ? 2 : 1);
    suma += digito > 9 ? digito - 9 : digito;
  }
  return (10 - (suma % 10)) % 10 === Number(cedula[9]);
}

export function esRucPersonaNatural(ruc: string): boolean {
  return /^[0-9]{10}001$/.test(ruc) && esCedulaValida(ruc.slice(0, 10));
}

export function validarComprador(input: unknown):
  | { ok: true; comprador: CompradorFactura }
  | {
      ok: false;
      error: string;
      campo?: keyof CompradorFactura;
    } {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Ingresa los datos del comprador.' };
  }

  const datos = input as Record<string, unknown>;
  const tipoIdentificacion = datos.tipoIdentificacion;
  if (
    tipoIdentificacion !== '04' &&
    tipoIdentificacion !== '05' &&
    tipoIdentificacion !== '06'
  ) {
    return {
      ok: false,
      campo: 'tipoIdentificacion',
      error: 'Selecciona cédula, RUC de persona natural o pasaporte.'
    };
  }

  const identificacion =
    typeof datos.identificacion === 'string' ? datos.identificacion.trim() : '';
  if (tipoIdentificacion === '05' && !esCedulaValida(identificacion)) {
    return {
      ok: false,
      campo: 'identificacion',
      error: 'La cédula del comprador no es válida.'
    };
  }
  if (tipoIdentificacion === '04' && !esRucPersonaNatural(identificacion)) {
    return {
      ok: false,
      campo: 'identificacion',
      error: 'El RUC debe corresponder a una persona natural.'
    };
  }
  if (
    tipoIdentificacion === '06' &&
    (!identificacion || identificacion.length > 20)
  ) {
    return {
      ok: false,
      campo: 'identificacion',
      error: 'El pasaporte debe tener entre 1 y 20 caracteres.'
    };
  }

  const razonSocial =
    typeof datos.razonSocial === 'string' ? datos.razonSocial.trim() : '';
  if (!razonSocial || razonSocial.length > 300) {
    return {
      ok: false,
      campo: 'razonSocial',
      error: 'Ingresa el nombre del comprador (máximo 300 caracteres).'
    };
  }

  const correo = typeof datos.correo === 'string' ? datos.correo.trim() : '';
  if (correo.length > 254 || !CORREO.test(correo)) {
    return {
      ok: false,
      campo: 'correo',
      error: 'Ingresa un correo válido para el comprador.'
    };
  }

  const direccion =
    typeof datos.direccion === 'string' ? datos.direccion.trim() : '';
  if (direccion.length > 300) {
    return {
      ok: false,
      campo: 'direccion',
      error: 'La dirección admite máximo 300 caracteres.'
    };
  }

  const telefono =
    typeof datos.telefono === 'string'
      ? datos.telefono.replace(/[\s().-]/g, '')
      : '';
  if (telefono && !/^\+?[0-9]{7,15}$/.test(telefono)) {
    return {
      ok: false,
      campo: 'telefono',
      error: 'Ingresa un teléfono válido (de 7 a 15 dígitos).'
    };
  }

  return {
    ok: true,
    comprador: {
      tipoIdentificacion,
      identificacion,
      razonSocial,
      correo: correo.toLowerCase(),
      direccion: direccion || null,
      telefono: telefono || null
    }
  };
}
