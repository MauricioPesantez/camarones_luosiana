import { describe, expect, it } from "vitest";

import type { CategoryDTO, MenuItemDTO } from "@/presentation/http/dto";

import {
  PLATO_DRAFT_VACIO,
  draftAPayload,
  etiquetaDisponibilidad,
  faltaTiempoPreparacion,
  idsTrasMover,
  itemADraft,
  mensajeCatalogoSinTiempos,
  mensajeConfirmarEliminar,
  mensajeConfirmarEliminarCategoria,
  minutosPreparacionDraftValido,
  nombreCategoriaValido,
  nombreDeCategoria,
  platoDraftValido,
  platosSinTiempoPreparacion,
} from "./menu";

const item: MenuItemDTO = {
  id: "m1",
  nombre: "Ceviche",
  categoriaId: "cat-1",
  precio: 8.5,
  fotoUrl: null,
  stockDelDia: 10,
  disponible: true,
  minutosPreparacion: 20,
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
        minutosPreparacion: "20",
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
      minutosPreparacion: "",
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
        minutosPreparacion: "",
      }),
    ).toBe(true);
  });

  it("acepta el borrador sin minutos y rechaza minutos inválidos (R24.1, R24.6)", () => {
    const base = {
      nombre: "X",
      categoriaId: "c",
      precio: "5",
      stockDelDia: "5",
      fotoUrl: "",
      minutosPreparacion: "",
    };
    // Vacío es válido: significa "sin definir", no cero.
    expect(platoDraftValido(base)).toBe(true);
    for (const invalido of ["0", "-3", "12.5", "rápido"]) {
      expect(
        platoDraftValido({ ...base, minutosPreparacion: invalido }),
        invalido,
      ).toBe(false);
    }
  });
});

describe("minutosPreparacionDraftValido (R24.1, R24.6)", () => {
  it("el campo vacío es válido: obligarlo llevaría a inventar un número", () => {
    expect(minutosPreparacionDraftValido("")).toBe(true);
    expect(minutosPreparacionDraftValido("   ")).toBe(true);
  });

  it("exige entero positivo cuando hay algo escrito", () => {
    expect(minutosPreparacionDraftValido("1")).toBe(true);
    expect(minutosPreparacionDraftValido("45")).toBe(true);
    expect(minutosPreparacionDraftValido("0")).toBe(false);
    expect(minutosPreparacionDraftValido("-1")).toBe(false);
    expect(minutosPreparacionDraftValido("2.5")).toBe(false);
    expect(minutosPreparacionDraftValido("abc")).toBe(false);
  });
});

describe("aviso de tiempos faltantes (R24.6)", () => {
  const sinTiempo: MenuItemDTO = { ...item, id: "m2", minutosPreparacion: null };

  it("detecta el plato sin tiempo definido", () => {
    expect(faltaTiempoPreparacion(item)).toBe(false);
    expect(faltaTiempoPreparacion(sinTiempo)).toBe(true);
  });

  it("cuenta los platos sin tiempo del catálogo", () => {
    expect(platosSinTiempoPreparacion([item, sinTiempo, sinTiempo])).toBe(2);
    expect(platosSinTiempoPreparacion([item])).toBe(0);
    expect(platosSinTiempoPreparacion([])).toBe(0);
  });

  it("el mensaje concuerda en número y nombra la consecuencia", () => {
    // Advertir sin decir qué pasa no sirve: el administrador tiene que saber
    // que el semáforo está estimando con el valor por defecto.
    expect(mensajeCatalogoSinTiempos(1)).toBe(
      "1 plato no tiene tiempo de preparación definido; el semáforo de cocina lo estima con el valor por defecto.",
    );
    expect(mensajeCatalogoSinTiempos(3)).toContain("3 platos no tienen");
    expect(mensajeCatalogoSinTiempos(3)).toContain("los estima");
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
        minutosPreparacion: "20",
      }),
    ).toEqual({
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: 8.5,
      stockDelDia: 10,
      fotoUrl: null,
      minutosPreparacion: 20,
    });
  });

  it("el campo de minutos vacío viaja como null explícito (R24.6)", () => {
    // Es la única forma de **borrar** un tiempo antes definido: si viajara
    // ausente, el PATCH conservaría el valor viejo.
    expect(
      draftAPayload({ ...PLATO_DRAFT_VACIO, precio: "5", stockDelDia: "1" })
        .minutosPreparacion,
    ).toBeNull();
  });

  it("itemADraft es reversible con draftAPayload", () => {
    const draft = itemADraft(item);
    expect(draftAPayload(draft)).toEqual({
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: 8.5,
      stockDelDia: 10,
      fotoUrl: null,
      minutosPreparacion: 20,
    });
  });

  it("itemADraft deja el campo vacío cuando el plato no tiene tiempo (R24.6)", () => {
    expect(
      itemADraft({ ...item, minutosPreparacion: null }).minutosPreparacion,
    ).toBe("");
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
