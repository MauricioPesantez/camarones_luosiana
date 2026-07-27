import type { SessionUser } from "@/application/ports/AuthService";
import type { Clock } from "@/application/ports/Clock";
import type { IdGenerator } from "@/application/ports/IdGenerator";
import type { MenuRepository } from "@/application/ports/MenuRepository";
import type { TransactionRunner } from "@/application/ports/TransactionRunner";
import { AuditEntry } from "@/domain/audit/AuditEntry";
import type { MenuItem } from "@/domain/menu/MenuItem";
import {
  MINUTOS_PREPARACION_DEFECTO,
  minutosEstimadosDe,
} from "@/domain/menu/minutosPreparacion";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { DomainError } from "@/domain/shared/DomainError";
import { Result, err, ok } from "@/domain/shared/Result";

import { OrdenEventoTipo, registrarEvento } from "./registrarEvento";

/** Acción registrada en auditoría al modificar una orden ya enviada (R22.5). */
export const ACCION_MODIFICAR_ORDEN = "MODIFICAR_ORDEN";

/**
 * Estados en los que una orden ya salió a cocina pero todavía admite cambios
 * (R22.1). Es exactamente la lista del requisito, y es lo que separa este caso
 * de uso del camino directo (`AgregarItemAOrden`, `QuitarItem`,
 * `CambiarItemDeOrden`), que cubre `ABIERTA` y `ENTREGADA`.
 */
export const ESTADOS_MODIFICABLES: readonly OrderStatus[] = [
  OrderStatus.ENVIADA_A_COCINA,
  OrderStatus.EN_PREPARACION,
  OrderStatus.LISTA,
];

/**
 * Una acción del diff de modificación. El cliente manda el conjunto completo de
 * cambios de una sola vez, no una petición por cambio: la razón, el ajuste de
 * stock y el registro de auditoría deben caer en la misma transacción (R22.8).
 */
export type AccionModificacion =
  | {
      tipo: "agregar";
      menuItemId: string;
      cantidad: number;
      observacion?: string | null;
    }
  | { tipo: "cambiar_cantidad"; orderItemId: string; cantidad: number }
  | { tipo: "quitar"; orderItemId: string };

export interface ModificarOrdenInput {
  orderId: string;
  /** Autor de la modificación, tomado de la sesión firmada (R23.6). */
  actor: SessionUser;
  /** Motivo obligatorio, no vacío (R22.2). */
  razon: string;
  acciones: readonly AccionModificacion[];
}

/** Resultado: la orden ya modificada más el impacto económico del cambio. */
export interface ModificarOrdenResultado {
  order: Order;
  totalAnterior: Money;
  totalNuevo: Money;
  /** `totalNuevo − totalAnterior`; negativa si la modificación abarata. */
  diferencia: Money;
}

/** Acción con todo lo que hace falta para aplicarla, ya validado. */
type AccionResuelta =
  | { tipo: "agregar"; plato: MenuItem; cantidad: number; observacion: string | null }
  | { tipo: "cambiar_cantidad"; item: OrderItem; cantidad: number }
  | { tipo: "quitar"; item: OrderItem };

/**
 * Caso de uso `ModificarOrdenEnCocina` (R22, R6.10).
 *
 * Aplica un diff de altas, bajas y cambios de cantidad sobre una orden que ya
 * salió a cocina, exigiendo una razón. Todo ocurre en **una sola transacción**
 * (R22.8): stock, orden y auditoría se confirman o se revierten juntos.
 *
 * Tres decisiones que no son obvias:
 *
 * 1. **El stock se ajusta por la diferencia neta de cada plato** (R22.6), no
 *    acción por acción. Cambiar "3 Ceviches" por "4 Ceviches" mediante un
 *    `quitar` + un `agregar` consume 1 unidad, no 4: aplicado en secuencia,
 *    fallaría por stock insuficiente cuando en realidad sobra.
 * 2. **Se valida todo antes de mutar nada.** Una acción inválida a mitad del
 *    diff dejaría el agregado a medias en memoria aunque la base revirtiera.
 * 3. **En `LISTA` no se elimina ni se reduce** (R22.3). Lo que está en la orden
 *    en ese estado ya está cocinado: la cantidad preparada es la cantidad
 *    actual, porque ninguna modificación puede bajarla y agregar unidades
 *    devuelve la orden a `EN_PREPARACION` (R22.4). La invariante se sostiene
 *    sola, y por eso no hace falta un campo `cantidadPreparada` por línea.
 * 4. **El estimado de preparación se extiende, nunca se recalcula** (R24.2).
 *    Un plato más lento que todo lo que había alarga la referencia del semáforo;
 *    quitar platos no la acorta. Ver `Order.extenderEstimadoDePreparacion`.
 */
