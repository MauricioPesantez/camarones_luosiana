import { NextResponse } from "next/server";

import { Money } from "@/domain/order/Money";
import { OrderChannel } from "@/domain/order/OrderChannel";
import type { SolicitarAprobacionItemInput } from "@/application/use-cases/orders/SolicitarAprobacionStock";
import { getSolicitarAprobacionStock } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireSession } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toOrderDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

interface Body {
  canal?: unknown;
  mesa?: unknown;
  clienteNombre?: unknown;
  clienteDireccion?: unknown;
  clienteTelefono?: unknown;
  envio?: unknown;
  items?: unknown;
  observacion?: unknown;
}

/**
 * `POST /api/orders/solicitar-aprobacion` (R21.1, R21.2): crea una orden en
 * `PENDIENTE_APROBACION` cuando el carrito excede el stock. Mismo cuerpo que
 * `POST /api/orders`; el caso de uso rechaza con `APROBACION_NO_REQUERIDA` si en
 * realidad hay stock suficiente, y el cliente entonces crea la orden normal.
 */
export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (!esCanalValido(body.canal)) {
    return badRequest("Canal inválido");
  }
  const items = parseItems(body.items);
  if (items === null) {
    return badRequest("Ítems inválidos");
  }

  const resultado = await getSolicitarAprobacionStock().ejecutar({
    canal: body.canal,
    actor: session,
    mesa: typeof body.mesa === "number" ? body.mesa : null,
    clienteNombre:
      typeof body.clienteNombre === "string" ? body.clienteNombre : null,
    clienteDireccion:
      typeof body.clienteDireccion === "string" ? body.clienteDireccion : null,
    clienteTelefono:
      typeof body.clienteTelefono === "string" ? body.clienteTelefono : null,
    envio: typeof body.envio === "number" ? Money.de(body.envio) : undefined,
    items,
    observacion:
      typeof body.observacion === "string" ? body.observacion : null,
  });

  return respondResult(resultado, toOrderDTO, 201);
}

function esCanalValido(v: unknown): v is OrderChannel {
  return (
    typeof v === "string" &&
    (Object.values(OrderChannel) as string[]).includes(v)
  );
}

function parseItems(raw: unknown): SolicitarAprobacionItemInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    return null;
  }
  const items: SolicitarAprobacionItemInput[] = [];
  for (const linea of raw) {
    if (typeof linea !== "object" || linea === null) return null;
    const { menuItemId, cantidad, observacion } = linea as {
      menuItemId?: unknown;
      cantidad?: unknown;
      observacion?: unknown;
    };
    if (
      typeof menuItemId !== "string" ||
      menuItemId.trim() === "" ||
      typeof cantidad !== "number" ||
      !Number.isInteger(cantidad) ||
      cantidad <= 0
    ) {
      return null;
    }
    if (
      observacion !== undefined &&
      observacion !== null &&
      typeof observacion !== "string"
    ) {
      return null;
    }
    items.push({
      menuItemId,
      cantidad,
      observacion: (observacion as string | null | undefined) ?? null,
    });
  }
  return items;
}
