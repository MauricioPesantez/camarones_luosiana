/**
 * Estado de una orden dentro de su ciclo de vida (R6).
 *
 * Se modela como un objeto constante + tipo unión de literales para mantener
 * el dominio puro (sin depender del enum generado por Prisma). Los valores
 * coinciden exactamente con el enum `OrderStatus` del esquema Prisma.
 *
 * `PENDIENTE_APROBACION` (R21): una orden que se solicitó con más cantidad que
 * el stock disponible y espera el visto bueno de un administrador. No consume
 * stock ni aparece en el KDS hasta que se aprueba; es un estado **inicial**
 * alternativo (la orden se crea directamente ahí, no se llega desde `ABIERTA`).
 *
 * `EN_CAMINO` (R6.4): el pedido salió del restaurante pero todavía no llegó a su
 * destino. Solo es alcanzable en canal `DELIVERY`; `ENTREGADA` aplastaba dos
 * momentos que el cliente vive como distintos —la moto salió y la moto llegó—.
 *
 * La máquina de estados **depende del canal**: `LISTA` tiene un sucesor distinto
 * en cada uno y `SALON` no alcanza ni `EN_CAMINO` ni `ENTREGADA`. La tabla vive
 * en `Order.TRANSICIONES` y se consulta con `Order.transicionesDesde(canal, …)`.
 */
export const OrderStatus = {
  ABIERTA: "ABIERTA",
  PENDIENTE_APROBACION: "PENDIENTE_APROBACION",
  ENVIADA_A_COCINA: "ENVIADA_A_COCINA",
  EN_PREPARACION: "EN_PREPARACION",
  LISTA: "LISTA",
  EN_CAMINO: "EN_CAMINO",
  ENTREGADA: "ENTREGADA",
  COBRADA: "COBRADA",
  CERRADA: "CERRADA",
  CANCELADA: "CANCELADA",
} as const;

/** Unión de los valores válidos de estado de orden. */
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

/** Lista de todos los estados válidos (útil para validación e iteración). */
export const ORDER_STATUSES: readonly OrderStatus[] = Object.values(OrderStatus);

/** Type guard: indica si un valor arbitrario es un `OrderStatus` válido. */
export function esOrderStatus(valor: unknown): valor is OrderStatus {
  return (
    typeof valor === "string" &&
    (ORDER_STATUSES as readonly string[]).includes(valor)
  );
}
