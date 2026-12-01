import {
  NivelPicante,
  calcularLiquidacionDomicilio,
  calcularSaldo,
  esNivelPicante,
  obtenerCostoEnvio,
  obtenerEtiquetaNivelPicante
} from '../types/orden';
import { ORIGEN_TRANSFERENCIA_PARCIAL } from '../types/cobro';
import { formatearTiempoTranscurrido } from './tiempo-transcurrido';

/** Datos ya guardados: el mensaje refleja la orden, no el texto recibido. */
export interface OrdenPublicable {
  numeroDiario: number | null;
  fechaNumeroDiario: string | null;
  tipoOrden: string;
  estado: string;
  anulada: boolean;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  ubicacionUrl: string | null;
  referenciaEntrega: string | null;
  observaciones: string | null;
  total: unknown;
  /** Dólares descontados de los productos; ya restados en `total`. */
  descuento?: unknown;
  costoEnvio: unknown;
  montoPagado: unknown;
  metodoPago?: string | null;
  origenCobro?: string | null;
  metodoPagoPrevisto: string | null;
  cobrada: boolean;
  mesero: string;
  items?: Array<{
    cantidad: number;
    nivelPicante: string | null;
    observaciones: string | null;
    producto: { nombre: string };
  }>;
}

export type Encabezado = Pick<
  OrdenPublicable,
  'numeroDiario' | 'fechaNumeroDiario'
>;

export function enlaceDePin({
  latitud,
  longitud
}: {
  latitud: number;
  longitud: number;
}): string {
  return `https://www.google.com/maps?q=${latitud},${longitud}`;
}

function numero({ numeroDiario }: Encabezado): string {
  return `#${numeroDiario ?? '?'}`;
}

function fecha({ fechaNumeroDiario }: Encabezado): string {
  return fechaNumeroDiario?.split('-').reverse().join('/') ?? '';
}

export const dinero = (valor: unknown) => `$${Number(valor).toFixed(2)}`;

const lineasDescuento = (orden: Pick<OrdenPublicable, 'descuento'>) =>
  Number(orden.descuento ?? 0) > 0
    ? [`Descuento: -${dinero(orden.descuento)}`]
    : [];

const lineaUbicacion = (orden: Pick<OrdenPublicable, 'ubicacionUrl'>) =>
  `Ubicación: ${orden.ubicacionUrl ?? 'pendiente'}`;

function lineaConfirmacionUbicacion(orden: OrdenPublicable): string {
  return orden.ubicacionUrl
    ? lineaUbicacion(orden)
    : 'Ubicación: pendiente. Complétala desde el POS.';
}

function lineaPago(orden: OrdenPublicable): string {
  if (orden.origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL) {
    const saldo = calcularSaldo({
      total: Number(orden.total),
      montoPagado: Number(orden.montoPagado)
    });
    return `mixto · transferencia recibida ${dinero(orden.montoPagado)} · efectivo pendiente ${dinero(saldo)}`;
  }
  if (orden.cobrada && orden.metodoPago === 'mixto') return 'mixto confirmado';
  if (orden.cobrada) return 'transferencia confirmada';
  return orden.tipoOrden === 'domicilio' ? 'efectivo' : 'en el local';
}

function lineaItem(
  item: NonNullable<OrdenPublicable['items']>[number]
): string {
  const partes = [`${item.cantidad} x ${item.producto.nombre}`];
  if (esNivelPicante(item.nivelPicante)) {
    partes.push(obtenerEtiquetaNivelPicante(item.nivelPicante as NivelPicante));
  }
  if (item.observaciones) partes.push(item.observaciones);
  return partes.join(' | ');
}

export function textoPublicacion(orden: OrdenPublicable): string {
  const domicilio = orden.tipoOrden === 'domicilio';
  const cliente = [
    domicilio ? 'Domicilio' : 'Para llevar',
    orden.nombreCliente,
    orden.telefonoCliente
  ]
    .filter(Boolean)
    .join(' · ');
  return [
    `ORDEN ${numero(orden)} · ${fecha(orden)}`,
    cliente,
    ...(orden.items ?? []).map(lineaItem),
    ...lineasDescuento(orden),
    `Total: ${dinero(orden.total)}`,
    `Pago: ${lineaPago(orden)}`,
    ...(domicilio ? [lineaUbicacion(orden)] : []),
    ...(orden.referenciaEntrega
      ? [`Referencia: ${orden.referenciaEntrega}`]
      : []),
    ...(orden.observaciones ? [`Observaciones: ${orden.observaciones}`] : [])
  ].join('\n');
}

