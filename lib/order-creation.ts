import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { validarComprador } from '@/lib/facturacion/comprador';
import {
  emitirDespuesDelCommit,
  solicitarFactura
} from '@/lib/facturacion/emision';
import { facturacionHabilitada } from '@/lib/facturacion/lambda';
import { PrinterService } from '@/lib/printer';
import { PUBLIC_PRODUCT_SELECT } from '@/lib/product-select';
import { ItemSinStock } from '@/types/stock';
import {
  CrearOrdenRequest,
  MAX_ESPERA_MOTO_MIN,
  MetodoPago,
  RECARGO_RECIPIENTES,
  TipoOrden,
  ROLES_DESCUENTO,
  calcularDescuento,
  calcularRecargoEnvases,
  esCategoriaCombo,
  esDescuentoSolicitado,
  esEsperaMotoValida,
  esMetodoPago,
  esNivelPicante,
  etiquetaDescuento
} from '@/types/orden';
import { notificarClientes } from '@/lib/sse';
import {
  PRINT_JOB_TYPES,
  enqueueOrderPrintJob,
  shouldEnqueuePrintJob
} from '@/lib/print-jobs';
import { isDirectPrintEnabled } from '@/lib/print-config';
import { allocateDailyOrderNumber } from '@/lib/daily-order-number';
import { createPaymentLink } from '@/lib/payment-link';
import type { AuthenticatedUser } from '@/lib/session';
import {
  aCentavos,
  aDolares,
  calcularMovimientosPago,
  ORIGEN_TRANSFERENCIA_PARCIAL
} from '@/types/cobro';
import { bloquearCajaAbierta, exigirCajaAbierta } from '@/lib/caja';
import { ROL_ABRE_CAJA } from '@/types/caja';
import {
  UbicacionInvalidaError,
  parsearUbicacionEntrega
} from '@/lib/delivery-location';
import {
  appendEmployeeMovement,
  lockEmployeeAccount
} from '@/lib/employee-account';
import { programarMotoDesdePos } from '@/lib/whatsapp-salidas';

export const ORDEN_INCLUDE = {
  items: {
    include: {
      producto: { select: PUBLIC_PRODUCT_SELECT }
    }
  }
} satisfies Prisma.OrdenInclude;

export class OrdenInvalidaError extends Error {
  constructor(
    message: string,
    readonly campo?: string
  ) {
    super(message);
  }
}
/** Carrera real entre la validación y el descuento: se puede reintentar. */
export class StockConflictError extends Error {}
/** Falta stock para el pedido: reintentar igual no lo resuelve. */
export class StockInsuficienteError extends Error {
  constructor(readonly itemsSinStock: ItemSinStock[]) {
    const detalle = itemsSinStock
      .map(
        item =>
          `${item.productoNombre} (pedido ${item.cantidadSolicitada}, disponible ${item.stockDisponible})`
      )
      .join(', ');
    super(`Stock insuficiente: ${detalle}`);
  }
}

export type OrdenPreparada = Awaited<ReturnType<typeof prepararOrden>>;
type OrdenRegistrada = Awaited<ReturnType<typeof registrarOrden>>;

