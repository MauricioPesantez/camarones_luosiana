import { describe, expect, it } from "vitest";

import { OrderStatus } from "@/domain/order/OrderStatus";

import { clasesTono, etiquetaEstado, tonoEstado } from "./estadoOrden";

const ESTADOS = Object.values(OrderStatus);

describe("etiquetaEstado (R17.9)", () => {
  it("traduce cada estado a una etiqueta legible en español", () => {
    expect(etiquetaEstado(OrderStatus.ABIERTA)).toBe("Abierta");
    expect(etiquetaEstado(OrderStatus.ENVIADA_A_COCINA)).toBe("En cocina");
    expect(etiquetaEstado(OrderStatus.EN_PREPARACION)).toBe("Preparando");
    expect(etiquetaEstado(OrderStatus.LISTA)).toBe("Lista");
    expect(etiquetaEstado(OrderStatus.EN_CAMINO)).toBe("En camino");
    expect(etiquetaEstado(OrderStatus.ENTREGADA)).toBe("Entregada");
    expect(etiquetaEstado(OrderStatus.COBRADA)).toBe("Cobrada");
    expect(etiquetaEstado(OrderStatus.CERRADA)).toBe("Cerrada");
    expect(etiquetaEstado(OrderStatus.CANCELADA)).toBe("Cancelada");
  });

  it("ninguna etiqueta filtra el identificador interno (R17.9)", () => {
    for (const estado of ESTADOS) {
      const etiqueta = etiquetaEstado(estado);
      expect(etiqueta, `${estado} sin etiqueta`).toBeTruthy();
      // Ni el enum crudo ni su forma con guiones bajos deben aparecer.
      expect(etiqueta).not.toBe(estado);
      expect(etiqueta).not.toContain("_");
      expect(etiqueta).not.toMatch(/^[A-Z_]+$/);
    }
  });

  it("las etiquetas son distinguibles entre sí", () => {
    const etiquetas = ESTADOS.map(etiquetaEstado);
    expect(new Set(etiquetas).size).toBe(ESTADOS.length);
  });
});

describe("tonoEstado", () => {
  it("EN_CAMINO tiene tono propio, fuera del semáforo de urgencia (R6.4)", () => {
    // Ni `cerrado` —falta lo más importante para el cliente— ni `atencion`:
    // nadie en el local puede hacer nada por el pedido mientras va en la moto.
    expect(tonoEstado(OrderStatus.EN_CAMINO)).toBe("transito");
    expect(clasesTono("transito")).toContain("bg-transito");
    expect(clasesTono("transito")).toContain("text-transito-foreground");
  });

  it("marca como atención los estados que esperan una acción", () => {
    expect(tonoEstado(OrderStatus.ENVIADA_A_COCINA)).toBe("atencion");
    expect(tonoEstado(OrderStatus.LISTA)).toBe("atencion");
  });

  it("agrupa los estados finales y distingue la cancelación", () => {
    expect(tonoEstado(OrderStatus.ENTREGADA)).toBe("cerrado");
    expect(tonoEstado(OrderStatus.COBRADA)).toBe("cerrado");
    expect(tonoEstado(OrderStatus.CERRADA)).toBe("cerrado");
    expect(tonoEstado(OrderStatus.CANCELADA)).toBe("anulado");
  });

  it("todo estado tiene tono y todo tono tiene clases con tokens (R17.8)", () => {
    for (const estado of ESTADOS) {
      const clases = clasesTono(tonoEstado(estado));
      expect(clases, `${estado} sin clases`).toBeTruthy();
      // Sin literales de color: ni hexadecimales ni rgb()/hsl() sueltos.
      expect(clases).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(clases).not.toMatch(/\b(rgb|hsl)a?\(/i);
    }
  });
});
