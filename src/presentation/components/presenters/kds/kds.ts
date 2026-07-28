import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

/**
 * Lógica de vista pura del KDS (pantalla de cocina).
 *
 * Sin React ni fetching: qué órdenes ve cocina, orden de la cola, badges y
 * mensajes. Aislado para probarlo en Node; el container y los presenters solo
 * consumen estas funciones.
 */

/** Intervalo de polling dentro del rango permitido (R14.1: 3–5s). */
export const INTERVALO_POLLING_MS = 4000;

/**
 * Cada cuánto avanza el cronómetro de las tarjetas (R24.3).
 *
 * Es independiente del polling: los minutos transcurridos se calculan en el
 * cliente a partir de `enviadaACocinaEn`, así que el reloj no necesita una
 * petición para moverse. Cuatro veces por minuto basta para que el cambio de
 * minuto se vea sin latencia perceptible y sin re-renderizar la cola de balde.
 */
export const INTERVALO_CRONOMETRO_MS = 15_000;

/**
 * Estados relevantes para cocina: enviada (sin atender), en preparación y lista
 * (esperando que el mesero la entregue). Se excluyen `ABIERTA` (aún en toma),
 * `ENTREGADA`/`COBRADA` y los terminales.
 */
const ESTADOS_COCINA: readonly OrderStatus[] = [
  OrderStatus.ENVIADA_A_COCINA,
  OrderStatus.EN_PREPARACION,
  OrderStatus.LISTA,
];

/**
 * Estados en los que la orden es trabajo pendiente para cocina. Una orden
 * `LISTA` sigue en la cola —cocina la ve hasta que el mesero la retira— pero ya
 * no hay nada que cocinar en ella.
 */
const ESTADOS_POR_COCINAR: readonly OrderStatus[] = [
  OrderStatus.ENVIADA_A_COCINA,
  OrderStatus.EN_PREPARACION,
];

/** Una orden sin atender es la que llegó a cocina y aún no se inicia (R14.3). */
export function sinAtender(order: OrderDTO): boolean {
  return order.estado === OrderStatus.ENVIADA_A_COCINA;
}

/* -------------------------------------------------------------------------- */
/*  Identidad operativa de la orden                                            */
/* -------------------------------------------------------------------------- */

/**
 * Etiquetas cortas y exhaustivas para el badge de canal. Se mantienen en la
 * lógica de vista pura para que agregar un canal rompa la compilación hasta que
 * cocina reciba un nombre legible (R17.9).
 */
const ETIQUETAS_CANAL: Record<OrderChannel, string> = {
  [OrderChannel.SALON]: "Salón",
  [OrderChannel.RETIRAR]: "Retirar",
  [OrderChannel.DELIVERY]: "Delivery",
};

/** Etiqueta legible del canal para el badge de la tarjeta. */
export function etiquetaCanal(canal: OrderChannel): string {
  return ETIQUETAS_CANAL[canal];
}

/**
 * Referencia principal que cocina necesita para despachar: mesa en salón y
 * cliente en pedidos externos. Los fallbacks siguen siendo legibles si una
 * orden histórica antecede a la validación obligatoria de esos datos.
 */
export function referenciaOrden(order: OrderDTO): string {
  if (order.canal === OrderChannel.SALON) {
    return order.mesa ? `Mesa ${order.mesa}` : "Salón";
  }
  const cliente = order.clienteNombre?.trim();
  if (cliente) {
    return cliente;
  }
  return order.canal === OrderChannel.DELIVERY
    ? "Cliente delivery"
    : "Cliente por retirar";
}

/* -------------------------------------------------------------------------- */
/*  Semáforo de urgencia (R24)                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Nivel de urgencia de una orden según el porcentaje de su tiempo estimado ya
 * consumido (R24.4).
 */
export type NivelUrgencia = "A_TIEMPO" | "PROXIMA" | "URGENTE" | "RETRASADA";

/** Cortes de los cuatro niveles, en porcentaje de tiempo consumido (R24.4). */
export const CORTE_PROXIMA = 60;
export const CORTE_URGENTE = 90;
export const CORTE_RETRASADA = 100;

/**
 * Minutos transcurridos desde que la orden salió a cocina (R24.3), o `null` si
 * aún no tiene marca de envío (nunca salió, o es una orden anterior a R24).
 *
 * Se deriva de `enviadaACocinaEn`, **no** de la última modificación de la orden
 * (R24.7): en producción cualquier actualización reiniciaba el contador y el
 * semáforo perdonaba justo a las órdenes que más se tocaban.
 *
 * Se trunca hacia abajo, como un cronómetro: a los 59 segundos sigue diciendo 0.
 * Un reloj adelantado respecto de la marca no produce minutos negativos.
 */
