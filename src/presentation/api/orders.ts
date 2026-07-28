import type { AccionModificacion } from "@/application/use-cases/orders/ModificarOrdenEnCocina";
import type {
  MenuItemDTO,
  ModificacionOrdenDTO,
  OrdenEventoDTO,
  OrderDTO,
} from "@/presentation/http/dto";
import type { MetodoPago } from "@/domain/order/MetodoPago";
import type { OrderChannel } from "@/domain/order/OrderChannel";

import { apiFetch } from "./client";

/** Línea del carrito enviada al crear la orden. */
export interface CrearOrdenItemPayload {
  menuItemId: string;
  cantidad: number;
  /** Indicación de preparación de la línea (R19.1). */
  observacion?: string | null;
}

export interface CrearOrdenPayload {
  canal: OrderChannel;
  mesa?: number | null;
  clienteNombre?: string | null;
  clienteDireccion?: string | null;
  clienteTelefono?: string | null;
  envio?: number;
  /** Ítems del carrito. Se crean junto con la orden en una sola operación. */
  items?: CrearOrdenItemPayload[];
  /** Indicación de preparación para la orden completa (R19.2). */
  observacion?: string | null;
}

/** `GET /api/menu` — platos con disponibilidad y stock. */
export async function listarMenu(): Promise<MenuItemDTO[]> {
  const { items } = await apiFetch<{ items: MenuItemDTO[] }>("/api/menu");
  return items;
}

/** `GET /api/orders/active` — órdenes activas para el KDS (R14.1). */
export async function ordenesActivas(signal?: AbortSignal): Promise<OrderDTO[]> {
  const { orders } = await apiFetch<{ orders: OrderDTO[] }>(
    "/api/orders/active",
    { signal },
  );
  return orders;
}

/** `POST /api/orders/[id]/iniciar` — inicia preparación (R6.2). */
export function iniciarPreparacion(orderId: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/iniciar`, {
    method: "POST",
  });
}

/** `POST /api/orders/[id]/lista` — marca la orden lista (R6.3, R15.1). */
export function marcarLista(orderId: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/lista`, {
    method: "POST",
  });
}

/**
 * `POST /api/orders/[id]/modificar` — aplica el diff completo sobre una orden ya
 * enviada a cocina, con razón obligatoria (R22). Una sola petición: el ajuste de
 * stock, los cambios y la auditoría van en la misma transacción (R22.8).
 */
export function modificarOrden(
  orderId: string,
  razon: string,
  acciones: readonly AccionModificacion[],
): Promise<ModificacionOrdenDTO> {
  return apiFetch<ModificacionOrdenDTO>(`/api/orders/${orderId}/modificar`, {
    method: "POST",
    body: JSON.stringify({ razon, acciones }),
  });
}

/** `POST /api/orders/[id]/entregar` — la orden llegó al cliente (R6.4, R6.9). */
export function entregarOrden(orderId: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/entregar`, {
    method: "POST",
  });
}

/** `POST /api/orders/[id]/en-camino` — la orden sale a reparto (R6.4, R6.9). */
export function despacharOrden(orderId: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/en-camino`, {
    method: "POST",
  });
}

/** `POST /api/orders` — crea una orden `ABIERTA` por canal, con sus ítems (R4, R5.1). */
export function crearOrden(payload: CrearOrdenPayload): Promise<OrderDTO> {
  return apiFetch<OrderDTO>("/api/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** `POST /api/orders/[id]/items` — agrega un ítem (R5.1). */
export function agregarItem(
  orderId: string,
  menuItemId: string,
  cantidad: number,
): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/items`, {
    method: "POST",
    body: JSON.stringify({ menuItemId, cantidad }),
  });
}

/**
 * `PATCH /api/orders/[id]/items/[itemId]` — cambia cantidad y/o observación de
 * una línea (R5.6, R19.1).
 *
 * `cantidad` es **absoluta**, no un incremento: por eso el stepper puede
 * agrupar varios toques en una sola petición sin descontar stock de más.
 */
export function cambiarItem(
  orderId: string,
  itemId: string,
  cambios: { cantidad?: number; observacion?: string | null },
): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify(cambios),
  });
}

/** `PATCH /api/orders/[id]` — observación de preparación de la orden (R19.2). */
export function establecerObservacion(
  orderId: string,
  observacion: string | null,
): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}`, {
    method: "PATCH",
    body: JSON.stringify({ observacion }),
  });
}

/** `DELETE /api/orders/[id]/items/[itemId]` — quita un ítem (R5.1, R5.2). */
export function quitarItem(
  orderId: string,
  itemId: string,
): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/items/${itemId}`, {
    method: "DELETE",
  });
}

/** `POST /api/orders/[id]/enviar-cocina` — transición a cocina (R6.1). */
export function enviarACocina(orderId: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/enviar-cocina`, {
    method: "POST",
  });
}

/**
 * `POST /api/orders/[id]/cobrar` — registra el cobro (R9). `EFECTIVO` va como
 * JSON; `TRANSFERENCIA` como `multipart/form-data` con el comprobante (R9.3).
 */
export function cobrarOrden(
  orderId: string,
  metodoPago: MetodoPago,
  comprobante?: File,
): Promise<OrderDTO> {
  if (metodoPago === "TRANSFERENCIA") {
    const form = new FormData();
    form.append("metodoPago", metodoPago);
    if (comprobante) form.append("comprobante", comprobante);
    return apiFetch<OrderDTO>(`/api/orders/${orderId}/cobrar`, {
      method: "POST",
      body: form,
    });
  }
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/cobrar`, {
    method: "POST",
    body: JSON.stringify({ metodoPago }),
  });
}

/** `POST /api/orders/[id]/cancelar` — cancela la orden (R6.8, R7). */
export function cancelarOrden(
  orderId: string,
  motivo?: string,
): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/cancelar`, {
    method: "POST",
    body: JSON.stringify(motivo ? { motivo } : {}),
  });
}

/** `GET /api/orders/[id]/historial` — línea de tiempo de la orden (R23, admin). */
export async function listarHistorial(
  orderId: string,
): Promise<OrdenEventoDTO[]> {
  const { eventos } = await apiFetch<{ eventos: OrdenEventoDTO[] }>(
    `/api/orders/${orderId}/historial`,
  );
  return eventos;
}

/**
 * `POST /api/orders/solicitar-aprobacion` — crea una orden pendiente cuando el
 * carrito excede el stock (R21.1, R21.2). Mismo payload que `crearOrden`.
 */
export function solicitarAprobacion(
  payload: CrearOrdenPayload,
): Promise<OrderDTO> {
  return apiFetch<OrderDTO>("/api/orders/solicitar-aprobacion", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** `GET /api/orders/pendientes-aprobacion` — órdenes por aprobar (R21.3, admin). */
export async function pendientesAprobacion(): Promise<OrderDTO[]> {
  const { orders } = await apiFetch<{ orders: OrderDTO[] }>(
    "/api/orders/pendientes-aprobacion",
  );
  return orders;
}

/** `POST /api/orders/[id]/aprobar` — aprueba una orden sin stock (R21.4, admin). */
export function aprobarOrden(orderId: string, razon: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/aprobar`, {
    method: "POST",
    body: JSON.stringify({ razon }),
  });
}

/** `POST /api/orders/[id]/rechazar` — rechaza una orden sin stock (R21.5, admin). */
export function rechazarOrden(orderId: string, razon: string): Promise<OrderDTO> {
  return apiFetch<OrderDTO>(`/api/orders/${orderId}/rechazar`, {
    method: "POST",
    body: JSON.stringify({ razon }),
  });
}
