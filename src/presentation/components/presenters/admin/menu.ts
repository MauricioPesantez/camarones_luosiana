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
  /** Minutos de preparación (R24.1). Vacío = sin definir, no cero. */
  minutosPreparacion: string;
}

/** Borrador vacío para inicializar el formulario de creación. */
export const PLATO_DRAFT_VACIO: PlatoDraft = {
  nombre: "",
  categoriaId: "",
  precio: "",
  stockDelDia: "",
  fotoUrl: "",
  minutosPreparacion: "",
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
 * ¿Los minutos de preparación escritos son aceptables? (R24.1).
 *
 * El campo vacío es válido y significa "sin definir" (R24.6): obligarlo llevaría
 * al administrador a poner un número cualquiera para poder guardar, y un
 * estimado inventado es peor que uno declaradamente por defecto. Si escribe
 * algo, tiene que ser un entero positivo; el dominio revalida el rango.
 */
export function minutosPreparacionDraftValido(valor: string): boolean {
  if (valor.trim() === "") return true;
  const minutos = Number(valor);
  return Number.isInteger(minutos) && minutos >= 1;
}

/**
 * ¿El borrador del plato es válido para crear/editar? (R3.1). Exige nombre y
 * categoría no vacíos, precio finito y positivo, stock finito y no negativo, y
 * minutos de preparación vacíos o enteros positivos (R24.1).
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
    stock >= 0 &&
    minutosPreparacionDraftValido(draft.minutosPreparacion)
  );
}

/**
 * Convierte un borrador válido en el payload numérico de creación.
 *
 * El campo de minutos vacío viaja como `null` explícito, no ausente: al editar
 * es la única forma de **borrar** un tiempo antes definido (R24.6).
 */
export function draftAPayload(draft: PlatoDraft): {
  nombre: string;
  categoriaId: string;
  precio: number;
  stockDelDia: number;
  fotoUrl: string | null;
  minutosPreparacion: number | null;
} {
  return {
    nombre: draft.nombre.trim(),
    categoriaId: draft.categoriaId.trim(),
    precio: Number(draft.precio),
    stockDelDia: Number(draft.stockDelDia),
    fotoUrl: draft.fotoUrl.trim() || null,
    minutosPreparacion:
      draft.minutosPreparacion.trim() === ""
        ? null
        : Number(draft.minutosPreparacion),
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
    minutosPreparacion:
      item.minutosPreparacion === null ? "" : String(item.minutosPreparacion),
  };
}

/**
 * ¿Al plato le falta el tiempo de preparación? (R24.6).
 *
 * El catálogo lo advierte porque el estimado de la orden cae en el valor por
 * defecto y el semáforo de cocina pierde precisión sin que nadie se entere: en
 * producción el cálculo dependía de categorías que ya no existían y el semáforo
 * quedó en cero para siempre, en silencio.
 */
export function faltaTiempoPreparacion(item: MenuItemDTO): boolean {
  return item.minutosPreparacion === null;
}

/** Aviso por plato sin tiempo de preparación definido (R24.6). */
export const MENSAJE_SIN_TIEMPO_PREPARACION =
  "Sin tiempo de preparación · se estima con el valor por defecto";

/** Texto de ayuda del campo de minutos en el formulario (R24.1, R24.6). */
export const MENSAJE_AYUDA_MINUTOS_PREPARACION =
  "Déjalo vacío para usar el valor por defecto del sistema.";

/** Error inline del campo de minutos cuando no es un entero positivo (R24.1). */
export const MENSAJE_MINUTOS_PREPARACION_INVALIDO =
  "Los minutos de preparación deben ser un número entero de 1 o más.";

/** Cuántos platos del catálogo no tienen tiempo de preparación (R24.6). */
export function platosSinTiempoPreparacion(
  items: readonly MenuItemDTO[],
): number {
  return items.filter(faltaTiempoPreparacion).length;
}

/** Aviso de cabecera del catálogo cuando faltan tiempos (R24.6). */
export function mensajeCatalogoSinTiempos(cuantos: number): string {
  const uno = cuantos === 1;
  const sujeto = uno ? "1 plato no tiene" : `${cuantos} platos no tienen`;
  const pronombre = uno ? "lo" : "los";
  return `${sujeto} tiempo de preparación definido; el semáforo de cocina ${pronombre} estima con el valor por defecto.`;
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
