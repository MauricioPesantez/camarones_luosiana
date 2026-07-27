import type { MenuRepository } from "@/application/ports/MenuRepository";
import { minutosEstimadosDe } from "@/domain/menu/minutosPreparacion";
import type { Order } from "@/domain/order/Order";

/**
 * Calcula los minutos estimados de una orden leyendo el tiempo de preparación de
 * cada uno de sus platos del catálogo (R24.2).
 *
 * Vive aparte porque las **dos** vías de entrada a cocina lo necesitan idéntico:
 * `EnviarACocina` (desde `ABIERTA`) y `AprobarOrdenSinStock` (desde
 * `PENDIENTE_APROBACION`). Duplicarlo dejaría a las órdenes aprobadas sin stock
 * con un semáforo distinto al del resto, o directamente sin estimado.
 *
 * Se llama **dentro** de la transacción, con el `MenuRepository` transaccional:
 * el estimado tiene que congelarse con los mismos datos que se guardan.
 *
 * Un plato que ya no está en el catálogo cuenta como "sin definir" y cae en el
 * valor por defecto; que se haya borrado el plato no es razón para dejar la
 * orden sin cronómetro.
 */
export async function estimarMinutosDePreparacion(
  order: Order,
  menu: MenuRepository,
  porDefecto: number,
): Promise<number> {
  const minutosPorPlato: (number | null)[] = [];
  for (const item of order.items) {
    const plato = await menu.obtener(item.menuItemId);
    minutosPorPlato.push(plato?.minutosPreparacion ?? null);
  }
  return minutosEstimadosDe(minutosPorPlato, porDefecto);
}
