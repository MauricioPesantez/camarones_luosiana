import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";
import { MenuItem } from "@/domain/menu/MenuItem";
import { Money } from "@/domain/order/Money";
import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { isOk } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { AgregarItemAOrden } from "./AgregarItemAOrden";
import { CambiarItemDeOrden } from "./CambiarItemDeOrden";
import { CrearOrdenConItems } from "./CrearOrdenConItems";
import { QuitarItem } from "./QuitarItem";
import {
  FakeClock,
  FakeIdGenerator,
  FakeMenuRepository,
  FakeOrderRepository,
  FakeTransactionRunner,
} from "./testFakes";

/**
 * El historial no sirve de nada si los casos de uso no emiten sus eventos. Estas
 * pruebas fijan que cada mutación deje su asiento —con el autor de la sesión
 * (R23.6)— dentro de la misma transacción, para que no se pueda mutar la orden
 * sin dejar rastro.
 */

const ACTOR: SessionUser = {
  id: "user-1",
  usuario: "ana",
  nombre: "Ana",
  roles: [Role.MESERO, Role.OPERADOR],
  puedeCobrar: false,
};

function montar() {
  const orders = new FakeOrderRepository();
  const menu = new FakeMenuRepository();
  const tx = new FakeTransactionRunner(orders, menu);
  menu.agregar(
    MenuItem.crear({
      id: "mi-1",
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: Money.de(5),
      stockDelDia: 20,
      disponible: true,
    }),
  );
  return { orders, menu, tx };
}

function ordenAbierta(orders: FakeOrderRepository): Order {
  const order = Order.crear({
    id: "o1",
    numero: 1,
    canal: OrderChannel.SALON,
    creadoPorId: ACTOR.id,
    mesa: 3,
    estado: OrderStatus.ABIERTA,
    items: [
      OrderItem.crear({
        id: "oi-1",
        menuItemId: "mi-1",
        nombrePlato: "Ceviche",
        precioUnit: Money.de(5),
        cantidad: 2,
      }),
    ],
  });
  order.recalcular();
  orders.agregar(order);
  return order;
}

describe("emisión de historial (R23.1, R23.6)", () => {
  let ctx: ReturnType<typeof montar>;

  beforeEach(() => {
    ctx = montar();
  });

  it("CrearOrdenConItems emite CREACION con el autor de la sesión", async () => {
    const uc = new CrearOrdenConItems(ctx.tx, new FakeIdGenerator(), new FakeClock());

    const r = await uc.ejecutar({
      canal: OrderChannel.SALON,
      actor: ACTOR,
      mesa: 4,
      items: [{ menuItemId: "mi-1", cantidad: 1 }],
    });

    expect(isOk(r)).toBe(true);
    expect(ctx.tx.historial.eventos).toHaveLength(1);
    const evento = ctx.tx.historial.eventos[0];
    expect(evento.tipo).toBe(OrdenEventoTipo.CREACION);
    expect(evento.usuarioId).toBe(ACTOR.id);
    expect(evento.rol).toBe("MESERO, OPERADOR");
  });

  it("AgregarItemAOrden emite ITEM_AGREGADO con el impacto de la línea", async () => {
    ordenAbierta(ctx.orders);
    const uc = new AgregarItemAOrden(ctx.tx, new FakeIdGenerator(), new FakeClock());

    await uc.ejecutar({
      orderId: "o1",
      actor: ACTOR,
      menuItemId: "mi-1",
      cantidad: 3,
    });

    // Fusiona con la línea existente (2 → 5); el evento registra +3 unidades.
    const evento = ctx.tx.historial.eventos.at(-1)!;
    expect(evento.tipo).toBe(OrdenEventoTipo.ITEM_AGREGADO);
    expect(evento.itemAfectado).toBe("Ceviche");
    expect(evento.impacto?.toDecimal()).toBe(15);
  });

  it("QuitarItem emite ITEM_QUITADO con impacto negativo", async () => {
    ordenAbierta(ctx.orders);
    const uc = new QuitarItem(ctx.tx, new FakeIdGenerator(), new FakeClock());

    await uc.ejecutar({ orderId: "o1", actor: ACTOR, orderItemId: "oi-1" });

    const evento = ctx.tx.historial.eventos.at(-1)!;
    expect(evento.tipo).toBe(OrdenEventoTipo.ITEM_QUITADO);
    expect(evento.impacto?.toDecimal()).toBe(-10);
  });

  it("CambiarItemDeOrden registra el antes y el después de la cantidad", async () => {
    ordenAbierta(ctx.orders);
    const uc = new CambiarItemDeOrden(ctx.tx, new FakeIdGenerator(), new FakeClock());

    await uc.ejecutar({
      orderId: "o1",
      actor: ACTOR,
      orderItemId: "oi-1",
      cantidad: 5,
    });

    const evento = ctx.tx.historial.eventos.at(-1)!;
    expect(evento.tipo).toBe(OrdenEventoTipo.ITEM_CANTIDAD);
    expect(evento.antes).toBe("2");
    expect(evento.despues).toBe("5");
    expect(evento.impacto?.toDecimal()).toBe(15);
  });

  it("una mutación que falla no deja evento (atomicidad, R23)", async () => {
    ordenAbierta(ctx.orders);
    const uc = new CambiarItemDeOrden(ctx.tx, new FakeIdGenerator(), new FakeClock());

    await uc.ejecutar({
      orderId: "o1",
      actor: ACTOR,
      orderItemId: "oi-1",
      cantidad: 0, // inválida: se rechaza sin tocar el historial
    });

    expect(ctx.tx.historial.eventos).toHaveLength(0);
  });
});
