import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/application/ports/AuthService";
import { MenuItem } from "@/domain/menu/MenuItem";
import { MINUTOS_PREPARACION_DEFECTO } from "@/domain/menu/minutosPreparacion";
import { Money } from "@/domain/order/Money";
import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderItem } from "@/domain/order/OrderItem";
import { OrderStatus } from "@/domain/order/OrderStatus";
import { isErr, isOk } from "@/domain/shared/Result";
import { Role } from "@/domain/user/Role";

import {
  ACCION_MODIFICAR_ORDEN,
  ModificarOrdenEnCocina,
  type AccionModificacion,
} from "./ModificarOrdenEnCocina";
import {
  FakeAuditRepository,
  FakeClock,
  FakeIdGenerator,
  FakeMenuRepository,
  FakeOrderRepository,
  FakeTransactionRunner,
} from "./testFakes";

const STOCK_CEVICHE = 10;
const STOCK_ARROZ = 4;
const CANTIDAD_INICIAL = 3;

const MESERO: SessionUser = {
  id: "u1",
  usuario: "ana",
  nombre: "Ana",
  roles: [Role.MESERO],
  puedeCobrar: false,
};

/**
 * Orden DELIVERY con envío de $2 y recargo de envases: los montos que el bug #9
 * de producción borraba al editar. Todas las pruebas de total los comprueban.
 */
/** Ceviche rápido, arroz lento: la diferencia hace visible el estimado (R24.2). */
const MINUTOS_CEVICHE = 8;
const MINUTOS_ARROZ = 30;
/** Estimado congelado al enviar a cocina una orden que solo llevaba ceviche. */
const ENVIADA_EN = new Date("2026-07-27T18:00:00.000Z");

function montar(
  estado: OrderStatus = OrderStatus.EN_PREPARACION,
  /** `null` = orden anterior a R24, sin cronómetro. */
  minutosEstimados: number | null = null,
) {
  const orders = new FakeOrderRepository();
  const menu = new FakeMenuRepository();
  const audit = new FakeAuditRepository();

  menu.agregar(
    MenuItem.crear({
      id: "mi-ceviche",
      nombre: "Ceviche",
      categoriaId: "cat-1",
      precio: Money.de(5),
      fotoUrl: null,
      stockDelDia: STOCK_CEVICHE,
      disponible: true,
      minutosPreparacion: MINUTOS_CEVICHE,
    }),
  );
  menu.agregar(
    MenuItem.crear({
      id: "mi-arroz",
      nombre: "Arroz marinero",
      categoriaId: "cat-1",
      precio: Money.de(8),
      fotoUrl: null,
      stockDelDia: STOCK_ARROZ,
      disponible: true,
      minutosPreparacion: MINUTOS_ARROZ,
    }),
  );

  const order = Order.crear({
    id: "o1",
    numero: 1,
    canal: OrderChannel.DELIVERY,
    creadoPorId: "u1",
    estado,
    clienteDireccion: "Av. 1",
    minutosEstimados,
    enviadaACocinaEn: minutosEstimados === null ? null : ENVIADA_EN,
    items: [
      OrderItem.crear({
        id: "oi-1",
        menuItemId: "mi-ceviche",
        nombrePlato: "Ceviche",
        precioUnit: Money.de(5),
        cantidad: CANTIDAD_INICIAL,
      }),
    ],
  });
  order.establecerEnvio(Money.de(2));
  order.recalcular();
  orders.agregar(order);

  const uc = new ModificarOrdenEnCocina(
    new FakeTransactionRunner(orders, menu, audit),
    new FakeIdGenerator("gen"),
    new FakeClock(),
  );
  return { orders, menu, audit, order, uc };
}

const stockDe = async (menu: FakeMenuRepository, id: string) =>
  (await menu.obtener(id))!.stockDelDia;

/** Ejecuta el caso de uso con una razón válida por defecto. */
function modificar(
  uc: ModificarOrdenEnCocina,
  acciones: AccionModificacion[],
  razon = "El cliente cambió de opinión",
) {
  return uc.ejecutar({ orderId: "o1", actor: MESERO, razon, acciones });
}