export function horaLocal(momento: Date): string {
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(momento);
}

/** Carga de cocina al elegir la hora de la moto; null/ausente no muestra nada. */
function sufijoCocina(enCocina: number | null | undefined): string {
  if (typeof enCocina !== 'number') return '';
  if (enCocina === 0) return ' (cocina libre)';
  return enCocina === 1
    ? ' (1 orden en cocina)'
    : ` (${enCocina} órdenes en cocina)`;
}

export function textoConfirmacion(
  orden: OrdenPublicable,
  {
    impresionEnCola,
    avisoDelivery,
    enCocina
  }: {
    impresionEnCola: boolean;
    avisoDelivery: Date | null;
    enCocina?: number | null;
  }
): string {
  const domicilio = orden.tipoOrden === 'domicilio';
  const pago = orden.cobrada
    ? `${lineaPago(orden)} por ${orden.mesero}`
    : lineaPago(orden);
  return [
    `Orden ${numero(orden)} registrada · ${fecha(orden)}`,
    'Estado: pendiente de preparación',
    ...(orden.nombreCliente ? [`Cliente: ${orden.nombreCliente}`] : []),
    ...(domicilio ? [lineaConfirmacionUbicacion(orden)] : []),
    `Pago: ${pago}`,
    ...lineasDescuento(orden),
    `Total: ${dinero(orden.total)}`,
    'Publicación al grupo: pendiente',
    `Impresión: ${impresionEnCola ? 'en cola' : 'no está en cola; revisa el POS'}`,
    ...(avisoDelivery
      ? [
          `Moto se pedirá al grupo: ${horaLocal(avisoDelivery)}${sufijoCocina(enCocina)}`
        ]
      : [])
  ].join('\n');
}

export function textoPendienteAprobacion(orden: OrdenPublicable): string {
  return [
    `Orden ${numero(orden)} guardada · ${fecha(orden)}`,
    'Estado: pendiente de aprobación por falta de stock',
    `Total: ${dinero(orden.total)}`,
    'Se avisará cuando un administrador la apruebe o la rechace.'
  ].join('\n');
}

export function textoRechazo(
  orden: Encabezado,
  razon: string | null | undefined
): string {
  return [
    `Orden ${numero(orden)} rechazada · ${fecha(orden)}`,
    ...(razon ? [`Motivo: ${razon}`] : [])
  ].join('\n');
}

export type PedidoMoto = Encabezado &
  Pick<
    OrdenPublicable,
    | 'nombreCliente'
    | 'telefonoCliente'
    | 'ubicacionUrl'
    | 'referenciaEntrega'
    | 'total'
    | 'costoEnvio'
    | 'montoPagado'
  >;

/**
 * Dos acciones del motorizado, en sus palabras: qué cobra al cliente y qué pasa en el local.
 * Misma regla que el cuadre (`calcularLiquidacionDomicilio`): el envío (carrera) es suyo.
 */
function lineasCobroMoto(orden: PedidoMoto): string[] {
  const envio = obtenerCostoEnvio({
    tipoOrden: 'domicilio',
    costoEnvio: Number(orden.costoEnvio)
  });
  const cobra = calcularSaldo({
    total: Number(orden.total),
    montoPagado: Number(orden.montoPagado ?? 0)
  });
  const { entregaElLocal, entregaElMotorizado } = calcularLiquidacionDomicilio(
    { tipoOrden: 'domicilio', costoEnvio: envio },
    cobra
  )!;
  if (cobra === 0) {
    return [
      'Cobras al cliente: nada, transferencia.',
      ...(envio > 0 ? [`Cobrar carrera: ${dinero(envio)}`] : [])
    ];
  }
  // Efectivo sin pagos previos: cobra el total, así que pedido + carrera cuadra solo.
  if (Math.round(Number(orden.montoPagado ?? 0) * 100) === 0) {
    return [
      `Total pedido: ${dinero(entregaElMotorizado)}`,
      `Carrera: ${dinero(envio)}`,
      `Total a cobrar: ${dinero(cobra)}`
    ];
  }
  // Mixto: parte ya pagada por transferencia; solo lo que hace con el resto.
  return [
    `Total a cobrar: ${dinero(cobra)}`,
    ...(entregaElMotorizado > 0
      ? [`Pagas en el local: ${dinero(entregaElMotorizado)}`]
      : []),
    ...(entregaElLocal > 0 ? [`Cobrar carrera: ${dinero(entregaElLocal)}`] : [])
  ];
}

