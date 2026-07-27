import { beforeEach, describe, expect, it } from "vitest";

import { CATEGORIA_CON_PLATOS, Category } from "@/domain/menu/Category";
import { MenuItem } from "@/domain/menu/MenuItem";
import { Money } from "@/domain/order/Money";
import { isErr, isOk } from "@/domain/shared/Result";

import { FakeCategoryRepository, FakeMenuRepository } from "../orders/testFakes";
import { GestionarCategorias } from "./GestionarCategorias";

function crear() {
  const menu = new FakeMenuRepository();
  const categorias = new FakeCategoryRepository(menu);
  let contador = 0;
  const gestionar = new GestionarCategorias(
    categorias,
    menu,
    () => `cat-${(contador += 1)}`,
  );
  return { menu, categorias, gestionar };
}

function plato(categoriaId: string): MenuItem {
  return MenuItem.crear({
    id: `plato-${categoriaId}`,
    nombre: "Ceviche",
    categoriaId,
    precio: Money.de(10),
    fotoUrl: null,
    stockDelDia: 5,
    disponible: true,
  });
}

describe("GestionarCategorias (R3.8)", () => {
  let menu: FakeMenuRepository;
  let categorias: FakeCategoryRepository;
  let gestionar: GestionarCategorias;

  beforeEach(() => {
    ({ menu, categorias, gestionar } = crear());
  });

  describe("crear", () => {
    it("crea la categoría al final del orden actual", async () => {
      const primera = await gestionar.crear("Ceviches");
      const segunda = await gestionar.crear("Bebidas");

      expect(isOk(primera) && primera.value.orden).toBe(0);
      expect(isOk(segunda) && segunda.value.orden).toBe(1);
      expect(await categorias.obtener("cat-1")).not.toBeNull();
    });

    it("recorta el nombre y rechaza el vacío", async () => {
      const ok = await gestionar.crear("  Bebidas  ");
      expect(isOk(ok) && ok.value.nombre).toBe("Bebidas");

      const vacio = await gestionar.crear("   ");
      expect(isErr(vacio)).toBe(true);
      expect(isErr(vacio) && vacio.error.code).toBe("CATEGORIA_INVALIDA");
    });
  });

  describe("renombrar", () => {
    it("renombra una categoría existente", async () => {
      await gestionar.crear("Bebidas");
      const resultado = await gestionar.renombrar("cat-1", "Bebidas frías");

      expect(isOk(resultado) && resultado.value.nombre).toBe("Bebidas frías");
      const guardada = await categorias.obtener("cat-1");
      expect(guardada?.nombre).toBe("Bebidas frías");
    });

    it("falla si la categoría no existe", async () => {
      const resultado = await gestionar.renombrar("cat-9", "Nueva");
      expect(isErr(resultado) && resultado.error.code).toBe(
        "CATEGORIA_NO_ENCONTRADA",
      );
    });
  });

  describe("reordenar", () => {
    it("aplica el orden recibido", async () => {
      await gestionar.crear("Ceviches"); // cat-1
      await gestionar.crear("Bebidas"); // cat-2
      await gestionar.crear("Postres"); // cat-3

      const resultado = await gestionar.reordenar(["cat-3", "cat-1", "cat-2"]);

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        expect(resultado.value.map((c) => c.id)).toEqual([
          "cat-3",
          "cat-1",
          "cat-2",
        ]);
      }
    });

    it("rechaza una lista que no cubre exactamente las categorías existentes", async () => {
      await gestionar.crear("Ceviches"); // cat-1
      await gestionar.crear("Bebidas"); // cat-2

      // Falta una.
      expect(isErr(await gestionar.reordenar(["cat-1"]))).toBe(true);
      // Repetida.
      expect(isErr(await gestionar.reordenar(["cat-1", "cat-1"]))).toBe(true);
      // Desconocida.
      expect(isErr(await gestionar.reordenar(["cat-1", "cat-9"]))).toBe(true);
    });
  });

  describe("eliminar", () => {
    it("elimina una categoría sin platos", async () => {
      await gestionar.crear("Bebidas");
      const resultado = await gestionar.eliminar("cat-1");

      expect(isOk(resultado)).toBe(true);
      expect(await categorias.obtener("cat-1")).toBeNull();
    });

    it("rechaza eliminar una categoría con platos asociados (R3.8)", async () => {
      await gestionar.crear("Ceviches");
      menu.agregar(plato("cat-1"));

      const resultado = await gestionar.eliminar("cat-1");

      expect(isErr(resultado)).toBe(true);
      expect(isErr(resultado) && resultado.error.code).toBe(
        CATEGORIA_CON_PLATOS,
      );
      expect(await categorias.obtener("cat-1")).not.toBeNull();
    });

    it("falla si la categoría no existe", async () => {
      const resultado = await gestionar.eliminar("cat-9");
      expect(isErr(resultado) && resultado.error.code).toBe(
        "CATEGORIA_NO_ENCONTRADA",
      );
    });

    it("traduce la carrera comprobación/borrado al mismo error", async () => {
      // Un plato aparece después de que el caso de uso contó cero: solo queda
      // la clave foránea para impedirlo. El repositorio la traduce, de modo que
      // el cliente ve `CATEGORIA_CON_PLATOS` y no un error inesperado.
      await gestionar.crear("Ceviches");
      const contarOriginal = menu.contarPorCategoria.bind(menu);
      menu.contarPorCategoria = async () => {
        menu.contarPorCategoria = contarOriginal;
        menu.agregar(plato("cat-1"));
        return 0;
      };

      const resultado = await gestionar.eliminar("cat-1");

      expect(isErr(resultado) && resultado.error.code).toBe(
        CATEGORIA_CON_PLATOS,
      );
      expect(await categorias.obtener("cat-1")).not.toBeNull();
    });
  });
});
