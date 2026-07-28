import { describe, expect, it } from "vitest";

import { MetodoPago } from "@/domain/order/MetodoPago";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

import {
  esCobrable,
  formatMoney,
  mensajeCobroRegistrado,
  mensajeConfirmarCobro,
  ordenesCobrables,
  ordenesPagadasEnProduccion,
  pagadaEnProduccion,
  puedeRegistrarCobro,
} from "./cobro";

function orden(
  estado: OrderStatus,
  numero: number,
  total = 0,
  canal: OrderChannel = OrderChannel.SALON,
): OrderDTO {
  return {
    id: `o${numero}`,
    numero,
    canal,
    estado,
    mesa: numero,
    clienteNombre: null,
    clienteDireccion: null,
    clienteTelefono: null,
    subtotal: total,
    envases: 0,
    envio: 0,
    total,
    creadoPorNombre: "María",
    observacion: null,
    modificada: false,
    aprobadaSinStock: false,
    minutosEstimados: null,
    enviadaACocinaEn: null,
    listaEn: null,
    pagada: false,
    faltantes: [],
    items: [],
  };
}

describe("cobrables", () => {
  it("salón cobra en LISTA; ya no pasa por ENTREGADA (R9.2)", () => {
    expect(esCobrable(orden(OrderStatus.LISTA, 1))).toBe(true);
    expect(esCobrable(orden(OrderStatus.EN_PREPARACION, 1))).toBe(false);
    expect(esCobrable(orden(OrderStatus.COBRADA, 1))).toBe(false);
  });

  it("delivery y retirar cobran desde que la orden entra a cocina (R9.6)", () => {
    for (const canal of [OrderChannel.DELIVERY, OrderChannel.RETIRAR]) {
      expect(
        esCobrable(orden(OrderStatus.ENVIADA_A_COCINA, 1, 0, canal)),
        canal,
      ).toBe(true);
      expect(esCobrable(orden(OrderStatus.ENTREGADA, 1, 0, canal)), canal).toBe(
        true,
      );
    }
    expect(
      esCobrable(orden(OrderStatus.EN_CAMINO, 1, 0, OrderChannel.DELIVERY)),
    ).toBe(true);
  });

  it("una orden ya pagada no vuelve a la lista de cobrables (R9.6)", () => {
    const pagada = {
      ...orden(OrderStatus.EN_PREPARACION, 1, 0, OrderChannel.DELIVERY),
      pagada: true,
    };
    expect(esCobrable(pagada)).toBe(false);
    // Pero sí aparece aparte, para que el cajero sepa que sigue produciéndose.
    expect(pagadaEnProduccion(pagada)).toBe(true);
    expect(
      ordenesPagadasEnProduccion([pagada]).map((o) => o.numero),
    ).toEqual([1]);
  });

  it("ordenesCobrables filtra y ordena por número", () => {
    const cobrables = ordenesCobrables([
      orden(OrderStatus.LISTA, 8),
      orden(OrderStatus.EN_PREPARACION, 3),
      orden(OrderStatus.LISTA, 2),
    ]);
    expect(cobrables.map((o) => o.numero)).toEqual([2, 8]);
  });
});

describe("formato y mensajes", () => {
  it("formatMoney con dos decimales", () => {
    expect(formatMoney(12.5)).toBe("$12.50");
    expect(formatMoney(0)).toBe("$0.00");
  });

  it("mensaje de confirmación incluye monto y método (R9.4)", () => {
    expect(mensajeConfirmarCobro(12.5, MetodoPago.EFECTIVO)).toBe(
      "¿Registrar el cobro de $12.50 en Efectivo?",
    );
    expect(mensajeConfirmarCobro(30, MetodoPago.TRANSFERENCIA)).toBe(
      "¿Registrar el cobro de $30.00 en Transferencia?",
    );
  });

  it("toast de cobro registrado usa el número (R9.4)", () => {
    expect(mensajeCobroRegistrado(42)).toBe("Cobro registrado · orden #42");
  });
});

describe("puedeRegistrarCobro", () => {
  const entregada = orden(OrderStatus.LISTA, 1, 20);

  it("efectivo no requiere comprobante", () => {
    expect(puedeRegistrarCobro(entregada, MetodoPago.EFECTIVO, false)).toBe(true);
  });

  it("transferencia requiere comprobante (R9.3)", () => {
    expect(puedeRegistrarCobro(entregada, MetodoPago.TRANSFERENCIA, false)).toBe(
      false,
    );
    expect(puedeRegistrarCobro(entregada, MetodoPago.TRANSFERENCIA, true)).toBe(
      true,
    );
  });

  it("sin orden o no cobrable es falso", () => {
    expect(puedeRegistrarCobro(null, MetodoPago.EFECTIVO, false)).toBe(false);
    expect(
      puedeRegistrarCobro(
        orden(OrderStatus.EN_PREPARACION, 1),
        MetodoPago.EFECTIVO,
        false,
      ),
    ).toBe(false);
  });
});
