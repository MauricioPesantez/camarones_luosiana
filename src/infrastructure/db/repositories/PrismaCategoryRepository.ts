import { Prisma } from "@prisma/client";

import { CategoryRepository } from "@/application/ports/CategoryRepository";
import { CATEGORIA_CON_PLATOS, Category } from "@/domain/menu/Category";
import { DomainError } from "@/domain/shared/DomainError";

import { PrismaClientLike } from "../client";
import { toCategoryDomain } from "../mappers";
import { prisma } from "../prisma";

/** Violación de clave foránea en Prisma (`MenuItem.categoriaId`). */
const FK_VIOLADA = "P2003";
/** Nombre único duplicado (`Category.nombre @unique`). */
const UNICO_DUPLICADO = "P2002";

/**
 * Implementación Prisma del puerto `CategoryRepository` (R3.8).
 *
 * Acepta un cliente Prisma (singleton o transaccional) para poder participar en
 * una unidad de trabajo, igual que el resto de repositorios.
 */
export class PrismaCategoryRepository implements CategoryRepository {
  constructor(private readonly db: PrismaClientLike = prisma) {}

  async listar(): Promise<Category[]> {
    const rows = await this.db.category.findMany({
      orderBy: [{ orden: "asc" }, { nombre: "asc" }],
    });
    return rows.map(toCategoryDomain);
  }

  async obtener(id: string): Promise<Category | null> {
    const row = await this.db.category.findUnique({ where: { id } });
    return row ? toCategoryDomain(row) : null;
  }

  async guardar(categoria: Category): Promise<void> {
    const data = { nombre: categoria.nombre, orden: categoria.orden };
    try {
      await this.db.category.upsert({
        where: { id: categoria.id },
        create: { id: categoria.id, ...data },
        update: data,
      });
    } catch (e) {
      if (esErrorPrisma(e, UNICO_DUPLICADO)) {
        throw new DomainError(
          `Ya existe una categoría llamada "${categoria.nombre}"`,
          "CATEGORIA_DUPLICADA",
        );
      }
      throw e;
    }
  }

  /**
   * Elimina una categoría. La clave foránea obligatoria de `MenuItem` impide
   * borrar una categoría con platos; ese rechazo se traduce al mismo
   * `CATEGORIA_CON_PLATOS` que emite `GestionarCategorias` tras contar, de modo
   * que una creación concurrente de plato no produzca un error inesperado.
   */
  async eliminar(id: string): Promise<void> {
    try {
      await this.db.category.delete({ where: { id } });
    } catch (e) {
      if (esErrorPrisma(e, FK_VIOLADA)) {
        throw new DomainError(
          "La categoría tiene platos asociados",
          CATEGORIA_CON_PLATOS,
        );
      }
      throw e;
    }
  }

  /**
   * Reasigna el `orden` de todas las categorías de una vez. Va en una
   * transacción: un orden aplicado a medias dejaría posiciones duplicadas.
   */
  async reordenar(idsEnOrden: readonly string[]): Promise<void> {
    const actualizaciones = idsEnOrden.map((id, indice) =>
      this.db.category.update({ where: { id }, data: { orden: indice } }),
    );
    if (esCliente(this.db)) {
      await this.db.$transaction(actualizaciones);
      return;
    }
    // Ya estamos dentro de una transacción: basta con esperar las escrituras.
    await Promise.all(actualizaciones);
  }
}

function esErrorPrisma(e: unknown, code: string): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === code
  );
}

/** ¿El cliente es el singleton (expone `$transaction`) o uno transaccional? */
function esCliente(
  db: PrismaClientLike,
): db is Extract<PrismaClientLike, { $transaction: unknown }> {
  return "$transaction" in db;
}
