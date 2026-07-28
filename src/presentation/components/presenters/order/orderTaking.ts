import { OrderChannel } from "@/domain/order/OrderChannel";
import { MAX_OBSERVACION } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { CrearOrdenPayload } from "@/presentation/api/orders";
import type { MenuItemDTO, OrderDTO } from "@/presentation/http/dto";

/**
 * Lógica de vista pura de la pantalla de toma de orden.
 *
 * Sin React ni fetching: mensajes de feedback, validación del formulario de
 * canal (espejo cliente de R4.4/R4.5 para UX inmediata; el dominio sigue siendo
 * la autoridad) y banderas derivadas. Aislado para poder probarlo en Node.
 */

/** Toast al agregar un ítem (R5.3): "{plato} agregado". */
export const mensajeAgregado = (plato: string): string => `${plato} agregado`;

/** Toast sutil al quitar un ítem (R5.4): "{plato} quitado". */
export const mensajeQuitado = (plato: string): string => `${plato} quitado`;

/** Toast al confirmar el envío a cocina (R17.3). */
export const mensajeOrdenEnviada = "Orden enviada a cocina";

/** Mensaje del modal de envío a cocina (R17.3): "Se enviarán N ítems...". */
export function mensajeConfirmarEnvio(numItems: number): string {
  const unidad = numItems === 1 ? "ítem" : "ítems";
  return `Se enviarán ${numItems} ${unidad} a cocina. ¿Continuar?`;
}

/**
 * Textos de despacho por canal (R6.4, R17.3).
 *
 * "Entregar" son tres acciones físicas distintas y hasta ahora compartían un
 * solo texto genérico: en `RETIRAR` el cliente recoge en el local, en `DELIVERY`
 * primero sale a la calle y después llega. Un rótulo que no dice cuál de las
 * tres es parte de por qué el clic se sentía burocrático.
 *
 * `SALON` no tiene paso de entrega —el mesero sirve y cobra—, pero el `Record`
 * es exhaustivo a propósito: un canal nuevo no compila hasta tener sus textos.
 */
interface TextosDespacho {
  /** Rótulo del control en la lista de activas. */
  readonly accion: string;
  /** Cuerpo del modal de confirmación. */
  readonly confirmacion: string;
  /** Toast posterior. */
  readonly toast: string;
}

const ENTREGA: Record<OrderChannel, TextosDespacho> = {
  [OrderChannel.SALON]: {
    accion: "Entregar",
    confirmacion: "entregada en mesa",
    toast: "Orden entregada",
  },
  [OrderChannel.RETIRAR]: {
    accion: "Entregar",
    confirmacion: "retirada por el cliente",
    toast: "Orden retirada por el cliente",
  },
  [OrderChannel.DELIVERY]: {
    accion: "Entregar",
    confirmacion: "entregada al cliente",
    toast: "Orden entregada al cliente",
  },
};

/** Rótulo del control de entrega, según el canal (R6.4). */
export function etiquetaEntregar(canal: OrderChannel): string {
  return ENTREGA[canal].accion;
}

/** Toast tras confirmar la entrega (R6.4, R17.3). */
export function mensajeOrdenEntregada(canal: OrderChannel): string {
  return ENTREGA[canal].toast;
}

/** Mensaje del modal de entrega (R6.4): identifica la orden por su número. */
export function mensajeConfirmarEntrega(
  numero: number,
  canal: OrderChannel,
): string {
  const etiqueta = numero > 0 ? `la orden #${numero}` : "esta orden";
  return `Se marcará ${etiqueta} como ${ENTREGA[canal].confirmacion}. ¿Continuar?`;
}

/** Rótulo del control que saca la orden a reparto (R6.4). */
export const ETIQUETA_DESPACHAR = "Marcar en camino";

/** Toast tras despachar la orden a reparto (R6.4). */
export const mensajeOrdenEnCamino = "Orden en camino";

/** Mensaje del modal de despacho a reparto (R6.4). */
export function mensajeConfirmarDespacho(numero: number): string {
  const etiqueta = numero > 0 ? `La orden #${numero}` : "Esta orden";
  return `${etiqueta} sale a reparto y el cliente la verá "en camino". ¿Continuar?`;
}

/** Mensaje del modal danger de cancelación (R17.2). Texto exacto de la spec. */
export const MENSAJE_CANCELAR =
  "Se cancelará y quedará en el historial de auditoría. ¿Continuar?";

export interface ChannelFormData {
  canal: OrderChannel;
  mesa?: number | null;
  clienteNombre?: string | null;
  clienteDireccion?: string | null;
  clienteTelefono?: string | null;
}

/**
 * Valida los datos requeridos según el canal (R4.4, R4.5). Devuelve el mensaje
 * de error para mostrar inline, o `null` si es válido.
 */