export class ModificarOrdenEnCocina {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    /** Minutos por defecto para los platos sin tiempo definido (R24.6). */
    private readonly minutosPorDefecto: number = MINUTOS_PREPARACION_DEFECTO,
  ) {}

  async ejecutar(
    input: ModificarOrdenInput,
  ): Promise<Result<ModificarOrdenResultado>> {
    const razon = input.razon?.trim();
    if (!razon) {
      return err(
        new DomainError(
          "La modificación requiere una razón",
          "ORDER_MODIFICACION_RAZON_REQUERIDA",
        ),
      );
    }
    if (input.acciones.length === 0) {
      return err(
        new DomainError(
          "La modificación no incluye ningún cambio",
          "ORDER_MODIFICACION_SIN_ACCIONES",
        ),
      );
    }

    try {
      const resultado = await this.tx.run(async ({ orders, menu, audit, historial }) => {
        const order = await orders.obtener(input.orderId);
        if (!order) {
          throw new DomainError(
            `No existe la orden ${input.orderId}`,
            "ORDER_NO_ENCONTRADA",
          );
        }

        const estadoPrevio = order.estado;
        if (!ESTADOS_MODIFICABLES.includes(estadoPrevio)) {
          throw new DomainError(
            `No se puede modificar una orden en estado ${estadoPrevio}`,
            "ORDER_ESTADO_NO_PERMITE_MODIFICAR",
          );
        }

        const totalAnterior = order.total;
        const resueltas = await resolver(input.acciones, order, menu);

        // Ambos se leen **antes** de aplicar: comparan contra la cantidad
        // guardada de cada línea, que las mutaciones están a punto de pisar.
        const deltas = deltasDeStock(resueltas);
        const hayUnidadesNuevas = sumaUnidades(resueltas);

        // Stock primero: es lo único que puede fallar por causas externas
        // (existencias insuficientes). Si falla, ninguna línea se tocó todavía.
        for (const [menuItemId, delta] of deltas) {
          await menu.ajustarStock(menuItemId, delta);
        }

        for (const accion of resueltas) {
          aplicar(accion, order, () => this.ids.generate());
        }

        // Unidades nuevas en una orden ya terminada: vuelve a la cola de cocina
        // (R6.10, R22.4).
        if (estadoPrevio === OrderStatus.LISTA && hayUnidadesNuevas) {
          order.transicionarA(OrderStatus.EN_PREPARACION);
        }

        // R22.4 × R24.2: si el diff mete un plato más lento que todo lo que la
        // orden tenía, el semáforo mediría contra un estimado que ya no describe
        // el trabajo pendiente y marcaría retrasada una orden recién ampliada.
        // Los minutos salen de los platos ya resueltos: cero lecturas extra.
        const minutosAgregados = resueltas.flatMap((a) =>
          a.tipo === "agregar" ? [a.plato.minutosPreparacion] : [],
        );
        if (minutosAgregados.length > 0) {
          order.extenderEstimadoDePreparacion(
            minutosEstimadosDe(minutosAgregados, this.minutosPorDefecto),
          );
        }

        order.marcarModificada();
        // Conserva Recargo_Envases y Envio: `recalcular` los deriva del canal y
        // del envío ya registrado, no del total anterior (R22.5, R5.8).
        order.recalcular();
        await orders.guardar(order);

        const totalNuevo = order.total;
        const diferencia = totalNuevo.resta(totalAnterior);

        await audit.registrar(
          AuditEntry.crear({
            id: this.ids.generate(),
            usuarioId: input.actor.id,
            accion: ACCION_MODIFICAR_ORDEN,
            entidadTipo: "Order",
            entidadId: order.id,
            detalle: {
              razon,
              rol: [...input.actor.roles],
              estadoPrevio,
              estadoPosterior: order.estado,
              acciones: input.acciones.map((a) => ({ ...a })),
              totalAnterior: totalAnterior.toDecimal(),
              totalNuevo: totalNuevo.toDecimal(),
              diferencia: diferencia.toDecimal(),
            },
            timestamp: this.clock.now(),
          }),
        );

        // R22.5: un único evento de modificación con la diferencia económica.
        // La granularidad por ítem del historial (R23.1) la cubren los casos de
        // uso directos; aquí el cambio es un lote con una sola razón.
        await registrarEvento(
          {
            historial,
            ids: this.ids,
            orderId: order.id,
            actor: input.actor,
            timestamp: this.clock.now(),
          },
          {
            tipo: OrdenEventoTipo.MODIFICACION,
            descripcion: descripcionModificacion(input.acciones.length),
            antes: estadoPrevio,
            despues: order.estado,
            razon,
            impacto: diferencia,
          },
        );

        return { order, totalAnterior, totalNuevo, diferencia };
      });

      return ok(resultado);
    } catch (error) {
      if (error instanceof DomainError) {
        return err(error);
      }
      throw error;
    }
  }
}

/** Texto de la modificación para el historial (R22.5, R23.2). */
function descripcionModificacion(numAcciones: number): string {
  const unidad = numAcciones === 1 ? "cambio" : "cambios";
  return `Orden modificada en cocina (${numAcciones} ${unidad})`;
}

/**
 * Valida el diff completo contra la orden y lo resuelve a acciones aplicables.
 * Lanza `DomainError` a la primera infracción, antes de que nada haya mutado.
 */
