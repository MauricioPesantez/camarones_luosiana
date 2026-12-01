import type { EmployeeReceiptPayload } from './employee-print';
import ThermalPrinter from 'node-thermal-printer';
import path from 'node:path';
import {
  calcularLiquidacionDomicilio,
  calcularSaldo,
  esMetodoPago,
  esNivelPicante,
  obtenerEtiquetaNivelPicante
} from '../types/orden';
import { ORIGEN_TRANSFERENCIA_PARCIAL } from '../types/cobro';
import { shouldPrintPaymentQr } from './payment-link';
import type { WithdrawalPrintPayload } from './withdrawal-print';

const LINE_WIDTH = 42;
const STRONG_SEPARATOR = '='.repeat(LINE_WIDTH);
const SECTION_SEPARATOR = '-'.repeat(LINE_WIDTH);
/** Etiquetas cuya etiqueta se imprime en video inverso. */
const EMPHASIZED_LABEL_PATTERN = /^(Tipo|Mesa):/;
/** Etiquetas cuyo valor seleccionado se imprime en video inverso. */
const SELECTED_VALUE_PATTERN = /^(\s*(?:\[ \] )?Salsa Louisiana:) (.+)$/;
const DEFAULT_LOGO_PATH = path.join(
  process.cwd(),
  'public',
  'assets',
  'logo-camarones-louisiana.png'
);

type NumericValue =
  number | string | { toNumber(): number } | { toString(): string };

function ascii(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, '?');
}

/** Ajusta texto a 42 columnas; solo la primera linea lleva la casilla. */
function ticketTextLines(value: string, prefix = ''): string[] {
  const lines: string[] = [];
  let currentPrefix = prefix;
  for (const paragraph of ascii(
    value.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
  ).split('\n')) {
    let remaining = paragraph.trim();
    while (remaining) {
      const width = LINE_WIDTH - currentPrefix.length;
      const space =
        remaining.length > width
          ? remaining.lastIndexOf(' ', width)
          : remaining.length;
      const end = space > 0 ? space : width;
      lines.push(currentPrefix + remaining.slice(0, end));
      remaining = remaining.slice(end).trimStart();
      currentPrefix = ' '.repeat(prefix.length);
    }
  }
  return lines;
}

function centered(value: string): string {
  const clean = ascii(value).slice(0, LINE_WIDTH);
  return `${' '.repeat(Math.max(0, Math.floor((LINE_WIDTH - clean.length) / 2)))}${clean}`;
}

/** Etiqueta a la izquierda y monto pegado al borde derecho del ticket. */
function amountLine(label: string, amount: number): string {
  const value = `${amount < 0 ? '-' : ''}$${Math.abs(amount).toFixed(2)}`;
  const cleanLabel = ascii(label);
  const padding = Math.max(1, LINE_WIDTH - cleanLabel.length - value.length);
  return `${cleanLabel}${' '.repeat(padding)}${value}`;
}

/**
 * Bloque de montos al pie del ticket.
 *
 * - local: solo el total.
 * - para llevar: productos y recipientes desglosados mas el total a cobrar.
 * - domicilio en efectivo: productos y recipientes. El envio NO entra en el TOTAL:
 *   ese TOTAL es lo que el local le cobra al motorizado. Debajo, en un bloque
 *   propio, va lo que el motorizado le cobra al cliente (TOTAL + envio).
 * - domicilio por transferencia: solo el envio, que es lo unico que se mueve en el local.
 * - domicilio sin modalidad acordada (ordenes previas): sin montos, como antes.
 */
