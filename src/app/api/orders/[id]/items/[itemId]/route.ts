import { NextResponse } from "next/server";

import {
  getCambiarItemDeOrden,
  getQuitarItem,
} from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireSession } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toOrderDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

interface CambiarItemBody {
  cantidad?: unknown;
  observacion?: unknown;
}

/**
 * `PATCH /api/orders/[id]/items/[itemId]` (R5.6, R5.8, R19.1): cambia la
 * cantidad y/o la observación de una línea.
 *
 * `cantidad` es **absoluta**, no un incremento: así el stepper de la interfaz
 * puede agrupar varios toques en una sola petición sin que dos respuestas fuera
 * de orden descuenten stock dos veces. El delta lo calcula el caso de uso.
 * `observacion: null` la borra; ausente la deja como está.
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string; itemId: string } },
) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: CambiarItemBody;
  try {
    body = (await request.json()) as CambiarItemBody;
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (body.cantidad !== undefined && typeof body.cantidad !== "number") {
    return badRequest("cantidad debe ser un número");
  }
  if (
    body.observacion !== undefined &&
    body.observacion !== null &&
    typeof body.observacion !== "string"
  ) {
    return badRequest("observacion debe ser texto o null");
  }

  const resultado = await getCambiarItemDeOrden().ejecutar({
    orderId: params.id,
    actor: session,
    orderItemId: params.itemId,
    cantidad: body.cantidad as number | undefined,
    observacion: body.observacion as string | null | undefined,
  });

  return respondResult(resultado, toOrderDTO);
}

/**
 * `DELETE /api/orders/[id]/items/[itemId]` (R5.1, R5.2): quita un ítem y
 * restaura el stock (transaccional en el caso de uso).
 */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string; itemId: string } },
) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }

  const resultado = await getQuitarItem().ejecutar({
    orderId: params.id,
    actor: session,
    orderItemId: params.itemId,
  });

  return respondResult(resultado, toOrderDTO);
}
