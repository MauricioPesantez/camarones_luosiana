import type { SessionUser } from "@/application/ports/AuthService";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { OrdenEventoRepository } from "@/application/ports/OrdenEventoRepository";
import type { Money } from "@/domain/order/Money";
import { OrdenEvento } from "@/domain/order/OrdenEvento";
import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";

/**
 * Datos de un evento de historial, sin lo que se deriva del actor, la orden o
 * la infraestructura (id, autor, rol, timestamp). Los casos de uso solo aportan
 * la parte narrativa; el resto lo pone `registrarEvento`.
 */
export interface DatosEvento {
  tipo: OrdenEventoTipo;
  descripcion: string;
  itemAfectado?: string | null;
  antes?: string | null;
  despues?: string | null;
  razon?: string | null;
  impacto?: Money | null;
}

/**
 * Contexto común de la emisión: quién actúa, en qué orden, y con qué reloj/ids.
 * Se arma una vez por caso de uso y se reutiliza en cada evento que emita.
 */
export interface ContextoEvento {
  historial: OrdenEventoRepository;
  ids: IdGenerator;
  orderId: string;
  actor: SessionUser;
  timestamp: Date;
}

/**
 * Asienta un evento en el historial derivando el autor **de la sesión**, nunca
 * del cuerpo de la petición (R23.6). Centraliza el armado para que ningún caso
 * de uso pueda saltarse esa regla ni olvidar el id/rol/timestamp.
 *
 * Se llama dentro de la transacción del caso de uso (recibe el `historial`
 * transaccional), de modo que el evento y el cambio que lo origina se confirmen
 * juntos (R22.8, R23).
 */
export async function registrarEvento(
  ctx: ContextoEvento,
  datos: DatosEvento,
): Promise<void> {
  await ctx.historial.registrar(
    OrdenEvento.crear({
      id: ctx.ids.generate(),
      orderId: ctx.orderId,
      tipo: datos.tipo,
      usuarioId: ctx.actor.id,
      rol: rolDe(ctx.actor),
      descripcion: datos.descripcion,
      itemAfectado: datos.itemAfectado ?? null,
      antes: datos.antes ?? null,
      despues: datos.despues ?? null,
      razon: datos.razon ?? null,
      impacto: datos.impacto ?? null,
      timestamp: ctx.timestamp,
    }),
  );
}

/** Rol legible del actor para la línea de tiempo; varios roles se unen. */
export function rolDe(actor: SessionUser): string {
  return actor.roles.length > 0 ? actor.roles.join(", ") : "—";
}

export { OrdenEventoTipo };
