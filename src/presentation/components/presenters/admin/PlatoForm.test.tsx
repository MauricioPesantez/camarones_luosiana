// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CategoryDTO } from "@/presentation/http/dto";

import { PlatoForm } from "./PlatoForm";
import {
  MENSAJE_MINUTOS_PREPARACION_INVALIDO,
  PLATO_DRAFT_VACIO,
  type PlatoDraft,
} from "./menu";

const CATEGORIAS: CategoryDTO[] = [
  { id: "cat-1", nombre: "Entradas", orden: 1 },
];

function pintar(overrides: Partial<PlatoDraft> = {}) {
  render(
    <PlatoForm
      draft={{ ...PLATO_DRAFT_VACIO, ...overrides }}
      categorias={CATEGORIAS}
      onCampo={vi.fn()}
      onGuardar={vi.fn()}
      editando={false}
      puedeGuardar
    />,
  );
  return screen.getByLabelText(/Minutos de preparación/i);
}

/**
 * El error de un campo tiene que llegar por la API de accesibilidad, no solo
 * pintado al lado: un `<p role="alert">` suelto se anuncia una vez y queda
 * huérfano, y el campo sigue diciéndose válido al recorrerlo con el lector.
 */
describe("PlatoForm · campo de minutos de preparación (R24.1)", () => {
  it("el campo vacío es válido y solo lo describe la ayuda", () => {
    const input = pintar({ minutosPreparacion: "" });

    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(input.getAttribute("aria-describedby")).toBe(
      "ayuda-minutos-preparacion",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("un valor válido tampoco marca el campo", () => {
    const input = pintar({ minutosPreparacion: "20" });

    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("un valor inválido marca el campo y le enlaza el error", () => {
    const input = pintar({ minutosPreparacion: "0" });

    expect(input.getAttribute("aria-invalid")).toBe("true");

    const descrito = input.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(descrito).toContain("ayuda-minutos-preparacion");
    expect(descrito).toContain("error-minutos-preparacion");

    // El id enlazado existe de verdad y es el del mensaje visible.
    const error = screen.getByRole("alert");
    expect(error.id).toBe("error-minutos-preparacion");
    expect(error.textContent).toBe(MENSAJE_MINUTOS_PREPARACION_INVALIDO);
  });

  it("la ayuda describe el campo también cuando hay error", () => {
    // Perder la ayuda al fallar dejaría al usuario sin saber que puede vaciarlo.
    const input = pintar({ minutosPreparacion: "2.5" });

    expect(input.getAttribute("aria-describedby")).toContain(
      "ayuda-minutos-preparacion",
    );
  });
});
