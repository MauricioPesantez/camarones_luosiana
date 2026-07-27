/**
 * Detalle de un Plato cuya cantidad solicitada excede el `stockDelDia`
 * disponible al momento de pedir una Aprobacion_Stock (R21.1, R21.2).
 *
 * Es un **snapshot inmutable**: se congela cuando se solicita la aprobación y no
 * se recalcula después. `disponible` es el stock que había en ese instante;
 * puede haber cambiado para cuando el administrador decide. Sirve de evidencia
 * de qué se pidió de más (R21.9), no de fuente de verdad del stock actual.
 */
export interface Faltante {
  readonly menuItemId: string;
  /** Nombre del plato al momento de la solicitud (snapshot legible). */
  readonly nombre: string;
  /** Cantidad total pedida del plato en la orden. */
  readonly solicitado: number;
  /** Stock disponible del plato cuando se solicitó la aprobación. */
  readonly disponible: number;
}

/** Unidades que no alcanzaban a cubrirse con el stock del momento. */
export function faltanteDe(f: Faltante): number {
  return Math.max(0, f.solicitado - f.disponible);
}
