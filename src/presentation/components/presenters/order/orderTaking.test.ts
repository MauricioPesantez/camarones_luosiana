import { describe, expect, it } from "vitest";

import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { MenuItemDTO, OrderDTO } from "@/presentation/http/dto";

import {
  MENSAJE_CANCELAR,
  mensajeAgregado,
  mensajeConfirmarEntrega,
  mensajeConfirmarEnvio,
  mensajeQuitado,
  permiteEditarItems,
  permiteQuitarItems,
  puedeAgregarPlato,
  puedeEntregar,
  puedeEnviarACocina,
  borradorExcedeStock,
  faltantesDelBorrador,
  agregarAlBorrador,
  borradorAPayload,
  borradorInicial,
  cambiarCantidadBorrador,
  cambiarObservacionBorrador,
  etiquetaListaHace,
  minutosListaHace,
  puedeDespachar,
  totalUnidades,
  validarDatosDeCanal,
} from "./orderTaking";
import { permiteModificar } from "./modificacion";

function orden(overrides: Partial<OrderDTO> = {}): OrderDTO {
  return {
    id: "o1",
    numero: 1,
    canal: OrderChannel.SALON,
    estado: OrderStatus.ABIERTA,
    mesa: 5,
    clienteNombre: null,
    clienteDireccion: null,
    clienteTelefono: null,
    subtotal: 0,
    envases: 0,
    envio: 0,
    total: 0,
    creadoPorNombre: "María",
    observacion: null,
    modificada: false,
    aprobadaSinStock: false,
    minutosEstimados: null,
    enviadaACocinaEn: null,
    listaEn: null,
    pagada: false,
    faltantes: [],
    items: [],
    ...overrides,
  };
}

function plato(overrides: Partial<MenuItemDTO> = {}): MenuItemDTO {
  return {
    id: "m1",
    nombre: "Ceviche",
    categoriaId: "c1",
    precio: 8,
    fotoUrl: null,
    stockDelDia: 10,
    disponible: true,
    minutosPreparacion: null,
    ...overrides,
  };
}

describe("mensajes de toast", () => {
  it("agregar/quitar usan el nombre del plato", () => {
    expect(mensajeAgregado("Ceviche")).toBe("Ceviche agregado");
    expect(mensajeQuitado("Ceviche")).toBe("Ceviche quitado");
  });

  it("confirmar envío pluraliza según cantidad", () => {
    expect(mensajeConfirmarEnvio(1)).toBe("Se enviarán 1 ítem a cocina. ¿Continuar?");
    expect(mensajeConfirmarEnvio(3)).toBe("Se enviarán 3 ítems a cocina. ¿Continuar?");
  });

  it("mensaje de cancelación es el texto exacto de la spec (R17.2)", () => {
    expect(MENSAJE_CANCELAR).toBe(
      "Se cancelará y quedará en el historial de auditoría. ¿Continuar?",
    );
  });
});

describe("validarDatosDeCanal", () => {
  it("SALON exige mesa válida (R4.4)", () => {
    expect(validarDatosDeCanal({ canal: OrderChannel.SALON, mesa: null })).toBe(
      "Ingresa el número de mesa",
    );
    expect(validarDatosDeCanal({ canal: OrderChannel.SALON, mesa: 0 })).not.toBeNull();
    expect(validarDatosDeCanal({ canal: OrderChannel.SALON, mesa: 5 })).toBeNull();
  });

  it("DELIVERY exige dirección (R4.5)", () => {
    expect(
      validarDatosDeCanal({ canal: OrderChannel.DELIVERY, clienteDireccion: "  " }),
    ).toBe("Ingresa la dirección del cliente");
    expect(
      validarDatosDeCanal({
        canal: OrderChannel.DELIVERY,
        clienteDireccion: "Av 1",
        clienteNombre: "Ana",
      }),
    ).toBeNull();
  });

  it("RETIRAR y DELIVERY exigen el nombre del cliente (R4.6)", () => {
    // Sin nombre no hay forma de entregar el pedido correcto a quien lo recoge.
    expect(validarDatosDeCanal({ canal: OrderChannel.RETIRAR })).toBe(
      "Ingresa el nombre del cliente",
    );
    expect(
      validarDatosDeCanal({ canal: OrderChannel.RETIRAR, clienteNombre: "  " }),
    ).toBe("Ingresa el nombre del cliente");
    expect(
      validarDatosDeCanal({ canal: OrderChannel.RETIRAR, clienteNombre: "Ana" }),
    ).toBeNull();
    expect(
      validarDatosDeCanal({
        canal: OrderChannel.DELIVERY,
        clienteDireccion: "Av 1",
      }),
    ).toBe("Ingresa el nombre del cliente");
  });
});