/** Valida y calcula la orden fuera de la transacción. El actor lo decide el llamador. */
export async function prepararOrden(
  actor: AuthenticatedUser,
  body: CrearOrdenRequest,
  requestUrl: string,
  db: Pick<Prisma.TransactionClient, 'producto'> = prisma
) {
  if ('tipoOperacion' in body && body.tipoOperacion !== 'VENTA_CLIENTE') {
    throw new OrdenInvalidaError(
      'Utiliza el registro de consumos de empleados'
    );
  }
  const factura =
    body.factura === undefined ? null : validarComprador(body.factura);
  if (factura && !factura.ok) {
    throw new OrdenInvalidaError(
      factura.error,
      factura.campo ? `factura.${factura.campo}` : 'factura'
    );
  }
  if (factura && (body.empleadoId || !facturacionHabilitada())) {
    throw new OrdenInvalidaError(
      'La facturación electrónica no está disponible para esta orden.',
      'factura'
    );
  }
  const tipoOrden: TipoOrden = body.tipoOrden ?? 'local';
  const transferenciaInicial = body.montoTransferenciaInicial;
  if (
    transferenciaInicial !== undefined &&
    (actor.rol !== 'digital' ||
      (tipoOrden !== 'domicilio' && tipoOrden !== 'para_llevar') ||
      body.empleadoId != null ||
      (body.metodoPagoPrevisto !== undefined &&
        body.metodoPagoPrevisto !== 'efectivo') ||
      body.transferenciaConfirmada !== true ||
      typeof transferenciaInicial !== 'number' ||
      !Number.isFinite(transferenciaInicial) ||
      transferenciaInicial !== aDolares(aCentavos(transferenciaInicial)) ||
      transferenciaInicial <= 0)
  ) {
    throw new OrdenInvalidaError(
      'El pago mixto requiere una venta de Digital y una transferencia confirmada con un monto válido'
    );
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new OrdenInvalidaError('La orden debe incluir al menos un producto');
  }

  if (
    body.items.some(
      item =>
        !item.productoId?.trim() ||
        !Number.isInteger(item.cantidad) ||
        item.cantidad < 1
    )
  ) {
    throw new OrdenInvalidaError(
      'Todos los items deben tener un producto y una cantidad válida'
    );
  }

  // Validaciones por tipo de orden
  if (tipoOrden === 'local' && !body.numeroMesa) {
    throw new OrdenInvalidaError(
      'El número de mesa es requerido para órdenes locales'
    );
  }
  if (
    tipoOrden === 'para_llevar' &&
    !body.nombreCliente?.trim() &&
    !body.empleadoId
  ) {
    throw new OrdenInvalidaError('El nombre del cliente es requerido');
  }
  if (tipoOrden === 'domicilio' && !body.telefonoCliente?.trim()) {
    throw new OrdenInvalidaError(
      'El teléfono del cliente es requerido para domicilio'
    );
  }
  if (
    tipoOrden === 'domicilio' &&
    (typeof body.costoEnvio !== 'number' ||
      !Number.isFinite(body.costoEnvio) ||
      body.costoEnvio < 0)
  ) {
    throw new OrdenInvalidaError(
      'El costo de envío es requerido para domicilio'
    );
  }
  if (tipoOrden === 'domicilio' && !esMetodoPago(body.metodoPagoPrevisto)) {
    throw new OrdenInvalidaError(
      'La modalidad de pago es requerida para domicilio. Use: efectivo o transferencia'
    );
  }
  if (
    tipoOrden === 'domicilio' &&
    body.metodoPagoPrevisto === 'transferencia' &&
    body.transferenciaConfirmada !== true
  ) {
    throw new OrdenInvalidaError(
      'Debe confirmar que la transferencia ya fue recibida'
    );
  }

  const descuentoSolicitado = body.descuento ?? null;
  if (descuentoSolicitado !== null) {
    if (!ROLES_DESCUENTO.includes(actor.rol)) {
      throw new OrdenInvalidaError(
        'Solo admin o digital pueden aplicar descuentos'
      );
    }
    if (!esDescuentoSolicitado(descuentoSolicitado)) {
      throw new OrdenInvalidaError(
        'Descuento no válido: usa un monto en dólares o un porcentaje hasta 100%'
      );
    }
  }

  // Orden completa a cuenta de un empleado: solo digital y para llevar, porque en
  // domicilio el envío lo cobra el motorizado y no puede ir a la cuenta.
  const empleadoId = body.empleadoId ?? null;
  if (empleadoId !== null) {
    if (actor.rol !== 'digital') {
      throw new OrdenInvalidaError(
        'Solo el canal digital crea órdenes a cuenta de empleado'
      );
    }
    if (
      typeof empleadoId !== 'string' ||
      !empleadoId.trim() ||
      empleadoId.length > 150
    ) {
      throw new OrdenInvalidaError('Empleado no válido');
    }
    if (tipoOrden !== 'para_llevar') {
      throw new OrdenInvalidaError(
        'Las órdenes a cuenta de empleado solo pueden ser para llevar'
      );
    }
  }

  let ubicacion = {
    ubicacionUrl: null as string | null,
    referenciaEntrega: null as string | null
  };
  if (tipoOrden === 'domicilio') {
    try {
      ubicacion = parsearUbicacionEntrega(body);
    } catch (error) {
      if (error instanceof UbicacionInvalidaError)
        throw new OrdenInvalidaError(error.message);
      throw error;
    }
  }

  // La modalidad de pago se acuerda al crear solo en domicilio: define si el local
  // le cobra al motorizado (efectivo) o le entrega el envío (transferencia).
  // En local y para llevar el método se decide recién al momento de cobrar.
  const metodoPagoPrevisto: MetodoPago | null =
    tipoOrden === 'domicilio' && esMetodoPago(body.metodoPagoPrevisto)
      ? body.metodoPagoPrevisto
      : null;

  const costoEnvio = tipoOrden === 'domicilio' ? (body.costoEnvio ?? 0) : 0;

  // Obtener productos con sus tiempos de preparación y stock
  const productosIds = body.items.map(
    (item: { productoId: string }) => item.productoId
  );
  const productos = await db.producto.findMany({
    where: { id: { in: productosIds } },
    select: {
      id: true,
      nombre: true,
      categoria: true,
      precio: true,
      disponible: true,
      descripcion: true,
      tiempoPreparacion: true,
      stock: true,
      stockMinimo: true,
      createdAt: true,
      updatedAt: true
    }
  });

  const productosPorId = new Map(
    productos.map(producto => [producto.id, producto])
  );
  const productoInvalido = body.items.find(item => {
    const producto = productosPorId.get(item.productoId);
    return !producto || !producto.disponible;
  });
  if (productoInvalido) {
    throw new OrdenInvalidaError(
      'Uno de los productos no existe o no está disponible'
    );
  }

  const itemComboSinPicante = body.items.find(item => {
    const producto = productosPorId.get(item.productoId);
    return (
      esCategoriaCombo(producto?.categoria) &&
      !esNivelPicante(item.nivelPicante)
    );
  });
  if (itemComboSinPicante) {
    const producto = productosPorId.get(itemComboSinPicante.productoId);
    throw new OrdenInvalidaError(
      `El nivel de picante es requerido para ${producto?.nombre ?? 'cada combo'}`
    );
  }

  const recargo = calcularRecargoEnvases(
    tipoOrden,
    body.items.flatMap(item => {
      const producto = productosPorId.get(item.productoId);
      return producto
        ? [{ cantidad: item.cantidad, categoria: producto.categoria }]
        : [];
    })
  );

  // Varias líneas del mismo producto comparten existencias.
  const cantidadPorProducto = new Map<string, number>();
  for (const item of body.items) {
    cantidadPorProducto.set(
      item.productoId,
      (cantidadPorProducto.get(item.productoId) ?? 0) + item.cantidad
    );
  }

  const itemsSinStock: ItemSinStock[] = [];
  for (const [productoId, cantidadSolicitada] of cantidadPorProducto) {
    const producto = productosPorId.get(productoId)!;
    if (producto.stock < cantidadSolicitada) {
      itemsSinStock.push({
        productoId,
        productoNombre: producto.nombre,
        cantidadSolicitada,
        stockDisponible: producto.stock
      });
    }
  }

  // Sin stock, la orden solo se crea si se pidió aprobación del administrador.
  const solicitarAprobacion = body.solicitarAprobacion === true;
  const hayStockInsuficiente = itemsSinStock.length > 0;

  // Calcular total y tiempo estimado
  let total = 0;
  let tiempoBase = 0;
  let tiempoAdicional = 0;

  const itemsData = body.items.map(
    (item: {
      productoId: string;
      cantidad: number;
      precioUnitario: number;
      observaciones?: string;
      nivelPicante?: string;
    }) => {
      // Buscar el producto para obtener su tiempo de preparación
      const producto = productosPorId.get(item.productoId)!;
      const precioUnitario = Number(producto.precio);
      const subtotal = item.cantidad * precioUnitario;
      total += subtotal;
      const tiempoPreparacion = producto?.tiempoPreparacion || 0;

      // Calcular tiempo según categoría
      if (producto?.categoria === 'Platos Fuertes') {
        // Para platos fuertes, tomamos el tiempo máximo
        tiempoBase = Math.max(tiempoBase, tiempoPreparacion);
      } else if (
        producto?.categoria === 'Acompañamientos' ||
        producto?.categoria === 'Entradas'
      ) {
        // Para acompañamientos y entradas, sumamos el 10%
        tiempoAdicional += tiempoPreparacion * 0.1;
      }

      return {
        productoId: item.productoId,
        cantidad: item.cantidad,
        precioUnitario,
        subtotal,
        observaciones: item.observaciones,
        nivelPicante:
          esCategoriaCombo(producto?.categoria) &&
          esNivelPicante(item.nivelPicante)
            ? item.nivelPicante
            : null
      };
    }
  );

  // Calcular tiempo estimado total (redondeado al entero más cercano)
  const tiempoEstimado = Math.ceil(tiempoBase + tiempoAdicional);

  // Total final: subtotal de productos - descuento + recargo + costo de envío
  const subtotalProductos = total;
  if (
    descuentoSolicitado?.tipo === 'monto' &&
    Math.round(descuentoSolicitado.valor * 100) >
      Math.round(subtotalProductos * 100)
  ) {
    throw new OrdenInvalidaError(
      'El descuento supera el subtotal de productos'
    );
  }
  const descuento = calcularDescuento(descuentoSolicitado, subtotalProductos);
  const totalFinal = subtotalProductos - descuento + recargo + costoEnvio;
  if (
    transferenciaInicial !== undefined &&
    aCentavos(transferenciaInicial) >= aCentavos(totalFinal)
  ) {
    throw new OrdenInvalidaError(
      'La transferencia debe ser menor al total para dejar un saldo en efectivo'
    );
  }

  // Determinar el estado inicial de la orden
  const estadoInicial =
    hayStockInsuficiente && solicitarAprobacion
      ? 'pendiente_aprobacion_stock'
      : 'pendiente';
  const paymentLink = createPaymentLink(requestUrl);
  // Una transferencia confirmada nace pagada, en domicilio o para llevar, incluso si requiere
  // aprobacion de stock. Si el admin la rechaza, el cobro queda como reembolso
  // pendiente y no desaparece del cuadre.
  const cobradaAlCrear =
    empleadoId === null &&
    tipoOrden !== 'local' &&
    body.metodoPagoPrevisto === 'transferencia' &&
    body.transferenciaConfirmada === true;

  const requiereCajaAbierta = actor.rol === ROL_ABRE_CAJA;
  if (requiereCajaAbierta) {
    await exigirCajaAbierta();
  }

  // El cargo a la cuenta nace con la orden; una aprobación de stock pendiente lo dejaría colgado.
  if (hayStockInsuficiente && (!solicitarAprobacion || empleadoId !== null)) {
    throw new StockInsuficienteError(itemsSinStock);
  }

  return {
    actor,
    body,
    compradorFactura: factura?.comprador ?? null,
    tipoOrden,
    metodoPagoPrevisto,
    costoEnvio,
    ubicacion,
    recargo,
    itemsSinStock,
    solicitarAprobacion,
    hayStockInsuficiente,
    itemsData,
    tiempoEstimado,
    subtotalProductos,
    descuentoSolicitado,
    descuento,
    totalFinal,
    estadoInicial,
    paymentLink,
    cobradaAlCrear,
    transferenciaInicial,
    requiereCajaAbierta,
    empleadoId
  };
}

