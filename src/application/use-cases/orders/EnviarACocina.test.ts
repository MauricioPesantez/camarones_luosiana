import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";
import { MenuItem } from "@/domain/menu/MenuItem";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { isErr, isOk } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { AprobarOrdenSinStock } from "./AprobarOrdenSinStock";
import { EnviarACocina } from "./EnviarACocina";
import {
  FakeClock,
  FakeIdGenerator,
  FakeMenuRepository,
  FakeOrderRepository,
  FakeRealtimeNotifier,
  FakeTransactionRunner,
} from "./testFakes";

/**
 * El cronómetro del KDS nace aquí (R24.2, R24.7).
 *
 * Si el envío a cocina no congela el estimado ni estampa la hora, el semáforo de
 * cocina no tiene contra qué medir y queda permanentemente en cero, que es
 * exactamente cómo se rompió en producción.
 */

const AHORA = new Date("2026-07-27T18:30:00.000Z");
const MINUTOS_POR_DEFECTO = 12;

const MESERO: SessionUser = {
  id: "u-mesero",
  usuario: "ana",
  nombre: "Ana",
  roles: [Role.MESERO],
  puedeCobrar: false,
};

const ADMIN: SessionUser = {
  id: "u-admin",
  usuario: "jefe",
  nombre: "Jefa",
  roles: [Role.ADMIN],
  puedeCobrar: true,
};

function montar() {
  const orders = new FakeOrderRepository();
  const menu = new FakeMenuRepository();
  const notifier = new FakeRealtimeNotifier();
  const tx = new FakeTransactionRunner(orders, menu);
  const clock = new FakeClock(AHORA);

  // Ceviche rápido, arroz lento, cola sin tiempo definido (R24.6).
  menu.agregar(plato("mi-ceviche", "Ceviche", 10));
  menu.agregar(plato("mi-arroz", "Arroz marinero", 30));
  menu.agregar(plato("mi-cola", "Cola", null));

  const enviar = new EnviarACocina(
    tx,
    new FakeIdGenerator("env"),
    clock,
    notifier,
    MINUTOS_POR_DEFECTO,
  );
  const aprobar = new AprobarOrdenSinStock(
    tx,
    new FakeIdGenerator("apr"),
    clock,
    notifier,
    MINUTOS_POR_DEFECTO,
  );
  return { orders, menu, notifier, tx, enviar, aprobar };
}

function plato(id: string, nombre: string, minutosPreparacion: number | null) {
  return MenuItem.crear({
    id,
    nombre,
    categoriaId: "cat-1",
    precio: Money.de(5),
    stockDelDia: 20,
    disponible: true,
    minutosPreparacion,
  });
}

/** Orden con las líneas indicadas, en el estado dado. */
function orden(
  orders: FakeOrderRepository,
  menuItemIds: readonly string[],
  estado: OrderStatus = OrderStatus.ABIERTA,
): Order {
  const order = Order.crear({
    id: "o1",
    numero: 1,
    canal: OrderChannel.SALON,
    creadoPorId: MESERO.id,
    mesa: 3,
    estado,
    items: menuItemIds.map((menuItemId, indice) =>
      OrderItem.crear({
        id: `oi-${indice + 1}`,
        menuItemId,
        nombrePlato: menuItemId,
        precioUnit: Money.de(5),
        cantidad: 2,
      }),
    ),
  });
  order.recalcular();
  orders.agregar(order);
  return order;
}

describe("EnviarACocina: estimado y cronómetro (R24.2, R24.7)", () => {
  let ctx: ReturnType<typeof montar>;

  beforeEach(() => {
    ctx = montar();
  });

  it("congela el estimado del plato más lento y estampa la hora de envío", async () => {
    orden(ctx.orders, ["mi-ceviche", "mi-arroz"]);

    const r = await ctx.enviar.ejecutar("o1", MESERO);

    expect(isOk(r)).toBe(true);
    if (isOk(r)) {
      expect(r.value.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
      expect(r.value.minutosEstimados).toBe(30);
      expect(r.value.enviadaACocinaEn).toEqual(AHORA);
    }
    // Y queda persistido, no solo en el agregado devuelto.
    const guardada = await ctx.orders.obtener("o1");
    expect(guardada?.minutosEstimados).toBe(30);
    expect(guardada?.enviadaACocinaEn).toEqual(AHORA);
    expect(ctx.notifier.notificados).toEqual(["orders"]);
  });

  it("un plato sin tiempo definido usa el valor por defecto configurado (R24.6)", async () => {
    orden(ctx.orders, ["mi-cola"]);

    const r = await ctx.enviar.ejecutar("o1", MESERO);

    expect(isOk(r) && r.value.minutosEstimados).toBe(MINUTOS_POR_DEFECTO);
  });

  it("el valor por defecto no aplasta a un plato más lento", async () => {
    orden(ctx.orders, ["mi-cola", "mi-arroz"]);

    const r = await ctx.enviar.ejecutar("o1", MESERO);

    expect(isOk(r) && r.value.minutosEstimados).toBe(30);
  });

  it("un plato borrado del catálogo no deja la orden sin cronómetro", async () => {
    orden(ctx.orders, ["mi-fantasma"]);

    const r = await ctx.enviar.ejecutar("o1", MESERO);

    expect(isOk(r) && r.value.minutosEstimados).toBe(MINUTOS_POR_DEFECTO);
    expect(isOk(r) && r.value.enviadaACocinaEn).toEqual(AHORA);
  });

  it("una transición inválida no deja estimado, ni hora, ni evento", async () => {
    orden(ctx.orders, ["mi-ceviche"], OrderStatus.LISTA);

    const r = await ctx.enviar.ejecutar("o1", MESERO);

    expect(isErr(r) && r.error.code).toBe("ORDER_TRANSICION_INVALIDA");
    const guardada = await ctx.orders.obtener("o1");
    expect(guardada?.estado).toBe(OrderStatus.LISTA);
    expect(guardada?.minutosEstimados).toBeNull();
    expect(guardada?.enviadaACocinaEn).toBeNull();
    expect(ctx.tx.historial.eventos).toHaveLength(0);
    expect(ctx.notifier.notificados).toEqual([]);
  });

  it("sigue asentando el cambio de estado en el historial (R23.1)", async () => {
    orden(ctx.orders, ["mi-ceviche"]);

    await ctx.enviar.ejecutar("o1", MESERO);

    const evento = ctx.tx.historial.eventos.at(-1)!;
    expect(evento.antes).toBe(OrderStatus.ABIERTA);
    expect(evento.despues).toBe(OrderStatus.ENVIADA_A_COCINA);
    expect(evento.usuarioId).toBe(MESERO.id);
  });
});

describe("AprobarOrdenSinStock entra a cocina con cronómetro (R21.4, R24.2)", () => {
  it("la orden aprobada recibe el mismo estimado y marca de tiempo", async () => {
    // Sin esto, una orden aprobada sin stock quedaría "a tiempo" para siempre:
    // justo la que llegó con problemas sería la que cocina no ve venir.
    const ctx = montar();
    orden(ctx.orders, ["mi-arroz"], OrderStatus.PENDIENTE_APROBACION);

    const r = await ctx.aprobar.ejecutar({
      orderId: "o1",
      actor: ADMIN,
      razon: "Reposición en camino",
    });

    expect(isOk(r)).toBe(true);
    if (isOk(r)) {
      expect(r.value.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
      expect(r.value.aprobadaSinStock).toBe(true);
      expect(r.value.minutosEstimados).toBe(30);
      expect(r.value.enviadaACocinaEn).toEqual(AHORA);
    }
  });
});
