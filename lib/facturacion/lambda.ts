import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import type { RespuestaSri, SolicitudFactura } from './contrato';

const ESTADOS = new Set([
  '',
  'AUTORIZADO',
  'DEVUELTA',
  'NO_AUTORIZADO',
  'EN_PROCESO',
  'DISCREPANCIA'
]);
const TIPOS_ERROR = new Set(['validacion', 'transitorio', 'configuracion']);
let cliente: LambdaClient | undefined;

export class LambdaNoDisponibleError extends Error {}

export function leerConfiguracionSri() {
  if (process.env.FACTURACION_ENABLED !== 'true') return null;

  const ambiente = process.env.SRI_AMBIENTE?.trim();
  const estab = process.env.SRI_ESTAB?.trim() ?? '';
  const ptoEmi = process.env.SRI_PTO_EMI?.trim() ?? '';
  const nombreLambda = process.env.SRI_LAMBDA_NOMBRE?.trim();
  const region = process.env.SRI_AWS_REGION?.trim();

  if (
    (ambiente !== 'pruebas' && ambiente !== 'produccion') ||
    !/^\d{3}$/.test(estab) ||
    !/^\d{3}$/.test(ptoEmi) ||
    !nombreLambda ||
    !region
  )
    return null;

  return { ambiente, estab, ptoEmi, nombreLambda, region };
}

export function facturacionHabilitada(): boolean {
  return leerConfiguracionSri() !== null;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function esRespuestaSri(valor: unknown): valor is RespuestaSri {
  if (
    !esObjeto(valor) ||
    typeof valor.estado !== 'string' ||
    !ESTADOS.has(valor.estado) ||
    typeof valor.enviado !== 'boolean'
  ) {
    return false;
  }
  if (
    valor.error !== undefined &&
    (!esObjeto(valor.error) ||
      typeof valor.error.tipo !== 'string' ||
      !TIPOS_ERROR.has(valor.error.tipo) ||
      typeof valor.error.mensaje !== 'string')
  ) {
    return false;
  }
  return (
    (valor.claveAcceso === undefined ||
      (typeof valor.claveAcceso === 'string' &&
        /^\d{49}$/.test(valor.claveAcceso))) &&
    (valor.importeTotal === undefined ||
      (typeof valor.importeTotal === 'string' &&
        /^\d{1,8}(?:\.\d{1,2})?$/.test(valor.importeTotal))) &&
    ['xmlAutorizado', 'fechaAutorizacion', 'rideBase64'].every(
      campo => valor[campo] === undefined || typeof valor[campo] === 'string'
    ) &&
    (valor.mensajes === undefined ||
      (Array.isArray(valor.mensajes) &&
        valor.mensajes.every(
          mensaje =>
            esObjeto(mensaje) &&
            ['identificador', 'tipo', 'mensaje', 'informacionAdicional'].every(
              campo => typeof mensaje[campo] === 'string'
            )
        )))
  );
}

export async function invocarSri(
  solicitud: SolicitudFactura,
  timeoutMs: number
): Promise<RespuestaSri> {
  const configuracion = leerConfiguracionSri();
  if (!configuracion) {
    throw new LambdaNoDisponibleError(
      'La facturación está deshabilitada o su configuración es incompleta.'
    );
  }
  const { region, nombreLambda: FunctionName } = configuracion;

  // Un fallo de transporte puede llegar después de que la Lambda empezó a ejecutar.
  cliente ??= new LambdaClient({ region, maxAttempts: 1 });
  try {
    const salida = await cliente.send(
      new InvokeCommand({
        FunctionName,
        InvocationType: 'RequestResponse',
        Payload: Buffer.from(JSON.stringify(solicitud))
      }),
      { abortSignal: AbortSignal.timeout(timeoutMs) }
    );
    if (
      salida.StatusCode !== 200 ||
      salida.FunctionError ||
      !salida.Payload?.length
    ) {
      throw new LambdaNoDisponibleError(
        'La Lambda de facturación no devolvió una respuesta válida.'
      );
    }
    const respuesta: unknown = JSON.parse(
      Buffer.from(salida.Payload).toString('utf8')
    );
    if (!esRespuestaSri(respuesta)) {
      throw new LambdaNoDisponibleError(
        'La respuesta de la Lambda de facturación no coincide con el contrato.'
      );
    }
    return respuesta;
  } catch (error) {
    if (error instanceof LambdaNoDisponibleError) throw error;
    throw new LambdaNoDisponibleError(
      'No se pudo obtener respuesta de la Lambda de facturación.'
    );
  }
}