export function validarDatosDeCanal(data: ChannelFormData): string | null {
  if (data.canal === OrderChannel.SALON) {
    if (data.mesa == null || !Number.isInteger(data.mesa) || data.mesa <= 0) {
      return "Ingresa el número de mesa";
    }
  }
  if (data.canal === OrderChannel.DELIVERY) {
    if (!data.clienteDireccion || data.clienteDireccion.trim() === "") {
      return "Ingresa la dirección del cliente";
    }
  }
  // R4.6: sin nombre no hay forma de entregar el pedido correcto cuando quien
  // lo recoge no es quien lo pidió, ni a quién buscar en la puerta.
  if (
    data.canal === OrderChannel.DELIVERY ||
    data.canal === OrderChannel.RETIRAR
  ) {
    if (!data.clienteNombre || data.clienteNombre.trim() === "") {
      return "Ingresa el nombre del cliente";
    }
  }
  return null;
}

/** Un plato se puede agregar solo si está disponible y con stock (R3, R5.1). */
export function puedeAgregarPlato(item: MenuItemDTO): boolean {
  return item.disponible && item.stockDelDia > 0;
}

/**
 * Al **componer** un borrador se puede pedir un plato disponible aunque su stock
 * ya se haya agotado en el carrito: pedir de más es lo que dispara la Aprobacion
 * _Stock (R21.1). Un plato 86 (`disponible=false`) sigue sin poder pedirse.
 */
export function puedeComponerPlato(item: MenuItemDTO): boolean {
  return item.disponible;
}

/** Un plato faltante en el borrador: se pidió más de lo que hay (R21.1). */
export interface FaltanteBorrador {
  menuItemId: string;
  nombre: string;
  solicitado: number;
  disponible: number;
}

/**
 * Compara lo pedido en el borrador contra el stock **real** del menú (no el
 * local ya descontado) y devuelve los platos cuya cantidad excede el disponible.
 * Es el espejo cliente de `SolicitarAprobacionStock.calcularFaltantes`; el
 * servidor sigue siendo la autoridad.
 */
export function faltantesDelBorrador(
  lineas: readonly DraftLine[],
  menu: readonly MenuItemDTO[],
): FaltanteBorrador[] {
  const faltantes: FaltanteBorrador[] = [];
  for (const linea of lineas) {
    const plato = menu.find((m) => m.id === linea.menuItemId);
    if (plato && linea.cantidad > plato.stockDelDia) {
      faltantes.push({
        menuItemId: linea.menuItemId,
        nombre: linea.nombre,
        solicitado: linea.cantidad,
        disponible: plato.stockDelDia,
      });
    }
  }
  return faltantes;
}

/** ¿El borrador pide más stock del disponible? (R21.1). */
export function borradorExcedeStock(
  lineas: readonly DraftLine[],
  menu: readonly MenuItemDTO[],
): boolean {
  return faltantesDelBorrador(lineas, menu).length > 0;
}

/**
 * ¿La orden admite editar ítems **sin razón**? (R5.1, R5.5): `ABIERTA` y el
 * running tab, que ahora es `LISTA` en `SALON`.
 *
 * Espejo exacto de `permiteAgregarSinRazon` en los casos de uso. Fuera de eso la
 * edición pasa por el modal de modificación, que exige motivo (R22.2): ver
 * `permiteModificar`.
 */
export function permiteEditarItems(order: OrderDTO): boolean {
  if (order.estado === OrderStatus.ABIERTA) return true;
  return (
    order.estado === OrderStatus.LISTA && order.canal === OrderChannel.SALON
  );
}

/**
 * ¿Se puede **bajar** la cantidad de una línea sin razón? Solo en `ABIERTA`.
 *
 * En el running tab de `LISTA` la cantidad solo sube: la comida ya está hecha y
 * R22.3 prohíbe reducir por debajo de lo preparado. Sin este corte, el stepper
 * ofrecería por la puerta de atrás justo lo que la modificación auditada niega.
 */
export function permiteReducirItems(order: OrderDTO): boolean {
  return order.estado === OrderStatus.ABIERTA;
}

/**
 * Estados en los que se puede quitar una línea sin razón (R5.1). Solo `ABIERTA`:
 * la cuenta abierta de `ENTREGADA` únicamente acumula hasta el cobro, así que
 * mostrar la ✕ ahí sería ofrecer un control que siempre falla.
 */
export function permiteQuitarItems(estado: OrderDTO["estado"]): boolean {
  return estado === OrderStatus.ABIERTA;
}

/** Solo se envía a cocina desde `ABIERTA` y con al menos un ítem (R6.1). */
export function puedeEnviarACocina(order: OrderDTO): boolean {
  return order.estado === OrderStatus.ABIERTA && order.items.length > 0;
}

