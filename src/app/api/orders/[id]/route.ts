import { NextResponse } from "next/server";

import { getEstablecerObservacionOrden } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireSession } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toOrderDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/**
 * `PATCH /api/orders/[id]` (R19.2): registra o borra la observación de
 * preparación de la orden completa. `observacion: null` la borra.
 *
 * Solo admite este campo: canal, montos y estado tienen sus propias rutas y no
 * deben poder cambiarse por aquí.
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: { observacion?: unknown };
  try {
    body = (await request.json()) as { observacion?: unknown };
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (body.observacion !== null && typeof body.observacion !== "string") {
    return badRequest("observacion debe ser texto o null");
  }

  const resultado = await getEstablecerObservacionOrden().ejecutar(
    params.id,
    body.observacion,
  );

  return respondResult(resultado, toOrderDTO);
}
