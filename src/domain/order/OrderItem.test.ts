import { describe, it, expect } from "vitest";
import { OrderItem } from "./OrderItem";
import { Money } from "./Money";
import { DomainError } from "../shared/DomainError";

function crearItem(overrides: Partial<Parameters<typeof OrderItem.crear>[0]> = {}) {
  return OrderItem.crear({
    id: "oi-1",
    menuItemId: "mi-1",
    nombrePlato: "Ceviche de camarón",
    precioUnit: Money.de(8.5),
    cantidad: 2,
    ...overrides,
  });
}

describe("OrderItem", () => {
  describe("creación", () => {
    it("crea un ítem válido con su snapshot de nombre y precio", () => {
      const item = crearItem();
      expect(item.id).toBe("oi-1");
      expect(item.menuItemId).toBe("mi-1");
      expect(item.nombrePlato).toBe("Ceviche de camarón");
      expect(item.precioUnit.toDecimal()).toBe(8.5);
      expect(item.cantidad).toBe(2);
    });

    it("recorta el nombre del plato y rechaza nombres vacíos", () => {
      expect(crearItem({ nombrePlato: "  Encebollado  " }).nombrePlato).toBe(
        "Encebollado",
      );
      expect(() => crearItem({ nombrePlato: "   " })).toThrow(DomainError);
    });

    it("rechaza precio unitario negativo", () => {
      expect(() => crearItem({ precioUnit: Money.de(-1) })).toThrow(DomainError);
    });

    it("rechaza cantidad no entera o menor o igual a cero", () => {
      expect(() => crearItem({ cantidad: 0 })).toThrow(DomainError);
      expect(() => crearItem({ cantidad: -1 })).toThrow(DomainError);
      expect(() => crearItem({ cantidad: 1.5 })).toThrow(DomainError);
    });
  });

  describe("importe de la línea", () => {
    it("calcula precioUnit × cantidad", () => {
      expect(crearItem({ precioUnit: Money.de(8.5), cantidad: 3 }).importe().toDecimal()).toBe(
        25.5,
      );
    });
  });

  describe("cambiarCantidad", () => {
    it("actualiza la cantidad validando entero positivo", () => {
      const item = crearItem({ cantidad: 1 });
      item.cambiarCantidad(4);
      expect(item.cantidad).toBe(4);
      expect(() => item.cambiarCantidad(0)).toThrow(DomainError);
    });
  });
});

describe("OrderItem · observación de preparación (R19.1, R19.6)", () => {
  const base = {
    id: "oi-1",
    menuItemId: "mi-1",
    nombrePlato: "Ceviche",
    precioUnit: Money.de(5),
    cantidad: 1,
  };

  it("sin observación queda en null", () => {
    expect(OrderItem.crear(base).observacion).toBeNull();
    expect(OrderItem.crear({ ...base, observacion: "  " }).observacion).toBeNull();
  });

  it("recorta el texto y lo conserva", () => {
    const item = OrderItem.crear({ ...base, observacion: "  Sin cebolla  " });
    expect(item.observacion).toBe("Sin cebolla");
  });

  it("rechaza más de 200 caracteres (R19.6)", () => {
    expect(() =>
      OrderItem.crear({ ...base, observacion: "x".repeat(201) }),
    ).toThrow(DomainError);
    // El límite exacto sí se admite.
    expect(
      OrderItem.crear({ ...base, observacion: "x".repeat(200) }).observacion,
    ).toHaveLength(200);
  });

  it("cambiarObservacion la registra y la borra con null", () => {
    const item = OrderItem.crear(base);
    item.cambiarObservacion("Bien cocido");
    expect(item.observacion).toBe("Bien cocido");
    item.cambiarObservacion(null);
    expect(item.observacion).toBeNull();
  });

  it("fusionableCon exige mismo plato y misma observación (R5.7)", () => {
    const item = OrderItem.crear({ ...base, observacion: "Sin cebolla" });
    expect(item.fusionableCon("mi-1", "Sin cebolla")).toBe(true);
    // Normaliza antes de comparar.
    expect(item.fusionableCon("mi-1", "  Sin cebolla ")).toBe(true);
    expect(item.fusionableCon("mi-1", null)).toBe(false);
    expect(item.fusionableCon("mi-2", "Sin cebolla")).toBe(false);

    const sinNota = OrderItem.crear(base);
    expect(sinNota.fusionableCon("mi-1", null)).toBe(true);
    expect(sinNota.fusionableCon("mi-1", "   ")).toBe(true);
  });
});
