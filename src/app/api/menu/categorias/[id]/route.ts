import { NextResponse } from "next/server";

import { getGestionarCategorias } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireAdmin } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toCategoryDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/** `PATCH /api/menu/categorias/[id]` (R3.8): renombra la categoría. Solo admin. */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: { nombre?: unknown };
  try {
    body = (await request.json()) as { nombre?: unknown };
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (typeof body.nombre !== "string") {
    return badRequest("nombre es requerido");
  }

  const resultado = await getGestionarCategorias().renombrar(
    params.id,
    body.nombre,
  );
  return respondResult(resultado, toCategoryDTO);
}

/**
 * `DELETE /api/menu/categorias/[id]` (R3.8): elimina la categoría. Solo admin.
 * Devuelve 422 `CATEGORIA_CON_PLATOS` si aún tiene platos asociados.
 */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  const resultado = await getGestionarCategorias().eliminar(params.id);
  return respondResult(resultado, () => ({ ok: true }));
}
