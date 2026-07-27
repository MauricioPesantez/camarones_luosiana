import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  // `tsconfig.json` usa `jsx: "preserve"` para que Next haga la transformación
  // en producción; en pruebas la hace este plugin.
  plugins: [react(), tsconfigPaths()],
  test: {
    // Por defecto, dominio y casos de uso se prueban en entorno Node (sin DOM).
    // Las pruebas de presentación piden el DOM por archivo con la directiva
    // `// @vitest-environment jsdom`: activarlo globalmente penalizaría a las
    // ~300 pruebas que no lo necesitan.
    environment: "node",
    setupFiles: ["tests/setup/testingLibrary.ts"],
    globals: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
    },
  },
});
