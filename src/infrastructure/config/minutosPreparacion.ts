import { MINUTOS_PREPARACION_DEFECTO } from "@/domain/menu/minutosPreparacion";

/** Nombre de la variable de entorno que sobreescribe el valor por defecto. */
export const VAR_MINUTOS_PREPARACION_DEFECTO = "MINUTOS_PREPARACION_DEFECTO";

/**
 * Resuelve el valor por defecto **configurable** de minutos de preparación
 * (R24.6): el que se usa para estimar cuando un plato no lo tiene definido.
 *
 * Configurable por entorno (`MINUTOS_PREPARACION_DEFECTO`) para poder afinarlo
 * en el local sin recompilar. Un valor ausente, no numérico o no positivo cae en
 * el fallback del dominio en vez de propagar basura: el semáforo debe seguir
 * funcionando con una configuración mal escrita, que es como se rompió en
 * producción (el estimado quedó en cero y el semáforo dejó de significar nada).
 *
 * Vive en infraestructura porque leer el entorno no es asunto del dominio; el
 * valor entra a los casos de uso por inyección, no por lectura directa.
 */
export function minutosPreparacionDefecto(
  entorno: Record<string, string | undefined> = process.env,
): number {
  const crudo = entorno[VAR_MINUTOS_PREPARACION_DEFECTO];
  if (crudo === undefined || crudo.trim() === "") {
    return MINUTOS_PREPARACION_DEFECTO;
  }
  const valor = Number(crudo);
  if (!Number.isInteger(valor) || valor < 1) {
    return MINUTOS_PREPARACION_DEFECTO;
  }
  return valor;
}
