import { afterEach } from "vitest";

/**
 * Setup compartido de las pruebas.
 *
 * Se carga para todos los archivos, también los de entorno Node: por eso el
 * `cleanup` de Testing Library se importa de forma perezosa y solo cuando hay
 * un `document`. Sin esta guarda, importar la librería en un entorno sin DOM
 * rompería las ~300 pruebas de dominio y casos de uso.
 */
afterEach(async () => {
  if (typeof document === "undefined") return;
  const { cleanup } = await import("@testing-library/react");
  cleanup();
});
