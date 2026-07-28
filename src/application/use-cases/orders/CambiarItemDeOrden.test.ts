import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";

import { MenuItem } from "@/domain/menu/MenuItem";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { isErr, isOk } from "@/domain/shared/Result";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { Role } from "@/domain/user/Role";

import { CambiarItemDeOrden } from "./CambiarItemDeOrden";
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

const STOCK_INICIAL = 10;
const CANTIDAD_INICIAL = 3;

function montar(
  estado: OrderStatus = OrderStatus.ABIERTA,
  canal: OrderChannel = OrderChannel.DELIVERY,
) {
  const orders = new FakeOrderRepository();
  const menu = new FakeMenuRepository();

  menu.agregar(
    MenuItem.crear({
      id: "mi-1",
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: Money.de(5),
      fotoUrl: null,
      stockDelDia: STOCK_INICIAL,
      disponible: true,
    }),
  );

  const order = Order.crear({
    id: "o1",
    numero: 1,
    canal,
    creadoPorId: "u1",
    estado,
    mesa: canal === OrderChannel.SALON ? 1 : null,
    clienteNombre: canal === OrderChannel.SALON ? null : "Ana",
    clienteDireccion: canal === OrderChannel.DELIVERY ? "Av. 1" : null,
    items: [
      OrderItem.crear({
        id: "oi-1",
        menuItemId: "mi-1",
        nombrePlato: "Ceviche",
        precioUnit: Money.de(5),
        cantidad: CANTIDAD_INICIAL,
      }),
    ],
  });
  if (canal === OrderChannel.DELIVERY) {
    order.establecerEnvio(Money.de(2));
  }
  order.recalcular();
  orders.agregar(order);

  const uc = new CambiarItemDeOrden(
    new FakeTransactionRunner(orders, menu),
    new FakeIdGenerator(),
    new FakeClock(),
  );
  return { orders, menu, order, uc };
}

const stockDe = async (menu: FakeMenuRepository) =>
  (await menu.obtener("mi-1"))!.stockDelDia;