/** Orden, stock, historial y trabajo de impresion se confirman juntos en `tx`. */
export async function registrarOrden(
  tx: Prisma.TransactionClient,
  preparada: OrdenPreparada,
  esperaMotoPos?: number | null
) {
  const {
    actor: creador,
    body,
    tipoOrden,
    metodoPagoPrevisto,
    costoEnvio,
    ubicacion,
    recargo,
    itemsSinStock,
    solicitarAprobacion,
    hayStockInsuficiente,
    itemsData,
    tiempoEstimado,
    subtotalProductos,
    descuentoSolicitado,
    descuento,
    totalFinal,
    estadoInicial,
    paymentLink,
    cobradaAlCrear,
    transferenciaInicial,
    requiereCajaAbierta,
    empleadoId
  } = preparada;
  const creadorNombre = creador.nombre;
  const montoTransferido =
    transferenciaInicial ?? (cobradaAlCrear ? totalFinal : 0);
  const origenCobroAlCrear =
    transferenciaInicial === undefined
      ? `creacion_${tipoOrden}_transferencia`
      : ORIGEN_TRANSFERENCIA_PARCIAL;

  if (requiereCajaAbierta) {
    await bloquearCajaAbierta(tx);
  }
  // Valida que el empleado esté activo y con cuenta abierta antes de crear nada.
  const empleado = empleadoId
    ? await lockEmployeeAccount(tx, empleadoId)
    : null;
  const createdAt = new Date();
  const dailyNumber = await allocateDailyOrderNumber(tx, createdAt);
  const nuevaOrden = await tx.orden.create({
    data: {
      numeroDiario: dailyNumber.number,
      fechaNumeroDiario: dailyNumber.dateKey,
      createdAt,
      tipoOrden,
      numeroMesa: tipoOrden === 'local' ? (body.numeroMesa ?? null) : null,
      nombreCliente: empleado
        ? empleado.nombre
        : tipoOrden !== 'local'
          ? body.nombreCliente?.trim() || null
          : null,
      telefonoCliente:
        tipoOrden === 'domicilio' ? body.telefonoCliente?.trim() : null,
      ...ubicacion,
      recargo: recargo > 0 ? recargo : null,
      costoEnvio: costoEnvio > 0 ? costoEnvio : null,
      metodoPagoPrevisto,
      transferenciaConfirmadaAlCrear:
        cobradaAlCrear || transferenciaInicial !== undefined,
      metodoPago:
        cobradaAlCrear || transferenciaInicial !== undefined
          ? 'transferencia'
          : null,
      montoPagado: montoTransferido,
      cobrada: cobradaAlCrear,
      fechaCobro: cobradaAlCrear ? createdAt : null,
      cobradaPor: cobradaAlCrear ? creadorNombre : null,
      cobradaPorId: cobradaAlCrear ? creador.id : null,
      origenCobro:
        cobradaAlCrear || transferenciaInicial !== undefined
          ? origenCobroAlCrear
          : null,
      // A cuenta de empleado: queda saldada sin `Cobro`, así no entra dinero al cuadre.
      ...(empleado
        ? {
            empleadoId: empleado.id,
            empleadoNombre: empleado.nombre,
            montoPagado: totalFinal,
            cobrada: true,
            fechaCobro: createdAt,
            cobradaPor: creadorNombre,
            cobradaPorId: creador.id,
            origenCobro: 'cuenta_empleado'
          }
        : {}),
      cobroTokenHash: paymentLink.tokenHash,
      cobroUrl: paymentLink.url,
      mesero: creadorNombre,
      creadorId: creador.id,
      creadorRol: creador.rol,
      observaciones: body.observaciones,
      ...(descuentoSolicitado
        ? {
            descuentoTipo: descuentoSolicitado.tipo,
            descuentoValor: descuentoSolicitado.valor,
            descuento,
            descuentoPor: creadorNombre
          }
        : {}),
      total: totalFinal,
      tiempoEstimado,
      estado: estadoInicial,
      itemsSinStock:
        hayStockInsuficiente && solicitarAprobacion
          ? (itemsSinStock as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      items: {
        create: itemsData
      }
    },
    include: ORDEN_INCLUDE
  });

  // Solo descontar stock si la orden fue creada con estado pendiente (con stock suficiente)
  if (estadoInicial === 'pendiente') {
    for (const item of body.items) {
      const resultado = await tx.producto.updateMany({
        where: {
          id: item.productoId,
          stock: { gte: item.cantidad }
        },
        data: { stock: { decrement: item.cantidad } }
      });

      if (resultado.count !== 1) {
        throw new StockConflictError(
          'El stock cambio mientras se creaba la orden. Intenta nuevamente.'
        );
      }
    }
  }

  const itemsDescripcion = nuevaOrden.items
    .map(item => `${item.cantidad}x ${item.producto.nombre}`)
    .join(', ');

  const tipoAccion =
    estadoInicial === 'pendiente_aprobacion_stock'
      ? 'orden_creada_pendiente_stock'
      : 'orden_creada';

  const descripcion =
    estadoInicial === 'pendiente_aprobacion_stock'
      ? `Orden creada pendiente de aprobación (sin stock) con ${nuevaOrden.items.length} items: ${itemsDescripcion}`
      : `Orden creada con ${nuevaOrden.items.length} items: ${itemsDescripcion}`;
  const descripcionDescuento = descuentoSolicitado
    ? ` · Descuento ${etiquetaDescuento(descuentoSolicitado)} (-$${descuento.toFixed(2)})`
    : '';

  await tx.historialOrden.create({
    data: {
      ordenId: nuevaOrden.id,
      tipoAccion,
      descripcion: descripcion + descripcionDescuento,
      datosDespues: {
        tipoOrden,
        items: nuevaOrden.items.map(item => ({
          nombre: item.producto.nombre,
          cantidad: item.cantidad,
          precio: Number(item.precioUnitario),
          subtotal: Number(item.subtotal),
          nivelPicante: item.nivelPicante
        })),
        subtotalProductos: Number(subtotalProductos),
        descuento,
        descuentoSolicitado: descuentoSolicitado
          ? { ...descuentoSolicitado }
          : null,
        recargo: Number(recargo),
        costoEnvio: Number(costoEnvio),
        ...(esperaMotoPos !== undefined
          ? { esperaMotoMin: esperaMotoPos }
          : {}),
        metodoPagoPrevisto,
        total: Number(totalFinal),
        tiempoEstimado,
        itemsSinStock:
          hayStockInsuficiente && solicitarAprobacion
            ? JSON.parse(JSON.stringify(itemsSinStock))
            : null
      },
      usuarioNombre: creadorNombre,
      usuarioRol: creador.rol,
      diferenciaTotal: Number(totalFinal)
    }
  });

  if (empleado) {
    // Con 100% de descuento no hay nada que cargar (un movimiento en cero no es válido).
    if (Math.round(totalFinal * 100) > 0) {
      await appendEmployeeMovement(tx, {
        empleadoId: empleado.id,
        tipo: 'CONSUMO',
        monto: totalFinal.toFixed(2),
        motivo: `Orden #${nuevaOrden.numeroDiario ?? nuevaOrden.id.slice(-6)} a cuenta`,
        autor: creador,
        origenClave: `orden-empleado:${nuevaOrden.id}`,
        idempotencyKey: `orden-empleado:${nuevaOrden.id}`,
        ordenId: nuevaOrden.id
      });
    }
    await tx.historialOrden.create({
      data: {
        ordenId: nuevaOrden.id,
        tipoAccion: 'orden_cargada_empleado',
        descripcion: `Total $${totalFinal.toFixed(2)} cargado a la cuenta de ${empleado.nombre}`,
        datosDespues: {
          empleadoId: empleado.id,
          empleadoNombre: empleado.nombre,
          total: Number(totalFinal)
        },
        usuarioNombre: creador.nombre,
        usuarioRol: creador.rol,
        diferenciaTotal: 0
      }
    });
  }

  if (cobradaAlCrear || transferenciaInicial !== undefined) {
    const movimientos = calcularMovimientosPago({
      metodoPago: 'transferencia',
      monto: montoTransferido
    });
    await tx.cobro.create({
      data: {
        ordenId: nuevaOrden.id,
        metodoPago: 'transferencia',
        monto: montoTransferido,
        montoTotal: totalFinal,
        costoEnvio,
        ...movimientos,
        cobradoPorId: creador.id,
        cobradoPorNombre: creador.nombre,
        cobradoPorRol: creador.rol,
        origen: origenCobroAlCrear,
        idempotencyKey:
          transferenciaInicial === undefined
            ? `auto_${nuevaOrden.id}`
            : claveDeTransferenciaInicial(creador, body)
      }
    });
    await tx.historialOrden.create({
      data: {
        ordenId: nuevaOrden.id,
        tipoAccion: cobradaAlCrear
          ? 'orden_cobrada_automaticamente'
          : 'transferencia_parcial_confirmada',
        descripcion: cobradaAlCrear
          ? `${tipoOrden === 'domicilio' ? 'Domicilio' : 'Para llevar'} pagado por transferencia al crear la orden`
          : `Transferencia de $${montoTransferido.toFixed(2)} recibida al crear la orden. Saldo a cobrar en efectivo.`,
        datosDespues: {
          metodoPago: 'transferencia',
          total: Number(totalFinal),
          costoEnvio: Number(costoEnvio),
          ...movimientos
        },
        usuarioNombre: creador.nombre,
        usuarioRol: creador.rol,
        diferenciaTotal: 0
      }
    });
  }

  let queued = false;
  if (
    estadoInicial === 'pendiente' &&
    shouldEnqueuePrintJob(nuevaOrden.createdAt)
  ) {
    await enqueueOrderPrintJob(tx, nuevaOrden, {
      type: PRINT_JOB_TYPES.ORDER,
      revision: nuevaOrden.printRevision
    });
    queued = true;
  }

  return { orden: nuevaOrden, printJobQueued: queued };
}

/** Aviso a cocina en tiempo real; quien lo llama decide qué hacer si falla. */
export function notificarNuevaOrden(orden: OrdenRegistrada['orden']): void {
  notificarClientes('nueva-orden', {
    id: orden.id,
    numeroDiario: orden.numeroDiario,
    fechaNumeroDiario: orden.fechaNumeroDiario,
    revision: orden.printRevision,
    tipoOrden: orden.tipoOrden,
    numeroMesa: orden.numeroMesa,
    nombreCliente: orden.nombreCliente,
    telefonoCliente: orden.telefonoCliente,
    mesero: orden.mesero,
    tiempoEstimado: orden.tiempoEstimado,
    itemsCount: orden.items.length,
    createdAt: orden.createdAt
  });
}

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Error desconocido';
}

