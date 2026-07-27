import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrdenEventoDTO } from "@/presentation/http/dto";

/**
 * Lógica de vista pura del historial de la orden (R23). Sin React ni fetching:
 * etiquetas, tono visual y formato de cada asiento de la línea de tiempo.
 * Aislada para probarla en Node.
 */

/** Tono visual de un evento; se traduce a clases de token en el presenter. */
export type TonoEvento = "neutro" | "avance" | "dinero" | "alerta";

/** Etiqueta legible de cada tipo de evento (R23.2). Mapa exhaustivo. */
const ETIQUETAS: Record<OrdenEventoTipo, string> = {
  [OrdenEventoTipo.CREACION]: "Creación",
  [OrdenEventoTipo.CAMBIO_ESTADO]: "Cambio de estado",
  [OrdenEventoTipo.ITEM_AGREGADO]: "Ítem agregado",
  [OrdenEventoTipo.ITEM_QUITADO]: "Ítem quitado",
  [OrdenEventoTipo.ITEM_CANTIDAD]: "Cambio de ítem",
  [OrdenEventoTipo.MODIFICACION]: "Modificación",
  [OrdenEventoTipo.COBRO]: "Cobro",
  [OrdenEventoTipo.CANCELACION]: "Cancelación",
  [OrdenEventoTipo.CORTESIA_APLICADA]: "Cortesía aplicada",
  [OrdenEventoTipo.CORTESIA_RETIRADA]: "Cortesía retirada",
  [OrdenEventoTipo.APROBACION_SOLICITADA]: "Aprobación solicitada",
  [OrdenEventoTipo.APROBACION_CONCEDIDA]: "Aprobación concedida",
  [OrdenEventoTipo.APROBACION_RECHAZADA]: "Aprobación rechazada",
};

/** Tono de cada tipo de evento. Mapa exhaustivo: un tipo nuevo no compila. */
const TONOS: Record<OrdenEventoTipo, TonoEvento> = {
  [OrdenEventoTipo.CREACION]: "avance",
  [OrdenEventoTipo.CAMBIO_ESTADO]: "avance",
  [OrdenEventoTipo.ITEM_AGREGADO]: "neutro",
  [OrdenEventoTipo.ITEM_QUITADO]: "neutro",
  [OrdenEventoTipo.ITEM_CANTIDAD]: "neutro",
  [OrdenEventoTipo.MODIFICACION]: "alerta",
  [OrdenEventoTipo.COBRO]: "dinero",
  [OrdenEventoTipo.CANCELACION]: "alerta",
  [OrdenEventoTipo.CORTESIA_APLICADA]: "dinero",
  [OrdenEventoTipo.CORTESIA_RETIRADA]: "dinero",
  [OrdenEventoTipo.APROBACION_SOLICITADA]: "neutro",
  [OrdenEventoTipo.APROBACION_CONCEDIDA]: "avance",
  [OrdenEventoTipo.APROBACION_RECHAZADA]: "alerta",
};

/** Etiquetas legibles de estado, para no mostrar el enum crudo en `antes/después`. */
const ESTADOS: Record<OrderStatus, string> = {
  [OrderStatus.ABIERTA]: "Abierta",
  [OrderStatus.PENDIENTE_APROBACION]: "Por aprobar",
  [OrderStatus.ENVIADA_A_COCINA]: "En cocina",
  [OrderStatus.EN_PREPARACION]: "Preparando",
  [OrderStatus.LISTA]: "Lista",
  [OrderStatus.ENTREGADA]: "Entregada",
  [OrderStatus.COBRADA]: "Cobrada",
  [OrderStatus.CERRADA]: "Cerrada",
  [OrderStatus.CANCELADA]: "Cancelada",
};

export function etiquetaTipo(tipo: OrdenEventoDTO["tipo"]): string {
  return ETIQUETAS[tipo as OrdenEventoTipo] ?? tipo;
}

export function tonoDe(tipo: OrdenEventoDTO["tipo"]): TonoEvento {
  return TONOS[tipo as OrdenEventoTipo] ?? "neutro";
}

/** Traduce un valor de `antes`/`después`: si es un estado, su etiqueta legible. */
export function etiquetaValor(valor: string | null): string | null {
  if (valor === null) return null;
  return ESTADOS[valor as OrderStatus] ?? valor;
}

/** "En cocina → Preparando" cuando hay ambos; solo uno si falta el otro. */
export function transicionTexto(evento: OrdenEventoDTO): string | null {
  const antes = etiquetaValor(evento.antes);
  const despues = etiquetaValor(evento.despues);
  if (antes && despues) return `${antes} → ${despues}`;
  return despues ?? antes;
}

/** Impacto con signo y moneda; `null` si el evento no mueve dinero. */
export function impactoTexto(impacto: number | null): string | null {
  if (impacto === null || impacto === 0) return null;
  const signo = impacto > 0 ? "+" : "−";
  return `${signo}$${Math.abs(impacto).toFixed(2)}`;
}

/** Fecha y hora legibles del asiento (formato local, 24h). */
export function fechaHora(iso: string): string {
  const d = new Date(iso);
  const fecha = d.toLocaleDateString("es-EC", {
    day: "2-digit",
    month: "short",
  });
  const hora = d.toLocaleTimeString("es-EC", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${fecha} · ${hora}`;
}

/** Mensaje cuando la orden aún no tiene eventos (no debería pasar en prod). */
export const HISTORIAL_VACIO = "Esta orden todavía no tiene eventos.";
