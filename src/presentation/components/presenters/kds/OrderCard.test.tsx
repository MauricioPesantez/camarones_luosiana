// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

import { OrderCard } from "./OrderCard";

/**
 * Lo que cocina tiene que **ver**, no lo que la orden guarda.
 *
 * Las indicaciones de preparación (R19.3, R19.4) y la marca de orden modificada
 * (R22.4) solo sirven si llegan a la pantalla: una observación guardada que el
 * cocinero nunca lee es el modo de fallo que hundió la V1.
 */

function orden(overrides: Partial<OrderDTO> = {}): OrderDTO {
  return {
    id: "o1",
    numero: 7,
    canal: OrderChannel.SALON,
    estado: OrderStatus.EN_PREPARACION,
    mesa: 3,
    clienteNombre: null,
    clienteDireccion: null,
    clienteTelefono: null,
    subtotal: 10,
    envases: 0,
    envio: 0,
    total: 10,
    observacion: null,
    modificada: false,
    aprobadaSinStock: false,
    faltantes: [],
    items: [
      {
        id: "i1",
        menuItemId: "m1",
        nombrePlato: "Ceviche",
        precioUnit: 10,
        cantidad: 2,
        observacion: null,
      },
    ],
    ...overrides,
  };
}

function pintar(order: OrderDTO) {
  render(
    <OrderCard order={order} onIniciar={vi.fn()} onMarcarLista={vi.fn()} />,
  );
}

describe("OrderCard del KDS", () => {
  it("muestra la indicación de toda la orden (R19.2, R19.4)", () => {
    pintar(orden({ observacion: "Todo sin picante" }));

    expect(screen.getByTestId("observacion-orden").textContent).toBe(
      "Todo sin picante",
    );
  });

  it("muestra la indicación de cada línea junto a su plato (R19.1, R19.3)", () => {
    pintar(
      orden({
        items: [
          {
            id: "i1",
            menuItemId: "m1",
            nombrePlato: "Ceviche",
            precioUnit: 10,
            cantidad: 2,
            observacion: "Sin cebolla",
          },
        ],
      }),
    );

    expect(screen.getByText("Sin cebolla")).not.toBeNull();
  });

  it("no pinta bloques vacíos cuando no hay indicaciones", () => {
    pintar(orden());
    expect(screen.queryByTestId("observacion-orden")).toBeNull();
  });

  it("destaca una orden modificada para que cocina relea los ítems (R22.4)", () => {
    pintar(orden({ modificada: true }));

    expect(screen.getByTestId("orden-modificada").textContent).toMatch(
      /Modificada/i,
    );
  });

  it("una orden intacta no lleva la marca de modificada", () => {
    pintar(orden());
    expect(screen.queryByTestId("orden-modificada")).toBeNull();
  });

  it("marca la orden aprobada sin stock para que cocina prepare lo disponible (R21.7)", () => {
    pintar(orden({ aprobadaSinStock: true }));
    expect(
      screen.getByTestId("orden-aprobada-sin-stock").textContent,
    ).toMatch(/Aprobada sin stock/i);
  });

  it("una orden normal no lleva la marca de aprobada sin stock", () => {
    pintar(orden());
    expect(screen.queryByTestId("orden-aprobada-sin-stock")).toBeNull();
  });
});
