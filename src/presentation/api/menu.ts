import type { CategoryDTO, MenuItemDTO } from "@/presentation/http/dto";

import { apiFetch } from "./client";

export interface CrearPlatoPayload {
  nombre: string;
  categoriaId: string;
  precio: number;
  stockDelDia: number;
  fotoUrl?: string | null;
  disponible?: boolean;
  /** Minutos de preparación; `null` deja el plato sin definir (R24.1). */
  minutosPreparacion?: number | null;
}

export interface EditarPlatoPayload {
  nombre?: string;
  categoriaId?: string;
  precio?: number;
  stockDelDia?: number;
  fotoUrl?: string | null;
  disponible?: boolean;
  minutosPreparacion?: number | null;
}

/** `GET /api/menu` — lista de platos. */
export async function listarMenu(): Promise<MenuItemDTO[]> {
  const { items } = await apiFetch<{ items: MenuItemDTO[] }>("/api/menu");
  return items;
}

/** `GET /api/menu/categorias` — categorías en su orden de presentación (R3.8). */
export async function listarCategorias(): Promise<CategoryDTO[]> {
  const { categorias } = await apiFetch<{ categorias: CategoryDTO[] }>(
    "/api/menu/categorias",
  );
  return categorias;
}

/** `POST /api/menu/categorias` — crea una categoría (R3.8, admin). */
export function crearCategoria(nombre: string): Promise<CategoryDTO> {
  return apiFetch<CategoryDTO>("/api/menu/categorias", {
    method: "POST",
    body: JSON.stringify({ nombre }),
  });
}

/** `PATCH /api/menu/categorias/[id]` — renombra una categoría (R3.8, admin). */
export function renombrarCategoria(
  id: string,
  nombre: string,
): Promise<CategoryDTO> {
  return apiFetch<CategoryDTO>(`/api/menu/categorias/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ nombre }),
  });
}

/** `DELETE /api/menu/categorias/[id]` — elimina una categoría (R3.8, admin). */
export function eliminarCategoria(id: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/menu/categorias/${id}`, {
    method: "DELETE",
  });
}

/** `PUT /api/menu/categorias/orden` — fija el orden completo (R3.8, admin). */
export async function reordenarCategorias(
  ids: readonly string[],
): Promise<CategoryDTO[]> {
  const { categorias } = await apiFetch<{ categorias: CategoryDTO[] }>(
    "/api/menu/categorias/orden",
    { method: "PUT", body: JSON.stringify({ ids }) },
  );
  return categorias;
}

/** `POST /api/menu` — crea un plato (R3.1, admin). */
export function crearPlato(payload: CrearPlatoPayload): Promise<MenuItemDTO> {
  return apiFetch<MenuItemDTO>("/api/menu", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** `PATCH /api/menu/[id]` — edita un plato (R3.1, admin). */
export function editarPlato(
  id: string,
  cambios: EditarPlatoPayload,
): Promise<MenuItemDTO> {
  return apiFetch<MenuItemDTO>(`/api/menu/${id}`, {
    method: "PATCH",
    body: JSON.stringify(cambios),
  });
}

/** `DELETE /api/menu/[id]` — elimina un plato (R3.1, admin). */
export function eliminarPlato(id: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/menu/${id}`, { method: "DELETE" });
}

/** `POST /api/menu/[id]/stock` — ajusta stock y/o disponibilidad (R3.6, admin). */
export function ajustarStock(
  id: string,
  cambios: { stock?: number; disponible?: boolean },
): Promise<MenuItemDTO> {
  return apiFetch<MenuItemDTO>(`/api/menu/${id}/stock`, {
    method: "POST",
    body: JSON.stringify(cambios),
  });
}
