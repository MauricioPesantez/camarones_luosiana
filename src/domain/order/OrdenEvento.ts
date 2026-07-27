import { DomainError } from "../shared/DomainError";
import { Money } from "./Money";
import { OrdenEventoTipo } from "./OrdenEventoTipo";

/** Propiedades para crear o reconstituir un `OrdenEvento`. */
export interface OrdenEventoProps {
  id: string;
  orderId: string;
  tipo: OrdenEventoTipo;
  /** Id del autor, derivado siempre de la sesión firmada (R23.6). */
  usuarioId: string;
  /** Rol del autor al momento del evento, legible (p. ej. "ADMIN"). */
  rol: string;
  /** Descripción legible del evento para la línea de tiempo (R23.2). */
  descripcion: string;
  /** Plato afectado cuando el evento es sobre una línea (R23.2). */
  itemAfectado?: string | null;
  /** Estado o valor antes del evento, cuando aplica (R23.2). */
  antes?: string | null;
  /** Estado o valor después del evento, cuando aplica (R23.2). */
  despues?: string | null;
  /** Razón del cambio, cuando aplica (R22.2, R23.2). */
  razon?: string | null;
  /** Impacto económico del evento, cuando aplica (R23.2). */
  impacto?: Money | null;
  timestamp: Date;
}

/**
 * Entidad `OrdenEvento`: un asiento **inmutable** en la línea de tiempo de una
 * orden (R23).
 *
 * Una vez creado no se edita ni se borra (R23.5): la clase no expone ningún
 * mutador, y el repositorio solo sabe registrar y listar, nunca actualizar. La
 * identidad del autor la fija quien construye el evento a partir de la sesión
 * firmada, jamás del cuerpo de la petición (R23.6); la entidad solo la guarda.
 *
 * Distinto de `AuditEntry`: aquél es el registro global de acciones sensibles
 * (cancelaciones, cierres, overrides) que se consulta filtrando por usuario o
 * acción; éste es la biografía de **una** orden, ordenada en el tiempo y leída
 * de corrido. Un cambio de estado corriente vive aquí y no en auditoría.
 */
export class OrdenEvento {
  private constructor(
    readonly id: string,
    readonly orderId: string,
    readonly tipo: OrdenEventoTipo,
    readonly usuarioId: string,
    readonly rol: string,
    readonly descripcion: string,
    readonly itemAfectado: string | null,
    readonly antes: string | null,
    readonly despues: string | null,
    readonly razon: string | null,
    readonly impacto: Money | null,
    readonly timestamp: Date,
  ) {}

  static crear(props: OrdenEventoProps): OrdenEvento {
    const id = props.id?.trim();
    if (!id) {
      throw new DomainError("El evento requiere un id", "ORDEN_EVENTO_ID_VACIO");
    }
    const orderId = props.orderId?.trim();
    if (!orderId) {
      throw new DomainError(
        "El evento requiere la orden a la que pertenece",
        "ORDEN_EVENTO_ORDEN_VACIA",
      );
    }
    const usuarioId = props.usuarioId?.trim();
    if (!usuarioId) {
      throw new DomainError(
        "El evento requiere el id del autor",
        "ORDEN_EVENTO_USUARIO_VACIO",
      );
    }
    const descripcion = props.descripcion?.trim();
    if (!descripcion) {
      throw new DomainError(
        "El evento requiere una descripción legible",
        "ORDEN_EVENTO_DESCRIPCION_VACIA",
      );
    }

    return new OrdenEvento(
      id,
      orderId,
      props.tipo,
      usuarioId,
      props.rol?.trim() || "—",
      descripcion,
      normalizar(props.itemAfectado),
      normalizar(props.antes),
      normalizar(props.despues),
      normalizar(props.razon),
      props.impacto ?? null,
      props.timestamp,
    );
  }
}

/** Recorta un texto opcional y lo reduce a `null` si queda vacío. */
function normalizar(valor: string | null | undefined): string | null {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
}
