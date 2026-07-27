import { randomUUID } from "crypto";

import type { CategoryRepository } from "@/application/ports/CategoryRepository";
import type { MenuRepository } from "@/application/ports/MenuRepository";
import { CATEGORIA_CON_PLATOS, Category } from "@/domain/menu/Category";
import { DomainError } from "@/domain/shared/DomainError";
import { err, ok, type Result } from "@/domain/shared/Result";

/** Generador de ids inyectable (facilita pruebas deterministas). */
export type GenerarId = () => string;

const NO_ENCONTRADA = "CATEGORIA_NO_ENCONTRADA";

/**
 * Caso de uso `GestionarCategorias` (R3.8): el administrador crea, renombra,
 * reordena y elimina Categorias del menú.
 *
 * Sin esto la V1 obligaba a escribir a mano el identificador interno de la
 * categoría en el formulario de plato, lo que hacía imposible cargar el
 * catálogo desde la interfaz.
 *
 * La regla "no se elimina una categoría con platos" se comprueba aquí para dar
 * un mensaje claro, pero la garantía dura es la clave foránea de `MenuItem`:
 * si un plato se crea entre la comprobación y el borrado, el repositorio
 * traduce el rechazo de la base al mismo `CATEGORIA_CON_PLATOS`.
 */
export class GestionarCategorias {
  constructor(
    private readonly categorias: CategoryRepository,
    private readonly menu: MenuRepository,
    private readonly generarId: GenerarId = () => randomUUID(),
  ) {}

  /** Lista las categorías en su orden de presentación. */
  listar(): Promise<Category[]> {
    return this.categorias.listar();
  }

  /** Crea una categoría al final del orden actual. */
  async crear(nombre: string): Promise<Result<Category>> {
    try {
      const existentes = await this.categorias.listar();
      const categoria = Category.crear({
        id: this.generarId(),
        nombre,
        orden: existentes.length,
      });
      await this.categorias.guardar(categoria);
      return ok(categoria);
    } catch (e) {
      return this.mapError(e);
    }
  }

  /** Renombra una categoría existente. */
  async renombrar(id: string, nombre: string): Promise<Result<Category>> {
    const categoria = await this.categorias.obtener(id);
    if (!categoria) {
      return err(new DomainError(`No existe la categoría ${id}`, NO_ENCONTRADA));
    }
    try {
      categoria.renombrar(nombre);
      await this.categorias.guardar(categoria);
      return ok(categoria);
    } catch (e) {
      return this.mapError(e);
    }
  }

  /**
   * Fija el orden de presentación a partir de la lista de ids recibida. Exige
   * que sea exactamente el conjunto de categorías existentes: así una petición
   * construida sobre una lista obsoleta se rechaza en vez de dejar categorías
   * con un orden arbitrario.
   */
  async reordenar(idsEnOrden: readonly string[]): Promise<Result<Category[]>> {
    const existentes = await this.categorias.listar();
    const idsExistentes = new Set(existentes.map((c) => c.id));
    const recibidos = new Set(idsEnOrden);

    if (
      recibidos.size !== idsEnOrden.length ||
      recibidos.size !== idsExistentes.size ||
      idsEnOrden.some((id) => !idsExistentes.has(id))
    ) {
      return err(
        new DomainError(
          "El nuevo orden debe incluir exactamente una vez cada categoría existente",
          "CATEGORIA_ORDEN_INVALIDO",
        ),
      );
    }

    await this.categorias.reordenar(idsEnOrden);
    return ok(await this.categorias.listar());
  }

  /** Elimina una categoría sin platos asociados (R3.8). */
  async eliminar(id: string): Promise<Result<void>> {
    const categoria = await this.categorias.obtener(id);
    if (!categoria) {
      return err(new DomainError(`No existe la categoría ${id}`, NO_ENCONTRADA));
    }

    const platos = await this.menu.contarPorCategoria(id);
    if (platos > 0) {
      return err(
        new DomainError(
          `La categoría "${categoria.nombre}" tiene ${platos} plato(s) asociado(s)`,
          CATEGORIA_CON_PLATOS,
        ),
      );
    }

    try {
      await this.categorias.eliminar(id);
      return ok(undefined);
    } catch (e) {
      // Carrera: un plato se creó entre la comprobación y el borrado y la clave
      // foránea lo rechazó. Se responde igual que el camino comprobado.
      return this.mapError(e);
    }
  }

  /** Traduce un `DomainError` a `Result.err`; re-lanza errores inesperados. */
  private mapError<T>(e: unknown): Result<T> {
    if (e instanceof DomainError) {
      return err(e);
    }
    throw e;
  }
}
