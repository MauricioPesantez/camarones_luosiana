"use client";

import { useEffect, useRef } from "react";

import { MAX_OBSERVACION } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { MenuItemDTO, OrderDTO } from "@/presentation/http/dto";

import { MenuGrid } from "./MenuGrid";
import {
  agregarPlato,
  alternarQuitar,
  errorModificacion,
  fijarCantidad,
  quitarPlato,
  resumenModificacion,
  textoDiferencia,
  type DraftModificacion,
} from "./modificacion";

const money = (n: number) => `$${n.toFixed(2)}`;

const BOTON_PASO =
  "min-h-[44px] min-w-[44px] rounded-md border border-input text-lg font-medium text-foreground hover:bg-muted disabled:opacity-40";

const BOTON_SECUNDARIO =
  "min-h-[44px] rounded-md border border-input px-4 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50";

export interface ModificarOrdenModalProps {
  readonly order: OrderDTO;
  readonly menu: readonly MenuItemDTO[];
  readonly draft: DraftModificacion;
  readonly onDraft: (draft: DraftModificacion) => void;
  readonly onConfirmar: () => void;
  readonly onCancelar: () => void;
  /** Bloquea los controles mientras la petición está en vuelo. */
  readonly enviando?: boolean;
}

/**
 * Modal de modificación de una orden ya enviada a cocina (R22.7).
 *
 * Presentacional puro: recibe el borrador y lo devuelve modificado; no llama a
 * la API ni decide cuándo abrirse. Muestra el impacto económico —total anterior,
 * total nuevo y diferencia— **antes** de confirmar, que es lo que exige R22.7:
 * el mesero está cambiando algo que la cocina ya empezó y el cliente ya oyó un
 * precio.
 *
 * En `LISTA` los controles que R22.3 prohíbe se deshabilitan en vez de
 * ocultarse, con el motivo a la vista: un botón que desaparece se lee como un
 * fallo de la aplicación, uno deshabilitado con explicación enseña la regla.
 */