export function minutosTranscurridos(
  order: OrderDTO,
  ahora: Date,
): number | null {
  if (!order.enviadaACocinaEn) {
    return null;
  }
  const desde = new Date(order.enviadaACocinaEn).getTime();
  if (Number.isNaN(desde)) {
    return null;
  }
  const transcurridos = Math.floor((ahora.getTime() - desde) / 60_000);
  return Math.max(0, transcurridos);
}

/**
 * Porcentaje del tiempo estimado ya consumido. Sin techo: una orden al doble de
 * su estimado devuelve 200, y eso es información útil para cocina. La barra de
 * progreso es la que recorta al 100 %.
 *
 * Un estimado no positivo (o ausente) devuelve 0: sin referencia no se puede
 * hablar de retraso, y devolver `Infinity` pintaría de rojo toda la cola.
 */
export function porcentajeConsumido(
  transcurridos: number,
  estimados: number,
): number {
  if (estimados <= 0) {
    return 0;
  }
  return Math.max(0, (transcurridos / estimados) * 100);
}

/**
 * Clasifica la urgencia por porcentaje de tiempo consumido (R24.4):
 * a tiempo (< 60 %), próxima (60–90 %), urgente (90–100 %), retrasada (> 100 %).
 *
 * Los bordes son deliberados y están probados: 60 ya es `PROXIMA`, 90 ya es
 * `URGENTE` y 100 **todavía** es `URGENTE` —el requisito define "urgente" como
 * el tramo del 90 % al 100 % inclusive—; solo por encima del 100 % la orden está
 * `RETRASADA`.
 */
export function nivelUrgencia(
  transcurridos: number,
  estimados: number,
): NivelUrgencia {
  const porcentaje = porcentajeConsumido(transcurridos, estimados);
  if (porcentaje < CORTE_PROXIMA) return "A_TIEMPO";
  if (porcentaje < CORTE_URGENTE) return "PROXIMA";
  if (porcentaje <= CORTE_RETRASADA) return "URGENTE";
  return "RETRASADA";
}

/** Lectura del cronómetro de una orden, lista para pintar. */
export interface Urgencia {
  /** Minutos desde el envío a cocina (R24.3). */
  readonly transcurridos: number;
  /** Minutos que se estimaron al enviar (R24.2). */
  readonly estimados: number;
  /** Porcentaje consumido, sin techo. */
  readonly porcentaje: number;
  readonly nivel: NivelUrgencia;
}

/**
 * Urgencia de una orden en el momento `ahora`, o `null` cuando no hay nada que
 * medir: sin marca de envío o sin estimado.
 *
 * Devolver `null` en vez de un cero optimista es intencional: la tarjeta omite
 * el semáforo por completo, que es más honesto que mostrar "0 min · a tiempo"
 * para una orden cuyo tiempo nadie conoce.
 */
export function urgenciaDe(order: OrderDTO, ahora: Date): Urgencia | null {
  const transcurridos = minutosTranscurridos(order, ahora);
  const estimados = order.minutosEstimados;
  if (transcurridos === null || estimados === null || estimados <= 0) {
    return null;
  }
  const porcentaje = porcentajeConsumido(transcurridos, estimados);
  return {
    transcurridos,
    estimados,
    porcentaje,
    nivel: nivelUrgencia(transcurridos, estimados),
  };
}

/** Etiqueta legible del nivel, para que el color no sea el único canal (R17.9). */
const ETIQUETAS_URGENCIA: Record<NivelUrgencia, string> = {
  A_TIEMPO: "A tiempo",
  PROXIMA: "Por salir",
  URGENTE: "Urgente",
  RETRASADA: "Retrasada",
};

/**
 * Clases del indicador por nivel. Solo tokens (R17.8), sin literales de color.
 *
 * Los cuatro pasos son un semáforo real —verde, ámbar, naranja, rojo— sobre la
 * escala `success/warning/urgent/overdue` de `globals.css`. Antes se apoyaban en
 * `primary` con opacidades, y eso fallaba dos veces: `primary` ya significa
 * "nueva", "tiene nota" y "aprobada sin stock" en esta misma tarjeta, y su tono
 * se invierte entre temas, de modo que la urgencia oscurecía en claro y aclaraba
 * en oscuro. Ningún cocinero tiene interiorizado "más oscuro = más urgente".
 *
 * `RETRASADA` añade versalitas: el nivel extremo no depende solo de separar dos
 * rojos vecinos a un metro de distancia.
 */