/** Va al grupo de motorizados: pide la moto y deja claro el dinero de ese viaje. */
export function textoRecordatorio(orden: PedidoMoto): string {
  const cliente = [orden.nombreCliente, orden.telefonoCliente]
    .filter(Boolean)
    .join(' · ');
  return [
    `MOTO para orden ${numero(orden)} · ${fecha(orden)}`,
    ...(cliente ? [`Cliente: ${cliente}`] : []),
    lineaUbicacion(orden),
    ...(orden.referenciaEntrega
      ? [`Referencia: ${orden.referenciaEntrega}`]
      : []),
    ...lineasCobroMoto(orden)
  ].join('\n');
}

/** Tras pedir la moto, un cambio de productos solo le importa por el dinero. */
export function textoActualizacionMoto(orden: PedidoMoto): string {
  return [
    `ACTUALIZACIÓN orden ${numero(orden)} · ${fecha(orden)}`,
    ...lineasCobroMoto(orden)
  ].join('\n');
}

export function textoReenvio(orden: OrdenPublicable): string {
  const estado = orden.anulada ? 'anulada' : orden.estado;
  return `Este pedido ya está registrado como Orden ${numero(orden)} · ${fecha(orden)}.\nEstado: ${estado}`;
}

export function textoConflicto(orden: Encabezado): string {
  return [
    `Pedido no registrado: este cliente ya tiene la Orden ${numero(orden)} con otro contenido.`,
    'Modifícala desde la aplicación.',
    'Si es otro pedido, reenvíalo con la línea Nuevo pedido'
  ].join('\n');
}

export function textoUbicacionGuardada(orden: OrdenPublicable): string {
  const cliente = orden.nombreCliente ?? orden.telefonoCliente;
  return [
    `Ubicación guardada en Orden ${numero(orden)}${cliente ? ` · ${cliente}` : ''}`,
    orden.ubicacionUrl ?? ''
  ].join('\n');
}

export function textoActualizacionUbicacion(
  orden: Encabezado &
    Pick<OrdenPublicable, 'ubicacionUrl' | 'referenciaEntrega'>
): string {
  return [
    `ACTUALIZACIÓN orden ${numero(orden)} · ${fecha(orden)}`,
    lineaUbicacion(orden),
    ...(orden.referenciaEntrega
      ? [`Referencia: ${orden.referenciaEntrega}`]
      : [])
  ].join('\n');
}

export function textoActualizacionItems(orden: OrdenPublicable): string {
  return [
    `ACTUALIZACIÓN orden ${numero(orden)} · ${fecha(orden)}`,
    'Productos ahora:',
    ...(orden.items ?? []).map(lineaItem),
    ...lineasDescuento(orden),
    `Total: ${dinero(orden.total)}`,
    `Pago: ${lineaPago(orden)}`
  ].join('\n');
}

export function textoAnulacion(orden: Encabezado): string {
  return `ANULADA orden ${numero(orden)} · ${fecha(orden)}\nNo preparar ni enviar.`;
}

export function textoOrdenesSinUbicacion(ordenes: Encabezado[]): string {
  return `Ubicación no guardada: hay ${ordenes.length} órdenes sin ubicación (${ordenes.map(numero).join(', ')}). Complétala desde el POS.`;
}

export type OrdenPorCobrar = Encabezado &
  Pick<OrdenPublicable, 'tipoOrden' | 'nombreCliente' | 'telefonoCliente'> & {
    numeroMesa: number | null;
    createdAt: Date;
  };

function lugar(orden: OrdenPorCobrar): string {
  if (orden.tipoOrden === 'local')
    return orden.numeroMesa != null
      ? `🍽️ Mesa ${orden.numeroMesa}`
      : '🍽️ Local';
  const tipo =
    orden.tipoOrden === 'domicilio' ? '🛵 Domicilio' : '🥡 Para llevar';
  return [tipo, orden.nombreCliente, orden.telefonoCliente]
    .filter(Boolean)
    .join(' · ');
}

/** Lo pide el admin a mano al cierre: el grupo cobra y cierra lo que siga abierto. */
export function textoOrdenesPorCobrar(
  ordenes: OrdenPorCobrar[],
  ahora: Date
): string {
  return [
    '⏰ ÓRDENES SIN COBRAR:',
    ...ordenes.map(
      orden =>
        `🧾 ${numero(orden)} · ${lugar(orden)} · creada hace ${formatearTiempoTranscurrido(orden.createdAt, ahora)}`
    ),
    '🙏 Por favor cobren y cierren estas órdenes en el POS. ✅'
  ].join('\n');
}
