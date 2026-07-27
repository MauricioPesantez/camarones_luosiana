import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrderStatus } from "@/domain/order/OrderStatus";
import { cerrarCaja } from "@/presentation/api/caja";

import {
  cobrarOrden,
  enviarACocina,
  entregarOrden,
  iniciarPreparacion,
  marcarLista,
} from "./orders";

/**
 * Recorrido completo del ciclo de venta desde el cliente API (R6.9).
 *
 * La V1 tenía `EntregarOrden`, su endpoint y la arista `LISTA → ENTREGADA` en la
 * máquina de estados, pero ninguna función de cliente la invocaba: el sistema
 * compilaba y pasaba sus pruebas sin poder cobrar una sola orden. Esta prueba
 * fija el ciclo de punta a punta para que un hueco así vuelva a ser detectable.
 */

interface Llamada {
  readonly url: string;
  readonly method: string;
}

/** Sustituto de `fetch` que registra la llamada y devuelve `body` con éxito. */
function fetchQueRegistra(llamadas: Llamada[], cuerpos: readonly unknown[]) {
  let i = 0;
  return vi.fn(async (url: unknown, init?: RequestInit) => {
    llamadas.push({ url: String(url), method: init?.method ?? "GET" });
    const body = cuerpos[i++];
    return { ok: true, json: async () => body } as Response;
  });
}

const fetchOriginal = globalThis.fetch;

describe("ciclo de venta desde el cliente API", () => {
  let llamadas: Llamada[];

  beforeEach(() => {
    llamadas = [];
  });

  afterEach(() => {
    globalThis.fetch = fetchOriginal;
  });

  it("recorre ABIERTA → … → CERRADA invocando cada transición", async () => {
    const estados = [
      OrderStatus.ENVIADA_A_COCINA,
      OrderStatus.EN_PREPARACION,
      OrderStatus.LISTA,
      OrderStatus.ENTREGADA,
      OrderStatus.COBRADA,
    ];
    globalThis.fetch = fetchQueRegistra(llamadas, [
      ...estados.map((estado) => ({ id: "o1", estado })),
      { ordenesCerradas: 1 },
    ]) as unknown as typeof fetch;

    expect((await enviarACocina("o1")).estado).toBe(OrderStatus.ENVIADA_A_COCINA);
    expect((await iniciarPreparacion("o1")).estado).toBe(
      OrderStatus.EN_PREPARACION,
    );
    expect((await marcarLista("o1")).estado).toBe(OrderStatus.LISTA);
    expect((await entregarOrden("o1")).estado).toBe(OrderStatus.ENTREGADA);
    expect((await cobrarOrden("o1", "EFECTIVO")).estado).toBe(
      OrderStatus.COBRADA,
    );
    // COBRADA → CERRADA no la dispara la orden: la ejecuta el cierre de caja
    // dentro de su misma transacción (R6.6, R13.4).
    expect((await cerrarCaja(100)).ordenesCerradas).toBe(1);

    expect(llamadas).toEqual([
      { url: "/api/orders/o1/enviar-cocina", method: "POST" },
      { url: "/api/orders/o1/iniciar", method: "POST" },
      { url: "/api/orders/o1/lista", method: "POST" },
      { url: "/api/orders/o1/entregar", method: "POST" },
      { url: "/api/orders/o1/cobrar", method: "POST" },
      { url: "/api/caja/cerrar", method: "POST" },
    ]);
  });
});
