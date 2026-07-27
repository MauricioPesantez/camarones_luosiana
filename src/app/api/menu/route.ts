import { NextResponse } from "next/server";

import { Money } from "@/domain/order/Money";
import { getGestionarMenu, getMenuRepository } from "@/infrastructure/di/container";
import { badRequest } from "@/presentation/http/apiError";
import { requireAdmin, requireSession } from "@/presentation/http/apiSession";
import { respondResult } from "@/presentation/http/respond";
import { toMenuItemDTO } from "@/presentation/http/serializers";

export const runtime = "nodejs";

/** `GET /api/menu`: lista los platos (cualquier usuario autenticado, R3). */
export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    return session;
  }
  const items = await getMenuRepository().listar();
  return NextResponse.json({ items: items.map(toMenuItemDTO) });
}

interface CrearPlatoBody {
  nombre?: unknown;
  categoriaId?: unknown;
  precio?: unknown;
  fotoUrl?: unknown;
  stockDelDia?: unknown;
  disponible?: unknown;
  minutosPreparacion?: unknown;
}

/** `POST /api/menu` (R3.1): crea un plato. Solo admin. */
export async function POST(request: Request) {
  const session = await requireAdmin(request);
  if (session instanceof NextResponse) {
    return session;
  }

  let body: CrearPlatoBody;
  try {
    body = (await request.json()) as CrearPlatoBody;
  } catch {
    return badRequest("Cuerpo de la solicitud inválido");
  }

  if (
    typeof body.nombre !== "string" ||
    typeof body.categoriaId !== "string" ||
    typeof body.precio !== "number" ||
    typeof body.stockDelDia !== "number"
  ) {
    return badRequest("nombre, categoriaId, precio y stockDelDia son requeridos");
  }

  // `minutosPreparacion` es opcional (R24.1): omitirlo o mandar `null` deja el
  // plato sin tiempo definido. Cualquier otro tipo se rechaza aquí; el rango lo
  // valida el dominio.
  if (
    body.minutosPreparacion !== undefined &&
    body.minutosPreparacion !== null &&
    typeof body.minutosPreparacion !== "number"
  ) {
    return badRequest("minutosPreparacion debe ser un número o null");
  }

  const resultado = await getGestionarMenu().crear({
    nombre: body.nombre,
    categoriaId: body.categoriaId,
    precio: Money.de(body.precio),
    fotoUrl: typeof body.fotoUrl === "string" ? body.fotoUrl : null,
    stockDelDia: body.stockDelDia,
    disponible: typeof body.disponible === "boolean" ? body.disponible : true,
    minutosPreparacion: body.minutosPreparacion ?? null,
  });

  return respondResult(resultado, toMenuItemDTO, 201);
}