async function resolver(
  acciones: readonly AccionModificacion[],
  order: Order,
  menu: MenuRepository,
): Promise<AccionResuelta[]> {
  const enListo = order.estado === OrderStatus.LISTA;
  const objetivos = new Set<string>();
  const resueltas: AccionResuelta[] = [];

  for (const accion of acciones) {
    if (accion.tipo === "agregar") {
      if (!OrderItem.esCantidadValida(accion.cantidad)) {
        throw new DomainError(
          "La cantidad debe ser un entero mayor que cero",
          "ORDER_ITEM_CANTIDAD_INVALIDA",
        );
      }
      const plato = await menu.obtener(accion.menuItemId);
      if (!plato) {
        throw new DomainError(
          `No existe el plato ${accion.menuItemId}`,
          "MENU_ITEM_NO_ENCONTRADO",
        );
      }
      if (!plato.disponible) {
        throw new DomainError(
          `El plato ${plato.nombre} no está disponible`,
          "MENU_ITEM_NO_DISPONIBLE",
        );
      }
      resueltas.push({
        tipo: "agregar",
        plato,
        cantidad: accion.cantidad,
        observacion: OrderItem.normalizarObservacion(accion.observacion),
      });
      continue;
    }

    // Dos acciones sobre la misma línea harían que la segunda calculara su
    // delta contra una cantidad ya desplazada. El diff debe traer una sola.
    if (objetivos.has(accion.orderItemId)) {
      throw new DomainError(
        `El diff trae dos cambios para la línea ${accion.orderItemId}`,
        "ORDER_MODIFICACION_ACCION_DUPLICADA",
      );
    }
    objetivos.add(accion.orderItemId);

    const item = order.itemPorId(accion.orderItemId);
    if (!item) {
      throw new DomainError(
        `La orden no tiene el ítem ${accion.orderItemId}`,
        "ORDER_ITEM_NO_ENCONTRADO",
      );
    }

    if (accion.tipo === "quitar") {
      if (enListo) {
        throw new DomainError(
          `No se puede eliminar ${item.nombrePlato}: ya está preparado`,
          "ORDER_MODIFICACION_ELIMINA_PREPARADO",
        );
      }
      resueltas.push({ tipo: "quitar", item });
      continue;
    }

    if (!OrderItem.esCantidadValida(accion.cantidad)) {
      throw new DomainError(
        "La cantidad debe ser un entero mayor que cero",
        "ORDER_ITEM_CANTIDAD_INVALIDA",
      );
    }
    if (enListo && accion.cantidad < item.cantidad) {
      throw new DomainError(
        `No se puede reducir ${item.nombrePlato} por debajo de las ${item.cantidad} unidades ya preparadas`,
        "ORDER_MODIFICACION_REDUCE_PREPARADO",
      );
    }
    resueltas.push({ tipo: "cambiar_cantidad", item, cantidad: accion.cantidad });
  }

  return resueltas;
}

/**
 * Diferencia neta de stock por plato (R22.6), en la convención de
 * `ajustarStock`: positivo devuelve existencias, negativo las consume.
 */
function deltasDeStock(acciones: readonly AccionResuelta[]): Map<string, number> {
  const deltas = new Map<string, number>();
  const acumular = (menuItemId: string, delta: number) => {
    deltas.set(menuItemId, (deltas.get(menuItemId) ?? 0) + delta);
  };

  for (const accion of acciones) {
    if (accion.tipo === "agregar") {
      acumular(accion.plato.id, -accion.cantidad);
    } else if (accion.tipo === "quitar") {
      acumular(accion.item.menuItemId, accion.item.cantidad);
    } else {
      acumular(accion.item.menuItemId, accion.item.cantidad - accion.cantidad);
    }
  }

  for (const [menuItemId, delta] of deltas) {
    if (delta === 0) {
      deltas.delete(menuItemId);
    }
  }
  return deltas;
}

/** Aplica una acción ya validada sobre el agregado. */
function aplicar(
  accion: AccionResuelta,
  order: Order,
  nuevoId: () => string,
): void {
  if (accion.tipo === "agregar") {
    order.agregarItem(
      OrderItem.crear({
        id: nuevoId(),
        menuItemId: accion.plato.id,
        nombrePlato: accion.plato.nombre,
        precioUnit: accion.plato.precio,
        cantidad: accion.cantidad,
        observacion: accion.observacion,
      }),
    );
    return;
  }
  if (accion.tipo === "quitar") {
    order.quitarItem(accion.item.id);
    return;
  }
  accion.item.cambiarCantidad(accion.cantidad);
}

/** ¿El diff mete unidades nuevas que cocina todavía no preparó? (R22.4). */
function sumaUnidades(acciones: readonly AccionResuelta[]): boolean {
  return acciones.some(
    (a) =>
      a.tipo === "agregar" ||
      (a.tipo === "cambiar_cantidad" && a.cantidad > a.item.cantidad),
  );
}