/** Efectos posteriores al commit: la orden ya existe aunque alguno falle. */
export async function ejecutarEfectosPosteriores(
  preparada: OrdenPreparada,
  { orden, printJobQueued }: OrdenRegistrada
) {
  const { estadoInicial } = preparada;

  // Solo imprimir comanda si la orden no está pendiente de aprobación
  let resultadoImpresion: { success: boolean; data?: unknown; error?: string } =
    {
      success: false,
      error: 'Orden pendiente de aprobación'
    };

  if (estadoInicial === 'pendiente' && isDirectPrintEnabled()) {
    try {
      const printer = new PrinterService();
      resultadoImpresion = await printer.imprimirComanda({
        ...orden,
        // Las órdenes nuevas imprimen el picante por item. El campo de Orden es legado.
        nivelPicante: null
      });
    } catch (error) {
      console.error('Error al imprimir comanda:', error);
      resultadoImpresion = { success: false, error: mensajeDeError(error) };
    }

    if (resultadoImpresion.success) {
      try {
        await prisma.orden.update({
          where: { id: orden.id },
          data: { impresa: true }
        });
      } catch (error) {
        console.error('Error al marcar orden impresa:', error);
      }
    }
  } else if (estadoInicial === 'pendiente' && printJobQueued) {
    resultadoImpresion = {
      success: true,
      data: { mode: 'queue' }
    };
  } else if (estadoInicial === 'pendiente') {
    resultadoImpresion = {
      success: false,
      error: 'No hay ningun mecanismo de impresion activo'
    };
  }

  // Notificar en tiempo real a la cocina (solo órdenes que ya están en estado pendiente)
  let notificacion: { success: boolean; error?: string } = { success: true };
  if (estadoInicial === 'pendiente') {
    try {
      notificarNuevaOrden(orden);
    } catch (error) {
      console.error('Error al notificar nueva orden:', error);
      notificacion = { success: false, error: mensajeDeError(error) };
    }
  }

  return { impresion: resultadoImpresion, notificacion };
}

