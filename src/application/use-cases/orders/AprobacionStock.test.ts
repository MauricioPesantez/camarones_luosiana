import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";
import { MenuItem } from "@/domain/menu/MenuItem";
import { Money } from "@/domain/order/Money";
import { OrdenEventoTipo } from "@/domain/order/OrdenEventoTipo";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { isErr, isOk } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import { AprobarOrdenSinStock } from "./AprobarOrdenSinStock";
import { RechazarOrdenSinStock } from "./RechazarOrdenSinStock";
import { SolicitarAprobacionStock } from "./SolicitarAprobacionStock";
import {
  FakeClock,
  FakeIdGenerator,
  FakeMenuRepository,
  FakeOrderRepository,
  FakeRealtimeNotifier,
  FakeTransactionRunner,
} from "./testFakes";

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

const STOCK_CEVICHE = 3;

function montar() {
  const orders = new FakeOrderRepository();
  const menu = new FakeMenuRepository();
  const notifier = new FakeRealtimeNotifier();
  const tx = new FakeTransactionRunner(orders, menu);
  menu.agregar(
    MenuItem.crear({
      id: "mi-ceviche",
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: Money.de(5),
      stockDelDia: STOCK_CEVICHE,
      disponible: true,
    }),
  );
  const solicitar = new SolicitarAprobacionStock(
    tx,
    new FakeIdGenerator("sol"),
    new FakeClock(),
  );
  const aprobar = new AprobarOrdenSinStock(
    tx,
    new FakeIdGenerator("apr"),
    new FakeClock(),
    notifier,
  );
  const rechazar = new RechazarOrdenSinStock(
    tx,
    new FakeIdGenerator("rec"),
    new FakeClock(),
  );
  return { orders, menu, notifier, tx, solicitar, aprobar, rechazar };
}

const stockCeviche = async (menu: FakeMenuRepository) =>
  (await menu.obtener("mi-ceviche"))!.stockDelDia;

/** Solicita 5 ceviches habiendo 3: deja la orden pendiente. */
async function pendiente(ctx: ReturnType<typeof montar>) {
  const r = await ctx.solicitar.ejecutar({
    canal: OrderChannel.SALON,
    actor: MESERO,
    mesa: 4,
    items: [{ menuItemId: "mi-ceviche", cantidad: 5 }],
  });
  if (!isOk(r)) throw new Error("la solicitud debió crearse");
  return r.value;
}

describe("SolicitarAprobacionStock (R21.1, R21.2)", () => {
  let ctx: ReturnType<typeof montar>;
  beforeEach(() => {
    ctx = montar();
  });

  it("crea la orden PENDIENTE_APROBACION sin descontar stock y con faltantes", async () => {
    const orden = await pendiente(ctx);

    expect(orden.estado).toBe(OrderStatus.PENDIENTE_APROBACION);
    expect(await stockCeviche(ctx.menu)).toBe(STOCK_CEVICHE); // intacto (R21.2)
    expect(orden.faltantes).toEqual([
      { menuItemId: "mi-ceviche", nombre: "Ceviche", solicitado: 5, disponible: 3 },
    ]);
    // No entra al flujo activo (KDS) — R21.2.
    expect(await ctx.orders.activas()).toHaveLength(0);
    expect(await ctx.orders.pendientesAprobacion()).toHaveLength(1);
    // Deja rastro en el historial.
    expect(ctx.tx.historial.eventos.at(-1)!.tipo).toBe(
      OrdenEventoTipo.APROBACION_SOLICITADA,
    );
  });

  it("rechaza si en realidad hay stock suficiente (APROBACION_NO_REQUERIDA)", async () => {
    const r = await ctx.solicitar.ejecutar({
      canal: OrderChannel.SALON,
      actor: MESERO,
      mesa: 4,
      items: [{ menuItemId: "mi-ceviche", cantidad: 2 }],
    });
    expect(isErr(r) && r.error.code).toBe("APROBACION_NO_REQUERIDA");
  });
});

describe("AprobarOrdenSinStock (R21.4, R21.9)", () => {
  let ctx: ReturnType<typeof montar>;
  beforeEach(() => {
    ctx = montar();
  });

  it("consume el stock disponible sin bajar de 0 y encola al KDS (R21.9)", async () => {
    const orden = await pendiente(ctx);

    const r = await ctx.aprobar.ejecutar({
      orderId: orden.id,
      actor: ADMIN,
      razon: "Reposición en camino",
    });

    expect(isOk(r)).toBe(true);
    if (isOk(r)) {
      expect(r.value.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
      expect(r.value.aprobadaSinStock).toBe(true);
    }
    // Pedía 5, había 3 → consume 3, nunca negativo (Property 12).
    expect(await stockCeviche(ctx.menu)).toBe(0);
    // Notifica al KDS para que aparezca (R21.4).
    expect(ctx.notifier.notificados).toEqual(["orders"]);
    // Auditoría + historial (R21.8).
    expect(ctx.tx.historial.eventos.at(-1)!.tipo).toBe(
      OrdenEventoTipo.APROBACION_CONCEDIDA,
    );
  });

  it("un no-admin no puede aprobar (R21.6)", async () => {
    const orden = await pendiente(ctx);
    const r = await ctx.aprobar.ejecutar({
      orderId: orden.id,
      actor: MESERO,
      razon: "yo mismo",
    });
    expect(isErr(r) && r.error.code).toBe("APROBACION_REQUIERE_ADMIN");
    expect(await stockCeviche(ctx.menu)).toBe(STOCK_CEVICHE);
  });

  it("exige razón (R21.4)", async () => {
    const orden = await pendiente(ctx);
    const r = await ctx.aprobar.ejecutar({
      orderId: orden.id,
      actor: ADMIN,
      razon: "   ",
    });
    expect(isErr(r) && r.error.code).toBe("APROBACION_RAZON_REQUERIDA");
  });

  it("rechaza aprobar una orden que no está pendiente", async () => {
    const orden = await pendiente(ctx);
    await ctx.aprobar.ejecutar({ orderId: orden.id, actor: ADMIN, razon: "ok" });
    // Segunda vez: ya no está pendiente.
    const r = await ctx.aprobar.ejecutar({
      orderId: orden.id,
      actor: ADMIN,
      razon: "otra vez",
    });
    expect(isErr(r) && r.error.code).toBe("ORDER_NO_PENDIENTE_APROBACION");
  });
});

describe("RechazarOrdenSinStock (R21.5, R21.6)", () => {
  let ctx: ReturnType<typeof montar>;
  beforeEach(() => {
    ctx = montar();
  });

  it("cancela la orden sin tocar el stock (R21.5)", async () => {
    const orden = await pendiente(ctx);

    const r = await ctx.rechazar.ejecutar({
      orderId: orden.id,
      actor: ADMIN,
      razon: "No hay reposición hoy",
    });

    expect(isOk(r)).toBe(true);
    if (isOk(r)) expect(r.value.estado).toBe(OrderStatus.CANCELADA);
    expect(await stockCeviche(ctx.menu)).toBe(STOCK_CEVICHE); // intacto
    expect(ctx.tx.historial.eventos.at(-1)!.tipo).toBe(
      OrdenEventoTipo.APROBACION_RECHAZADA,
    );
  });

  it("un no-admin no puede rechazar (R21.6)", async () => {
    const orden = await pendiente(ctx);
    const r = await ctx.rechazar.ejecutar({
      orderId: orden.id,
      actor: MESERO,
      razon: "no",
    });
    expect(isErr(r) && r.error.code).toBe("APROBACION_REQUIERE_ADMIN");
  });
});
