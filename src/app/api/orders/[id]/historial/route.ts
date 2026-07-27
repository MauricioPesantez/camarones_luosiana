import { NextResponse } from "next/server";

import { getOrdenEventoRepository } from "@/infrastructure/di/container";
import { requireAdmin } from "@/presentation/http/apiSession";
import { toOrdenEventoDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/**
 * `GET /api/orders/[id]/historial` (R23.3, R23.4): línea de tiempo de la orden.
 *
 * Solo admin. `requireAdmin` responde 401 sin sesión y 403 sin rol admin, así
 * que la autorización se hace cumplir aquí y no depende solo del middleware
 * (defensa en profundidad, Property 8). Solo lee: el historial es inmutable.
 */
export async function GET(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  const eventos = await getOrdenEventoRepository().listarPorOrden(params.id);
  return NextResponse.json({ eventos: eventos.map(toOrdenEventoDTO) });
}
