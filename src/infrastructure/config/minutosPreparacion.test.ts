import { describe, expect, it } from "vitest";

import { MINUTOS_PREPARACION_DEFECTO } from "@/domain/menu/minutosPreparacion";

import {
  VAR_MINUTOS_PREPARACION_DEFECTO,
  minutosPreparacionDefecto,
} from "./minutosPreparacion";

const con = (valor: string | undefined) =>
  minutosPreparacionDefecto({ [VAR_MINUTOS_PREPARACION_DEFECTO]: valor });

describe("minutosPreparacionDefecto (R24.6)", () => {
  it("usa el fallback del dominio cuando no hay configuración", () => {
    expect(minutosPreparacionDefecto({})).toBe(MINUTOS_PREPARACION_DEFECTO);
    expect(con(undefined)).toBe(MINUTOS_PREPARACION_DEFECTO);
    expect(con("   ")).toBe(MINUTOS_PREPARACION_DEFECTO);
  });

  it("respeta un valor configurado válido", () => {
    expect(con("22")).toBe(22);
  });

  it("una configuración inválida cae en el fallback, no en cero", () => {
    // Un cero propagado dejaría el semáforo sin referencia: exactamente el fallo
    // de producción que R24.6 corrige.
    for (const invalido of ["0", "-5", "12.5", "abc", "20min"]) {
      expect(con(invalido), invalido).toBe(MINUTOS_PREPARACION_DEFECTO);
    }
  });
});