const CLASES_URGENCIA: Record<NivelUrgencia, string> = {
  A_TIEMPO: "bg-success text-success-foreground",
  PROXIMA: "bg-warning text-warning-foreground",
  URGENTE: "bg-urgent text-urgent-foreground",
  RETRASADA: "bg-overdue text-overdue-foreground uppercase tracking-wide",
};

/**
 * Clases de la barra de progreso por nivel; mismo criterio que el indicador.
 *
 * Los rellenos son tonos plenos, no opacidades: `bg-muted-foreground/40` sobre
 * `bg-muted` daba 1.67:1 contra su propia pista y el nivel más común dejaba la
 * barra prácticamente invisible (WCAG 2.1 AA 1.4.11 pide 3:1).
 */
const CLASES_BARRA_URGENCIA: Record<NivelUrgencia, string> = {
  A_TIEMPO: "bg-success",
  PROXIMA: "bg-warning",
  URGENTE: "bg-urgent",
  RETRASADA: "bg-overdue",
};

/** Etiqueta legible del nivel de urgencia. */
export function etiquetaUrgencia(nivel: NivelUrgencia): string {
  return ETIQUETAS_URGENCIA[nivel];
}

/** Clases del indicador de urgencia. */
export function clasesUrgencia(nivel: NivelUrgencia): string {
  return CLASES_URGENCIA[nivel];
}

/** Clases de la barra de progreso de urgencia. */
export function clasesBarraUrgencia(nivel: NivelUrgencia): string {
  return CLASES_BARRA_URGENCIA[nivel];
}

/** Ancho de la barra de progreso: el porcentaje recortado al 100 %. */
export function anchoBarra(porcentaje: number): number {
  return Math.min(100, Math.max(0, Math.round(porcentaje)));
}

/* -------------------------------------------------------------------------- */
/*  Cola                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Cola de cocina: filtra a los estados relevantes y **prioriza por porcentaje de
 * tiempo consumido** (R24.5), de mayor a menor.
 *
 * Dos decisiones que no se leen del requisito:
 *
 * 1. Las órdenes `LISTA` van al final, ordenadas entre ellas por el mismo
 *    criterio. Su cronómetro sigue corriendo y siempre acabarían arriba, pero ya
 *    no hay nada que cocinar en ellas: dejarlas encabezando la cola desplazaría
 *    a la orden urgente que sí hay que atender.
 * 2. El empate se rompe por número ascendente, que es antigüedad. Cubre el caso
 *    de una cola entera sin cronómetro (órdenes creadas antes de R24): el orden
 *    degrada al que tenía la pantalla antes, en vez de quedar indefinido.
 *
 * Las órdenes sin atender ya no van primero por sí mismas; su badge sigue
 * destacándolas (R14.3) y su cronómetro, que empieza justo al enviarlas, las
 * sube solo cuando de verdad llevan esperando.
 */
export function colaCocina(
  orders: readonly OrderDTO[],
  ahora: Date = new Date(),
): OrderDTO[] {
  return orders
    .filter((o) => ESTADOS_COCINA.includes(o.estado))
    .sort((a, b) => {
      const porCocinar =
        Number(ESTADOS_POR_COCINAR.includes(b.estado)) -
        Number(ESTADOS_POR_COCINAR.includes(a.estado));
      if (porCocinar !== 0) return porCocinar;

      const urgencia =
        (urgenciaDe(b, ahora)?.porcentaje ?? 0) -
        (urgenciaDe(a, ahora)?.porcentaje ?? 0);
      if (urgencia !== 0) return urgencia;

      return a.numero - b.numero;
    });
}

/** Se puede iniciar preparación solo desde `ENVIADA_A_COCINA` (R6.2). */
export function puedeIniciar(order: OrderDTO): boolean {
  return order.estado === OrderStatus.ENVIADA_A_COCINA;
}

/** Se puede marcar lista solo desde `EN_PREPARACION` (R6.3, R15.1). */
export function puedeMarcarLista(order: OrderDTO): boolean {
  return order.estado === OrderStatus.EN_PREPARACION;
}

/** Mensaje del modal de confirmación de marcar lista (R15.2). */
export function mensajeConfirmarLista(numero: number): string {
  return `¿Deseas marcar la orden #${numero} como terminada?`;
}

/** Toast tras confirmar marcar lista (R15.3). */
export function mensajeOrdenLista(numero: number): string {
  return `Orden #${numero} lista`;
}
