import { Order } from "@/domain/order/Order";

/**
 * Puerto para la persistencia de órdenes.
 *
 * Abstrae el almacenamiento y recuperación de la entidad `Order`. La
 * implementación concreta (Prisma) vive en la capa de infraestructura.
 */
export interface OrderRepository {
  /** Persiste una orden nueva y retorna la entidad creada. */
  crear(order: Order): Promise<Order>;

  /** Obtiene una orden por su id, o `null` si no existe. */
  obtener(id: string): Promise<Order | null>;

  /**
   * Retorna las órdenes activas del flujo normal (no terminales) para el KDS y
   * la lista de órdenes en curso (R14). Excluye `PENDIENTE_APROBACION`: esas
   * esperan decisión del administrador y no entran a producción (R21.2).
   */
  activas(): Promise<Order[]>;

  /**
   * Retorna las órdenes en estado `PENDIENTE_APROBACION` para el panel de
   * aprobaciones del administrador (R21.3).
   */
  pendientesAprobacion(): Promise<Order[]>;

  /**
   * Retorna todas las órdenes en estado `COBRADA` pendientes de cierre.
   *
   * Las consume el cierre de la jornada (`CerrarCaja`) para transicionarlas a
   * `CERRADA` dentro de la misma transacción del cierre (R6.6).
   */
  cobradas(): Promise<Order[]>;

  /** Persiste los cambios de una orden existente. */
  guardar(order: Order): Promise<void>;
}