function buildAmountLines(params: {
  tipoOrden: string;
  recargo: number;
  costoEnvio: number;
  total: number;
  descuento: number;
  metodoPagoPrevisto: string | null;
}): string[] {
  const {
    tipoOrden,
    recargo,
    costoEnvio,
    total,
    descuento,
    metodoPagoPrevisto
  } = params;
  // El total ya trae el descuento restado; el ticket muestra los productos sin él.
  const subtotalProductos = total - recargo - costoEnvio + descuento;
  const lineasDescuento =
    descuento > 0 ? [amountLine('Descuento:', -descuento)] : [];

  if (tipoOrden === 'local') {
    return [SECTION_SEPARATOR, ...lineasDescuento, amountLine('TOTAL:', total)];
  }

  if (tipoOrden === 'para_llevar') {
    return [
      SECTION_SEPARATOR,
      amountLine('Subtotal productos:', subtotalProductos),
      ...lineasDescuento,
      amountLine('Recipientes:', recargo),
      SECTION_SEPARATOR,
      amountLine('TOTAL:', total)
    ];
  }

  if (metodoPagoPrevisto === 'efectivo') {
    const totalLocal = subtotalProductos - descuento + recargo;
    return [
      SECTION_SEPARATOR,
      amountLine('Subtotal productos:', subtotalProductos),
      ...lineasDescuento,
      amountLine('Recipientes:', recargo),
      SECTION_SEPARATOR,
      amountLine('TOTAL:', totalLocal),
      SECTION_SEPARATOR,
      'DELIVERY:',
      amountLine('Envio:', costoEnvio),
      amountLine('Cobra al cliente:', totalLocal + costoEnvio)
    ];
  }

  if (metodoPagoPrevisto === 'transferencia') {
    return [SECTION_SEPARATOR, amountLine('Envio:', costoEnvio)];
  }

  return [];
}

function toNumber(value: NumericValue): number {
  const converted =
    typeof value === 'object' && 'toNumber' in value
      ? value.toNumber()
      : Number(value.toString());

  if (!Number.isFinite(converted)) {
    throw new Error('El total de la orden no es un valor numerico valido');
  }
  return converted;
}

/** Recargo y envio son opcionales en la orden: ausentes valen cero. */
function toOptionalNumber(value: NumericValue | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return toNumber(value);
}

export interface ItemComanda {
  cantidad: number;
  observaciones?: string | null;
  nivelPicante?: string | null;
  esCortesia?: boolean | null;
  producto: {
    nombre: string;
  };
}

export interface OrdenComanda {
  tipoOperacion?: string;
  empleadoNombre?: string | null;
  id: string;
  numeroDiario?: number | null;
  tipoOrden?: string | null;
  nivelPicante?: string | null;
  numeroMesa?: number | null;
  nombreCliente?: string | null;
  telefonoCliente?: string | null;
  mesero: string;
  observaciones?: string | null;
  printRevision?: number | null;
  recargo?: NumericValue | null;
  costoEnvio?: NumericValue | null;
  descuento?: NumericValue | null;
  metodoPagoPrevisto?: string | null;
  metodoPago?: string | null;
  origenCobro?: string | null;
  transferenciaConfirmadaAlCrear?: boolean;
  cobrada?: boolean;
  cobroUrl?: string | null;
  total: NumericValue;
  montoPagado?: NumericValue | null;
  createdAt: string | Date;
  items: ItemComanda[];
}

