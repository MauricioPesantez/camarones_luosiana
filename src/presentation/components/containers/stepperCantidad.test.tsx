// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";
import { UIProvider } from "@/presentation/components/ui";

import { OrderTakingContainer } from "./OrderTakingContainer";

/**
 * El stepper agrupa los toques en una sola petición (R5.6).
 *
 * Es la razón por la que el endpoint recibe la cantidad **absoluta** y no un
 * incremento: si cada toque enviara `+1`, agrupar sería imposible y dos
 * peticiones cruzadas descontarían stock de más. Esta prueba fija esa
 * ergonomía; sin ella, volver a "una petición por toque" no rompería nada.
 */

const ORDEN: OrderDTO = {
  id: "o1",
  numero: 7,
  canal: OrderChannel.SALON,
  estado: OrderStatus.ABIERTA,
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
      cantidad: 1,
      observacion: null,
    },
  ],
};

const MENU = [
  {
    id: "m1",
    nombre: "Ceviche",
    categoriaId: "cat-1",
    precio: 10,
    fotoUrl: null,
    stockDelDia: 20,
    disponible: true,
  },
];

interface Peticion {
  url: string;
  method: string;
  body: unknown;
}

let peticiones: Peticion[] = [];
const fetchOriginal = globalThis.fetch;

function instalarFetch() {
  globalThis.fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
    const ruta = String(url);
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      peticiones.push({
        url: ruta,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
    }
    const cuerpo = ruta.startsWith("/api/orders/active")
      ? { orders: [ORDEN] }
      : ruta.startsWith("/api/menu")
        ? { items: MENU }
        : ORDEN;
    return { ok: true, json: async () => cuerpo } as Response;
  }) as unknown as typeof fetch;
}

/** Abre la lista de activas y reabre la orden #7 para editarla. */
async function abrirOrden(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(
    await screen.findByRole("button", { name: /Órdenes activas/i }),
  );
  await usuario.click(await screen.findByRole("button", { name: /#7/ }));
}

describe("stepper de cantidad (R5.6)", () => {
  beforeEach(() => {
    peticiones = [];
    instalarFetch();
  });

  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    vi.restoreAllMocks();
  });

  it("agrupa varios toques en una sola petición con la cantidad final", async () => {
    const usuario = userEvent.setup();
    render(
      <UIProvider>
        <OrderTakingContainer />
      </UIProvider>,
    );
    await abrirOrden(usuario);

    const mas = await screen.findByRole("button", {
      name: /Agregar una unidad de Ceviche/i,
    });
    await usuario.click(mas);
    await usuario.click(mas);
    await usuario.click(mas);

    // El contador refleja los tres toques de inmediato, sin esperar al servidor.
    expect(
      (await screen.findByLabelText(/Cantidad de Ceviche/i)).textContent,
    ).toBe("4");

    await waitFor(
      () => {
        const patches = peticiones.filter((p) => p.method === "PATCH");
        expect(patches).toHaveLength(1);
        expect(patches[0].url).toBe("/api/orders/o1/items/i1");
        // Cantidad absoluta (1 + 3), no tres incrementos de +1.
        expect(patches[0].body).toEqual({ cantidad: 4 });
      },
      { timeout: 3000 },
    );
  });

  it("el − se deshabilita en 1: bajar a cero no borra la línea (R5.6)", async () => {
    const usuario = userEvent.setup();
    render(
      <UIProvider>
        <OrderTakingContainer />
      </UIProvider>,
    );
    await abrirOrden(usuario);

    const menos = await screen.findByRole("button", {
      name: /Quitar una unidad de Ceviche/i,
    });
    expect((menos as HTMLButtonElement).disabled).toBe(true);
  });
});
