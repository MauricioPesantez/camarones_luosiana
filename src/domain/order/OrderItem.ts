import { DomainError } from "../shared/DomainError";
import { Money } from "./Money";

/**
 * Propiedades para crear o reconstituir un `OrderItem` (p. ej. desde el
 * repositorio).
 */
export interface OrderItemProps {
  id: string;
  /** Referencia al `MenuItem` del que proviene este ítem. */
  menuItemId: string;
  /** Snapshot del nombre del plato al momento del pedido. */
  nombrePlato: string;
  /** Snapshot del precio unitario al momento del pedido. */
  precioUnit: Money;
  /** Cantidad pedida (entero positivo). */
  cantidad: number;
  /** Indicación de preparación para esta línea (R19.1). */
  observacion?: string | null;
}

/** Longitud máxima de una Observacion_Preparacion (R19.6). */
export const MAX_OBSERVACION = 200;

/**
 * Entidad `OrderItem`: una línea de la orden que referencia un `MenuItem`.
 *
 * Guarda un **snapshot** de `nombrePlato` y `precioUnit` al momento del pedido,
 * de modo que el total histórico de la orden no cambie si luego se edita el
 * precio o el nombre del plato en el menú (decisión de modelado del diseño).
 *
 * El cálculo de totales de la orden (subtotal = Σ precioUnit × cantidad) vive
 * en `Order.recalcular` (Tarea 4.2); aquí solo se exponen los datos de la línea.
 */
export class OrderItem {
  private constructor(
    readonly id: string,
    readonly menuItemId: string,
    private _nombrePlato: string,
    private _precioUnit: Money,
    private _cantidad: number,
    private _observacion: string | null,
  ) {}

  /**
   * Crea un `OrderItem` validando sus invariantes:
   * - `nombrePlato` no vacío (se recorta el espacio en blanco).
   * - `precioUnit` no negativo.
   * - `cantidad` entera y mayor que cero.
   */
  static crear(props: OrderItemProps): OrderItem {
    const nombrePlato = props.nombrePlato.trim();
    if (nombrePlato.length === 0) {
      throw new DomainError(
        "El ítem de orden requiere el nombre del plato",
        "ORDER_ITEM_NOMBRE_VACIO",
      );
    }
    if (props.precioUnit.esNegativo()) {
      throw new DomainError(
        "El precio unitario no puede ser negativo",
        "ORDER_ITEM_PRECIO_NEGATIVO",
      );
    }
    OrderItem.validarCantidad(props.cantidad);
    return new OrderItem(
      props.id,
      props.menuItemId,
      nombrePlato,
      props.precioUnit,
      props.cantidad,
      OrderItem.normalizarObservacion(props.observacion),
    );
  }

  /**
   * Recorta la observación y la reduce a `null` si queda vacía (R19.1, R19.6).
   *
   * Normalizar en un solo sitio importa: la clave de fusión de líneas iguales
   * (R5.7) compara observaciones, y `""`, `"  "` y `null` deben ser lo mismo o
   * el carrito acumularía líneas duplicadas indistinguibles para el usuario.
   */
  static normalizarObservacion(valor: string | null | undefined): string | null {
    const limpio = valor?.trim();
    if (!limpio) {
      return null;
    }
    if (limpio.length > MAX_OBSERVACION) {
      throw new DomainError(
        `La observación no puede superar ${MAX_OBSERVACION} caracteres`,
        "ORDER_ITEM_OBSERVACION_LARGA",
      );
    }
    return limpio;
  }

  /**
   * ¿`cantidad` es válida para una línea? Permite comprobar antes de mutar.
   *
   * Lo usa `CambiarItemDeOrden` para validar la cantidad **antes** de ajustar
   * el stock, de modo que un valor inválido no deje el stock movido ni el
   * agregado a medias si la transacción no revirtiera.
   */
  static esCantidadValida(cantidad: number): boolean {
    return Number.isInteger(cantidad) && cantidad > 0;
  }

  private static validarCantidad(cantidad: number): void {
    if (!Number.isInteger(cantidad)) {
      throw new DomainError(
        "La cantidad debe ser un entero",
        "ORDER_ITEM_CANTIDAD_NO_ENTERA",
      );
    }
    if (cantidad <= 0) {
      throw new DomainError(
        "La cantidad debe ser mayor que cero",
        "ORDER_ITEM_CANTIDAD_INVALIDA",
      );
    }
  }

  get nombrePlato(): string {
    return this._nombrePlato;
  }

  get precioUnit(): Money {
    return this._precioUnit;
  }

  get cantidad(): number {
    return this._cantidad;
  }

  /** Importe de la línea: `precioUnit × cantidad`. */
  importe(): Money {
    return this._precioUnit.multiplica(this._cantidad);
  }

  /** Indicación de preparación de esta línea, o `null` si no tiene (R19.1). */
  get observacion(): string | null {
    return this._observacion;
  }

  /** Ajusta la cantidad pedida validando que sea un entero positivo. */
  cambiarCantidad(cantidad: number): void {
    OrderItem.validarCantidad(cantidad);
    this._cantidad = cantidad;
  }

  /** Registra o borra la indicación de preparación de la línea (R19.1). */
  cambiarObservacion(observacion: string | null): void {
    this._observacion = OrderItem.normalizarObservacion(observacion);
  }

  /**
   * ¿Esta línea puede absorber una cantidad más del mismo plato? (R5.7).
   *
   * Solo si coincide la observación: para cocina, "Ceviche sin cebolla" y
   * "Ceviche" son platos distintos, y fusionarlos perdería la indicación.
   */
  fusionableCon(menuItemId: string, observacion: string | null): boolean {
    return (
      this.menuItemId === menuItemId &&
      this._observacion === OrderItem.normalizarObservacion(observacion)
    );
  }
}
