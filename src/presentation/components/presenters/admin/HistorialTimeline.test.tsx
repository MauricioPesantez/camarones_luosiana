// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrdenEventoDTO } from "@/presentation/http/dto";

import { HistorialTimeline } from "./HistorialTimeline";

function evento(overrides: Partial<OrdenEventoDTO> = {}): OrdenEventoDTO {
  return {
    id: "e1",
    tipo: OrdenEventoTipo.CAMBIO_ESTADO,
    usuarioId: "u1",
    rol: "MESERO",
    descripcion: "Enviada a cocina",
    itemAfectado: null,
    antes: null,
    despues: null,
    razon: null,
    impacto: null,
    timestamp: "2026-07-23T12:00:00.000Z",
    ...overrides,
  };
}

describe("HistorialTimeline", () => {
  it("avisa cuando no hay eventos", () => {
    render(<HistorialTimeline eventos={[]} />);
    expect(screen.getByText(/todavía no tiene eventos/i)).not.toBeNull();
  });

  it("pinta la descripción, el autor y la transición de cada evento (R23.2)", () => {
    render(
      <HistorialTimeline
        eventos={[
          evento({
            descripcion: "Enviada a cocina",
            antes: OrderStatus.ABIERTA,
            despues: OrderStatus.ENVIADA_A_COCINA,
          }),
        ]}
      />,
    );

    expect(screen.getByText("Enviada a cocina")).not.toBeNull();
    expect(screen.getByText("Abierta → En cocina")).not.toBeNull();
    // Autor: rol y usuario, derivados de la sesión (R23.6).
    expect(screen.getByText(/MESERO · u1/)).not.toBeNull();
  });

  it("muestra la razón y el impacto cuando el evento los trae (R23.2)", () => {
    render(
      <HistorialTimeline
        eventos={[
          evento({
            tipo: OrdenEventoTipo.MODIFICACION,
            descripcion: "Orden modificada en cocina (1 cambio)",
            razon: "El cliente pidió otro plato",
            impacto: 8,
          }),
        ]}
      />,
    );

    expect(screen.getByText("El cliente pidió otro plato")).not.toBeNull();
    expect(screen.getByText("+$8.00")).not.toBeNull();
  });

  it("no muestra impacto cuando es nulo o cero", () => {
    render(<HistorialTimeline eventos={[evento({ impacto: 0 })]} />);
    expect(screen.queryByText(/\$/)).toBeNull();
  });
});
