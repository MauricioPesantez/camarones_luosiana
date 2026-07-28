"use client";

import { MAX_OBSERVACION } from "@/domain/order/OrderItem";

const money = (n: number) => `$${n.toFixed(2)}`;

const BOTON_PASO =
  "min-h-[44px] min-w-[44px] rounded-md border border-input text-lg font-medium text-foreground hover:bg-muted disabled:opacity-40";

/** Línea mostrada en el carrito (orden persistida o borrador). */
export interface CartLine {
  /** Identificador de la línea: `id` del OrderItem o `menuItemId` en borrador. */
  id: string;
  nombrePlato: string;
  precioUnit: number;
  cantidad: number;
  /** Indicación de preparación de la línea, o `null` si no tiene (R19.1). */
  observacion?: string | null;
}

/**
 * Vista mínima que el carrito necesita para pintarse. Tanto un `OrderDTO`
 * (orden ya creada) como el borrador en memoria satisfacen esta forma, de modo
 * que el mismo presenter sirve para componer y para editar.
 */
export interface CartView {
  items: readonly CartLine[];
  subtotal: number;
  envases: number;
  envio: number;
  total: number;
}

export interface CartProps {
  readonly view: CartView;
  /**
   * Elimina la línea. Ausente cuando el estado de la orden no lo admite: la ✕
   * no se pinta en vez de pintarse para fallar (p. ej. en `ENTREGADA`, donde la
   * cuenta abierta solo acumula).
   */
  readonly onQuitar?: (id: string) => void;
  /**
   * Fija la cantidad de una línea (R5.6). Recibe el valor **absoluto**, no un
   * incremento, igual que el endpoint.
   */
  readonly onCantidad?: (id: string, cantidad: number) => void;
  /** Registra la indicación de preparación de la línea (R19.1). */
  readonly onObservacion?: (id: string, observacion: string) => void;
  /** Si false, oculta los controles de edición (orden no editable). */
  readonly editable?: boolean;
  /**
   * Si false, la cantidad solo puede subir. Es el running tab de `LISTA` (R5.5):
   * la comida ya está hecha, así que bajar la cantidad sería descontar trabajo
   * terminado y R22.3 lo prohíbe. El `−` se deshabilita en vez de esconderse,
   * para que la fila siga leyéndose igual en los dos casos.
   */
  readonly permiteReducir?: boolean;
}

/**
 * Carrito de la orden: ítems, cantidades y totales (subtotal, envases, envío,
 * total). Presentacional puro; emite `onQuitar`, `onCantidad` y `onObservacion`.
 * Los montos ya vienen calculados (por el dominio en el DTO o por
 * `resumenBorrador` en el borrador).
 *
 * El `−` se deshabilita en 1: bajar a cero no elimina la línea (R5.6), para eso
 * está la ✕, que además restaura el stock completo.
 */
export function Cart({
  view,
  onQuitar,
  onCantidad,
  onObservacion,
  editable = true,
  permiteReducir = true,
}: CartProps) {
  if (view.items.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Sin ítems. Agrega platos del menú.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-border">
        {view.items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 py-3">
            <div className="flex items-center gap-2">
              {editable && onCantidad ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onCantidad(item.id, item.cantidad - 1)}
                    disabled={item.cantidad <= 1 || !permiteReducir}
                    aria-label={`Quitar una unidad de ${item.nombrePlato}`}
                    className={BOTON_PASO}
                  >
                    −
                  </button>
                  {/* `<output>` y no `<span>`: tiene rol implícito, así que su
                      `aria-label` sí se expone y el lector anuncia la nueva
                      cantidad al pulsar −/+. Un `span` sin rol no lo garantiza. */}
                  <output
                    aria-label={`Cantidad de ${item.nombrePlato}`}
                    className="w-8 text-center text-sm font-medium text-foreground"
                  >
                    {item.cantidad}
                  </output>
                  <button
                    type="button"
                    onClick={() => onCantidad(item.id, item.cantidad + 1)}
                    aria-label={`Agregar una unidad de ${item.nombrePlato}`}
                    className={BOTON_PASO}
                  >
                    +
                  </button>
                </div>
              ) : (
                <span className="w-8 text-sm font-medium text-muted-foreground">
                  {item.cantidad}×
                </span>
              )}

              <span className="flex-1 text-foreground">{item.nombrePlato}</span>
              <span className="text-sm text-muted-foreground">
                {money(item.precioUnit * item.cantidad)}
              </span>
              {editable && onQuitar && (
                <button
                  type="button"
                  onClick={() => onQuitar(item.id)}
                  aria-label={`Quitar ${item.nombrePlato}`}
                  className="min-h-[44px] min-w-[44px] rounded-md text-destructive hover:bg-muted"
                >
                  ✕
                </button>
              )}
            </div>

            {editable && onObservacion ? (
              <input
                type="text"
                value={item.observacion ?? ""}
                onChange={(e) => onObservacion(item.id, e.target.value)}
                maxLength={MAX_OBSERVACION}
                placeholder="Indicación para cocina (opcional)"
                aria-label={`Indicación de preparación de ${item.nombrePlato}`}
                className="min-h-[44px] rounded-md border border-input bg-background px-3 text-sm text-foreground"
              />
            ) : (
              item.observacion && (
                <p className="text-sm text-muted-foreground">
                  {item.observacion}
                </p>
              )
            )}
          </li>
        ))}
      </ul>

      <dl className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
        <Row label="Subtotal" value={money(view.subtotal)} />
        {view.envases > 0 && <Row label="Envases" value={money(view.envases)} />}
        {view.envio > 0 && <Row label="Envío" value={money(view.envio)} />}
        <Row label="Total" value={money(view.total)} emphasis />
      </dl>
    </div>
  );
}

function Row({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={
        emphasis
          ? "flex justify-between pt-1 text-base font-semibold text-foreground"
          : "flex justify-between text-muted-foreground"
      }
    >
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
