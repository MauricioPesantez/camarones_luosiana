import { Category } from "@/domain/menu/Category";

/**
 * Puerto para la persistencia de `Category` (R3.8).
 *
 * Se mantiene separado de `MenuRepository` a propósito: el CRUD de categorías
 * no participa en ninguna transacción de venta, mientras que `MenuRepository`
 * sí (`TransactionalRepositories`) y lo consumen los casos de uso de orden.
 * Fusionarlos pondría `eliminarCategoria` al alcance de `AgregarItemAOrden`.
 */
export interface CategoryRepository {
  /** Lista las categorías ordenadas por `orden` y, ante empate, por nombre. */
  listar(): Promise<Category[]>;

  /** Obtiene una categoría por su id, o `null` si no existe. */
  obtener(id: string): Promise<Category | null>;

  /** Persiste una categoría nueva o los cambios de una existente. */
  guardar(categoria: Category): Promise<void>;

  /**
   * Elimina una categoría por su id.
   *
   * La clave foránea de `MenuItem.categoriaId` es obligatoria, de modo que la
   * base rechaza el borrado si quedan platos asociados. La implementación
   * traduce ese rechazo a `CATEGORIA_CON_PLATOS`, el mismo error que produce la
   * comprobación previa del caso de uso: así una creación concurrente de plato
   * no se manifiesta como un error inesperado.
   */
  eliminar(id: string): Promise<void>;

  /**
   * Fija el `orden` de varias categorías en una sola unidad atómica (R3.8).
   * Recibe los ids en la posición deseada; la posición 0 es la primera.
   */
  reordenar(idsEnOrden: readonly string[]): Promise<void>;
}
