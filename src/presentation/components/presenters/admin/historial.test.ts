import { describe, expect, it } from "vitest";

import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrdenEventoDTO } from "@/presentation/http/dto";

import {
  etiquetaTipo,
  etiquetaValor,
  impactoTexto,
  tonoDe,
  transicionTexto,
} from "./historial";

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

describe("etiquetas y tono", () => {
  it("cada tipo del dominio tiene etiqueta y tono (mapas exhaustivos)", () => {
    // Si se agrega un tipo al enum sin mapearlo, el Record no compila; esta
    // prueba además confirma que ninguno cae en el fallback.
    for (const tipo of Object.values(OrdenEventoTipo)) {
      expect(etiquetaTipo(tipo), tipo).not.toBe(tipo);
      expect(["neutro", "avance", "dinero", "alerta"]).toContain(tonoDe(tipo));
    }
  });

  it("el cobro es dinero y la cancelación alerta", () => {
    expect(tonoDe(OrdenEventoTipo.COBRO)).toBe("dinero");
    expect(tonoDe(OrdenEventoTipo.CANCELACION)).toBe("alerta");
  });
});

describe("valores de estado", () => {
  it("traduce el enum de estado a etiqueta legible", () => {
    expect(etiquetaValor(OrderStatus.ENVIADA_A_COCINA)).toBe("En cocina");
    expect(etiquetaValor(null)).toBe(null);
  });

  it("arma la transición antes → después", () => {
    expect(
      transicionTexto(
        evento({ antes: OrderStatus.EN_PREPARACION, despues: OrderStatus.LISTA }),
      ),
    ).toBe("Preparando → Lista");
  });

  it("con un solo extremo muestra solo ese", () => {
    expect(transicionTexto(evento({ despues: OrderStatus.ABIERTA }))).toBe(
      "Abierta",
    );
    expect(transicionTexto(evento({ antes: null, despues: null }))).toBe(null);
  });
});

describe("impacto", () => {
  it("muestra el signo y omite el cero", () => {
    expect(impactoTexto(8)).toBe("+$8.00");
    expect(impactoTexto(-15)).toBe("−$15.00");
    expect(impactoTexto(0)).toBe(null);
    expect(impactoTexto(null)).toBe(null);
  });
});
