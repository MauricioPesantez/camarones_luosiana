import { NextResponse } from "next/server";

import { getGestionarCategorias } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireAdmin } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toCategoryDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/**
 * `PUT /api/menu/categorias/orden` (R3.8): fija el orden de presentación de
 * todas las categorías a partir de la lista de ids recibida. Solo admin.
 *
 * Es `PUT` sobre la colección completa, no `PATCH` por categoría: el orden es
 * una propiedad del conjunto y aplicarlo por partes dejaría posiciones
 * duplicadas si una de las peticiones falla.
 */
export async function PUT(request: Request) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: { ids?: unknown };
  try {
    body = (await request.json()) as { ids?: unknown };
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (
    !Array.isArray(body.ids) ||
    body.ids.some((id) => typeof id !== "string")
  ) {
    return badRequest("ids debe ser una lista de identificadores");
  }

  const resultado = await getGestionarCategorias().reordenar(
    body.ids as string[],
  );
  return respondResult(resultado, (cats) => ({
    categorias: cats.map(toCategoryDTO),
  }));
}
