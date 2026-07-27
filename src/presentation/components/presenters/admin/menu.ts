import type { CategoryDTO, MenuItemDTO } from "@/presentation/http/dto";

/**
 * Vista-modelo pura de la administración de menú (R3.1, R3.6). Sin React ni
 * DOM: formato, validación del formulario y textos de confirmación/toast. Se
 * prueba de forma aislada en Node (`menu.test.ts`).
 */

/** Borrador del formulario de plato (campos como texto, tal cual el input). */
export interface PlatoDraft {
  nombre: string;
  categoriaId: string;
  precio: string;
  stockDelDia: string;
  fotoUrl: string;
}

/** Borrador vacío para inicializar el formulario de creación. */
export const PLATO_DRAFT_VACIO: PlatoDraft = {
  nombre: "",
  categoriaId: "",
  precio: "",
  stockDelDia: "",
  fotoUrl: "",
};

/** Formatea un monto decimal a moneda (mismo formato que el resto de la app). */
export function formatMoney(monto: number): string {
  return `$${monto.toFixed(2)}`;
}

/** Etiqueta legible de la disponibilidad de un plato (R3.6). */
export function etiquetaDisponibilidad(item: MenuItemDTO): string {
  if (!item.disponible) return "No disponible";
  if (item.stockDelDia <= 0) return "Agotado";
  return "Disponible";
}

/**
 * ¿El borrador del plato es válido para crear/editar? (R3.1). Exige nombre y
 * categoría no vacíos, precio finito y positivo, y stock finito y no negativo.
 */
export function platoDraftValido(draft: PlatoDraft): boolean {
  const precio = Number(draft.precio);
  const stock = Number(draft.stockDelDia);
  return (
    draft.nombre.trim() !== "" &&
    draft.categoriaId.trim() !== "" &&
    draft.precio.trim() !== "" &&
    Number.isFinite(precio) &&
    precio > 0 &&
    draft.stockDelDia.trim() !== "" &&
    Number.isFinite(stock) &&
    stock >= 0
  );
}

/** Convierte un borrador válido en el payload numérico de creación. */
export function draftAPayload(draft: PlatoDraft): {
  nombre: string;
  categoriaId: string;
  precio: number;
  stockDelDia: number;
  fotoUrl: string | null;
} {
  return {
    nombre: draft.nombre.trim(),
    categoriaId: draft.categoriaId.trim(),
    precio: Number(draft.precio),
    stockDelDia: Number(draft.stockDelDia),
    fotoUrl: draft.fotoUrl.trim() || null,
  };
}

/** Proyecta un plato existente a un borrador editable. */
export function itemADraft(item: MenuItemDTO): PlatoDraft {
  return {
    nombre: item.nombre,
    categoriaId: item.categoriaId,
    precio: String(item.precio),
    stockDelDia: String(item.stockDelDia),
    fotoUrl: item.fotoUrl ?? "",
  };
}

/** Texto de confirmación de borrado de un plato (R3.1). */
export function mensajeConfirmarEliminar(nombre: string): string {
  return `Se eliminará el plato "${nombre}". ¿Continuar?`;
}

export const MENSAJE_PLATO_CREADO = "Plato creado";
export const MENSAJE_PLATO_EDITADO = "Plato actualizado";
export const MENSAJE_PLATO_ELIMINADO = "Plato eliminado";
export const MENSAJE_STOCK_ACTUALIZADO = "Stock actualizado";

/* -------------------------------------------------------------------------- */
/*  Categorías (R3.8, R3.9)                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Nombre legible de una categoría a partir de la lista ya cargada.
 *
 * El `MenuItemDTO` solo transporta `categoriaId`; el nombre se resuelve aquí en
 * vez de desnormalizarlo en el DTO, porque la pantalla de administración ya
 * necesita la lista completa de categorías para el selector del formulario.
 * Devuelve un guion si la categoría ya no existe, nunca el identificador.
 */
export function nombreDeCategoria(
  categorias: readonly CategoryDTO[],
  categoriaId: string,
): string {
  return categorias.find((c) => c.id === categoriaId)?.nombre ?? "—";
}

/**
 * ¿Se puede guardar el nombre de categoría escrito? Exige texto no vacío y que
 * no choque con otra categoría existente (la base lo rechazaría igual, pero el
 * botón deshabilitado evita el viaje al servidor). `ignorarId` excluye a la
 * propia categoría cuando se está renombrando.
 */
export function nombreCategoriaValido(
  nombre: string,
  categorias: readonly CategoryDTO[],
  ignorarId?: string,
): boolean {
  const limpio = nombre.trim().toLocaleLowerCase();
  if (limpio === "") return false;
  return !categorias.some(
    (c) => c.id !== ignorarId && c.nombre.trim().toLocaleLowerCase() === limpio,
  );
}

/** Mueve una categoría una posición y devuelve los ids en el orden resultante. */
export function idsTrasMover(
  categorias: readonly CategoryDTO[],
  id: string,
  direccion: "arriba" | "abajo",
): string[] {
  const ids = categorias.map((c) => c.id);
  const desde = ids.indexOf(id);
  const hasta = direccion === "arriba" ? desde - 1 : desde + 1;
  if (desde === -1 || hasta < 0 || hasta >= ids.length) return ids;
  [ids[desde], ids[hasta]] = [ids[hasta], ids[desde]];
  return ids;
}

/** Texto de confirmación de borrado de una categoría (R3.8). */
export function mensajeConfirmarEliminarCategoria(nombre: string): string {
  return `Se eliminará la categoría "${nombre}". ¿Continuar?`;
}

/** Aviso cuando no hay ninguna categoría: sin ellas no se pueden crear platos. */
export const MENSAJE_SIN_CATEGORIAS =
  "Crea al menos una categoría antes de agregar platos.";

export const MENSAJE_CATEGORIA_CREADA = "Categoría creada";
export const MENSAJE_CATEGORIA_RENOMBRADA = "Categoría actualizada";
export const MENSAJE_CATEGORIA_ELIMINADA = "Categoría eliminada";
