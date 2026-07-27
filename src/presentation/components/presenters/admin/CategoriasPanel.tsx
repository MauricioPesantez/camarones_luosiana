"use client";

import { useState } from "react";

import type { CategoryDTO } from "@/presentation/http/dto";

import { nombreCategoriaValido } from "./menu";

export interface CategoriasPanelProps {
  readonly categorias: readonly CategoryDTO[];
  readonly onCrear: (nombre: string) => void;
  readonly onRenombrar: (categoria: CategoryDTO, nombre: string) => void;
  readonly onEliminar: (categoria: CategoryDTO) => void;
  readonly onMover: (
    categoria: CategoryDTO,
    direccion: "arriba" | "abajo",
  ) => void;
  readonly procesando?: boolean;
}

const INPUT =
  "min-h-[44px] rounded-md border border-input bg-background px-3 text-foreground";
const BOTON_SECUNDARIO =
  "min-h-[44px] rounded-md border border-input px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50";
/** Botones de solo icono: el ancho también debe llegar a 44px (R17.6, WCAG 2.1 AA). */
const BOTON_ICONO = `${BOTON_SECUNDARIO} min-w-[44px] px-0`;

/**
 * Panel de administración de categorías (R3.8). Presentacional puro: mantiene
 * solo el texto que se está escribiendo y emite las intenciones; las llamadas,
 * confirmaciones y toasts los orquesta el container.
 */
export function CategoriasPanel({
  categorias,
  onCrear,
  onRenombrar,
  onEliminar,
  onMover,
  procesando = false,
}: CategoriasPanelProps) {
  const [nueva, setNueva] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [borrador, setBorrador] = useState("");

  const puedeCrear = nombreCategoriaValido(nueva, categorias) && !procesando;

  const crear = () => {
    if (!puedeCrear) return;
    onCrear(nueva.trim());
    setNueva("");
  };

  const empezarEdicion = (categoria: CategoryDTO) => {
    setEditandoId(categoria.id);
    setBorrador(categoria.nombre);
  };

  const confirmarEdicion = (categoria: CategoryDTO) => {
    onRenombrar(categoria, borrador.trim());
    setEditandoId(null);
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-5">
      <h2 className="text-lg font-bold text-foreground">Categorías</h2>

      <div className="flex gap-2">
        <label className="sr-only" htmlFor="nueva-categoria">
          Nombre de la nueva categoría
        </label>
        <input
          id="nueva-categoria"
          type="text"
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && crear()}
          placeholder="Nueva categoría"
          className={`${INPUT} flex-1`}
        />
        <button
          type="button"
          onClick={crear}
          disabled={!puedeCrear}
          className="min-h-[44px] rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          Agregar
        </button>
      </div>

      {categorias.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          No hay categorías aún.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {categorias.map((categoria, indice) => (
            <li
              key={categoria.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2"
            >
              {editandoId === categoria.id ? (
                <>
                  <label className="sr-only" htmlFor={`categoria-${categoria.id}`}>
                    Nuevo nombre de {categoria.nombre}
                  </label>
                  <input
                    id={`categoria-${categoria.id}`}
                    type="text"
                    value={borrador}
                    onChange={(e) => setBorrador(e.target.value)}
                    onKeyDown={(e) =>
                      e.key === "Enter" && confirmarEdicion(categoria)
                    }
                    className={`${INPUT} min-w-[8rem] flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => confirmarEdicion(categoria)}
                    disabled={
                      !nombreCategoriaValido(borrador, categorias, categoria.id)
                    }
                    className={BOTON_SECUNDARIO}
                  >
                    Guardar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditandoId(null)}
                    className={BOTON_SECUNDARIO}
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                <>
                  <span className="min-w-[8rem] flex-1 font-medium text-foreground">
                    {categoria.nombre}
                  </span>
                  <button
                    type="button"
                    onClick={() => onMover(categoria, "arriba")}
                    disabled={indice === 0 || procesando}
                    aria-label={`Subir ${categoria.nombre}`}
                    className={BOTON_ICONO}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => onMover(categoria, "abajo")}
                    disabled={indice === categorias.length - 1 || procesando}
                    aria-label={`Bajar ${categoria.nombre}`}
                    className={BOTON_ICONO}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => empezarEdicion(categoria)}
                    className={BOTON_SECUNDARIO}
                  >
                    Renombrar
                  </button>
                  <button
                    type="button"
                    onClick={() => onEliminar(categoria)}
                    className="min-h-[44px] rounded-md px-3 text-sm font-medium text-destructive hover:bg-muted"
                  >
                    Eliminar
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