describe("banderas derivadas", () => {
  it("puedeAgregarPlato requiere disponible y stock", () => {
    expect(puedeAgregarPlato(plato())).toBe(true);
    expect(puedeAgregarPlato(plato({ disponible: false }))).toBe(false);
    expect(puedeAgregarPlato(plato({ stockDelDia: 0 }))).toBe(false);
  });

  it("permiteEditarItems en ABIERTA y en el running tab de salón (R5.1, R5.5)", () => {
    expect(permiteEditarItems(orden({ estado: OrderStatus.ABIERTA }))).toBe(true);
    // El running tab se mudó de ENTREGADA a LISTA, y solo en salón: la mesa
    // sigue pidiendo mientras come.
    expect(permiteEditarItems(orden({ estado: OrderStatus.LISTA }))).toBe(true);
    expect(
      permiteEditarItems(
        orden({ estado: OrderStatus.LISTA, canal: OrderChannel.DELIVERY }),
      ),
    ).toBe(false);
    expect(permiteEditarItems(orden({ estado: OrderStatus.ENTREGADA }))).toBe(
      false,
    );
    expect(permiteEditarItems(orden({ estado: OrderStatus.COBRADA }))).toBe(false);
  });

  it("los estados en cocina no son editables sin razón; van al modal (R22.1)", () => {
    // Si un estado cayera en los dos lados, el mesero tendría un camino para
    // cambiar la orden sin dejar motivo, y R22.2 quedaría en papel mojado.
    for (const estado of [
      OrderStatus.ENVIADA_A_COCINA,
      OrderStatus.EN_PREPARACION,
    ]) {
      expect(permiteEditarItems(orden({ estado })), estado).toBe(false);
      expect(permiteModificar(estado), estado).toBe(true);
    }
  });

  it("permiteQuitarItems solo en ABIERTA: la cuenta abierta solo acumula (R5.5)", () => {
    expect(permiteQuitarItems(OrderStatus.ABIERTA)).toBe(true);
    expect(permiteQuitarItems(OrderStatus.ENTREGADA)).toBe(false);
    expect(permiteQuitarItems(OrderStatus.EN_PREPARACION)).toBe(false);
  });

  it("puedeEnviarACocina solo desde ABIERTA con ítems (R6.1)", () => {
    const items = [
      { id: "i1", menuItemId: "m1", nombrePlato: "Ceviche", precioUnit: 8, cantidad: 2, observacion: null },
    ];
    expect(puedeEnviarACocina(orden({ items }))).toBe(true);
    expect(puedeEnviarACocina(orden({ items: [] }))).toBe(false);
    expect(
      puedeEnviarACocina(orden({ estado: OrderStatus.EN_PREPARACION, items })),
    ).toBe(false);
  });

  it("entregar y despachar dependen del canal (R6.4)", () => {
    // RETIRAR: el cliente recoge desde LISTA, sin paso intermedio.
    const retirar = orden({ canal: OrderChannel.RETIRAR });
    expect(puedeEntregar({ ...retirar, estado: OrderStatus.LISTA })).toBe(true);
    expect(puedeDespachar({ ...retirar, estado: OrderStatus.LISTA })).toBe(false);

    // DELIVERY: primero sale a la calle, y solo entonces se entrega.
    const delivery = orden({ canal: OrderChannel.DELIVERY });
    expect(puedeDespachar({ ...delivery, estado: OrderStatus.LISTA })).toBe(true);
    expect(puedeEntregar({ ...delivery, estado: OrderStatus.LISTA })).toBe(false);
    expect(puedeEntregar({ ...delivery, estado: OrderStatus.EN_CAMINO })).toBe(
      true,
    );

    // SALON no tiene paso de entrega: el mesero sirve y cobra.
    for (const estado of Object.values(OrderStatus)) {
      expect(puedeEntregar(orden({ estado })), estado).toBe(false);
      expect(puedeDespachar(orden({ estado })), estado).toBe(false);
    }
  });

  it("mensajeConfirmarEntrega identifica la orden y su canal (R6.4)", () => {
    expect(mensajeConfirmarEntrega(7, OrderChannel.DELIVERY)).toContain("#7");
    expect(mensajeConfirmarEntrega(7, OrderChannel.RETIRAR)).toContain(
      "retirada por el cliente",
    );
    // Una orden aún sin numerar no debe mostrar "#0".
    expect(mensajeConfirmarEntrega(0, OrderChannel.DELIVERY)).toBe(
      "Se marcará esta orden como entregada al cliente. ¿Continuar?",
    );
  });

  it("minutosListaHace mide el tiempo en el pase, solo en LISTA (R6.3)", () => {
    const ahora = new Date("2026-07-28T12:30:00.000Z");
    const lista = orden({
      estado: OrderStatus.LISTA,
      listaEn: "2026-07-28T12:05:00.000Z",
    });
    expect(minutosListaHace(lista, ahora)).toBe(25);
    // Se trunca hacia abajo, como un cronómetro.
    expect(
      minutosListaHace(
        { ...lista, listaEn: "2026-07-28T12:29:01.000Z" },
        ahora,
      ),
    ).toBe(0);
    // Fuera de LISTA no hay nada que medir aunque quede el sello.
    expect(
      minutosListaHace({ ...lista, estado: OrderStatus.COBRADA }, ahora),
    ).toBeNull();
    expect(minutosListaHace({ ...lista, listaEn: null }, ahora)).toBeNull();
  });

  it("etiquetaListaHace no dice 'hace 0 min'", () => {
    expect(etiquetaListaHace(0)).toBe("Lista recién");
    expect(etiquetaListaHace(1)).toBe("Lista hace 1 min");
  });

  it("totalUnidades suma cantidades", () => {
    const items = [
      { id: "i1", menuItemId: "m1", nombrePlato: "A", precioUnit: 8, cantidad: 2, observacion: null },
      { id: "i2", menuItemId: "m2", nombrePlato: "B", precioUnit: 5, cantidad: 3, observacion: null },
    ];
    expect(totalUnidades(orden({ items }))).toBe(5);
  });
});

