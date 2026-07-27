import { NextResponse } from "next/server";

import type { AccionModificacion } from "@/application/use-cases/orders/ModificarOrdenEnCocina";
import { getModificarOrdenEnCocina } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireSession } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toModificacionOrdenDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

interface ModificarBody {
  razon?: unknown;
  acciones?: unknown;
}

/**
 * `POST /api/orders/[id]/modificar` (R22): aplica un diff de altas, bajas y
 * cambios de cantidad sobre una orden ya enviada a cocina, con razón obligatoria.
 *
 * Es un `POST` y no un `PATCH` por ítem porque el diff completo, el ajuste de
 * stock y el registro de auditoría tienen que caer en una sola transacción
 * (R22.8); trocearlo en varias peticiones haría imposible esa garantía.
 *
 * El autor sale de la sesión firmada, nunca del cuerpo (R23.6).
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: ModificarBody;
  try {
    body = (await request.json()) as ModificarBody;
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (typeof body.razon !== "string") {
    return badRequest("razon debe ser texto");
  }
  if (!Array.isArray(body.acciones)) {
    return badRequest("acciones debe ser una lista");
  }
  if (!body.acciones.every(esAccionValida)) {
    return badRequest("Alguna acción tiene una forma no reconocida");
  }

  const resultado = await getModificarOrdenEnCocina().ejecutar({
    orderId: params.id,
    actor: session,
    razon: body.razon,
    acciones: body.acciones,
  });

  return respondResult(resultado, toModificacionOrdenDTO);
}

/**
 * Comprueba la **forma** de una acción, no sus reglas: que exista el ítem, que
 * haya stock o que el estado lo permita es cosa del dominio. Aquí solo se evita
 * que un cuerpo mal formado llegue al caso de uso como `any`.
 */
function esAccionValida(valor: unknown): valor is AccionModificacion {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const a = valor as Record<string, unknown>;
  if (a.tipo === "agregar") {
    return (
      typeof a.menuItemId === "string" &&
      typeof a.cantidad === "number" &&
      (a.observacion === undefined ||
        a.observacion === null ||
        typeof a.observacion === "string")
    );
  }
  if (a.tipo === "cambiar_cantidad") {
    return typeof a.orderItemId === "string" && typeof a.cantidad === "number";
  }
  if (a.tipo === "quitar") {
    return typeof a.orderItemId === "string";
  }
  return false;
}