describe("CambiarItemDeOrden (R5.6, R5.8, R19.1)", () => {
  let contexto: ReturnType<typeof montar>;

  beforeEach(() => {
    contexto = montar();
  });

  describe("cantidad", () => {
    it("subir la cantidad consume solo la diferencia", async () => {
      const { menu, uc } = contexto;

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: 5,
      });

      expect(isOk(resultado)).toBe(true);
      // De 3 a 5 consume 2, no 5: la cantidad es absoluta, no un incremento.
      expect(await stockDe(menu)).toBe(STOCK_INICIAL - 2);
    });

    it("bajar la cantidad devuelve la diferencia al stock", async () => {
      const { menu, uc } = contexto;

      await uc.ejecutar({ orderId: "o1",
        actor: ACTOR, orderItemId: "oi-1", cantidad: 1 });

      expect(await stockDe(menu)).toBe(STOCK_INICIAL + 2);
    });

    it("subir y volver a bajar conserva el stock", async () => {
      const { menu, uc } = contexto;

      await uc.ejecutar({ orderId: "o1",
        actor: ACTOR, orderItemId: "oi-1", cantidad: 8 });
      await uc.ejecutar({ orderId: "o1",
        actor: ACTOR, orderItemId: "oi-1", cantidad: 2 });
      await uc.ejecutar({ orderId: "o1",
        actor: ACTOR, orderItemId: "oi-1", cantidad: 3 });

      // Vuelta al punto de partida: ni se perdió ni se creó stock.
      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
    });

    it("repetir la misma cantidad no toca el stock (idempotente)", async () => {
      const { menu, uc } = contexto;

      await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: CANTIDAD_INICIAL,
      });

      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
    });

    it("recalcula el total conservando envases y envío (R5.8)", async () => {
      const { uc } = contexto;

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: 4,
      });

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        const orden = resultado.value;
        expect(orden.subtotal.toDecimal()).toBe(20);
        // Los $0.50 de envases y los $2 de envío siguen ahí.
        expect(orden.envases.toDecimal()).toBe(0.5);
        expect(orden.envio.toDecimal()).toBe(2);
        expect(orden.total.toDecimal()).toBe(22.5);
      }
    });

    it("rechaza cantidad 0: quitar la línea es otra acción (R5.6)", async () => {
      const { menu, uc } = contexto;

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: 0,
      });

      expect(isErr(resultado)).toBe(true);
      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
    });

    it("rechaza cantidad no entera", async () => {
      const { uc } = contexto;
      expect(
        isErr(
          await uc.ejecutar({
            orderId: "o1",
        actor: ACTOR,
            orderItemId: "oi-1",
            cantidad: 1.5,
          }),
        ),
      ).toBe(true);
    });

    it("si el stock no alcanza, la línea queda como estaba", async () => {
      const { menu, orders, uc } = contexto;

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: CANTIDAD_INICIAL + STOCK_INICIAL + 1,
      });

      expect(isErr(resultado)).toBe(true);
      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
      const guardada = await orders.obtener("o1");
      expect(guardada!.itemPorId("oi-1")!.cantidad).toBe(CANTIDAD_INICIAL);
    });
  });

  describe("observación", () => {
    it("registra la observación sin tocar el stock (R19.1)", async () => {
      const { menu, uc } = contexto;

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        observacion: "  Sin cebolla  ",
      });

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        expect(resultado.value.itemPorId("oi-1")!.observacion).toBe(
          "Sin cebolla",
        );
      }
      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
    });

    it("la borra con null", async () => {
      const { uc } = contexto;
      await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        observacion: "Sin cebolla",
      });

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        observacion: null,
      });

      expect(isOk(resultado) && resultado.value.itemPorId("oi-1")!.observacion).toBe(
        null,
      );
    });

    it("rechaza más de 200 caracteres (R19.6)", async () => {
      const { uc } = contexto;
      expect(
        isErr(
          await uc.ejecutar({
            orderId: "o1",
        actor: ACTOR,
            orderItemId: "oi-1",
            observacion: "x".repeat(201),
          }),
        ),
      ).toBe(true);
    });

    it("cambia cantidad y observación en una sola operación", async () => {
      const { menu, uc } = contexto;

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: 4,
        observacion: "Bien cocido",
      });

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        const item = resultado.value.itemPorId("oi-1")!;
        expect(item.cantidad).toBe(4);
        expect(item.observacion).toBe("Bien cocido");
      }
      expect(await stockDe(menu)).toBe(STOCK_INICIAL - 1);
    });
  });

  describe("rechazos", () => {
    it("exige al menos un cambio", async () => {
      const { uc } = contexto;
      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
      });
      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_ITEM_SIN_CAMBIOS",
      );
    });

    it("falla si la orden o el ítem no existen", async () => {
      const { uc } = contexto;
      expect(
        isErr(
          await uc.ejecutar({ orderId: "o9", actor: ACTOR, orderItemId: "oi-1", cantidad: 1 }),
        ),
      ).toBe(true);
      expect(
        isErr(
          await uc.ejecutar({ orderId: "o1",
        actor: ACTOR, orderItemId: "oi-9", cantidad: 1 }),
        ),
      ).toBe(true);
    });

    it("rechaza editar una orden ya cobrada", async () => {
      const { uc, menu } = montar(OrderStatus.COBRADA);

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: 1,
      });

      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_ESTADO_NO_PERMITE_EDITAR",
      );
      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
    });
  });
  describe("running tab de salón en LISTA (R5.5, R6.10, R22.3)", () => {
    it("subir la cantidad devuelve la orden a cocina", async () => {
      const { uc, orders } = montar(OrderStatus.LISTA, OrderChannel.SALON);

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: CANTIDAD_INICIAL + 1,
      });

      expect(isOk(resultado)).toBe(true);
      expect((await orders.obtener("o1"))?.estado).toBe(
        OrderStatus.EN_PREPARACION,
      );
    });

    it("bajar la cantidad se rechaza: la comida ya está hecha (R22.3)", async () => {
      // Sin este corte, el stepper ofrecería por la puerta de atrás justo lo
      // que la modificación auditada niega, y encima sin dejar motivo.
      const { uc, menu, orders } = montar(OrderStatus.LISTA, OrderChannel.SALON);

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: CANTIDAD_INICIAL - 1,
      });

      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_LISTA_NO_REDUCE",
      );
      expect(await stockDe(menu)).toBe(STOCK_INICIAL);
      expect((await orders.obtener("o1"))?.estado).toBe(OrderStatus.LISTA);
    });

    it("una orden LISTA de delivery no admite el running tab", async () => {
      const { uc } = montar(OrderStatus.LISTA, OrderChannel.DELIVERY);

      const resultado = await uc.ejecutar({
        orderId: "o1",
        actor: ACTOR,
        orderItemId: "oi-1",
        cantidad: CANTIDAD_INICIAL + 1,
      });

      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_ESTADO_NO_PERMITE_EDITAR",
      );
    });
  });
});
