import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";

import { MenuItem } from "@/domain/menu/MenuItem";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { isErr, isOk } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { AgregarItemAOrden } from "./AgregarItemAOrden";
import { QuitarItem } from "./QuitarItem";
import {
  FakeClock,
  FakeIdGenerator,
  FakeMenuRepository,
  FakeOrderRepository,
  FakeTransactionRunner,
} from "./testFakes";

const ACTOR: SessionUser = {
  id: "user-1",
  usuario: "ana",
  nombre: "Ana",
  roles: [Role.MESERO],
  puedeCobrar: false,
};

function crearOrden(
  estado: OrderStatus = OrderStatus.ABIERTA,
  canal: OrderChannel = OrderChannel.SALON,
): Order {
  return Order.crear({
    id: "order-1",
    numero: 1,
    canal,
    creadoPorId: "user-1",
    mesa: canal === OrderChannel.SALON ? 1 : null,
    clienteNombre: canal === OrderChannel.SALON ? null : "Ana",
    estado,
  });
}

function crearPlato(stock: number): MenuItem {
  return MenuItem.crear({
    id: "menu-1",
    nombre: "Ceviche",
    categoriaId: "cat-1",
    precio: Money.de(5),
    stockDelDia: stock,
    disponible: true,
  });
}

describe("AgregarItemAOrden / QuitarItem", () => {
  let orders: FakeOrderRepository;
  let menu: FakeMenuRepository;
  let tx: FakeTransactionRunner;
  let agregar: AgregarItemAOrden;
  let quitar: QuitarItem;

  beforeEach(() => {
    orders = new FakeOrderRepository();
    menu = new FakeMenuRepository();
    tx = new FakeTransactionRunner(orders, menu);
    agregar = new AgregarItemAOrden(tx, new FakeIdGenerator(), new FakeClock());
    quitar = new QuitarItem(tx, new FakeIdGenerator(), new FakeClock());
  });

  it("decrementa el stock al agregar y recalcula el subtotal (R3.3, R8.1)", async () => {
    orders.agregar(crearOrden());
    menu.agregar(crearPlato(10));

    const resultado = await agregar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      menuItemId: "menu-1",
      cantidad: 3,
    });

    expect(isOk(resultado)).toBe(true);
    expect((await menu.obtener("menu-1"))?.stockDelDia).toBe(7);
    if (isOk(resultado)) {
      expect(resultado.value.subtotal.toDecimal()).toBe(15);
      expect(resultado.value.items).toHaveLength(1);
    }
  });

  it("conserva el stock: agregar y luego quitar lo restaura (R5.2)", async () => {
    orders.agregar(crearOrden());
    menu.agregar(crearPlato(10));

    await agregar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      menuItemId: "menu-1",
      cantidad: 4,
    });
    expect((await menu.obtener("menu-1"))?.stockDelDia).toBe(6);

    const orden = await orders.obtener("order-1");
    const itemId = orden!.items[0].id;

    const resultado = await quitar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      orderItemId: itemId,
    });

    expect(isOk(resultado)).toBe(true);
    // Stock conservado: vuelve al valor inicial.
    expect((await menu.obtener("menu-1"))?.stockDelDia).toBe(10);
    if (isOk(resultado)) {
      expect(resultado.value.items).toHaveLength(0);
      expect(resultado.value.subtotal.toDecimal()).toBe(0);
    }
  });

  it("aplica auto-86 cuando el stock llega a 0 (R3.4)", async () => {
    orders.agregar(crearOrden());
    menu.agregar(crearPlato(2));

    await agregar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      menuItemId: "menu-1",
      cantidad: 2,
    });

    const plato = await menu.obtener("menu-1");
    expect(plato?.stockDelDia).toBe(0);
    expect(plato?.disponible).toBe(false);
  });

  it("rechaza agregar un plato no disponible (R3.5)", async () => {
    orders.agregar(crearOrden());
    const plato = crearPlato(5);
    plato.establecerDisponibilidad(false);
    menu.agregar(plato);

    const resultado = await agregar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      menuItemId: "menu-1",
      cantidad: 1,
    });

    expect(isErr(resultado)).toBe(true);
    if (isErr(resultado)) {
      expect(resultado.error.code).toBe("MENU_ITEM_NO_DISPONIBLE");
    }
    // El stock no se tocó.
    expect((await menu.obtener("menu-1"))?.stockDelDia).toBe(5);
  });

  it("el running tab de salón agrega en LISTA y devuelve la orden a cocina (R5.5, R6.10)", async () => {
    // La mesa sigue pidiendo mientras come, y sin exigir motivo: pedir otra
    // cerveza no es una modificación auditada, pero alguien tiene que servirla.
    orders.agregar(crearOrden(OrderStatus.LISTA));
    menu.agregar(crearPlato(10));

    const resultado = await agregar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      menuItemId: "menu-1",
      cantidad: 1,
    });

    expect(isOk(resultado)).toBe(true);
    if (isOk(resultado)) {
      expect(resultado.value.estado).toBe(OrderStatus.EN_PREPARACION);
      expect(resultado.value.items).toHaveLength(1);
    }
  });

  it("el running tab no existe fuera de salón ni en ENTREGADA (R5.5)", async () => {
    // El pedido de delivery ya está en la calle o en manos del cliente: agregarle
    // ítems no significa nada, y el autolazo `ENTREGADA → ENTREGADA` era una
    // arista muerta que nadie recorría.
    menu.agregar(crearPlato(10));
    for (const orden of [
      crearOrden(OrderStatus.LISTA, OrderChannel.DELIVERY),
      crearOrden(OrderStatus.ENTREGADA, OrderChannel.RETIRAR),
    ]) {
      orders.store.clear();
      orders.agregar(orden);

      const resultado = await agregar.ejecutar({
        orderId: "order-1",
        actor: ACTOR,
        menuItemId: "menu-1",
        cantidad: 1,
      });

      expect(isErr(resultado)).toBe(true);
      if (isErr(resultado)) {
        expect(resultado.error.code).toBe("ORDER_ESTADO_NO_PERMITE_AGREGAR");
      }
    }
    // Ninguno de los dos intentos tocó el stock.
    expect((await menu.obtener("menu-1"))?.stockDelDia).toBe(10);
  });

  it("no permite quitar ítems de una orden ENTREGADA (R5.1)", async () => {
    const orden = crearOrden(OrderStatus.ENTREGADA, OrderChannel.RETIRAR);
    orders.agregar(orden);
    menu.agregar(crearPlato(10));

    const resultado = await quitar.ejecutar({
      orderId: "order-1",
      actor: ACTOR,
      orderItemId: "cualquiera",
    });

    expect(isErr(resultado)).toBe(true);
    if (isErr(resultado)) {
      expect(resultado.error.code).toBe("ORDER_ESTADO_NO_PERMITE_QUITAR");
    }
  });
});
