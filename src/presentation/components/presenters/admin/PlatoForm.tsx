"use client";

import type { CategoryDTO } from "@/presentation/http/dto";

import {
  MENSAJE_AYUDA_MINUTOS_PREPARACION,
  MENSAJE_MINUTOS_PREPARACION_INVALIDO,
  MENSAJE_SIN_CATEGORIAS,
  minutosPreparacionDraftValido,
  type PlatoDraft,
} from "./menu";

export interface PlatoFormProps {
  readonly draft: PlatoDraft;
  /** Categorías disponibles para el selector (R3.9). */
  readonly categorias: readonly CategoryDTO[];
  readonly onCampo: (campo: keyof PlatoDraft, valor: string) => void;
  readonly onGuardar: () => void;
  readonly onCancelar?: () => void;
  readonly editando: boolean;
  readonly puedeGuardar: boolean;
  readonly procesando?: boolean;
}

const INPUT =
  "min-h-[44px] rounded-md border border-input bg-background px-3 text-foreground";

/** Ids de los textos que describen el campo de minutos (`aria-describedby`). */
const ID_AYUDA_MINUTOS = "ayuda-minutos-preparacion";
const ID_ERROR_MINUTOS = "error-minutos-preparacion";

/**
 * Formulario de creación/edición de plato (R3.1). Presentacional puro: captura
 * los campos como texto y emite `onGuardar`. La confirmación y los toasts los
 * orquesta el container.
 */
export function PlatoForm({
  draft,
  categorias,
  onCampo,
  onGuardar,
  onCancelar,
  editando,
  puedeGuardar,
  procesando = false,
}: PlatoFormProps) {
  const minutosValidos = minutosPreparacionDraftValido(
    draft.minutosPreparacion,
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-5">
      <h2 className="text-lg font-bold text-foreground">
        {editando ? "Editar plato" : "Nuevo plato"}
      </h2>

      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        Nombre
        <input
          type="text"
          value={draft.nombre}
          onChange={(e) => onCampo("nombre", e.target.value)}
          className={INPUT}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        Categoría
        <select
          value={draft.categoriaId}
          onChange={(e) => onCampo("categoriaId", e.target.value)}
          disabled={categorias.length === 0}
          className={`${INPUT} disabled:opacity-50`}
        >
          <option value="">Selecciona una categoría</option>
          {categorias.map((categoria) => (
            <option key={categoria.id} value={categoria.id}>
              {categoria.nombre}
            </option>
          ))}
        </select>
      </label>
      {categorias.length === 0 && (
        <p className="text-sm text-destructive">{MENSAJE_SIN_CATEGORIAS}</p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
          Precio
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={draft.precio}
            onChange={(e) => onCampo("precio", e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
          Stock del día
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step="1"
            value={draft.stockDelDia}
            onChange={(e) => onCampo("stockDelDia", e.target.value)}
            className={INPUT}
          />
        </label>
      </div>

      {/* R24.1: el tiempo alimenta el semáforo de cocina. Se deja opcional a
          propósito (R24.6): obligarlo empujaría a inventar un número, y un
          estimado inventado es peor que uno declaradamente por defecto. */}
      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        Minutos de preparación (opcional)
        <input
          type="number"
          inputMode="numeric"
          min={1}
          step="1"
          value={draft.minutosPreparacion}
          onChange={(e) => onCampo("minutosPreparacion", e.target.value)}
          aria-invalid={!minutosValidos}
          /* La ayuda describe siempre; el error se suma solo cuando existe. Sin
             esto el lector de pantalla anuncia el campo como válido y deja el
             mensaje de error huérfano en la página. */
          aria-describedby={
            minutosValidos
              ? ID_AYUDA_MINUTOS
              : `${ID_AYUDA_MINUTOS} ${ID_ERROR_MINUTOS}`
          }
          className={INPUT}
        />
      </label>
      <p id={ID_AYUDA_MINUTOS} className="text-xs text-muted-foreground">
        {MENSAJE_AYUDA_MINUTOS_PREPARACION}
      </p>
      {!minutosValidos && (
        <p
          id={ID_ERROR_MINUTOS}
          className="text-sm text-destructive"
          role="alert"
        >
          {MENSAJE_MINUTOS_PREPARACION_INVALIDO}
        </p>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        Foto (URL, opcional)
        <input
          type="text"
          value={draft.fotoUrl}
          onChange={(e) => onCampo("fotoUrl", e.target.value)}
          className={INPUT}
        />
      </label>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onGuardar}
          disabled={!puedeGuardar || procesando}
          className="min-h-[44px] flex-1 rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {procesando ? "Guardando…" : editando ? "Guardar cambios" : "Crear plato"}
        </button>
        {editando && onCancelar && (
          <button
            type="button"
            onClick={onCancelar}
            className="min-h-[44px] rounded-md border border-input px-4 font-medium text-foreground hover:bg-muted"
          >
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
