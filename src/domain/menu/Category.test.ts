import { describe, it, expect } from "vitest";
import { Category } from "./Category";
import { DomainError } from "../shared/DomainError";

describe("Category", () => {
  it("crea una categoría válida y recorta el nombre", () => {
    const cat = Category.crear({ id: "cat-1", nombre: "  Ceviches  " });
    expect(cat.id).toBe("cat-1");
    expect(cat.nombre).toBe("Ceviches");
  });

  it("rechaza nombre vacío", () => {
    expect(() => Category.crear({ id: "cat-1", nombre: "   " })).toThrow(
      DomainError,
    );
  });

  it("renombra exigiendo nombre no vacío", () => {
    const cat = Category.crear({ id: "cat-1", nombre: "Bebidas" });
    cat.renombrar("Bebidas frías");
    expect(cat.nombre).toBe("Bebidas frías");
    expect(() => cat.renombrar("  ")).toThrow(DomainError);
  });

  it("el orden por defecto es 0 y admite reordenar (R3.8)", () => {
    const cat = Category.crear({ id: "cat-1", nombre: "Bebidas" });
    expect(cat.orden).toBe(0);
    cat.reordenar(3);
    expect(cat.orden).toBe(3);
  });

  it("rechaza un orden negativo o no entero", () => {
    expect(() =>
      Category.crear({ id: "cat-1", nombre: "Bebidas", orden: -1 }),
    ).toThrow(DomainError);
    expect(() =>
      Category.crear({ id: "cat-1", nombre: "Bebidas", orden: 1.5 }),
    ).toThrow(DomainError);
    const cat = Category.crear({ id: "cat-1", nombre: "Bebidas" });
    expect(() => cat.reordenar(-2)).toThrow(DomainError);
  });
});
