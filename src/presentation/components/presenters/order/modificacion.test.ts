import { describe, expect, it } from "vitest";

import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { MenuItemDTO, OrderDTO } from "@/presentation/http/dto";

import {
  accionesDe,
  agregarPlato,
  alternarQuitar,
  borradorModificacion,
  errorModificacion,
  fijarCantidad,
  mensajeModificada,
  permiteModificar,
  quitarPlato,
  resumenModificacion,
  textoDiferencia,
} from "./modificacion";

/** Orden DELIVERY: $15 de ítems + $0.50 de envases + $2 de envío = $17.50. */
function orden(overrides: Partial<OrderDTO> = {}): OrderDTO {
  return {
    id: "o1",
    numero: 7,
    canal: OrderChannel.DELIVERY,
    estado: OrderStatus.EN_PREPARACION,
    mesa: null,
    clienteNombre: "Ana",
    clienteDireccion: "Av. 1",
    clienteTelefono: null,
    subtotal: 15,
    envases: 0.5,
    envio: 2,
    total: 17.5,
    creadoPorNombre: "María",
    observacion: null,
    modificada: false,
    aprobadaSinStock: false,
    minutosEstimados: null,
    enviadaACocinaEn: null,
    listaEn: null,
    pagada: false,
    faltantes: [],
    items: [
      {
        id: "oi-1",
        menuItemId: "mi-ceviche",
        nombrePlato: "Ceviche",
        precioUnit: 5,
        cantidad: 3,
        observacion: null,
      },
    ],
    ...overrides,
  };
}

const MENU: MenuItemDTO[] = [
  {
    id: "mi-arroz",
    nombre: "Arroz marinero",
    categoriaId: "cat-1",
    precio: 8,
    fotoUrl: null,
    stockDelDia: 4,
    disponible: true,
    minutosPreparacion: null,
  },
];

describe("permiteModificar (R22.1)", () => {
  it("cubre exactamente los tres estados en cocina", () => {
    expect(permiteModificar(OrderStatus.ENVIADA_A_COCINA)).toBe(true);
    expect(permiteModificar(OrderStatus.EN_PREPARACION)).toBe(true);
    expect(permiteModificar(OrderStatus.LISTA)).toBe(true);
    for (const estado of [
      OrderStatus.ABIERTA,
      OrderStatus.ENTREGADA,
      OrderStatus.COBRADA,
      OrderStatus.CERRADA,
      OrderStatus.CANCELADA,
    ]) {
      expect(permiteModificar(estado), estado).toBe(false);
    }
  });
});

describe("diff (accionesDe)", () => {
  it("un borrador recién abierto no propone ningún cambio", () => {
    const o = orden();
    expect(accionesDe(borradorModificacion(o), o)).toEqual([]);
  });

  it("traduce cantidad, baja y alta", () => {
    const o = orden();
    let draft = fijarCantidad(borradorModificacion(o), "oi-1", 5);
    draft = agregarPlato(draft, "mi-arroz");
    draft = agregarPlato(draft, "mi-arroz");

    expect(accionesDe(draft, o)).toEqual([
      { tipo: "cambiar_cantidad", orderItemId: "oi-1", cantidad: 5 },
      { tipo: "agregar", menuItemId: "mi-arroz", cantidad: 2 },
    ]);
  });

  it("una línea marcada para quitar emite una sola acción", () => {
    // Si emitiera además el cambio de cantidad, el servidor rechazaría el diff
    // por `ORDER_MODIFICACION_ACCION_DUPLICADA`.
    const o = orden();
    let draft = fijarCantidad(borradorModificacion(o), "oi-1", 9);
    draft = alternarQuitar(draft, "oi-1");

    expect(accionesDe(draft, o)).toEqual([
      { tipo: "quitar", orderItemId: "oi-1" },
    ]);
  });

  it("quitar la última unidad de un plato nuevo lo saca del diff", () => {
    const o = orden();
    const draft = quitarPlato(agregarPlato(borradorModificacion(o), "mi-arroz"), "mi-arroz");
    expect(accionesDe(draft, o)).toEqual([]);
  });

  it("desmarcar un quitado vuelve a dejar la orden como estaba", () => {
    const o = orden();
    const base = borradorModificacion(o);
    const draft = alternarQuitar(alternarQuitar(base, "oi-1"), "oi-1");
    expect(accionesDe(draft, o)).toEqual([]);
  });
});

describe("resumen económico (R22.7, bug #9 de producción)", () => {
  it("conserva envases y envío al subir una cantidad", () => {
    const o = orden();
    const draft = fijarCantidad(borradorModificacion(o), "oi-1", 5);

    expect(resumenModificacion(o, draft, MENU)).toEqual({
      totalAnterior: 17.5,
      totalNuevo: 27.5, // 5×5 + 0.50 + 2
      diferencia: 10,
    });
  });

  it("conserva envases y envío aunque se vacíe la orden", () => {
    // El total no cae a cero: el envío ya se pagó y el envase también.
    const o = orden();
    const draft = alternarQuitar(borradorModificacion(o), "oi-1");

    expect(resumenModificacion(o, draft, MENU)).toEqual({
      totalAnterior: 17.5,
      totalNuevo: 2.5,
      diferencia: -15,
    });
  });

  it("suma los platos nuevos con el precio del menú", () => {
    const o = orden();
    const draft = agregarPlato(borradorModificacion(o), "mi-arroz");

    expect(resumenModificacion(o, draft, MENU).diferencia).toBe(8);
  });
});

describe("errorModificacion", () => {
  it("pide un cambio antes que nada", () => {
    const o = orden();
    expect(errorModificacion(o, borradorModificacion(o))).toMatch(/ningún cambio/i);
  });

  it("exige la razón (R22.2)", () => {
    const o = orden();
    const draft = fijarCantidad(borradorModificacion(o), "oi-1", 5);
    expect(errorModificacion(o, draft)).toMatch(/motivo/i);
    expect(errorModificacion(o, { ...draft, razon: "  " })).toMatch(/motivo/i);
    expect(errorModificacion(o, { ...draft, razon: "Cambio" })).toBe(null);
  });

  it("en LISTA impide eliminar y reducir (R22.3)", () => {
    const o = orden({ estado: OrderStatus.LISTA });
    const base = { ...borradorModificacion(o), razon: "Cambio" };

    expect(errorModificacion(o, alternarQuitar(base, "oi-1"))).toMatch(
      /ya está preparado/i,
    );
    expect(errorModificacion(o, fijarCantidad(base, "oi-1", 2))).toMatch(
      /3 unidades ya preparadas/i,
    );
    // Subir sí se puede: son unidades que cocina todavía no hizo.
    expect(errorModificacion(o, fijarCantidad(base, "oi-1", 4))).toBe(null);
  });
});

describe("formato", () => {
  it("la diferencia lleva signo explícito", () => {
    expect(textoDiferencia(8)).toBe("+$8.00");
    expect(textoDiferencia(-15)).toBe("−$15.00");
    expect(textoDiferencia(0)).toBe("$0.00");
  });

  it("el toast omite el importe cuando no cambia el total", () => {
    expect(mensajeModificada(0)).toBe("Orden modificada");
    expect(mensajeModificada(-3.5)).toBe("Orden modificada · −$3.50");
  });
});
