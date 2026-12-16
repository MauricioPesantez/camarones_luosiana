import { esMetodoPago, type MetodoPago } from '../../types/orden';
import type {
  CompradorFactura,
  LineaFactura,
  PagoFactura,
  SolicitudEmision
} from './contrato';

export interface OrdenParaFactura {
  numeroDiario: number | null;
  tipoOrden: string;
  total: string;
  costoEnvio: string | null;
  recargo: string | null;
  descuento: string;
  metodoPagoPrevisto: string | null;
  items: {
    productoId: string;
    nombre: string;
    cantidad: number;
    precioUnitario: string;
    precioCarta: string | null;
    esCortesia: boolean;
  }[];
  cobros: { metodoPago: string; monto: string; estado: string }[];
}

export interface FacturaReservada {
  estab: string;
  ptoEmi: string;
  secuencial: number;
  fechaEmision: string;
  codigoNumerico: string;
  comprador: CompradorFactura;
}

export class SolicitudInvalidaError extends Error {}

function centavos(valor: string | null, campo: string): number {
  const texto = valor ?? '0';
  const monto = Math.round(Number(texto) * 100);
  if (!/^\d+(?:\.\d{1,2})?$/.test(texto) || !Number.isSafeInteger(monto)) {
    throw new SolicitudInvalidaError(`El monto de ${campo} no es válido.`);
  }
  return monto;
}

function importe(monto: number): string {
  return (monto / 100).toFixed(2);
}

function armarLineas(orden: OrdenParaFactura): {
  lineas: LineaFactura[];
  total: number;
} {
  if (orden.items.length === 0) {
    throw new SolicitudInvalidaError(
      'La orden no tiene productos para facturar.'
    );
  }

  const productos = orden.items.map(item => {
    const descripcion = item.nombre.trim();
    if (!descripcion) {
      throw new SolicitudInvalidaError('Falta el nombre de un producto.');
    }
    const precio = centavos(
      item.esCortesia
        ? (item.precioCarta ?? item.precioUnitario)
        : item.precioUnitario,
      'precio del producto'
    );
    const subtotal = precio * item.cantidad;
    if (
      !Number.isSafeInteger(item.cantidad) ||
      item.cantidad < 1 ||
      !Number.isSafeInteger(subtotal)
    ) {
      throw new SolicitudInvalidaError(
        'La cantidad del producto no es válida.'
      );
    }
    return {
      codigo: item.productoId,
      descripcion,
      cantidad: String(item.cantidad),
      precioUnitario: importe(precio),
      baseParaDescuento: item.esCortesia ? 0 : subtotal,
      descuento: item.esCortesia ? subtotal : 0
    };
  });

  const base = productos.reduce(
    (total, producto) => total + producto.baseParaDescuento,
    0
  );
  const descuento = centavos(orden.descuento, 'descuento de la orden');
  if (!Number.isSafeInteger(base) || descuento > base) {
    throw new SolicitudInvalidaError(
      'El descuento supera el subtotal de los productos.'
    );
  }

  if (descuento > 0) {
    const elegibles = productos.filter(
      producto => producto.baseParaDescuento > 0
    );
    const denominador = BigInt(base);
    let ajuste = descuento;
    for (const producto of elegibles) {
      // Redondea la proporción al centavo con aritmética entera.
      const numerador = BigInt(descuento) * BigInt(producto.baseParaDescuento);
      producto.descuento = Number(
        (numerador + denominador / BigInt(2)) / denominador
      );
      ajuste -= producto.descuento;
    }

    // Corrige desde la línea mayor, con desempate por orden original.
    if (ajuste !== 0) {
      elegibles.sort((a, b) => b.baseParaDescuento - a.baseParaDescuento);
      for (const producto of elegibles) {
        const cambio = Math.max(
          -producto.descuento,
          Math.min(ajuste, producto.baseParaDescuento - producto.descuento)
        );
        producto.descuento += cambio;
        ajuste -= cambio;
        if (ajuste === 0) break;
      }
    }
  }

  const lineas: LineaFactura[] = productos.map(producto => ({
    codigo: producto.codigo,
    descripcion: producto.descripcion,
    cantidad: producto.cantidad,
    precioUnitario: producto.precioUnitario,
    descuento: importe(producto.descuento)
  }));
  const recargo = centavos(orden.recargo, 'envases');
  if (recargo > 0) {
    lineas.push({
      codigo: 'ENVASE',
      descripcion: 'Envases',
      cantidad: '1',
      precioUnitario: importe(recargo),
      descuento: '0.00'
    });
  }
  return { lineas, total: base - descuento + recargo };
}

