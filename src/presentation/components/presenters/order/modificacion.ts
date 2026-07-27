import type { AccionModificacion } from "@/application/use-cases/orders/ModificarOrdenEnCocina";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { MenuItemDTO, OrderDTO } from "@/presentation/http/dto";

/**
 * Lógica de vista pura de la modificación de una orden ya enviada a cocina
 * (R22). Sin React ni fetching, para poder probarla en Node.
 *
 * El servidor sigue siendo la autoridad: cada regla de aquí es un espejo
 * cliente que da respuesta inmediata y evita mandar diffs que se sabe que van a
 * fallar. `ModificarOrdenEnCocina` las vuelve a hacer cumplir.
 */

/** Cambios en curso dentro del modal, antes de confirmar. */
export interface DraftModificacion {
  /** Cantidad deseada de cada línea existente, por `orderItemId`. */
  cantidades: Readonly<Record<string, number>>;
  /** Líneas marcadas para eliminar. */
  quitados: readonly string[];
  /** Platos nuevos a agregar y su cantidad, por `menuItemId`. */
  agregados: Readonly<Record<string, number>>;
  /** Motivo obligatorio (R22.2). */
  razon: string;
}

/** Borrador inicial: la orden tal cual está, sin cambios ni razón. */
export function borradorModificacion(order: OrderDTO): DraftModificacion {
  return {
    cantidades: Object.fromEntries(
      order.items.map((it) => [it.id, it.cantidad]),
    ),
    quitados: [],
    agregados: {},
    razon: "",
  };
}

/** ¿La orden está en un estado que admite modificación con razón? (R22.1). */
export function permiteModificar(estado: OrderDTO["estado"]): boolean {
  return (
    estado === OrderStatus.ENVIADA_A_COCINA ||
    estado === OrderStatus.EN_PREPARACION ||
    estado === OrderStatus.LISTA
  );
}

/** Fija la cantidad de una línea existente. Por debajo de 1 no hace nada. */
export function fijarCantidad(
  draft: DraftModificacion,
  orderItemId: string,
  cantidad: number,
): DraftModificacion {
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    return draft;
  }
  return {
    ...draft,
    cantidades: { ...draft.cantidades, [orderItemId]: cantidad },
  };
}

/** Marca o desmarca una línea para eliminarla. */
export function alternarQuitar(
  draft: DraftModificacion,
  orderItemId: string,
): DraftModificacion {
  const quitados = draft.quitados.includes(orderItemId)
    ? draft.quitados.filter((id) => id !== orderItemId)
    : [...draft.quitados, orderItemId];
  return { ...draft, quitados };
}

/** Suma una unidad de un plato nuevo al diff. */
export function agregarPlato(
  draft: DraftModificacion,
  menuItemId: string,
): DraftModificacion {
  return {
    ...draft,
    agregados: {
      ...draft.agregados,
      [menuItemId]: (draft.agregados[menuItemId] ?? 0) + 1,
    },
  };
}

/** Quita una unidad de un plato nuevo; al llegar a 0 desaparece del diff. */
export function quitarPlato(
  draft: DraftModificacion,
  menuItemId: string,
): DraftModificacion {
  const restante = (draft.agregados[menuItemId] ?? 0) - 1;
  const agregados = { ...draft.agregados };
  if (restante > 0) {
    agregados[menuItemId] = restante;
  } else {
    delete agregados[menuItemId];
  }
  return { ...draft, agregados };
}

/**
 * Traduce el borrador al diff que entiende el caso de uso, omitiendo las líneas
 * que no cambiaron. Una línea marcada para quitar no emite además un cambio de
 * cantidad: sería una segunda acción sobre la misma línea y el servidor la
 * rechaza (`ORDER_MODIFICACION_ACCION_DUPLICADA`).
 */
