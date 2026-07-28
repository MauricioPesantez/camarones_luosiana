import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";
import { MetodoPago } from "@/domain/order/MetodoPago";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";
import { isErr, isOk } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { DespacharOrden } from "./DespacharOrden";
import { EntregarOrden } from "./EntregarOrden";
import {
  FakeClock,
  FakeIdGenerator,
  FakeMenuRepository,
  FakeOrderRepository,
  FakeRealtimeNotifier,
  FakeTransactionRunner,
} from "./testFakes";

const ACTOR: SessionUser = {
  id: "user-1",
  usuario: "ana",
  nombre: "Ana",
  roles: [Role.MESERO],
  puedeCobrar: true,
};

/** Orden en el estado indicado, con los datos que su canal exige. */
function orden(
  canal: OrderChannel,
  estado: OrderStatus,
  opciones: { pagada?: boolean } = {},
): Order {
  const order = Order.crear({
    id: "ord-1",
    numero: 1,
    canal,
    creadoPorId: "user-1",
    mesa: canal === OrderChannel.SALON ? 3 : null,
    clienteNombre: canal === OrderChannel.SALON ? null : "Ana",
    clienteDireccion: canal === OrderChannel.DELIVERY ? "Av. 1" : null,
    estado: OrderStatus.ENVIADA_A_COCINA,
  });
  // El cobro anticipado ocurre mientras la orden sigue en cocina (R9.6).
  if (opciones.pagada) {
    order.registrarPago(MetodoPago.EFECTIVO);
  }
  order.transicionarA(OrderStatus.EN_PREPARACION);
  order.transicionarA(OrderStatus.LISTA);
  if (estado === OrderStatus.EN_CAMINO || estado === OrderStatus.ENTREGADA) {
    if (canal === OrderChannel.DELIVERY) {
      order.transicionarA(OrderStatus.EN_CAMINO);
    }
  }
  if (estado === OrderStatus.ENTREGADA) {
    order.transicionarA(OrderStatus.ENTREGADA);
  }
  return order;
}

describe("EntregarOrden / DespacharOrden (R6.4, R9.6)", () => {
  let orders: FakeOrderRepository;
  let tx: FakeTransactionRunner;
  let entregar: EntregarOrden;
  let despachar: DespacharOrden;

  beforeEach(() => {
    orders = new FakeOrderRepository();
    tx = new FakeTransactionRunner(orders, new FakeMenuRepository());
    const ids = new FakeIdGenerator();
    const clock = new FakeClock();
    const notifier = new FakeRealtimeNotifier();
    entregar = new EntregarOrden(tx, ids, clock, notifier);
    despachar = new DespacharOrden(tx, ids, clock, notifier);
  });

  it("retirar entrega desde LISTA con el texto de su canal", async () => {
    orders.agregar(orden(OrderChannel.RETIRAR, OrderStatus.LISTA));

    const resultado = await entregar.ejecutar("ord-1", ACTOR);

    expect(isOk(resultado)).toBe(true);
    if (isOk(resultado)) {
      expect(resultado.value.estado).toBe(OrderStatus.ENTREGADA);
    }
    expect(tx.historial.eventos.map((e) => e.descripcion)).toEqual([
      "Retirada por el cliente",
    ]);
  });

  it("delivery pasa por EN_CAMINO antes de entregar", async () => {
    orders.agregar(orden(OrderChannel.DELIVERY, OrderStatus.LISTA));

    // Entregar directamente desde LISTA no está permitido: la moto no ha salido.
    expect(isErr(await entregar.ejecutar("ord-1", ACTOR))).toBe(true);

    const despachada = await despachar.ejecutar("ord-1", ACTOR);
    expect(isOk(despachada)).toBe(true);
    if (isOk(despachada)) {
      expect(despachada.value.estado).toBe(OrderStatus.EN_CAMINO);
    }

    const entregada = await entregar.ejecutar("ord-1", ACTOR);
    expect(isOk(entregada)).toBe(true);
    if (isOk(entregada)) {
      expect(entregada.value.estado).toBe(OrderStatus.ENTREGADA);
    }
  });

  it("despachar no prospera fuera de delivery (R6.4)", async () => {
    orders.agregar(orden(OrderChannel.RETIRAR, OrderStatus.LISTA));

    const resultado = await despachar.ejecutar("ord-1", ACTOR);

    expect(isErr(resultado)).toBe(true);
    if (isErr(resultado)) {
      expect(resultado.error.code).toBe("ORDER_TRANSICION_INVALIDA");
    }
  });

  it("la orden pagada por anticipado cierra su ciclo al entregarse (R9.6)", async () => {
    // Sin esto se quedaría en ENTREGADA para siempre: el cierre de caja solo
    // recoge órdenes COBRADA, así que nunca cerraría.
    orders.agregar(
      orden(OrderChannel.DELIVERY, OrderStatus.EN_CAMINO, { pagada: true }),
    );

    const resultado = await entregar.ejecutar("ord-1", ACTOR);

    expect(isOk(resultado)).toBe(true);
    if (isOk(resultado)) {
      expect(resultado.value.estado).toBe(OrderStatus.COBRADA);
    }
    // Dos hechos, dos asientos: la línea de tiempo cuenta que se entregó y que
    // con eso se cerró, no un salto de EN_CAMINO a COBRADA.
    const eventos = tx.historial.eventos.filter(
      (e) => e.tipo === OrdenEventoTipo.CAMBIO_ESTADO,
    );
    expect(eventos.map((e) => [e.antes, e.despues])).toEqual([
      [OrderStatus.EN_CAMINO, OrderStatus.ENTREGADA],
      [OrderStatus.ENTREGADA, OrderStatus.COBRADA],
    ]);
  });

  it("la orden sin pagar se queda en ENTREGADA, esperando el cobro", async () => {
    orders.agregar(orden(OrderChannel.RETIRAR, OrderStatus.LISTA));

    const resultado = await entregar.ejecutar("ord-1", ACTOR);

    expect(isOk(resultado)).toBe(true);
    if (isOk(resultado)) {
      expect(resultado.value.estado).toBe(OrderStatus.ENTREGADA);
      expect(resultado.value.pagada).toBe(false);
    }
  });
});
