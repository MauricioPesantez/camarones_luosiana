import { describe, expect, it } from "vitest";

import type { CategoryDTO, MenuItemDTO } from "@/presentation/http/dto";

import {
  PLATO_DRAFT_VACIO,
  draftAPayload,
  etiquetaDisponibilidad,
  idsTrasMover,
  itemADraft,
  mensajeConfirmarEliminar,
  mensajeConfirmarEliminarCategoria,
  nombreCategoriaValido,
  nombreDeCategoria,
  platoDraftValido,
} from "./menu";

const item: MenuItemDTO = {
  id: "m1",
  nombre: "Ceviche",
  categoriaId: "cat-1",
  precio: 8.5,
  fotoUrl: null,
  stockDelDia: 10,
  disponible: true,
};

describe("etiquetaDisponibilidad", () => {
  it("Disponible con stock y disponible", () => {
    expect(etiquetaDisponibilidad(item)).toBe("Disponible");
  });

  it("Agotado cuando stock 0 aunque disponible", () => {
    expect(etiquetaDisponibilidad({ ...item, stockDelDia: 0 })).toBe("Agotado");
  });

  it("No disponible cuando forzado", () => {
    expect(etiquetaDisponibilidad({ ...item, disponible: false })).toBe(
      "No disponible",
    );
  });
});

describe("platoDraftValido", () => {
  it("rechaza el borrador vacío", () => {
    expect(platoDraftValido(PLATO_DRAFT_VACIO)).toBe(false);
  });

  it("acepta un borrador completo", () => {
    expect(
      platoDraftValido({
        nombre: "Ceviche",
        categoriaId: "cat-1",
        precio: "8.5",
        stockDelDia: "10",
        fotoUrl: "",
      }),
    ).toBe(true);
  });

  it("rechaza precio no positivo y stock negativo", () => {
    const base = {
      nombre: "X",
      categoriaId: "c",
      precio: "0",
      stockDelDia: "5",
      fotoUrl: "",
    };
    expect(platoDraftValido(base)).toBe(false);
    expect(platoDraftValido({ ...base, precio: "5", stockDelDia: "-1" })).toBe(
      false,
    );
  });

  it("acepta stock 0 (agotado pero válido)", () => {
    expect(
      platoDraftValido({
        nombre: "X",
        categoriaId: "c",
        precio: "5",
        stockDelDia: "0",
        fotoUrl: "",
      }),
    ).toBe(true);
  });
});

describe("draftAPayload / itemADraft", () => {
  it("convierte texto a números y vacío de foto a null", () => {
    expect(
      draftAPayload({
        nombre: " Ceviche ",
        categoriaId: " cat-1 ",
        precio: "8.5",
        stockDelDia: "10",
        fotoUrl: "  ",
      }),
    ).toEqual({
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: 8.5,
      stockDelDia: 10,
      fotoUrl: null,
    });
  });

  it("itemADraft es reversible con draftAPayload", () => {
    const draft = itemADraft(item);
    expect(draftAPayload(draft)).toEqual({
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: 8.5,
      stockDelDia: 10,
      fotoUrl: null,
    });
  });
});

describe("mensajeConfirmarEliminar", () => {
  it("incluye el nombre", () => {
    expect(mensajeConfirmarEliminar("Ceviche")).toContain("Ceviche");
    expect(mensajeConfirmarEliminar("Ceviche")).toContain("¿Continuar?");
  });
});

describe("categorías (R3.8, R3.9)", () => {
  const categorias: CategoryDTO[] = [
    { id: "cat-1", nombre: "Ceviches", orden: 0 },
    { id: "cat-2", nombre: "Bebidas", orden: 1 },
    { id: "cat-3", nombre: "Postres", orden: 2 },
  ];

  it("nombreDeCategoria resuelve el nombre y nunca expone el identificador", () => {
    expect(nombreDeCategoria(categorias, "cat-2")).toBe("Bebidas");
    // Categoría borrada o lista aún sin cargar: guion, no el cuid.
    expect(nombreDeCategoria(categorias, "cat-9")).toBe("—");
    expect(nombreDeCategoria([], "cat-1")).toBe("—");
  });

  it("nombreCategoriaValido exige texto y rechaza duplicados", () => {
    expect(nombreCategoriaValido("Postres nuevos", categorias)).toBe(true);
    expect(nombreCategoriaValido("   ", categorias)).toBe(false);
    // Duplicado sin importar mayúsculas ni espacios.
    expect(nombreCategoriaValido("bebidas", categorias)).toBe(false);
    expect(nombreCategoriaValido("  Bebidas  ", categorias)).toBe(false);
  });

  it("nombreCategoriaValido ignora a la propia categoría al renombrar", () => {
    // Mantener el mismo nombre es válido; chocar con otra no lo es.
    expect(nombreCategoriaValido("Bebidas", categorias, "cat-2")).toBe(true);
    expect(nombreCategoriaValido("Ceviches", categorias, "cat-2")).toBe(false);
  });

  it("idsTrasMover intercambia con el vecino y respeta los extremos", () => {
    expect(idsTrasMover(categorias, "cat-2", "arriba")).toEqual([
      "cat-2",
      "cat-1",
      "cat-3",
    ]);
    expect(idsTrasMover(categorias, "cat-2", "abajo")).toEqual([
      "cat-1",
      "cat-3",
      "cat-2",
    ]);
    // En los extremos el orden no cambia, y sigue cubriendo todas las ids.
    expect(idsTrasMover(categorias, "cat-1", "arriba")).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
    ]);
    expect(idsTrasMover(categorias, "cat-3", "abajo")).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
    ]);
    expect(idsTrasMover(categorias, "cat-9", "arriba")).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
    ]);
  });

  it("mensajeConfirmarEliminarCategoria incluye el nombre", () => {
    const mensaje = mensajeConfirmarEliminarCategoria("Bebidas");
    expect(mensaje).toContain("Bebidas");
    expect(mensaje).toContain("¿Continuar?");
  });
});