describe("borrador: cantidades y observaciones (R5.6, R5.7, R19.1)", () => {
  const ceviche = plato({ id: "m1", nombre: "Ceviche", precio: 8 });

  it("agregar el mismo plato incrementa la línea en vez de duplicarla (R5.7)", () => {
    let lineas = agregarAlBorrador([], ceviche);
    lineas = agregarAlBorrador(lineas, ceviche);
    expect(lineas).toHaveLength(1);
    expect(lineas[0].cantidad).toBe(2);
  });

  it("cambiarCantidadBorrador fija el valor absoluto", () => {
    const lineas = cambiarCantidadBorrador(agregarAlBorrador([], ceviche), "m1", 7);
    expect(lineas[0].cantidad).toBe(7);
  });

  it("cambiarCantidadBorrador ignora valores por debajo de 1 o no enteros", () => {
    const base = agregarAlBorrador([], ceviche);
    // Bajar a 0 no borra la línea: quitarla es otra acción (R5.6).
    expect(cambiarCantidadBorrador(base, "m1", 0)[0].cantidad).toBe(1);
    expect(cambiarCantidadBorrador(base, "m1", -3)[0].cantidad).toBe(1);
    expect(cambiarCantidadBorrador(base, "m1", 2.5)[0].cantidad).toBe(1);
  });

  it("cambiarObservacionBorrador recorta al máximo permitido (R19.6)", () => {
    const base = agregarAlBorrador([], ceviche);
    const larga = cambiarObservacionBorrador(base, "m1", "x".repeat(500));
    expect(larga[0].observacion).toHaveLength(200);
  });

  it("el payload manda null en las observaciones vacías", () => {
    const draft = {
      ...borradorInicial(),
      mesa: "4",
      observacion: "  ",
      lineas: cambiarObservacionBorrador(
        agregarAlBorrador([], ceviche),
        "m1",
        "  Sin cebolla  ",
      ),
    };

    const payload = borradorAPayload(draft);
    expect(payload.observacion).toBeNull();
    expect(payload.items?.[0]).toEqual({
      menuItemId: "m1",
      cantidad: 1,
      observacion: "Sin cebolla",
    });
  });
});

describe("faltantes del borrador (R21.1)", () => {
  const menu = [plato({ id: "m1", nombre: "Ceviche", stockDelDia: 3 })];

  function lineaDe(cantidad: number) {
    return [
      {
        menuItemId: "m1",
        nombre: "Ceviche",
        precioUnit: 8,
        cantidad,
        observacion: "",
      },
    ];
  }

  it("no hay faltante cuando lo pedido cabe en el stock", () => {
    expect(faltantesDelBorrador(lineaDe(3), menu)).toEqual([]);
    expect(borradorExcedeStock(lineaDe(3), menu)).toBe(false);
  });

  it("reporta el faltante cuando se pide de más", () => {
    expect(faltantesDelBorrador(lineaDe(5), menu)).toEqual([
      { menuItemId: "m1", nombre: "Ceviche", solicitado: 5, disponible: 3 },
    ]);
    expect(borradorExcedeStock(lineaDe(5), menu)).toBe(true);
  });
});
