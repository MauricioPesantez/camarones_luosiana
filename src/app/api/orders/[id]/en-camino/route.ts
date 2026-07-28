import { getDespacharOrden } from "@/infrastructure/di/container";
import { ejecutarTransicion } from "@/presentation/http/orderTransition";

export const runtime = "nodejs";

/** `POST /api/orders/[id]/en-camino` (R6.4): la orden sale a reparto. */
export function POST(request: Request, { params }: { params: { id: string } }) {
  return ejecutarTransicion(request, params.id, getDespacharOrden());
}