describe("ModificarOrdenEnCocina (R22, R6.10)", () => {
  let contexto: ReturnType<typeof montar>;

  beforeEach(() => {
    contexto = montar();
  });

  describe("razón obligatoria (R22.2)", () => {
    it("rechaza una razón vacía o de solo espacios", async () => {
      const { uc, menu } = contexto;

      for (const razon of ["", "   "]) {
        const resultado = await modificar(
          uc,
          [{ tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 5 }],
          razon,
        );
        expect(isErr(resultado) && resultado.error.code).toBe(
          "ORDER_MODIFICACION_RAZON_REQUERIDA",
        );
      }
      // Ni siquiera llegó a tocar el stock.
      expect(await stockDe(menu, "mi-ceviche")).toBe(STOCK_CEVICHE);
    });

    it("rechaza un diff sin acciones", async () => {
      const resultado = await modificar(contexto.uc, []);
      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_MODIFICACION_SIN_ACCIONES",
      );
    });
  });

  describe("estados", () => {
    it.each([
      OrderStatus.ENVIADA_A_COCINA,
      OrderStatus.EN_PREPARACION,
      OrderStatus.LISTA,
    ])("acepta modificar desde %s (R22.1)", async (estado) => {
      const { uc } = montar(estado);
      const resultado = await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
      ]);
      expect(isOk(resultado)).toBe(true);
    });

    it.each([OrderStatus.ABIERTA, OrderStatus.ENTREGADA, OrderStatus.COBRADA])(
      "rechaza modificar desde %s: ese camino es el directo o ninguno",
      async (estado) => {
        const { uc, menu } = montar(estado);
        const resultado = await modificar(uc, [
          { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
        ]);
        expect(isErr(resultado) && resultado.error.code).toBe(
          "ORDER_ESTADO_NO_PERMITE_MODIFICAR",
        );
        expect(await stockDe(menu, "mi-arroz")).toBe(STOCK_ARROZ);
      },
    );
  });

  describe("reglas de LISTA (R22.3, R22.4)", () => {
    it("impide eliminar una línea ya preparada", async () => {
      const { uc, menu, orders } = montar(OrderStatus.LISTA);

      const resultado = await modificar(uc, [
        { tipo: "quitar", orderItemId: "oi-1" },
      ]);

      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_MODIFICACION_ELIMINA_PREPARADO",
      );
      expect(await stockDe(menu, "mi-ceviche")).toBe(STOCK_CEVICHE);
      expect((await orders.obtener("o1"))!.items).toHaveLength(1);
    });

    it("impide reducir por debajo de lo ya preparado", async () => {
      const { uc, menu } = montar(OrderStatus.LISTA);

      const resultado = await modificar(uc, [
        { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 1 },
      ]);

      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_MODIFICACION_REDUCE_PREPARADO",
      );
      expect(await stockDe(menu, "mi-ceviche")).toBe(STOCK_CEVICHE);
    });

    it("permite subir la cantidad y devuelve la orden a EN_PREPARACION", async () => {
      const { uc, menu } = montar(OrderStatus.LISTA);

      const resultado = await modificar(uc, [
        { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 5 },
      ]);

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        expect(resultado.value.order.estado).toBe(OrderStatus.EN_PREPARACION);
      }
      expect(await stockDe(menu, "mi-ceviche")).toBe(STOCK_CEVICHE - 2);
    });

    it("agregar un plato la devuelve a EN_PREPARACION y la marca modificada", async () => {
      const { uc } = montar(OrderStatus.LISTA);

      const resultado = await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 2 },
      ]);

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        expect(resultado.value.order.estado).toBe(OrderStatus.EN_PREPARACION);
        expect(resultado.value.order.modificada).toBe(true);
      }
    });
  });

  describe("totales (R22.5, bug #9 de producción)", () => {
    it("conserva el recargo de envases y el envío al agregar", async () => {
      const { uc } = contexto;

      const resultado = await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
      ]);

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        const { order, totalAnterior, totalNuevo, diferencia } = resultado.value;
        expect(order.subtotal.toDecimal()).toBe(23); // 3×5 + 1×8
        expect(order.envases.toDecimal()).toBe(0.5);
        expect(order.envio.toDecimal()).toBe(2);
        expect(order.total.toDecimal()).toBe(25.5);
        expect(totalAnterior.toDecimal()).toBe(17.5); // 15 + 0.5 + 2
        expect(totalNuevo.toDecimal()).toBe(25.5);
        expect(diferencia.toDecimal()).toBe(8);
      }
    });

    it("conserva envases y envío también al quitar una línea", async () => {
      const { uc } = contexto;

      const resultado = await modificar(uc, [
        { tipo: "quitar", orderItemId: "oi-1" },
      ]);

      expect(isOk(resultado)).toBe(true);
      if (isOk(resultado)) {
        const { order, diferencia } = resultado.value;
        // Sin ítems el subtotal es 0, pero el envío ya se pagó y el envase
        // también: el total no cae a cero.
        expect(order.subtotal.toDecimal()).toBe(0);
        expect(order.total.toDecimal()).toBe(2.5);
        expect(diferencia.toDecimal()).toBe(-15);
      }
    });
  });

  describe("stock (R22.6)", () => {
    it("ajusta por la diferencia neta de cada plato, no acción por acción", async () => {
      // Solo quedan 4 arroces. Quitar una línea de 3 y volver a pedir 4
      // consume 1 en neto; aplicado en secuencia (−4 y luego +3) fallaría.
      const { orders, menu, uc } = contexto;
      const orden = (await orders.obtener("o1"))!;
      orden.agregarItem(
        OrderItem.crear({
          id: "oi-2",
          menuItemId: "mi-arroz",
          nombrePlato: "Arroz marinero",
          precioUnit: Money.de(8),
          cantidad: 3,
        }),
      );
      orden.recalcular();

      const resultado = await modificar(uc, [
        { tipo: "quitar", orderItemId: "oi-2" },
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 4 },
      ]);

      expect(isOk(resultado)).toBe(true);
      expect(await stockDe(menu, "mi-arroz")).toBe(STOCK_ARROZ - 1);
    });

    it("rechaza el diff completo si el stock no alcanza y no deja nada a medias", async () => {
      const { orders, menu, uc } = contexto;

      const resultado = await modificar(uc, [
        { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 4 },
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: STOCK_ARROZ + 1 },
      ]);

      expect(isErr(resultado)).toBe(true);
      expect(await stockDe(menu, "mi-arroz")).toBe(STOCK_ARROZ);
      const guardada = await orders.obtener("o1");
      // Ni la línea del ceviche subió a 4 ni apareció el arroz.
      expect(guardada!.itemPorId("oi-1")!.cantidad).toBe(CANTIDAD_INICIAL);
      expect(guardada!.items).toHaveLength(1);
    });

    it("un diff que se anula a sí mismo no mueve el stock", async () => {
      const { menu, uc } = contexto;

      const resultado = await modificar(uc, [
        { tipo: "quitar", orderItemId: "oi-1" },
        { tipo: "agregar", menuItemId: "mi-ceviche", cantidad: CANTIDAD_INICIAL },
      ]);

      expect(isOk(resultado)).toBe(true);
      expect(await stockDe(menu, "mi-ceviche")).toBe(STOCK_CEVICHE);
    });

    it("rechaza dos acciones sobre la misma línea", async () => {
      const { uc } = contexto;

      const resultado = await modificar(uc, [
        { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 4 },
        { tipo: "quitar", orderItemId: "oi-1" },
      ]);

      expect(isErr(resultado) && resultado.error.code).toBe(
        "ORDER_MODIFICACION_ACCION_DUPLICADA",
      );
    });
  });

  describe("auditoría (R22.5, R22.8, R23.6)", () => {
    it("registra la razón, el autor y el impacto económico", async () => {
      const { uc, audit } = contexto;

      await modificar(
        uc,
        [{ tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 }],
        "  Se cayó el plato  ",
      );

      expect(audit.entries).toHaveLength(1);
      const entrada = audit.entries[0];
      expect(entrada.accion).toBe(ACCION_MODIFICAR_ORDEN);
      expect(entrada.entidadId).toBe("o1");
      // El autor sale de la sesión, nunca del cuerpo de la petición (R23.6).
      expect(entrada.usuarioId).toBe(MESERO.id);
      expect(entrada.detalle).toMatchObject({
        razon: "Se cayó el plato",
        totalAnterior: 17.5,
        totalNuevo: 25.5,
        diferencia: 8,
      });
    });

    it("no registra nada si la modificación falla", async () => {
      const { uc, audit } = montar(OrderStatus.LISTA);

      await modificar(uc, [{ tipo: "quitar", orderItemId: "oi-1" }]);

      expect(audit.entries).toHaveLength(0);
    });
  });

  it("marca la orden como modificada aunque el estado no cambie", async () => {
    const { uc, orders } = contexto;

    await modificar(uc, [
      { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 4 },
    ]);

    expect((await orders.obtener("o1"))!.modificada).toBe(true);
  });

  it("rechaza un plato no disponible sin tocar nada", async () => {
    const { uc, menu, orders } = contexto;
    (await menu.obtener("mi-arroz"))!.establecerDisponibilidad(false);

    const resultado = await modificar(uc, [
      { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 5 },
      { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
    ]);

    expect(isErr(resultado) && resultado.error.code).toBe(
      "MENU_ITEM_NO_DISPONIBLE",
    );
    expect(await stockDe(menu, "mi-ceviche")).toBe(STOCK_CEVICHE);
    expect((await orders.obtener("o1"))!.itemPorId("oi-1")!.cantidad).toBe(
      CANTIDAD_INICIAL,
    );
  });

  /**
   * R22.4 × R24.2. Sin esto el semáforo miente en la orden que más se toca:
   * agregar un plato lento a una orden estimada corta la deja `RETRASADA` desde
   * el instante de la modificación, y para siempre.
   */
  describe("estimado de preparación al modificar (R24.2)", () => {
    it("un plato más lento extiende el estimado", async () => {
      const { uc, orders } = montar(OrderStatus.EN_PREPARACION, MINUTOS_CEVICHE);

      await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
      ]);

      expect((await orders.obtener("o1"))!.minutosEstimados).toBe(MINUTOS_ARROZ);
    });

    it("un plato más rápido no acorta el estimado", async () => {
      const { uc, orders } = montar(OrderStatus.EN_PREPARACION, MINUTOS_ARROZ);

      await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-ceviche", cantidad: 1 },
      ]);

      expect((await orders.obtener("o1"))!.minutosEstimados).toBe(MINUTOS_ARROZ);
    });

    it("quitar o cambiar cantidad no toca el estimado", async () => {
      const { uc, orders } = montar(OrderStatus.EN_PREPARACION, MINUTOS_ARROZ);

      await modificar(uc, [
        { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 5 },
      ]);

      expect((await orders.obtener("o1"))!.minutosEstimados).toBe(MINUTOS_ARROZ);
    });

    it("el cronómetro nunca se reinicia (R24.7)", async () => {
      // Reiniciar `enviadaACocinaEn` al modificar es el fallo de producción:
      // perdonaría justo a las órdenes que más se manipulan.
      const { uc, orders } = montar(OrderStatus.EN_PREPARACION, MINUTOS_CEVICHE);

      await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
      ]);

      expect((await orders.obtener("o1"))!.enviadaACocinaEn).toEqual(ENVIADA_EN);
    });

    it("una orden sin cronómetro no gana uno al modificarse", async () => {
      const { uc, orders } = contexto;

      await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
      ]);

      const modificada = (await orders.obtener("o1"))!;
      expect(modificada.minutosEstimados).toBeNull();
      expect(modificada.enviadaACocinaEn).toBeNull();
    });

    it("un plato sin tiempo definido extiende con el valor por defecto", async () => {
      const { uc, orders, menu } = montar(
        OrderStatus.EN_PREPARACION,
        MINUTOS_CEVICHE,
      );
      (await menu.obtener("mi-arroz"))!.cambiarMinutosPreparacion(null);

      await modificar(uc, [
        { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 1 },
      ]);

      // El default del dominio (15) es mayor que los 8 del ceviche.
      expect((await orders.obtener("o1"))!.minutosEstimados).toBe(
        MINUTOS_PREPARACION_DEFECTO,
      );
    });
  });
});
