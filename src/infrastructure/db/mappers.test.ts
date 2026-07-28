import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";

import { toOrderDomain, type OrderRowWithItems } from "./mappers";

function filaOrden(
  overrides: Partial<OrderRowWithItems> = {},
): OrderRowWithItems {
  return {
    id: "o1",
    numero: 1,
    canal: OrderChannel.SALON,
    estado: OrderStatus.EN_PREPARACION,
    mesa: 3,
    clienteNombre: null,
    clienteDireccion: null,
    clienteTelefono: null,
    envio: new Prisma.Decimal(0),
    envases: new Prisma.Decimal(0),
    subtotal: new Prisma.Decimal(10),
    total: new Prisma.Decimal(10),
    metodoPago: null,
    comprobanteUrl: null,
    observacion: null,
    modificada: false,
    aprobadaSinStock: false,
    faltantes: null,
    minutosEstimados: 20,
    enviadaACocinaEn: new Date("2026-07-27T19:00:00.000Z"),
    listaEn: null,
    creadoPorId: "u1",
    createdAt: new Date("2026-07-27T18:59:00.000Z"),
    updatedAt: new Date("2026-07-27T19:00:00.000Z"),
    items: [],
    ...overrides,
  };
}

describe("toOrderDomain", () => {
  it("enriquece la orden con el nombre del creador incluido por Prisma", () => {
    const order = toOrderDomain(
      filaOrden({ creadoPor: { nombre: "María" } }),
    );

    expect(order.creadoPorId).toBe("u1");
    expect(order.creadoPorNombre).toBe("María");
  });

  it("tolera adaptadores que no incluyen la relación de usuario", () => {
    const order = toOrderDomain(filaOrden());
    expect(order.creadoPorNombre).toBeNull();
  });
});
