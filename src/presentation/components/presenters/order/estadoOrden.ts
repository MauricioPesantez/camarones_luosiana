import { OrderStatus } from "@/domain/order/OrderStatus";

/**
 * Presentación de los estados de la orden (R17.9).
 *
 * El identificador interno (`ENVIADA_A_COCINA`) no se muestra nunca: se traduce
 * a una etiqueta en español y a un tono semántico. Es lógica de vista pura, sin
 * React ni DOM, para poder probarla en Node.
 *
 * Los mapas son `Record<OrderStatus, …>` completos a propósito: agregar un
 * estado al dominio rompe la compilación hasta que se le dé etiqueta y tono, de
 * modo que ningún estado nuevo pueda llegar a la pantalla como identificador.
 */

/**
 * Tono semántico del estado, no un color.
 *
 * La correspondencia con clases vive en `CLASES_TONO`; nombrar la intención en
 * vez del color permite que el sistema de diseño (F3) introduzca tokens propios
 * de éxito/aviso sin tocar ningún sitio de llamada.
 */
export type TonoEstado =
  | "pendiente"
  | "atencion"
  | "curso"
  | "transito"
  | "cerrado"
  | "anulado";

/** Etiqueta legible en español de cada estado (R17.9). */
const ETIQUETAS: Record<OrderStatus, string> = {
  [OrderStatus.ABIERTA]: "Abierta",
  [OrderStatus.PENDIENTE_APROBACION]: "Por aprobar",
  [OrderStatus.ENVIADA_A_COCINA]: "En cocina",
  [OrderStatus.EN_PREPARACION]: "Preparando",
  [OrderStatus.LISTA]: "Lista",
  [OrderStatus.EN_CAMINO]: "En camino",
  [OrderStatus.ENTREGADA]: "Entregada",
  [OrderStatus.COBRADA]: "Cobrada",
  [OrderStatus.CERRADA]: "Cerrada",
  [OrderStatus.CANCELADA]: "Cancelada",
};

/**
 * Tono de cada estado. `atencion` marca los momentos en que alguien tiene que
 * hacer algo: la orden espera en cocina, o espera a que la despachen.
 *
 * `transito` es el pedido que ya salió pero todavía no llegó (`EN_CAMINO`,
 * R6.4). No es `cerrado` —falta lo más importante para el cliente— ni `atencion`
 * —nadie en el local puede hacer nada por él ahora mismo—: es un estado propio y
 * lleva token propio.
 */
const TONOS: Record<OrderStatus, TonoEstado> = {
  [OrderStatus.ABIERTA]: "pendiente",
  [OrderStatus.PENDIENTE_APROBACION]: "atencion",
  [OrderStatus.ENVIADA_A_COCINA]: "atencion",
  [OrderStatus.EN_PREPARACION]: "curso",
  [OrderStatus.LISTA]: "atencion",
  [OrderStatus.EN_CAMINO]: "transito",
  [OrderStatus.ENTREGADA]: "cerrado",
  [OrderStatus.COBRADA]: "cerrado",
  [OrderStatus.CERRADA]: "cerrado",
  [OrderStatus.CANCELADA]: "anulado",
};

/**
 * Clases del badge por tono. Solo tokens (R17.8), sin valores literales de
 * color. Con la paleta actual `secondary`, `accent` y `muted` son el mismo
 * color, así que la distinción se apoya en relleno vs. contorno vs. opacidad;
 * F3 introducirá tokens semánticos y solo cambiará este mapa. `transito` ya
 * tiene el suyo (`--transito`), con su prueba de contraste.
 */
const CLASES_TONO: Record<TonoEstado, string> = {
  pendiente: "border border-input text-muted-foreground",
  atencion: "bg-primary text-primary-foreground",
  curso: "border border-primary/40 bg-muted text-foreground",
  transito: "bg-transito text-transito-foreground",
  cerrado: "bg-muted text-muted-foreground",
  anulado: "bg-destructive/10 text-destructive",
};

/** Etiqueta legible del estado de una orden (R17.9). */
export function etiquetaEstado(estado: OrderStatus): string {
  return ETIQUETAS[estado];
}

/** Tono semántico del estado, para elegir su tratamiento visual. */
export function tonoEstado(estado: OrderStatus): TonoEstado {
  return TONOS[estado];
}

/** Clases del badge correspondientes a un tono. */
export function clasesTono(tono: TonoEstado): string {
  return CLASES_TONO[tono];
}
