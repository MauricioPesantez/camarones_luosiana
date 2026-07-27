import { DomainError } from "../shared/DomainError";

/**
 * Código de error al intentar eliminar una `Category` que aún tiene Platos
 * (R3.8). Vive en el dominio porque lo emiten dos capas: el caso de uso, tras
 * contar los platos, y el repositorio, al traducir el rechazo de la clave
 * foránea cuando un plato se creó entre la comprobación y el borrado.
 */
export const CATEGORIA_CON_PLATOS = "CATEGORIA_CON_PLATOS";

/**
 * Entidad `Category`: agrupa platos del menú (p. ej. "Camarones", "Bebidas").
 *
 * Es código de dominio puro (sin Prisma ni Next): identidad por `id` y un
 * `nombre` no vacío. Las conversiones a/desde la fila de Prisma ocurren en los
 * repositorios.
 */
export class Category {
  private constructor(
    /** Clave técnica (cuid en persistencia). */
    public readonly id: string,
    private _nombre: string,
    private _orden: number,
  ) {}

  /**
   * Crea una `Category` validando sus invariantes: `id` y `nombre` no vacíos
   * (se recorta el espacio en blanco del nombre) y `orden` entero no negativo.
   */
  static crear(props: { id: string; nombre: string; orden?: number }): Category {
    const id = props.id?.trim();
    const nombre = props.nombre?.trim();
    if (!id) {
      throw new DomainError("Category requiere un id", "CATEGORIA_INVALIDA");
    }
    if (!nombre) {
      throw new DomainError("Category requiere un nombre", "CATEGORIA_INVALIDA");
    }
    const orden = props.orden ?? 0;
    if (!Number.isInteger(orden) || orden < 0) {
      throw new DomainError(
        "El orden de la categoría debe ser un entero no negativo",
        "CATEGORIA_INVALIDA",
      );
    }
    return new Category(id, nombre, orden);
  }

  get nombre(): string {
    return this._nombre;
  }

  /** Posición de presentación (R3.8). Menor primero; empates por nombre. */
  get orden(): number {
    return this._orden;
  }

  /** Renombra la categoría exigiendo un nombre no vacío. */
  renombrar(nombre: string): void {
    const limpio = nombre?.trim();
    if (!limpio) {
      throw new DomainError("Category requiere un nombre", "CATEGORIA_INVALIDA");
    }
    this._nombre = limpio;
  }

  /** Fija la posición de presentación (R3.8). */
  reordenar(orden: number): void {
    if (!Number.isInteger(orden) || orden < 0) {
      throw new DomainError(
        "El orden de la categoría debe ser un entero no negativo",
        "CATEGORIA_INVALIDA",
      );
    }
    this._orden = orden;
  }
}