/**
 * ¿Se puede marcar la orden como entregada? (R6.4). Depende del canal: en
 * `RETIRAR` el cliente la recoge desde `LISTA`; en `DELIVERY` la entrega solo
 * ocurre cuando el pedido ya iba `EN_CAMINO`. `SALON` no pasa por aquí: el
 * mesero sirve y cobra.
 */
export function puedeEntregar(order: OrderDTO): boolean {
  if (order.canal === OrderChannel.RETIRAR) {
    return order.estado === OrderStatus.LISTA;
  }
  return (
    order.canal === OrderChannel.DELIVERY &&
    order.estado === OrderStatus.EN_CAMINO
  );
}

/** Solo `DELIVERY` sale a reparto, y solo desde `LISTA` (R6.4). */
export function puedeDespachar(order: OrderDTO): boolean {
  return (
    order.canal === OrderChannel.DELIVERY && order.estado === OrderStatus.LISTA
  );
}

/**
 * Minutos que la orden lleva esperando en el pase, o `null` si no está `LISTA`.
 *
 * Es la compensación por que `SALON` ya no tenga estado `ENTREGADA`: el mesero
 * dejó de distinguir "llévalo a la mesa" de "cóbrale a la mesa", y sin clic no
 * hay dato, pero sí hay tiempo. "Lista hace 1 min" es ve a buscarla; "Lista hace
 * 25 min" es ya está comiendo. Se trunca hacia abajo, como el cronómetro del KDS.
 */
export function minutosListaHace(
  order: OrderDTO,
  ahora: Date,
): number | null {
  if (order.estado !== OrderStatus.LISTA || !order.listaEn) {
    return null;
  }
  const desde = new Date(order.listaEn).getTime();
  if (Number.isNaN(desde)) {
    return null;
  }
  return Math.max(0, Math.floor((ahora.getTime() - desde) / 60_000));
}

/** Texto del tiempo en el pase: "Lista recién" el primer minuto. */
export function etiquetaListaHace(minutos: number): string {
  return minutos < 1 ? "Lista recién" : `Lista hace ${minutos} min`;
}

/** Total de unidades en la orden (suma de cantidades). */
export function totalUnidades(order: OrderDTO): number {
  return order.items.reduce((acc, it) => acc + it.cantidad, 0);
}

// ---------------------------------------------------------------------------
// Borrador de orden (compose): arma la orden completa en memoria y se crea al
// final en una sola operación. El stock se descuenta localmente sobre el menú
// ya cargado; no se vuelve a consultar el servidor por cada ítem.
// ---------------------------------------------------------------------------

export { MAX_OBSERVACION };

/** Recargo fijo de envases en DELIVERY/RETIRAR (espejo de R8.2 en cliente). */
export const RECARGO_ENVASES = 0.5;

/** Una línea del carrito en el borrador (aún sin persistir). */
export interface DraftLine {
  menuItemId: string;
  nombre: string;
  precioUnit: number;
  cantidad: number;
  /** Indicación de preparación de la línea (R19.1). */
  observacion: string;
}

/** Datos de canal editables del borrador (mesa/envío como texto de input). */
export interface OrderDraft {
  canal: OrderChannel;
  mesa: string;
  clienteNombre: string;
  clienteDireccion: string;
  clienteTelefono: string;
  envio: string;
  /** Indicación de preparación para la orden completa (R19.2). */
  observacion: string;
  lineas: DraftLine[];
}

/** Borrador vacío inicial (canal SALON por defecto). */
export function borradorInicial(): OrderDraft {
  return {
    canal: OrderChannel.SALON,
    mesa: "",
    clienteNombre: "",
    clienteDireccion: "",
    clienteTelefono: "",
    envio: "",
    observacion: "",
    lineas: [],
  };
}

/** Cantidad de un plato ya presente en el carrito del borrador. */
export function cantidadEnBorrador(
  lineas: readonly DraftLine[],
  menuItemId: string,
): number {
  return lineas.find((l) => l.menuItemId === menuItemId)?.cantidad ?? 0;
}

/** Agrega una unidad del plato al borrador (o incrementa su cantidad). */
export function agregarAlBorrador(
  lineas: readonly DraftLine[],
  item: MenuItemDTO,
): DraftLine[] {
  const existente = lineas.find((l) => l.menuItemId === item.id);
  if (existente) {
    return lineas.map((l) =>
      l.menuItemId === item.id ? { ...l, cantidad: l.cantidad + 1 } : l,
    );
  }
  return [
    ...lineas,
    {
      menuItemId: item.id,
      nombre: item.nombre,
      precioUnit: item.precio,
      cantidad: 1,
      observacion: "",
    },
  ];
}

