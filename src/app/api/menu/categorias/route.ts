import { NextResponse } from "next/server";

import { getGestionarCategorias } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireAdmin, requireSession } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toCategoryDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/**
 * `GET /api/menu/categorias` (R3.8, R3.9): lista las categorías en su orden de
 * presentación. Cualquier usuario autenticado, igual que `GET /api/menu`: la
 * pantalla de toma de orden también necesita nombrar las categorías.
 */
export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }
  const categorias = await getGestionarCategorias().listar();
  return NextResponse.json({ categorias: categorias.map(toCategoryDTO) });
}

/** `POST /api/menu/categorias` (R3.8): crea una categoría. Solo admin. */
export async function POST(request: Request) {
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

  const resultado = await getGestionarCategorias().crear(body.nombre);
  return respondResult(resultado, toCategoryDTO, 201);
}
