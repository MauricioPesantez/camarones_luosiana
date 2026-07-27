import { DomainError } from "../shared/DomainError";

/**
 * Tiempo de preparación de los platos y estimación por orden (R24.1, R24.2,
 * R24.6). Código puro, sin dependencias: lo usa la entidad `MenuItem` para
 * validar su campo y los casos de uso para calcular el estimado de una orden.
 */

/**
 * Valor por defecto cuando un plato no tiene `minutosPreparacion` definido
 * (R24.6).
 *
 * Es el **fallback** del sistema, no la configuración: el valor efectivo se
 * resuelve en infraestructura (`minutosPreparacionDefecto()`), que permite
 * sobreescribirlo por entorno sin recompilar. Aquí vive el número que se usa
 * cuando no hay configuración, para que el dominio nunca dependa del entorno.
 *
 * En producción el semáforo quedó permanentemente en cero porque el cálculo
 * dependía de nombres de categoría que ya no existían; un valor por defecto
 * explícito hace imposible ese modo de fallo: la peor estimación posible es
 * genérica, nunca ausente.
 */
export const MINUTOS_PREPARACION_DEFECTO = 15;

/** Cota superior de cordura: media jornada por plato ya es un error de captura. */
export const MINUTOS_PREPARACION_MAX = 600;

/**
 * Valida los minutos de preparación de un plato (R24.1). `null` es válido y
 * significa "sin definir": el estimado usará el valor por defecto y el catálogo
 * lo advertirá (R24.6).
 */
export function validarMinutosPreparacion(minutos: number | null): void {
  if (minutos === null) {
    return;
  }
  if (!Number.isInteger(minutos)) {
    throw new DomainError(
      "Los minutos de preparación deben ser un entero",
      "MENU_ITEM_MINUTOS_NO_ENTERO",
    );
  }
  if (minutos < 1 || minutos > MINUTOS_PREPARACION_MAX) {
    throw new DomainError(
      `Los minutos de preparación deben estar entre 1 y ${MINUTOS_PREPARACION_MAX}`,
      "MENU_ITEM_MINUTOS_FUERA_DE_RANGO",
    );
  }
}

/**
 * Minutos estimados de una orden a partir de los minutos de cada uno de sus
 * platos (R24.2), resolviendo con `porDefecto` los que no lo tengan definido
 * (R24.6).
 *
 * **Se toma el máximo, no la suma.** La cocina prepara los platos en paralelo:
 * la orden está lista cuando termina el plato más lento, no cuando se acumulan
 * todos los tiempos. Sumar daría estimados absurdos (una orden de seis platos
 * pasaría de hora y media) y el semáforo marcaría "a tiempo" cuando la orden ya
 * está retrasada de verdad, que es exactamente lo que el requisito quiere
 * evitar. Por el mismo motivo la cantidad de unidades no alarga el estimado:
 * tres ceviches salen de la misma tanda.
 *
 * Una orden sin platos no tiene nada que estimar y devuelve `porDefecto`; así el
 * cronómetro siempre tiene una referencia positiva contra la que medir y
 * `nivelUrgencia` nunca divide por cero.
 */
export function minutosEstimadosDe(
  minutosPorPlato: readonly (number | null)[],
  porDefecto: number = MINUTOS_PREPARACION_DEFECTO,
): number {
  const resueltos = minutosPorPlato.map((m) => m ?? porDefecto);
  if (resueltos.length === 0) {
    return porDefecto;
  }
  return Math.max(...resueltos);
}
