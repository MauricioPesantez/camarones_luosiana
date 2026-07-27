import type { OrdenEvento } from "@/domain/order/OrdenEvento";

/**
 * Puerto para el Historial_Orden (R23).
 *
 * Solo registra y lista: no expone actualizar ni borrar, porque el historial es
 * inmutable (R23.5). `registrar` se invoca **dentro de la transacción** del caso
 * de uso que muta la orden, de modo que el cambio y su asiento se confirmen o se
 * reviertan juntos (R22.8): nunca una orden modificada sin su evento, ni un
 * evento de un cambio que no llegó a la base.
 */
export interface OrdenEventoRepository {
  /** Asienta un evento en el historial. */
  registrar(evento: OrdenEvento): Promise<void>;

  /** Eventos de una orden en orden cronológico ascendente (R23.3). */
  listarPorOrden(orderId: string): Promise<OrdenEvento[]>;
}
