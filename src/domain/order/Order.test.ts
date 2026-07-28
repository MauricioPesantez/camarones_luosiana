import { describe, it, expect } from "vitest";
import { Order } from "./Order";
import { OrderItem } from "./OrderItem";
import { Money } from "./Money";
import { MetodoPago } from "./MetodoPago";
import { OrderChannel } from "./OrderChannel";
import { OrderStatus } from "./OrderStatus";
import { DomainError } from "../shared/DomainError";

function crearOrden(overrides: Partial<Parameters<typeof Order.crear>[0]> = {}) {
  return Order.crear({
    id: "ord-1",
    numero: 1,
    canal: OrderChannel.SALON,
    creadoPorId: "user-1",
    ...overrides,
  });
}

function crearItem(
  id: string,
  cantidad = 1,
  menuItemId = "mi-1",
  observacion: string | null = null,
) {
  return OrderItem.crear({
    id,
    menuItemId,
    nombrePlato: "Ceviche",
    precioUnit: Money.de(5),
    cantidad,
    observacion,
  });
}

describe("Order", () => {
  describe("creación", () => {
    it("crea una orden con estado inicial ABIERTA y montos en cero (R4.1)", () => {
      const orden = crearOrden();
      expect(orden.id).toBe("ord-1");
      expect(orden.numero).toBe(1);
      expect(orden.canal).toBe(OrderChannel.SALON);
      expect(orden.estado).toBe(OrderStatus.ABIERTA);
      expect(orden.envio.esCero()).toBe(true);
      expect(orden.envases.esCero()).toBe(true);
      expect(orden.subtotal.esCero()).toBe(true);
      expect(orden.total.esCero()).toBe(true);
      expect(orden.items).toEqual([]);
    });

    it("conserva los datos de cliente para canal DELIVERY (R4.2)", () => {
      const orden = crearOrden({
        canal: OrderChannel.DELIVERY,
        clienteNombre: "Ana",
        clienteDireccion: "Av. Solano 123",
        clienteTelefono: "099",
      });
      expect(orden.canal).toBe(OrderChannel.DELIVERY);
      expect(orden.clienteNombre).toBe("Ana");
      expect(orden.clienteDireccion).toBe("Av. Solano 123");
      expect(orden.clienteTelefono).toBe("099");
    });

    it("registra el número de mesa para canal SALON (R4.1)", () => {
      expect(crearOrden({ canal: OrderChannel.SALON, mesa: 3 }).mesa).toBe(3);
    });

    it("rechaza id o creador vacíos y número no entero", () => {
      expect(() => crearOrden({ id: "  " })).toThrow(DomainError);
      expect(() => crearOrden({ creadoPorId: "" })).toThrow(DomainError);
      expect(() => crearOrden({ numero: 1.5 })).toThrow(DomainError);
    });
  });

  describe("gestión de ítems", () => {
    it("agrega ítems y expone una copia defensiva del arreglo", () => {
      const orden = crearOrden();
      // Platos distintos: si fueran el mismo se fusionarían en una línea (R5.7).
      orden.agregarItem(crearItem("oi-1", 1, "mi-1"));
      orden.agregarItem(crearItem("oi-2", 1, "mi-2"));
      expect(orden.items).toHaveLength(2);

      // Mutar la copia no afecta el estado interno de la orden.
      const copia = orden.items as OrderItem[];
      copia.pop();
      expect(orden.items).toHaveLength(2);
    });

    it("fusiona la línea del mismo plato en vez de duplicarla (R5.7)", () => {
      const orden = crearOrden();
      const primera = orden.agregarItem(crearItem("oi-1", 2));
      const resultado = orden.agregarItem(crearItem("oi-2", 3));

      expect(orden.items).toHaveLength(1);
      expect(resultado).toBe(primera);
      expect(orden.items[0].cantidad).toBe(5);
      // La línea conserva su id original: el del ítem descartado no sobrevive.
      expect(orden.items[0].id).toBe("oi-1");
    });

    it("NO fusiona si la observación difiere (R5.7 + R19.1)", () => {
      const orden = crearOrden();
      orden.agregarItem(crearItem("oi-1", 1, "mi-1", "Sin cebolla"));
      orden.agregarItem(crearItem("oi-2", 1, "mi-1", null));
      orden.agregarItem(crearItem("oi-3", 1, "mi-1", "Bien cocido"));

      // Para cocina son tres platos distintos.
      expect(orden.items).toHaveLength(3);
    });

    it("fusiona cuando las observaciones son equivalentes tras normalizar", () => {
      const orden = crearOrden();
      orden.agregarItem(crearItem("oi-1", 1, "mi-1", "Sin cebolla"));
      orden.agregarItem(crearItem("oi-2", 1, "mi-1", "  Sin cebolla  "));
      // Vacío y null son lo mismo, y ninguno es "Sin cebolla".
      orden.agregarItem(crearItem("oi-3", 1, "mi-1", "   "));
      orden.agregarItem(crearItem("oi-4", 1, "mi-1", null));

      expect(orden.items).toHaveLength(2);
      expect(orden.items[0].cantidad).toBe(2);
      expect(orden.items[1].cantidad).toBe(2);
    });

    it("itemPorId encuentra la línea o devuelve null", () => {
      const orden = crearOrden();
      orden.agregarItem(crearItem("oi-1"));
      expect(orden.itemPorId("oi-1")?.id).toBe("oi-1");
      expect(orden.itemPorId("oi-9")).toBeNull();
    });

    it("guarda la observación de la orden completa y la normaliza (R19.2)", () => {
      const orden = crearOrden();
      expect(orden.observacion).toBeNull();

      orden.cambiarObservacion("  Toda la mesa sin picante  ");
      expect(orden.observacion).toBe("Toda la mesa sin picante");

      orden.cambiarObservacion("   ");
      expect(orden.observacion).toBeNull();

      expect(() => orden.cambiarObservacion("x".repeat(201))).toThrow(DomainError);
    });

    it("quita un ítem por id y lo devuelve; null si no existe", () => {
      const orden = crearOrden();
      const item = crearItem("oi-1");
      orden.agregarItem(item);

      expect(orden.quitarItem("inexistente")).toBeNull();
      expect(orden.quitarItem("oi-1")).toBe(item);
      expect(orden.items).toHaveLength(0);
    });
  });

  describe("recalcular (totales por canal, R8)", () => {
    it("SALON: sin envases ni envío; total = subtotal (R8.1, R8.3)", () => {
      const orden = crearOrden({ canal: OrderChannel.SALON });
      orden.agregarItem(crearItem("oi-1", 2)); // 5.00 × 2 = 10.00
      orden.recalcular();

      expect(orden.subtotal.toDecimal()).toBe(10);
      expect(orden.envases.toDecimal()).toBe(0);
      expect(orden.envio.toDecimal()).toBe(0);
      expect(orden.total.toDecimal()).toBe(10);
    });

    it("DELIVERY: envases 0.50 + envío variable; total = subtotal + 0.50 + envío (R8.2, R8.4, R8.5)", () => {
      const orden = crearOrden({ canal: OrderChannel.DELIVERY });
      orden.agregarItem(crearItem("oi-1", 2)); // 10.00
      orden.establecerEnvio(Money.de(1.5));
      orden.recalcular();

      expect(orden.subtotal.toDecimal()).toBe(10);
      expect(orden.envases.toDecimal()).toBe(0.5);
      expect(orden.envio.toDecimal()).toBe(1.5);
      expect(orden.total.toDecimal()).toBe(12);
    });

    it("RETIRAR: envases 0.50 sin envío; total = subtotal + 0.50 (R8.2, R8.5)", () => {
      const orden = crearOrden({ canal: OrderChannel.RETIRAR });
      orden.agregarItem(crearItem("oi-1", 1)); // 5.00
      orden.recalcular();

      expect(orden.subtotal.toDecimal()).toBe(5);
      expect(orden.envases.toDecimal()).toBe(0.5);
      expect(orden.envio.toDecimal()).toBe(0);
      expect(orden.total.toDecimal()).toBe(5.5);
    });

    it("suma correctamente varios ítems con sus cantidades (R8.1)", () => {
      const orden = crearOrden({ canal: OrderChannel.SALON });
      orden.agregarItem(crearItem("oi-1", 3)); // 5.00 × 3 = 15.00
      orden.agregarItem(crearItem("oi-2", 2)); // 5.00 × 2 = 10.00
      orden.recalcular();

      expect(orden.subtotal.toDecimal()).toBe(25);
      expect(orden.total.toDecimal()).toBe(25);
    });

    it("es idempotente: recalcular dos veces da los mismos montos", () => {
      const orden = crearOrden({ canal: OrderChannel.DELIVERY });
      orden.agregarItem(crearItem("oi-1", 2));
      orden.establecerEnvio(Money.de(2));

      orden.recalcular();
      const subtotal1 = orden.subtotal.toDecimal();
      const envases1 = orden.envases.toDecimal();
      const envio1 = orden.envio.toDecimal();
      const total1 = orden.total.toDecimal();

      orden.recalcular();
      expect(orden.subtotal.toDecimal()).toBe(subtotal1);
      expect(orden.envases.toDecimal()).toBe(envases1);
      expect(orden.envio.toDecimal()).toBe(envio1);
      expect(orden.total.toDecimal()).toBe(total1);
    });

    it("orden vacía SALON: subtotal y total en cero", () => {
      const orden = crearOrden({ canal: OrderChannel.SALON });
      orden.recalcular();

      expect(orden.subtotal.toDecimal()).toBe(0);
      expect(orden.total.toDecimal()).toBe(0);
    });

    it("orden vacía DELIVERY: total = 0.50 + envío aunque no haya ítems", () => {
      const orden = crearOrden({ canal: OrderChannel.DELIVERY });
      orden.establecerEnvio(Money.de(2.5));
      orden.recalcular();

      expect(orden.subtotal.toDecimal()).toBe(0);
      expect(orden.envases.toDecimal()).toBe(0.5);
      expect(orden.envio.toDecimal()).toBe(2.5);
      expect(orden.total.toDecimal()).toBe(3);
    });
  });

  describe("establecerEnvio (R8.4)", () => {
    it("rechaza establecer envío en canales distintos de DELIVERY", () => {
      const salon = crearOrden({ canal: OrderChannel.SALON });
      const retirar = crearOrden({ canal: OrderChannel.RETIRAR });
      expect(() => salon.establecerEnvio(Money.de(1))).toThrow(DomainError);
      expect(() => retirar.establecerEnvio(Money.de(1))).toThrow(DomainError);
    });

    it("rechaza un envío negativo en DELIVERY", () => {
      const orden = crearOrden({ canal: OrderChannel.DELIVERY });
      expect(() => orden.establecerEnvio(Money.de(-1))).toThrow(DomainError);
    });
  });

  describe("transicionarA (máquina de estados, R6/R7)", () => {
    it("recorre el camino feliz de cada canal (R6.1-R6.6, R6.4)", () => {
      // El tronco es el mismo en los tres; lo que cambia es la ruta de entrega.
      const CAMINOS: Record<OrderChannel, OrderStatus[]> = {
        [OrderChannel.SALON]: [OrderStatus.COBRADA, OrderStatus.CERRADA],
        [OrderChannel.RETIRAR]: [
          OrderStatus.ENTREGADA,
          OrderStatus.COBRADA,
          OrderStatus.CERRADA,
        ],
        [OrderChannel.DELIVERY]: [
          OrderStatus.EN_CAMINO,
          OrderStatus.ENTREGADA,
          OrderStatus.COBRADA,
          OrderStatus.CERRADA,
        ],
      };

      for (const [canal, resto] of Object.entries(CAMINOS)) {
        const orden = crearOrden({ canal: canal as OrderChannel });
        expect(orden.estado).toBe(OrderStatus.ABIERTA);

        for (const destino of [
          OrderStatus.ENVIADA_A_COCINA, // R6.1
          OrderStatus.EN_PREPARACION, // R6.2
          OrderStatus.LISTA, // R6.3
          ...resto, // R6.4, R6.5, R6.6
        ]) {
          orden.transicionarA(destino);
          expect(orden.estado, `${canal} → ${destino}`).toBe(destino);
        }
      }
    });

    it("la ruta de entrega es exclusiva de su canal (R6.4)", () => {
      // Salón pierde `ENTREGADA`: marcar "servido en mesa" era un clic por orden
      // que nadie iba a dar, y el mesero sirve y cobra en el mismo gesto.
      const salon = crearOrden({ estado: OrderStatus.LISTA });
      expect(salon.puedeTransicionarA(OrderStatus.COBRADA)).toBe(true);
      expect(salon.puedeTransicionarA(OrderStatus.ENTREGADA)).toBe(false);
      expect(salon.puedeTransicionarA(OrderStatus.EN_CAMINO)).toBe(false);

      // `EN_CAMINO` no es alcanzable fuera de delivery.
      const retirar = crearOrden({
        estado: OrderStatus.LISTA,
        canal: OrderChannel.RETIRAR,
      });
      expect(retirar.puedeTransicionarA(OrderStatus.ENTREGADA)).toBe(true);
      expect(retirar.puedeTransicionarA(OrderStatus.EN_CAMINO)).toBe(false);
      expect(retirar.puedeTransicionarA(OrderStatus.COBRADA)).toBe(false);

      // Delivery pasa por la calle antes de entregar.
      const delivery = crearOrden({
        estado: OrderStatus.LISTA,
        canal: OrderChannel.DELIVERY,
      });
      expect(delivery.puedeTransicionarA(OrderStatus.EN_CAMINO)).toBe(true);
      expect(delivery.puedeTransicionarA(OrderStatus.ENTREGADA)).toBe(false);
    });

    it("una orden LISTA vuelve a EN_PREPARACION al recibir ítems (R6.10, R22.4)", () => {
      const orden = crearOrden({ estado: OrderStatus.LISTA });

      orden.transicionarA(OrderStatus.EN_PREPARACION);

      expect(orden.estado).toBe(OrderStatus.EN_PREPARACION);
      // Y desde ahí el ciclo sigue como siempre: cocina vuelve a marcarla lista.
      orden.transicionarA(OrderStatus.LISTA);
      expect(orden.estado).toBe(OrderStatus.LISTA);
    });

    it("PENDIENTE_APROBACION es un estado inicial válido con sus aristas (R21)", () => {
      const orden = crearOrden({ estado: OrderStatus.PENDIENTE_APROBACION });

      // Aprobar: pasa a cocina sin requerir la marca de admin en la máquina
      // (el caso de uso exige admin aparte).
      expect(
        orden.puedeTransicionarA(OrderStatus.ENVIADA_A_COCINA),
      ).toBe(true);
      // Rechazar es cancelar, y desde este estado requiere admin (R21.6).
      expect(orden.puedeTransicionarA(OrderStatus.CANCELADA)).toBe(false);
      expect(
        orden.puedeTransicionarA(OrderStatus.CANCELADA, { esAdmin: true }),
      ).toBe(true);
    });

    it("aprobar mueve PENDIENTE_APROBACION a ENVIADA_A_COCINA (R21.4)", () => {
      const orden = crearOrden({ estado: OrderStatus.PENDIENTE_APROBACION });
      orden.transicionarA(OrderStatus.ENVIADA_A_COCINA);
      expect(orden.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
    });

    it("marcarAprobadaSinStock es un pestillo (R21.7)", () => {
      const orden = crearOrden();
      expect(orden.aprobadaSinStock).toBe(false);
      orden.marcarAprobadaSinStock();
      orden.marcarAprobadaSinStock();
      expect(orden.aprobadaSinStock).toBe(true);
    });

    it("marcarModificada es un pestillo: no se apaga (R22.5)", () => {
      const orden = crearOrden();
      expect(orden.modificada).toBe(false);

      orden.marcarModificada();
      orden.marcarModificada();

      expect(orden.modificada).toBe(true);
    });

    it("el autolazo ENTREGADA→ENTREGADA ya no existe", () => {
      // Era una arista muerta: agregar ítems nunca fue un cambio de estado, así
      // que nadie la recorría; solo conseguía que `puedeTransicionarA` mintiera.
      // El running tab vive ahora en `LISTA ⟲ EN_PREPARACION` (R5.5, R6.10).
      const orden = crearOrden({
        estado: OrderStatus.ENTREGADA,
        canal: OrderChannel.RETIRAR,
      });
      expect(() => orden.transicionarA(OrderStatus.ENTREGADA)).toThrow(
        DomainError,
      );
      expect(orden.estado).toBe(OrderStatus.ENTREGADA);
    });

    it("permite cancelar desde ABIERTA sin privilegios de admin (R6.8)", () => {
      const orden = crearOrden({ estado: OrderStatus.ABIERTA });
      orden.transicionarA(OrderStatus.CANCELADA);
      expect(orden.estado).toBe(OrderStatus.CANCELADA);
    });

    describe("cancelaciones que requieren admin (R7.1, R7.2)", () => {
      const origenesQueRequierenAdmin = [
        OrderStatus.ENVIADA_A_COCINA,
        OrderStatus.EN_PREPARACION,
        OrderStatus.COBRADA,
      ];

      for (const origen of origenesQueRequierenAdmin) {
        it(`rechaza cancelar desde ${origen} sin esAdmin y conserva el estado`, () => {
          const orden = crearOrden({ estado: origen });
          expect(() => orden.transicionarA(OrderStatus.CANCELADA)).toThrow(
            DomainError,
          );
          expect(() =>
            orden.transicionarA(OrderStatus.CANCELADA, { esAdmin: false }),
          ).toThrow(DomainError);
          expect(orden.estado).toBe(origen);
        });

        it(`permite cancelar desde ${origen} con { esAdmin: true }`, () => {
          const orden = crearOrden({ estado: origen });
          orden.transicionarA(OrderStatus.CANCELADA, { esAdmin: true });
          expect(orden.estado).toBe(OrderStatus.CANCELADA);
        });
      }
    });

    it("lanza DomainError en transiciones inválidas y conserva el estado (R6.7)", () => {
      const casos: Array<[OrderStatus, OrderStatus]> = [
        [OrderStatus.ABIERTA, OrderStatus.LISTA],
        [OrderStatus.ABIERTA, OrderStatus.ENTREGADA],
        [OrderStatus.ABIERTA, OrderStatus.COBRADA],
        [OrderStatus.EN_PREPARACION, OrderStatus.ENTREGADA],
        [OrderStatus.EN_PREPARACION, OrderStatus.EN_CAMINO],
      ];

      for (const [origen, destino] of casos) {
        const orden = crearOrden({ estado: origen });
        expect(() => orden.transicionarA(destino)).toThrow(DomainError);
        expect(orden.estado).toBe(origen);
      }
    });

    it("los estados terminales rechazan toda transición (CERRADA, CANCELADA)", () => {
      const destinos = [
        OrderStatus.ABIERTA,
        OrderStatus.ENVIADA_A_COCINA,
        OrderStatus.EN_PREPARACION,
        OrderStatus.LISTA,
        OrderStatus.ENTREGADA,
        OrderStatus.COBRADA,
        OrderStatus.CERRADA,
        OrderStatus.CANCELADA,
      ];

      for (const terminal of [OrderStatus.CERRADA, OrderStatus.CANCELADA]) {
        for (const destino of destinos) {
          const orden = crearOrden({ estado: terminal });
          expect(() =>
            orden.transicionarA(destino, { esAdmin: true }),
          ).toThrow(DomainError);
          expect(orden.estado).toBe(terminal);
        }
        expect(crearOrden({ estado: terminal }).esTerminal()).toBe(true);
      }
    });

    it("esTerminal() es falso para estados no terminales", () => {
      expect(crearOrden({ estado: OrderStatus.ABIERTA }).esTerminal()).toBe(
        false,
      );
      expect(crearOrden({ estado: OrderStatus.COBRADA }).esTerminal()).toBe(
        false,
      );
    });

    it("puedeTransicionarA refleja las reglas sin mutar la orden", () => {
      const abierta = crearOrden({ estado: OrderStatus.ABIERTA });
      expect(abierta.puedeTransicionarA(OrderStatus.ENVIADA_A_COCINA)).toBe(
        true,
      );
      expect(abierta.puedeTransicionarA(OrderStatus.CANCELADA)).toBe(true);
      expect(abierta.puedeTransicionarA(OrderStatus.LISTA)).toBe(false);
      expect(abierta.estado).toBe(OrderStatus.ABIERTA);

      const cobrada = crearOrden({ estado: OrderStatus.COBRADA });
      expect(cobrada.puedeTransicionarA(OrderStatus.CANCELADA)).toBe(false);
      expect(
        cobrada.puedeTransicionarA(OrderStatus.CANCELADA, { esAdmin: true }),
      ).toBe(true);
    });
  });

  describe("registrarEnvioACocina (R24.2, R24.7)", () => {
    const ENVIO = new Date("2026-07-27T18:30:00.000Z");

    it("una orden nueva no tiene estimado ni cronómetro", () => {
      const orden = crearOrden();
      expect(orden.minutosEstimados).toBeNull();
      expect(orden.enviadaACocinaEn).toBeNull();
    });

    it("congela el estimado y arranca el cronómetro al salir a cocina", () => {
      const orden = crearOrden();

      orden.registrarEnvioACocina(25, ENVIO);

      expect(orden.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
      expect(orden.minutosEstimados).toBe(25);
      expect(orden.enviadaACocinaEn).toEqual(ENVIO);
    });

    it("también sirve a la aprobación sin stock (R21.4): entra desde PENDIENTE_APROBACION", () => {
      const orden = crearOrden({ estado: OrderStatus.PENDIENTE_APROBACION });

      orden.registrarEnvioACocina(30, ENVIO);

      expect(orden.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
      expect(orden.enviadaACocinaEn).toEqual(ENVIO);
    });

    it("si la transición no procede, no deja marca de tiempo (R6.7)", () => {
      // Una orden LISTA no puede volver a salir a cocina por esta vía; si el
      // cronómetro se estampara antes de validar, quedaría reiniciado y el
      // semáforo mentiría justo en la orden más atrasada.
      const orden = crearOrden({ estado: OrderStatus.LISTA });

      expect(() => orden.registrarEnvioACocina(20, ENVIO)).toThrow(DomainError);
      expect(orden.estado).toBe(OrderStatus.LISTA);
      expect(orden.minutosEstimados).toBeNull();
      expect(orden.enviadaACocinaEn).toBeNull();
    });

    it("rechaza estimados no enteros o no positivos", () => {
      for (const invalido of [0, -5, 12.5]) {
        const orden = crearOrden();
        expect(() => orden.registrarEnvioACocina(invalido, ENVIO)).toThrow(
          DomainError,
        );
        expect(orden.estado).toBe(OrderStatus.ABIERTA);
      }
    });

    it("el cronómetro sobrevive a las transiciones siguientes (R24.7)", () => {
      // La métrica de producción se falseaba con cualquier actualización de la
      // orden; aquí iniciar preparación y marcar lista no la tocan.
      const orden = crearOrden();
      orden.registrarEnvioACocina(20, ENVIO);

      orden.transicionarA(OrderStatus.EN_PREPARACION);
      orden.transicionarA(OrderStatus.LISTA);

      expect(orden.enviadaACocinaEn).toEqual(ENVIO);
      expect(orden.minutosEstimados).toBe(20);
    });
  });

  describe("extenderEstimadoDePreparacion (R22.4 × R24.2)", () => {
    const ENVIO = new Date("2026-07-27T18:30:00.000Z");

    const enCocina = (minutos: number) => {
      const orden = crearOrden();
      orden.registrarEnvioACocina(minutos, ENVIO);
      return orden;
    };

    it("crece cuando entra un plato más lento", () => {
      const orden = enCocina(10);

      orden.extenderEstimadoDePreparacion(30);

      expect(orden.minutosEstimados).toBe(30);
    });

    it("nunca encoge", () => {
      // Un estimado que baja convertiría en retrasada una orden que iba a
      // tiempo, castigando hacia atrás trabajo que la cocina ya hizo.
      const orden = enCocina(30);

      orden.extenderEstimadoDePreparacion(10);

      expect(orden.minutosEstimados).toBe(30);
    });

    it("no toca el cronómetro (R24.7)", () => {
      const orden = enCocina(10);

      orden.extenderEstimadoDePreparacion(45);

      expect(orden.enviadaACocinaEn).toEqual(ENVIO);
    });

    it("una orden sin estimado no gana uno", () => {
      // Sin marca de envío el estimado no tendría contra qué medirse.
      const orden = crearOrden();

      orden.extenderEstimadoDePreparacion(30);

      expect(orden.minutosEstimados).toBeNull();
      expect(orden.enviadaACocinaEn).toBeNull();
    });

    it("rechaza minutos no enteros o no positivos sin mutar", () => {
      for (const invalido of [0, -5, 12.5]) {
        const orden = enCocina(20);
        expect(() => orden.extenderEstimadoDePreparacion(invalido)).toThrow(
          DomainError,
        );
        expect(orden.minutosEstimados).toBe(20);
      }
    });
  });
  describe("cobro por canal (R9.2, R9.6, R9.7)", () => {
    it("salón solo cobra en LISTA", () => {
      for (const estado of Object.values(OrderStatus)) {
        expect(crearOrden({ estado }).esCobrable(), estado).toBe(
          estado === OrderStatus.LISTA,
        );
      }
    });

    it("delivery y retirar cobran desde ENVIADA_A_COCINA en adelante (R9.6)", () => {
      const cobrables = [
        OrderStatus.ENVIADA_A_COCINA,
        OrderStatus.EN_PREPARACION,
        OrderStatus.LISTA,
        OrderStatus.ENTREGADA,
      ];
      for (const estado of cobrables) {
        expect(
          crearOrden({ estado, canal: OrderChannel.DELIVERY }).esCobrable(),
          estado,
        ).toBe(true);
        expect(
          crearOrden({ estado, canal: OrderChannel.RETIRAR }).esCobrable(),
          estado,
        ).toBe(true);
      }
      // El pedido en la calle también: el repartidor cobra al llegar.
      expect(
        crearOrden({
          estado: OrderStatus.EN_CAMINO,
          canal: OrderChannel.DELIVERY,
        }).esCobrable(),
      ).toBe(true);
      // Pero una orden que espera aprobación todavía no comprometió stock.
      expect(
        crearOrden({
          estado: OrderStatus.PENDIENTE_APROBACION,
          canal: OrderChannel.DELIVERY,
        }).esCobrable(),
      ).toBe(false);
    });

    it("el pago anticipado no mueve el estado: la orden sigue en cocina (R9.7)", () => {
      const orden = crearOrden({
        estado: OrderStatus.ENVIADA_A_COCINA,
        canal: OrderChannel.DELIVERY,
      });

      orden.registrarPago(MetodoPago.TRANSFERENCIA, "https://c/1.jpg");

      expect(orden.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
      expect(orden.pagada).toBe(true);
      expect(orden.metodoPago).toBe(MetodoPago.TRANSFERENCIA);
      expect(orden.comprobanteUrl).toBe("https://c/1.jpg");
    });

    it("el pago en el último paso del canal cierra el ciclo (R6.5)", () => {
      const salon = crearOrden({ estado: OrderStatus.LISTA });
      salon.registrarPago(MetodoPago.EFECTIVO);
      expect(salon.estado).toBe(OrderStatus.COBRADA);

      const retirar = crearOrden({
        estado: OrderStatus.ENTREGADA,
        canal: OrderChannel.RETIRAR,
      });
      retirar.registrarPago(MetodoPago.EFECTIVO);
      expect(retirar.estado).toBe(OrderStatus.COBRADA);
    });

    it("rechaza el cobro que el canal no admite, sin mutar nada", () => {
      const salon = crearOrden({ estado: OrderStatus.ENVIADA_A_COCINA });

      expect(() => salon.registrarPago(MetodoPago.EFECTIVO)).toThrow(
        DomainError,
      );
      expect(salon.pagada).toBe(false);
      expect(salon.estado).toBe(OrderStatus.ENVIADA_A_COCINA);
    });

    it("rechaza el segundo cobro aunque el estado no sea COBRADA", () => {
      const orden = crearOrden({
        estado: OrderStatus.EN_PREPARACION,
        canal: OrderChannel.DELIVERY,
      });
      orden.registrarPago(MetodoPago.EFECTIVO);

      expect(() => orden.registrarPago(MetodoPago.TRANSFERENCIA)).toThrow(
        DomainError,
      );
      expect(orden.metodoPago).toBe(MetodoPago.EFECTIVO);
    });

    it("cerrarCicloPagado exige que el dinero ya haya entrado", () => {
      const orden = crearOrden({
        estado: OrderStatus.ENTREGADA,
        canal: OrderChannel.DELIVERY,
      });

      expect(() => orden.cerrarCicloPagado()).toThrow(DomainError);
      expect(orden.estado).toBe(OrderStatus.ENTREGADA);
    });
  });

  describe("registrarListo (R6.3)", () => {
    it("transiciona a LISTA y estampa el momento", () => {
      const orden = crearOrden({ estado: OrderStatus.EN_PREPARACION });
      const cuando = new Date("2026-07-28T12:00:00.000Z");

      orden.registrarListo(cuando);

      expect(orden.estado).toBe(OrderStatus.LISTA);
      expect(orden.listaEn).toEqual(cuando);
    });

    it("una transición rechazada no deja marca de tiempo", () => {
      // Si el sello se estampara antes de validar, la lista de activas diría
      // "Lista hace N min" de una orden que nadie terminó.
      const orden = crearOrden({ estado: OrderStatus.ABIERTA });

      expect(() => orden.registrarListo(new Date())).toThrow(DomainError);
      expect(orden.listaEn).toBeNull();
    });
  });
});
