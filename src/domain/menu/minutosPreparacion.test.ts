import { describe, expect, it } from "vitest";

import { DomainError } from "../shared/DomainError";
import {
  MINUTOS_PREPARACION_DEFECTO,
  MINUTOS_PREPARACION_MAX,
  minutosEstimadosDe,
  validarMinutosPreparacion,
} from "./minutosPreparacion";

describe("validarMinutosPreparacion (R24.1)", () => {
  it("acepta null: el plato sin tiempo definido es un estado válido (R24.6)", () => {
    expect(() => validarMinutosPreparacion(null)).not.toThrow();
  });

  it("acepta enteros dentro del rango, incluidos los bordes", () => {
    expect(() => validarMinutosPreparacion(1)).not.toThrow();
    expect(() => validarMinutosPreparacion(MINUTOS_PREPARACION_MAX)).not.toThrow();
  });

  it("rechaza no enteros, cero, negativos y fuera de rango", () => {
    expect(() => validarMinutosPreparacion(12.5)).toThrow(DomainError);
    expect(() => validarMinutosPreparacion(0)).toThrow(DomainError);
    expect(() => validarMinutosPreparacion(-5)).toThrow(DomainError);
    expect(() => validarMinutosPreparacion(MINUTOS_PREPARACION_MAX + 1)).toThrow(
      DomainError,
    );
  });
});

describe("minutosEstimadosDe (R24.2, R24.6)", () => {
  it("toma el plato más lento, no la suma: la cocina prepara en paralelo", () => {
    expect(minutosEstimadosDe([10, 25, 8])).toBe(25);
  });

  it("resuelve los platos sin tiempo definido con el valor por defecto (R24.6)", () => {
    expect(minutosEstimadosDe([null, null], 20)).toBe(20);
    // El plato sin definir puede ser el más lento y arrastrar el estimado.
    expect(minutosEstimadosDe([5, null], 30)).toBe(30);
    // O quedar por debajo del más lento y no cambiar nada.
    expect(minutosEstimadosDe([40, null], 30)).toBe(40);
  });

  it("usa el fallback del dominio cuando no se pasa un valor por defecto", () => {
    expect(minutosEstimadosDe([null])).toBe(MINUTOS_PREPARACION_DEFECTO);
  });

  it("una orden sin platos devuelve el valor por defecto, nunca cero", () => {
    // Un estimado de 0 haría dividir por cero al calcular el porcentaje
    // consumido y dejaría el semáforo sin referencia.
    expect(minutosEstimadosDe([], 12)).toBe(12);
    expect(minutosEstimadosDe([])).toBe(MINUTOS_PREPARACION_DEFECTO);
  });
});