function claveDeTransferenciaInicial(
  actor: AuthenticatedUser,
  body: CrearOrdenRequest
): string {
  if (
    actor.rol !== 'digital' ||
    typeof body.claveCreacionMixta !== 'string' ||
    !/^[a-zA-Z0-9_-]{16,100}$/.test(body.claveCreacionMixta)
  ) {
    throw new OrdenInvalidaError(
      'La clave de creación del pedido mixto no es válida'
    );
  }
  return `${ORIGEN_TRANSFERENCIA_PARCIAL}:${actor.id}:${body.claveCreacionMixta}`;
}

/** Crea la orden completa. La respuesta incluye secretos de cobro: el llamador los filtra. */
export async function crearOrden(
  actor: AuthenticatedUser,
  body: CrearOrdenRequest,
  requestUrl: string
) {
  const claveTransferencia =
    body.montoTransferenciaInicial === undefined
      ? null
      : claveDeTransferenciaInicial(actor, body);
  const buscarRegistrada = async (idempotencyKey: string) => {
    const pago = await prisma.cobro.findUnique({
      where: { idempotencyKey },
      select: { orden: { include: ORDEN_INCLUDE } }
    });
    return pago ? { orden: pago.orden, yaRegistrada: true } : null;
  };
  if (claveTransferencia) {
    const encontrada = await buscarRegistrada(claveTransferencia);
    if (encontrada) return encontrada;
  }
  const esperaMotoPos =
    body.tipoOrden === 'domicilio' ? (body.esperaMotoMin ?? null) : undefined;
  if (esperaMotoPos != null && !esEsperaMotoValida(esperaMotoPos)) {
    throw new OrdenInvalidaError(
      `La espera para pedir moto debe ser un número entero de 0 a ${MAX_ESPERA_MOTO_MIN} minutos`
    );
  }
  let preparada: OrdenPreparada;
  let registrada: OrdenRegistrada & { facturaId: string | null };
  try {
    preparada = await prepararOrden(actor, body, requestUrl);
    registrada = await prisma.$transaction(async tx => {
      const resultado = await registrarOrden(tx, preparada, esperaMotoPos);
      if (
        esperaMotoPos !== undefined &&
        resultado.orden.estado === 'pendiente'
      ) {
        await programarMotoDesdePos(
          tx,
          resultado.orden,
          resultado.orden.createdAt,
          esperaMotoPos
        );
      }
      const facturaId = preparada.compradorFactura
        ? await solicitarFactura(
            tx,
            resultado.orden.id,
            preparada.compradorFactura,
            actor.id
          )
        : null;
      return { ...resultado, facturaId };
    });
  } catch (error) {
    if (
      claveTransferencia &&
      (error instanceof StockInsuficienteError ||
        error instanceof StockConflictError ||
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'))
    ) {
      const encontrada = await buscarRegistrada(claveTransferencia);
      if (encontrada) return encontrada;
    }
    throw error;
  }
  const efectos = await ejecutarEfectosPosteriores(preparada, registrada);
  await emitirDespuesDelCommit(registrada.facturaId);
  const {
    recargo,
    costoEnvio,
    subtotalProductos,
    totalFinal,
    metodoPagoPrevisto,
    hayStockInsuficiente,
    itemsSinStock,
    solicitarAprobacion
  } = preparada;

  // Si hay items sin stock, incluir esa información en la respuesta
  return {
    orden: registrada.orden,
    ...efectos,
    impresionEnCola: registrada.printJobQueued,
    desglose: {
      subtotalProductos: Number(subtotalProductos),
      cantidadEnvases: recargo / RECARGO_RECIPIENTES,
      recargo: Number(recargo),
      costoEnvio: Number(costoEnvio),
      total: Number(totalFinal),
      metodoPagoPrevisto
    },
    ...(hayStockInsuficiente && {
      stockInsuficiente: true,
      itemsSinStock,
      pendienteAprobacion: solicitarAprobacion
    })
  };
}
