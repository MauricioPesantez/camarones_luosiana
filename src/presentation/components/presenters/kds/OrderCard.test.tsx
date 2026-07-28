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
 * Las indicaciones de preparación (R19.3, R19.4), la marca de orden modificada
 * (R22.4) y el semáforo de tiempo (R24.3, R24.4) solo sirven si llegan a la
 * pantalla: una observación guardada que el cocinero nunca lee, o un estimado
 * que nadie pinta, es el modo de fallo que hundió la V1.
 */

const AHORA = new Date("2026-07-27T19:00:00.000Z");

/** Instante `minutos` antes de `AHORA`, en el formato del DTO. */
function haceMinutos(minutos: number): string {
  return new Date(AHORA.getTime() - minutos * 60_000).toISOString();
}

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
    creadoPorNombre: "María",
    observacion: null,
    modificada: false,
    aprobadaSinStock: false,
    minutosEstimados: null,
    enviadaACocinaEn: null,
    listaEn: null,
    pagada: false,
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
    <OrderCard
      order={order}
      ahora={AHORA}
      onIniciar={vi.fn()}
      onMarcarLista={vi.fn()}
    />,
  );
}

describe("OrderCard del KDS", () => {
  it("muestra canal, mesa y mesero con jerarquía legible a distancia", () => {
    pintar(orden({ mesa: 8, creadoPorNombre: "María" }));

    expect(screen.getByTestId("canal").textContent).toBe("Salón");
    expect(screen.getByTestId("referencia-orden").textContent).toBe("Mesa 8");
    expect(screen.getByTestId("mesero").textContent).toBe("Mesero: María");
    expect(screen.getByTestId("referencia-orden").className).toContain("text-3xl");
  });

  it("muestra el cliente como referencia en pedidos externos", () => {
    pintar(
      orden({
        canal: OrderChannel.DELIVERY,
        mesa: null,
        clienteNombre: "Ana",
      }),
    );

    expect(screen.getByTestId("canal").textContent).toBe("Delivery");
    expect(screen.getByTestId("referencia-orden").textContent).toBe("Ana");
  });

  it("mantiene los ítems en tipografía grande", () => {
    pintar(orden());
    expect(screen.getByTestId("orden-item").textContent).toMatch(/2×Ceviche/);
    expect(screen.getByTestId("orden-item").innerHTML).toContain("text-2xl");
  });

  it("muestra la indicación de toda la orden (R19.2, R19.4)", () => {
    pintar(orden({ observacion: "Todo sin picante" }));

    const observacion = screen.getByTestId("observacion-orden");
    expect(observacion.textContent).toContain("Todo sin picante");
    expect(observacion.innerHTML).toContain("text-2xl");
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

    const nota = screen.getByTestId("observacion-item");
    expect(nota.textContent).toBe("Nota: Sin cebolla");
    expect(nota.className).toContain("text-xl");
  });

  it("no pinta bloques vacíos cuando no hay indicaciones", () => {
    pintar(orden());
    expect(screen.queryByTestId("observacion-orden")).toBeNull();
  });

  it("destaca una orden modificada para que cocina relea los ítems (R22.4)", () => {
    pintar(orden({ modificada: true }));

    const marca = screen.getByTestId("orden-modificada");
    expect(marca.textContent).toMatch(/Modificada/i);
    expect(marca.className).toContain("text-lg");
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

  it("marca la orden ya pagada para que cocina no la retenga (R9.7)", () => {
    // El cobro anticipado de delivery deja la orden en producción con el dinero
    // dentro; sin esta marca cocina la aguantaría esperando al cajero.
    pintar(orden({ canal: OrderChannel.DELIVERY, pagada: true }));

    const marca = screen.getByTestId("orden-pagada");
    expect(marca.textContent).toBe("Pagada");
    // Contorno, no relleno: el verde relleno ya es "A tiempo" en esta tarjeta.
    expect(marca.className).toContain("border-success");
    expect(marca.className).not.toContain("bg-success");
  });

  it("una orden sin cobrar no lleva la marca de pagada", () => {
    pintar(orden());
    expect(screen.queryByTestId("orden-pagada")).toBeNull();
  });

  it("una orden normal no lleva la marca de aprobada sin stock", () => {
    pintar(orden());
    expect(screen.queryByTestId("orden-aprobada-sin-stock")).toBeNull();
  });

  describe("semáforo de tiempo (R24.3, R24.4)", () => {
    it("muestra los minutos transcurridos contra el estimado", () => {
      pintar(
        orden({ minutosEstimados: 20, enviadaACocinaEn: haceMinutos(12) }),
      );

      expect(screen.getByTestId("urgencia-minutos").textContent).toBe(
        "12 / 20 min",
      );
    });

    it("pinta la barra de progreso con el porcentaje consumido", () => {
      pintar(
        orden({ minutosEstimados: 20, enviadaACocinaEn: haceMinutos(12) }),
      );

      const barra = screen.getByRole("progressbar");
      expect(barra.getAttribute("aria-valuenow")).toBe("60");
    });

    it("recorta la barra al 100 % cuando la orden se pasó del estimado", () => {
      pintar(
        orden({ minutosEstimados: 20, enviadaACocinaEn: haceMinutos(60) }),
      );

      expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
        "100",
      );
      // El texto sigue diciendo la verdad: 60 de 20 minutos.
      expect(screen.getByTestId("urgencia-minutos").textContent).toBe(
        "60 / 20 min",
      );
    });

    it("el anuncio no recorta el exceso aunque la barra sí", () => {
      // Con `aria-valuetext` también recortado, una orden al triple de su
      // estimado se anunciaba igual que una que acaba de agotarlo.
      pintar(
        orden({ minutosEstimados: 20, enviadaACocinaEn: haceMinutos(60) }),
      );

      expect(
        screen.getByRole("progressbar").getAttribute("aria-valuetext"),
      ).toBe("300 % · Retrasada");
    });

    it("el nivel llega con etiqueta, no solo con color", () => {
      // Cocina lee la pantalla a distancia y con reflejos; el tono por sí solo
      // no es un canal fiable (ni accesible).
      pintar(orden({ minutosEstimados: 20, enviadaACocinaEn: haceMinutos(30) }));

      const nivel = screen.getByTestId("urgencia-nivel");
      expect(nivel.getAttribute("data-nivel")).toBe("RETRASADA");
      expect(nivel.textContent).toBe("Retrasada");
    });

    it("cada nivel se distingue en la tarjeta", () => {
      const casos: [number, string][] = [
        [5, "A_TIEMPO"],
        [13, "PROXIMA"],
        [19, "URGENTE"],
        [40, "RETRASADA"],
      ];
      for (const [transcurridos, esperado] of casos) {
        const { unmount } = render(
          <OrderCard
            order={orden({
              minutosEstimados: 20,
              enviadaACocinaEn: haceMinutos(transcurridos),
            })}
            ahora={AHORA}
            onIniciar={vi.fn()}
            onMarcarLista={vi.fn()}
          />,
        );
        expect(
          screen.getByTestId("urgencia-nivel").getAttribute("data-nivel"),
          `${transcurridos} min`,
        ).toBe(esperado);
        unmount();
      }
    });

    it("una orden sin cronómetro no pinta semáforo alguno", () => {
      pintar(orden());
      expect(screen.queryByTestId("urgencia")).toBeNull();
      expect(screen.queryByRole("progressbar")).toBeNull();
    });
  });
});
