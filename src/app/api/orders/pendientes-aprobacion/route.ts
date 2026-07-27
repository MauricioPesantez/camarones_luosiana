import { NextResponse } from "next/server";

import { getOrderRepository } from "@/infrastructure/di/container";
import { requireAdmin } from "@/presentation/http/apiSession";
import { toOrderDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/**
 * `GET /api/orders/pendientes-aprobacion` (R21.3): órdenes en espera de
 * aprobación. Solo admin (`requireAdmin` → 401/403); defensa en profundidad
 * sobre el middleware.
 */
export async function GET(request: Request) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  const ordenes = await getOrderRepository().pendientesAprobacion();
  return NextResponse.json({ orders: ordenes.map(toOrderDTO) });
}