export function ModificarOrdenModal({
  order,
  menu,
  draft,
  onDraft,
  onConfirmar,
  onCancelar,
  enviando = false,
}: ModificarOrdenModalProps) {
  const dialogo = useRef<HTMLDivElement>(null);
  const razonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    razonRef.current?.focus();
  }, []);

  const enListo = order.estado === OrderStatus.LISTA;
  const resumen = resumenModificacion(order, draft, menu);
  const error = errorModificacion(order, draft);
  const agregados = Object.entries(draft.agregados);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancelar();
      return;
    }
    if (e.key !== "Tab") return;
    // Trampa de foco: a diferencia del modal de confirmación, aquí el número de
    // controles depende de la orden, así que se recalculan en cada Tab.
    const focusables = dialogo.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), textarea:not([disabled]), input:not([disabled])',
    );
    if (!focusables || focusables.length === 0) return;
    const primero = focusables[0];
    const ultimo = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancelar();
      }}
    >
      <div
        ref={dialogo}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modificar-title"
        onKeyDown={onKeyDown}
        className="flex max-h-full w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-lg bg-background p-6 shadow-lg"
      >
        <h2
          id="modificar-title"
          className="text-lg font-semibold text-foreground"
        >
          Modificar orden #{order.numero}
        </h2>

        {enListo && (
          <p className="rounded-md border-l-4 border-primary bg-muted px-3 py-2 text-sm text-foreground">
            La orden ya está preparada: se pueden agregar platos o subir
            cantidades, pero no quitar ni reducir lo que cocina ya hizo.
          </p>
        )}

        <ul className="flex flex-col divide-y divide-border">
          {order.items.map((item) => {
            const quitado = draft.quitados.includes(item.id);
            const cantidad = draft.cantidades[item.id] ?? item.cantidad;
            const minimo = enListo ? item.cantidad : 1;
            return (
              <li
                key={item.id}
                className="flex items-center gap-2 py-3 text-foreground"
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDraft(fijarCantidad(draft, item.id, cantidad - 1))}
                    disabled={quitado || cantidad <= minimo}
                    aria-label={`Quitar una unidad de ${item.nombrePlato}`}
                    className={BOTON_PASO}
                  >
                    −
                  </button>
                  <output
                    aria-label={`Cantidad de ${item.nombrePlato}`}
                    className="w-8 text-center text-sm font-medium"
                  >
                    {cantidad}
                  </output>
                  <button
                    type="button"
                    onClick={() => onDraft(fijarCantidad(draft, item.id, cantidad + 1))}
                    disabled={quitado}
                    aria-label={`Agregar una unidad de ${item.nombrePlato}`}
                    className={BOTON_PASO}
                  >
                    +
                  </button>
                </div>

                <span
                  className={
                    quitado
                      ? "flex-1 text-muted-foreground line-through"
                      : "flex-1"
                  }
                >
                  {item.nombrePlato}
                </span>

                <button
                  type="button"
                  onClick={() => onDraft(alternarQuitar(draft, item.id))}
                  disabled={enListo}
                  title={
                    enListo
                      ? "Ya está preparado: no se puede eliminar (R22.3)"
                      : undefined
                  }
                  aria-label={`${quitado ? "Conservar" : "Quitar"} ${item.nombrePlato}`}
                  className="min-h-[44px] min-w-[44px] rounded-md text-destructive hover:bg-muted disabled:opacity-40"
                >
                  {quitado ? "↺" : "✕"}
                </button>
              </li>
            );
          })}
        </ul>

        {agregados.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Platos a agregar
            </h3>
            <ul className="flex flex-col divide-y divide-border">
              {agregados.map(([menuItemId, cantidad]) => {
                const plato = menu.find((m) => m.id === menuItemId);
                const nombre = plato?.nombre ?? menuItemId;
                return (
                  <li
                    key={menuItemId}
                    className="flex items-center gap-2 py-2 text-foreground"
                  >
                    <button
                      type="button"
                      onClick={() => onDraft(quitarPlato(draft, menuItemId))}
                      aria-label={`Quitar una unidad de ${nombre} de lo que se agrega`}
                      className={BOTON_PASO}
                    >
                      −
                    </button>
                    <output
                      aria-label={`Unidades nuevas de ${nombre}`}
                      className="w-8 text-center text-sm font-medium"
                    >
                      {cantidad}
                    </output>
                    <button
                      type="button"
                      onClick={() => onDraft(agregarPlato(draft, menuItemId))}
                      aria-label={`Agregar otra unidad de ${nombre}`}
                      className={BOTON_PASO}
                    >
                      +
                    </button>
                    <span className="flex-1">{nombre}</span>
                    {plato && (
                      <span className="text-sm text-muted-foreground">
                        {money(plato.precio * cantidad)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            Agregar del menú
          </h3>
          <MenuGrid
            items={menu}
            onAgregar={(item) => onDraft(agregarPlato(draft, item.id))}
          />
        </section>

        <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
          Motivo de la modificación
          <textarea
            ref={razonRef}
            value={draft.razon}
            onChange={(e) => onDraft({ ...draft, razon: e.target.value })}
            maxLength={MAX_OBSERVACION}
            rows={2}
            required
            aria-required="true"
            placeholder="Ej.: el cliente pidió un plato más"
            className="min-h-[44px] resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal text-foreground"
          />
        </label>

        {/* R22.7: el impacto económico, antes de confirmar. */}
        <dl className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
          <Fila label="Total anterior" value={money(resumen.totalAnterior)} />
          <Fila label="Total nuevo" value={money(resumen.totalNuevo)} />
          <Fila
            label="Diferencia"
            value={textoDiferencia(resumen.diferencia)}
            emphasis
          />
        </dl>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancelar}
            className={BOTON_SECUNDARIO}
          >
            Descartar
          </button>
          <button
            type="button"
            onClick={onConfirmar}
            disabled={error !== null || enviando}
            className="min-h-[44px] rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {enviando ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Fila({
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