/**
 * Fija la cantidad de una línea del borrador (R5.6). Cantidad absoluta, igual
 * que el endpoint: el stepper escribe el valor final, no un incremento.
 * Por debajo de 1 no hace nada; quitar la línea es una acción aparte.
 */
export function cambiarCantidadBorrador(
  lineas: readonly DraftLine[],
  menuItemId: string,
  cantidad: number,
): DraftLine[] {
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    return [...lineas];
  }
  return lineas.map((l) => (l.menuItemId === menuItemId ? { ...l, cantidad } : l));
}

/** Registra la observación de preparación de una línea del borrador (R19.1). */
export function cambiarObservacionBorrador(
  lineas: readonly DraftLine[],
  menuItemId: string,
  observacion: string,
): DraftLine[] {
  return lineas.map((l) =>
    l.menuItemId === menuItemId
      ? { ...l, observacion: observacion.slice(0, MAX_OBSERVACION) }
      : l,
  );
}

/** Quita una unidad del plato del borrador; elimina la línea al llegar a 0. */
export function quitarDelBorrador(
  lineas: readonly DraftLine[],
  menuItemId: string,
): DraftLine[] {
  return lineas
    .map((l) =>
      l.menuItemId === menuItemId ? { ...l, cantidad: l.cantidad - 1 } : l,
    )
    .filter((l) => l.cantidad > 0);
}

/**
 * Menú con el stock ajustado por lo que ya está en el carrito, para que el grid
 * refleje el stock restante sin volver a consultar al servidor (evita el fetch
 * por ítem). Un plato cuyo stock local llega a 0 queda deshabilitado.
 */
export function menuConStockLocal(
  menu: readonly MenuItemDTO[],
  lineas: readonly DraftLine[],
): MenuItemDTO[] {
  return menu.map((item) => {
    const enCarrito = cantidadEnBorrador(lineas, item.id);
    if (enCarrito === 0) return item;
    return { ...item, stockDelDia: Math.max(0, item.stockDelDia - enCarrito) };
  });
}

/** Resumen de montos del borrador (subtotal, envases, envío, total). */
export interface ResumenBorrador {
  subtotal: number;
  envases: number;
  envio: number;
  total: number;
}

/** Calcula los montos del borrador replicando las reglas del dominio (R8). */
export function resumenBorrador(draft: OrderDraft): ResumenBorrador {
  const subtotal = draft.lineas.reduce(
    (acc, l) => acc + l.precioUnit * l.cantidad,
    0,
  );
  const envases =
    draft.canal === OrderChannel.DELIVERY || draft.canal === OrderChannel.RETIRAR
      ? RECARGO_ENVASES
      : 0;
  const envio =
    draft.canal === OrderChannel.DELIVERY ? Number(draft.envio) || 0 : 0;
  return { subtotal, envases, envio, total: subtotal + envases + envio };
}

/** Total de unidades en el borrador. */
export function totalUnidadesBorrador(lineas: readonly DraftLine[]): number {
  return lineas.reduce((acc, l) => acc + l.cantidad, 0);
}

/** El borrador se puede crear si tiene al menos un ítem y el canal es válido. */
export function puedeCrearBorrador(draft: OrderDraft): boolean {
  return draft.lineas.length > 0 && validarDatosDeCanal(draftAChannelData(draft)) === null;
}

/** Proyecta el borrador a los datos de canal para validación. */
function draftAChannelData(draft: OrderDraft): ChannelFormData {
  return {
    canal: draft.canal,
    mesa: draft.mesa.trim() === "" ? null : Number(draft.mesa),
    clienteNombre: draft.clienteNombre.trim() || null,
    clienteDireccion: draft.clienteDireccion.trim() || null,
    clienteTelefono: draft.clienteTelefono.trim() || null,
  };
}

/** Valida el borrador (datos de canal). Devuelve mensaje inline o `null`. */
export function validarBorrador(draft: OrderDraft): string | null {
  return validarDatosDeCanal(draftAChannelData(draft));
}

/** Construye el payload de creación a partir del borrador. */
export function borradorAPayload(draft: OrderDraft): CrearOrdenPayload {
  const datos = draftAChannelData(draft);
  return {
    canal: datos.canal,
    mesa: datos.mesa,
    clienteNombre: datos.clienteNombre,
    clienteDireccion: datos.clienteDireccion,
    clienteTelefono: datos.clienteTelefono,
    envio:
      draft.canal === OrderChannel.DELIVERY && draft.envio.trim() !== ""
        ? Number(draft.envio)
        : undefined,
    observacion: draft.observacion.trim() || null,
    items: draft.lineas.map((l) => ({
      menuItemId: l.menuItemId,
      cantidad: l.cantidad,
      observacion: l.observacion.trim() || null,
    })),
  };
}