export function buildOrderTicketLines(orden: OrdenComanda): string[] {
  const tipoOrden = orden.tipoOrden ?? 'local';
  const nombreCliente = orden.nombreCliente?.trim();
  const labelTipo =
    tipoOrden === 'para_llevar'
      ? 'PARA LLEVAR'
      : tipoOrden === 'domicilio'
        ? 'DOMICILIO'
        : 'LOCAL';
  const visibleOrderNumber = orden.numeroDiario ?? orden.id.slice(-6);
  const tieneAnticipo = orden.origenCobro === ORIGEN_TRANSFERENCIA_PARCIAL;
  const mixtoPagado =
    orden.transferenciaConfirmadaAlCrear &&
    orden.cobrada &&
    orden.metodoPago === 'mixto';
  const saldo =
    tieneAnticipo && !mixtoPagado
      ? calcularSaldo({
          total: toNumber(orden.total),
          montoPagado: toOptionalNumber(orden.montoPagado)
        })
      : null;
  const liquidacion =
    saldo === null
      ? null
      : calcularLiquidacionDomicilio(
          { tipoOrden, costoEnvio: toOptionalNumber(orden.costoEnvio) },
          saldo
        );
  // La modalidad de pago solo se acuerda de antemano en domicilio.
  const metodoPagoPrevisto =
    !tieneAnticipo &&
    !mixtoPagado &&
    tipoOrden === 'domicilio' &&
    esMetodoPago(orden.metodoPagoPrevisto)
      ? orden.metodoPagoPrevisto
      : null;
  const lines = [
    STRONG_SEPARATOR,
    centered(`ORDEN #${visibleOrderNumber}`),
    ...(orden.tipoOperacion === 'CONSUMO_EMPLEADO' || orden.empleadoNombre
      ? [
          'EMPLEADO - A CUENTA',
          ...ticketTextLines(`Empleado: ${orden.empleadoNombre ?? ''}`)
        ]
      : []),
    STRONG_SEPARATOR,
    ...(tipoOrden === 'local' ? [] : [`Tipo: ${labelTipo}`]),
    ...(metodoPagoPrevisto
      ? [`Pago: ${metodoPagoPrevisto.toUpperCase()}`]
      : []),
    ...(mixtoPagado ? ['Pago: MIXTO'] : []),
    ...(saldo === null
      ? []
      : ['Pago: MIXTO', amountLine('Efectivo del cliente:', saldo)]),
    ...(liquidacion
      ? [
          liquidacion.entregaElLocal > 0
            ? amountLine('Caja completa carrera:', liquidacion.entregaElLocal)
            : amountLine(
                'Motorizado entrega a caja:',
                liquidacion.entregaElMotorizado
              )
        ]
      : []),
    ...(tipoOrden === 'local'
      ? [`Mesa: ${orden.numeroMesa ?? '-'}`]
      : nombreCliente
        ? [`Cliente: ${nombreCliente}`]
        : []),
    ...(orden.telefonoCliente ? [`Telefono: ${orden.telefonoCliente}`] : []),
    `Hora: ${new Date(orden.createdAt).toLocaleString('es-EC')}`,
    SECTION_SEPARATOR
  ];

  for (const item of orden.items) {
    lines.push(
      ...ticketTextLines(
        `${item.cantidad}x ${item.producto.nombre}${item.esCortesia ? ' [CORTESIA]' : ''}`,
        '[ ] '
      )
    );
    if (esNivelPicante(item.nivelPicante)) {
      lines.push(
        `  [ ] Salsa Louisiana: ${obtenerEtiquetaNivelPicante(item.nivelPicante).toUpperCase()}`
      );
    }
    if (item.observaciones?.trim())
      lines.push(...ticketTextLines(`Obs: ${item.observaciones}`, '  [ ] '));
  }

  // Compatibilidad con comandas históricas, anteriores al picante por item.
  if (
    !orden.items.some(item => esNivelPicante(item.nivelPicante)) &&
    esNivelPicante(orden.nivelPicante)
  ) {
    lines.push(
      SECTION_SEPARATOR,
      `[ ] Salsa Louisiana: ${obtenerEtiquetaNivelPicante(orden.nivelPicante).toUpperCase()}`
    );
  }

  if (orden.observaciones?.trim()) {
    lines.push(
      SECTION_SEPARATOR,
      ...ticketTextLines(`OBSERVACIONES:\n${orden.observaciones}`, '[ ] ')
    );
  }

  lines.push(
    ...buildAmountLines({
      tipoOrden,
      recargo: toOptionalNumber(orden.recargo),
      costoEnvio: toOptionalNumber(orden.costoEnvio),
      total: toNumber(orden.total),
      descuento: toOptionalNumber(orden.descuento),
      metodoPagoPrevisto
    })
  );

  lines.push(
    SECTION_SEPARATOR,
    '',
    '',
    'Responsable: ________________',
    '',
    STRONG_SEPARATOR,
    '',
    '',
    ''
  );
  return lines.map(ascii);
}

