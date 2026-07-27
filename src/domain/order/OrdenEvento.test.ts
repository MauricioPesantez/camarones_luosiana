import { describe, expect, it } from "vitest";

import { DomainError } from "../shared/DomainError";
import { Money } from "./Money";
import { OrdenEvento } from "./OrdenEvento";
import { OrdenEventoTipo } from "./OrdenEventoTipo";

function props(overrides: Partial<Parameters<typeof OrdenEvento.crear>[0]> = {}) {
  return {
    id: "e1",
    orderId: "o1",
    tipo: OrdenEventoTipo.CAMBIO_ESTADO,
    usuarioId: "u1",
    rol: "MESERO",
    descripcion: "Enviada a cocina",
    timestamp: new Date("2026-07-23T12:00:00.000Z"),
    ...overrides,
  };
}

describe("OrdenEvento", () => {
  it("crea un evento con sus campos y normaliza los opcionales vacíos a null", () => {
    const evento = OrdenEvento.crear(
      props({ itemAfectado: "  ", antes: "", razon: "   " }),
    );

    expect(evento.tipo).toBe(OrdenEventoTipo.CAMBIO_ESTADO);
    expect(evento.itemAfectado).toBe(null);
    expect(evento.antes).toBe(null);
    expect(evento.razon).toBe(null);
    expect(evento.impacto).toBe(null);
  });

  it("conserva el impacto económico cuando se pasa (R23.2)", () => {
    const evento = OrdenEvento.crear(props({ impacto: Money.de(8) }));
    expect(evento.impacto?.toDecimal()).toBe(8);
  });

  it.each([
    ["id", { id: "" }, "ORDEN_EVENTO_ID_VACIO"],
    ["orderId", { orderId: "  " }, "ORDEN_EVENTO_ORDEN_VACIA"],
    ["usuarioId", { usuarioId: "" }, "ORDEN_EVENTO_USUARIO_VACIO"],
    ["descripcion", { descripcion: "  " }, "ORDEN_EVENTO_DESCRIPCION_VACIA"],
  ])("exige %s no vacío", (_campo, override, code) => {
    try {
      OrdenEvento.crear(props(override));
      throw new Error("debió lanzar");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe(code);
    }
  });

  it("no expone ningún mutador: es inmutable (R23.5)", () => {
    const evento = OrdenEvento.crear(props());
    const metodos = Object.getOwnPropertyNames(
      Object.getPrototypeOf(evento),
    ).filter((n) => n !== "constructor");
    // Solo getters de datos; ningún método que cambie el estado.
    expect(metodos).toEqual([]);
  });
});
