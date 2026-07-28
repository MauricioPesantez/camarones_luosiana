import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Contraste de la escala de urgencia del KDS (R24.4, R17.8, WCAG 2.1 AA).
 *
 * Los tonos se leen de `globals.css`, no se repiten aquí: la prueba mide lo que
 * la aplicación pinta de verdad. Ajustar un tono y romper el contraste hace
 * fallar la suite, en vez de descubrirse en la cocina con la pantalla lavada por
 * el sol —que es donde importa y donde nadie va a medirlo.
 *
 * Cada tono sirve a dos usos con umbrales distintos:
 * - relleno del indicador con texto encima → 1.4.3, 4.5:1 contra su foreground;
 * - relleno de la barra sobre la pista `--muted` → 1.4.11, 3:1.
 */

const CSS = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** Umbral de texto normal (WCAG 2.1 AA 1.4.3). */
const AA_TEXTO = 4.5;
/** Umbral de componente gráfico (WCAG 2.1 AA 1.4.11). */
const AA_GRAFICO = 3;

const NIVELES = ["success", "warning", "urgent", "overdue"] as const;

/** Bloque `:root` (tema claro) y bloque `.dark`, en ese orden de aparición. */
function bloque(tema: "claro" | "oscuro"): string {
  const inicio = CSS.indexOf(tema === "claro" ? ":root {" : ".dark {");
  expect(inicio, `no se encontró el bloque ${tema}`).toBeGreaterThan(-1);
  return CSS.slice(inicio, CSS.indexOf("\n  }", inicio));
}

/** Lee `--token: H S% L%;` del bloque y lo devuelve como triple HSL. */
function token(bloqueCss: string, nombre: string): [number, number, number] {
  const match = bloqueCss.match(
    new RegExp(`--${nombre}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`),
  );
  expect(match, `falta el token --${nombre}`).not.toBeNull();
  return [Number(match![1]), Number(match![2]), Number(match![3])];
}

function hslARgb([h, s, l]: [number, number, number]): [number, number, number] {
  const sat = s / 100;
  const lum = l / 100;
  const c = (1 - Math.abs(2 * lum - 1)) * sat;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x];
  const m = lum - c / 2;
  return [r + m, g + m, b + m];
}

/** Luminancia relativa (WCAG 2.1, definición formal). */
function luminancia(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) =>
    v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(
  a: [number, number, number],
  b: [number, number, number],
): number {
  const [claro, oscuro] = [luminancia(hslARgb(a)), luminancia(hslARgb(b))].sort(
    (x, y) => y - x,
  );
  return (claro + 0.05) / (oscuro + 0.05);
}

describe.each(["claro", "oscuro"] as const)(
  "escala de urgencia · tema %s",
  (tema) => {
    const css = bloque(tema);

    it.each(NIVELES)("%s: el texto del indicador cumple AA", (nivel) => {
      const ratio = contraste(token(css, nivel), token(css, `${nivel}-foreground`));
      expect(ratio).toBeGreaterThanOrEqual(AA_TEXTO);
    });

    it.each(NIVELES)("%s: la barra se distingue de su pista", (nivel) => {
      // La pista es `bg-muted`; sin este umbral la barra desaparece dentro de
      // ella y el único canal cuantitativo del semáforo deja de existir.
      const ratio = contraste(token(css, nivel), token(css, "muted"));
      expect(ratio).toBeGreaterThanOrEqual(AA_GRAFICO);
    });

    it("los cuatro niveles son tonos distintos", () => {
      const tonos = NIVELES.map((n) => token(css, n).join(" "));
      expect(new Set(tonos).size).toBe(NIVELES.length);
    });
  },
);

/**
 * Tokens de estado que no pertenecen al semáforo (R6.4, R9.7, R17.8).
 *
 * `--transito` viste `EN_CAMINO` y `--success` viste, en contorno, el "Pagada"
 * del KDS. Las exigencias son las mismas que las de la escala, más una que la
 * escala no tiene: `--transito` no puede confundirse con ningún nivel de
 * urgencia, porque en la misma pantalla significan cosas distintas.
 */
describe.each(["claro", "oscuro"] as const)(
  "tokens de estado · tema %s",
  (tema) => {
    const css = bloque(tema);

    it("el texto sobre el relleno de tránsito cumple AA", () => {
      const ratio = contraste(
        token(css, "transito"),
        token(css, "transito-foreground"),
      );
      expect(ratio).toBeGreaterThanOrEqual(AA_TEXTO);
    });

    it("el relleno de tránsito se distingue de la superficie apagada", () => {
      const ratio = contraste(token(css, "transito"), token(css, "muted"));
      expect(ratio).toBeGreaterThanOrEqual(AA_GRAFICO);
    });

    it("el tono de tránsito no coincide con ningún nivel de urgencia", () => {
      const transito = token(css, "transito").join(" ");
      const niveles = NIVELES.map((n) => token(css, n).join(" "));
      expect(niveles).not.toContain(transito);
    });

    it("'Pagada' en contorno se lee sobre la tarjeta del KDS", () => {
      // El distintivo de pagada es contorno, no relleno: el verde relleno ya es
      // "A tiempo" en esa misma tarjeta. El texto va sobre `--card`, así que el
      // umbral que aplica es el de texto, no el de componente gráfico.
      const ratio = contraste(token(css, "success"), token(css, "card"));
      expect(ratio).toBeGreaterThanOrEqual(AA_TEXTO);
    });
  },
);
