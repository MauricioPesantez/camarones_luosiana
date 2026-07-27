import type { OrdenEventoRepository } from "@/application/ports/OrdenEventoRepository";
import type { OrdenEvento } from "@/domain/order/OrdenEvento";

import { PrismaClientLike } from "../client";
import { moneyToDecimalOrNull, toOrdenEventoDomain } from "../mappers";
import { prisma } from "../prisma";

/**
 * Implementación Prisma del puerto `OrdenEventoRepository` (R23).
 *
 * Solo inserta y lee: no hay `update` ni `delete`, de modo que el historial sea
 * inmutable por construcción (R23.5). Acepta un cliente transaccional para que
 * `registrar` participe en la misma transacción que el cambio que lo origina.
 */
export class PrismaOrdenEventoRepository implements OrdenEventoRepository {
  constructor(private readonly db: PrismaClientLike = prisma) {}

  async registrar(evento: OrdenEvento): Promise<void> {
    await this.db.ordenEvento.create({
      data: {
        id: evento.id,
        orderId: evento.orderId,
        tipo: evento.tipo,
        usuarioId: evento.usuarioId,
        rol: evento.rol,
        descripcion: evento.descripcion,
        itemAfectado: evento.itemAfectado,
        antes: evento.antes,
        despues: evento.despues,
        razon: evento.razon,
        impacto: moneyToDecimalOrNull(evento.impacto),
        timestamp: evento.timestamp,
      },
    });
  }

  async listarPorOrden(orderId: string): Promise<OrdenEvento[]> {
    const rows = await this.db.ordenEvento.findMany({
      where: { orderId },
      orderBy: { timestamp: "asc" },
    });
    return rows.map(toOrdenEventoDomain);
  }
}