export class PrinterService {
  private printer: ThermalPrinter.printer;

  constructor() {
    this.printer = new ThermalPrinter.printer({
      type: ThermalPrinter.types.EPSON,
      interface: `tcp://${process.env.PRINTER_IP}`,
      characterSet: ThermalPrinter.characterSet.SLOVENIA,
      removeSpecialCharacters: false,
      lineCharacter: '=',
      options: {
        timeout: 5000
      }
    });
  }

  async imprimirComanda(orden: OrdenComanda) {
    return this.imprimirDocumento(orden);
  }

  async imprimirRetiro(payload: WithdrawalPrintPayload) {
    return this.imprimirDocumento(payload);
  }

  async imprimirEmpleado(payload: EmployeeReceiptPayload) {
    return this.imprimirDocumento(payload);
  }

  private async imprimirDocumento(
    documento: OrdenComanda | WithdrawalPrintPayload | EmployeeReceiptPayload
  ) {
    try {
      const lines =
        'jobType' in documento
          ? documento.lines
          : buildOrderTicketLines(documento);
      if (!('jobType' in documento)) {
        // Mantener el mismo formato que print-agent/src/printer.ts para trabajos ORDER.
        try {
          const logo = await this.printer.printImage(
            process.env.PRINT_LOGO_PATH || DEFAULT_LOGO_PATH
          );
          this.printer.setBuffer(
            Buffer.concat([
              Buffer.from([0x1b, 0x61, 0x01]),
              logo,
              Buffer.from([0x0a, 0x1b, 0x61, 0x00])
            ])
          );
        } catch (error) {
          console.warn('No se pudo cargar el logo de impresion:', error);
          this.printer.clear();
        }
      }

      this.printer.setTextSize(0, 0);
      this.printer.bold(false);
      this.printer.alignLeft();
      for (const line of lines) {
        const emphasizedLabel = line.match(EMPHASIZED_LABEL_PATTERN);
        const selectedValue = line.match(SELECTED_VALUE_PATTERN);

        if (emphasizedLabel) {
          const label = emphasizedLabel[0].toUpperCase();
          this.printer.invert(true);
          this.printer.print(label);
          this.printer.invert(false);
          this.printer.println(line.slice(emphasizedLabel[0].length));
        } else if (selectedValue) {
          // La opcion elegida se resalta en negro con letras blancas.
          this.printer.print(`${selectedValue[1]} `);
          this.printer.invert(true);
          this.printer.print(` ${selectedValue[2]} `);
          this.printer.invert(false);
          this.printer.println('');
        } else {
          this.printer.println(line);
        }
      }
      if (!('jobType' in documento) && shouldPrintPaymentQr(documento)) {
        this.printer.alignCenter();
        this.printer.bold(true);
        this.printer.println('ESCANEA PARA COBRAR');
        this.printer.bold(false);
        this.printer.printQR(documento.cobroUrl!, {
          cellSize: 5,
          correction: 'M',
          model: 2
        });
        this.printer.println('Se requiere iniciar sesion');
        this.printer.alignLeft();
        this.printer.newLine();
      }
      this.printer.cut();

      // Ejecutar impresión
      const execute = await this.printer.execute();
      console.log('Impresión exitosa');
      return { success: true, data: execute };
    } catch (error) {
      console.error('Error al imprimir:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async testConexion() {
    try {
      this.printer.alignCenter();
      this.printer.println('Test de Conexion');
      this.printer.println('Impresora conectada correctamente');
      this.printer.cut();
      await this.printer.execute();
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
}
