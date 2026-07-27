import { NextResponse } from "next/server";

import { getRechazarOrdenSinStock } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireAdmin } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toOrderDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/**
 * `POST /api/orders/[id]/rechazar` (R21.5): rechaza una orden sin stock, que
 * pasa a `CANCELADA` sin tocar el stock. Solo admin (`requireAdmin`); el caso de
 * uso lo revalida (R21.6). Cuerpo: `{ razon }`.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let razon: string;
  try {
    const body = (await request.json()) as { razon?: unknown };
    if (typeof body.razon !== "string") {
      return badRequest("razon es requerida");
    }
    razon = body.razon;
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  const resultado = await getRechazarOrdenSinStock().ejecutar({
    orderId: params.id,
    actor: session,
    razon,
  });

  return respondResult(resultado, toOrderDTO);
}