export function accionesDe(
  draft: DraftModificacion,
  order: OrderDTO,
): AccionModificacion[] {
  const acciones: AccionModificacion[] = [];

  for (const item of order.items) {
    if (draft.quitados.includes(item.id)) {
      acciones.push({ tipo: "quitar", orderItemId: item.id });
      continue;
    }
    const cantidad = draft.cantidades[item.id] ?? item.cantidad;
    if (cantidad !== item.cantidad) {
      acciones.push({ tipo: "cambiar_cantidad", orderItemId: item.id, cantidad });
    }
  }

  for (const [menuItemId, cantidad] of Object.entries(draft.agregados)) {
    if (cantidad > 0) {
      acciones.push({ tipo: "agregar", menuItemId, cantidad });
    }
  }

  return acciones;
}

/** Impacto económico del diff, tal como lo verá el usuario antes de confirmar. */
export interface ResumenModificacion {
  totalAnterior: number;
  totalNuevo: number;
  /** `totalNuevo − totalAnterior`; negativa si la modificación abarata. */
  diferencia: number;
}

/**
 * Calcula el total resultante del diff (R22.7).
 *
 * `envases` y `envio` se arrastran del pedido tal como están, no se recalculan
 * ni se descartan: en producción, editar una orden borraba silenciosamente el
 * recargo y el envío del total (bug #9 de la V1, R5.8, R22.5). Solo cambia el
 * subtotal, que es lo único que dependen de las líneas.
 */
export function resumenModificacion(
  order: OrderDTO,
  draft: DraftModificacion,
  menu: readonly MenuItemDTO[],
): ResumenModificacion {
  let subtotal = 0;

  for (const item of order.items) {
    if (draft.quitados.includes(item.id)) continue;
    subtotal += item.precioUnit * (draft.cantidades[item.id] ?? item.cantidad);
  }

  for (const [menuItemId, cantidad] of Object.entries(draft.agregados)) {
    const plato = menu.find((m) => m.id === menuItemId);
    if (plato) subtotal += plato.precio * cantidad;
  }

  const totalNuevo = redondear(subtotal + order.envases + order.envio);
  return {
    totalAnterior: order.total,
    totalNuevo,
    diferencia: redondear(totalNuevo - order.total),
  };
}

/**
 * Motivo por el que el diff todavía no se puede confirmar, o `null` si está
 * listo. Devuelve un solo mensaje: es lo que se muestra bajo el botón.
 */
export function errorModificacion(
  order: OrderDTO,
  draft: DraftModificacion,
): string | null {
  if (accionesDe(draft, order).length === 0) {
    return "No hay ningún cambio que guardar";
  }
  if (draft.razon.trim() === "") {
    return "Escribe el motivo de la modificación";
  }

  // R22.3: en LISTA todo lo que está en la orden ya se cocinó.
  if (order.estado === OrderStatus.LISTA) {
    const quitado = order.items.find((it) => draft.quitados.includes(it.id));
    if (quitado) {
      return `No se puede eliminar ${quitado.nombrePlato}: ya está preparado`;
    }
    const reducido = order.items.find(
      (it) => (draft.cantidades[it.id] ?? it.cantidad) < it.cantidad,
    );
    if (reducido) {
      return `No se puede reducir ${reducido.nombrePlato} por debajo de las ${reducido.cantidad} unidades ya preparadas`;
    }
  }

  return null;
}

/** Formatea la diferencia con signo explícito, para que se lea de un vistazo. */
export function textoDiferencia(diferencia: number): string {
  const signo = diferencia > 0 ? "+" : diferencia < 0 ? "−" : "";
  return `${signo}$${Math.abs(diferencia).toFixed(2)}`;
}

/** Toast tras una modificación aplicada (R17.3). */
export function mensajeModificada(diferencia: number): string {
  return diferencia === 0
    ? "Orden modificada"
    : `Orden modificada · ${textoDiferencia(diferencia)}`;
}

/** Evita los arrastres binarios al sumar precios decimales en el cliente. */
function redondear(valor: number): number {
  return Math.round(valor * 100) / 100;
}