function armarPagos(
  orden: OrdenParaFactura,
  envio: number,
  total: number
): PagoFactura[] {
  const montos = { efectivo: 0, transferencia: 0 };
  for (const cobro of orden.cobros) {
    if (cobro.estado !== 'CONFIRMADO') continue;
    if (!esMetodoPago(cobro.metodoPago)) {
      throw new SolicitudInvalidaError(
        'El método de un cobro confirmado no es válido.'
      );
    }
    montos[cobro.metodoPago] += centavos(cobro.monto, 'cobro confirmado');
  }

  if (montos.efectivo + montos.transferencia !== total + envio) {
    throw new SolicitudInvalidaError(
      'Los cobros confirmados no cuadran con el total de la orden.'
    );
  }

  if (envio > 0) {
    let previsto: MetodoPago;
    if (esMetodoPago(orden.metodoPagoPrevisto)) {
      previsto = orden.metodoPagoPrevisto;
    } else {
      if (montos.efectivo > 0 && montos.transferencia > 0) {
        throw new SolicitudInvalidaError(
          'Falta el método de pago previsto para el envío.'
        );
      }
      previsto = montos.efectivo > 0 ? 'efectivo' : 'transferencia';
    }
    const otro = previsto === 'efectivo' ? 'transferencia' : 'efectivo';
    const aplicado = Math.min(envio, montos[previsto]);
    montos[previsto] -= aplicado;
    montos[otro] -= envio - aplicado;
  }

  const pagos: PagoFactura[] = [];
  if (montos.transferencia > 0) {
    pagos.push({ formaPago: '20', total: importe(montos.transferencia) });
  }
  if (montos.efectivo > 0 || total === 0) {
    pagos.push({ formaPago: '01', total: importe(montos.efectivo) });
  }
  return pagos;
}

export function armarSolicitudFactura(
  orden: OrdenParaFactura,
  factura: FacturaReservada
): SolicitudEmision {
  if (
    !Number.isInteger(factura.secuencial) ||
    factura.secuencial < 1 ||
    factura.secuencial > 999_999_999
  ) {
    throw new SolicitudInvalidaError(
      'El secuencial de factura debe estar entre 1 y 999999999.'
    );
  }

  const { lineas, total } = armarLineas(orden);
  const envio =
    orden.tipoOrden === 'domicilio' ? centavos(orden.costoEnvio, 'envío') : 0;
  if (total !== centavos(orden.total, 'total de la orden') - envio) {
    throw new SolicitudInvalidaError(
      'Las líneas de la factura no cuadran con el total sin envío.'
    );
  }

  const { comprador } = factura;
  const infoAdicional: Record<string, string> = { Email: comprador.correo };
  if (orden.numeroDiario !== null)
    infoAdicional.Orden = `#${orden.numeroDiario}`;

  return {
    accion: 'emitir',
    estab: factura.estab,
    ptoEmi: factura.ptoEmi,
    secuencial: String(factura.secuencial).padStart(9, '0'),
    fechaEmision: factura.fechaEmision,
    codigoNumerico: factura.codigoNumerico,
    comprador,
    lineas,
    pagos: armarPagos(orden, envio, total),
    infoAdicional
  };
}
