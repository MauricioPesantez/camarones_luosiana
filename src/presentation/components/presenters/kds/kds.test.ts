import { describe, expect, it } from "vitest";

import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";

import {
  CORTE_PROXIMA,
  CORTE_RETRASADA,
  CORTE_URGENTE,
  anchoBarra,
  clasesBarraUrgencia,
  clasesUrgencia,
  colaCocina,
  etiquetaCanal,
  etiquetaUrgencia,
  mensajeConfirmarLista,
  mensajeOrdenLista,
  minutosTranscurridos,
  nivelUrgencia,
  porcentajeConsumido,
  puedeIniciar,
  puedeMarcarLista,
  referenciaOrden,
  sinAtender,
  urgenciaDe,
  type NivelUrgencia,
} from "./kds";

const AHORA = new Date("2026-07-27T19:00:00.000Z");

/** Instante `minutos` antes de `AHORA`, en el formato del DTO. */
function haceMinutos(minutos: number): string {
  return new Date(AHORA.getTime() - minutos * 60_000).toISOString();
}

function orden(
  estado: OrderStatus,
  numero: number,
  overrides: Partial<OrderDTO> = {},
): OrderDTO {
  return {
    id: `o${numero}`,
    numero,
    canal: OrderChannel.SALON,
    estado,
    mesa: numero,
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

/** Orden en cocina con su cronómetro: enviada hace `transcurridos` minutos. */
function enCocina(
  numero: number,
  transcurridos: number,
  estimados: number,
  estado: OrderStatus = OrderStatus.EN_PREPARACION,
): OrderDTO {
  return orden(estado, numero, {
    minutosEstimados: estimados,
    enviadaACocinaEn: haceMinutos(transcurridos),
  });
}

describe("colaCocina", () => {
  it("excluye estados no relevantes para cocina", () => {
    const cola = colaCocina(
      [
        orden(OrderStatus.ABIERTA, 1),
        orden(OrderStatus.ENVIADA_A_COCINA, 2),
        orden(OrderStatus.EN_PREPARACION, 3),
        orden(OrderStatus.LISTA, 4),
        orden(OrderStatus.ENTREGADA, 5),
        orden(OrderStatus.CANCELADA, 6),
      ],
      AHORA,
    );
    expect(cola.map((o) => o.numero).sort()).toEqual([2, 3, 4]);
  });

  it("prioriza por porcentaje de tiempo consumido (R24.5)", () => {
    const cola = colaCocina(
      [
        enCocina(10, 5, 20), // 25 %
        enCocina(20, 18, 20), // 90 %
        enCocina(30, 30, 20), // 150 %
        enCocina(40, 12, 20), // 60 %
      ],
      AHORA,
    );
    expect(cola.map((o) => o.numero)).toEqual([30, 20, 40, 10]);
  });

  it("el estimado importa, no los minutos crudos", () => {
    // La orden 2 lleva menos tiempo pero va más apretada contra su estimado.
    const cola = colaCocina(
      [enCocina(1, 20, 60), enCocina(2, 10, 12)],
      AHORA,
    );
    expect(cola.map((o) => o.numero)).toEqual([2, 1]);
  });

  it("las órdenes LISTA van al final aunque su cronómetro sea el más alto", () => {
    // Ya no hay nada que cocinar en ellas; encabezar la cola desplazaría a la
    // orden urgente que sí hay que atender.
    const cola = colaCocina(
      [
        enCocina(1, 120, 20, OrderStatus.LISTA), // 600 %
        enCocina(2, 19, 20), // 95 %
        enCocina(3, 2, 20), // 10 %
      ],
      AHORA,
    );
    expect(cola.map((o) => o.numero)).toEqual([2, 3, 1]);
  });

  it("sin cronómetro degrada a antigüedad (número ascendente)", () => {
    // Órdenes anteriores a R24: el orden no queda indefinido.
    const cola = colaCocina(
      [
        orden(OrderStatus.EN_PREPARACION, 10),
        orden(OrderStatus.ENVIADA_A_COCINA, 20),
        orden(OrderStatus.ENVIADA_A_COCINA, 5),
        orden(OrderStatus.LISTA, 8),
      ],
      AHORA,
    );
    expect(cola.map((o) => o.numero)).toEqual([5, 10, 20, 8]);
  });
});

describe("identidad operativa de la orden", () => {
  it("da una etiqueta legible y exhaustiva a cada canal", () => {
    expect(etiquetaCanal(OrderChannel.SALON)).toBe("Salón");
    expect(etiquetaCanal(OrderChannel.RETIRAR)).toBe("Retirar");
    expect(etiquetaCanal(OrderChannel.DELIVERY)).toBe("Delivery");
  });

  it("usa la mesa como referencia principal en salón", () => {
    expect(
      referenciaOrden(orden(OrderStatus.EN_PREPARACION, 1, { mesa: 12 })),
    ).toBe("Mesa 12");
  });

  it("usa el nombre del cliente para retirar y delivery", () => {
    expect(
      referenciaOrden(
        orden(OrderStatus.EN_PREPARACION, 1, {
          canal: OrderChannel.RETIRAR,
          mesa: null,
          clienteNombre: "Ana",
        }),
      ),
    ).toBe("Ana");
    expect(
      referenciaOrden(
        orden(OrderStatus.EN_PREPARACION, 2, {
          canal: OrderChannel.DELIVERY,
          mesa: null,
          clienteNombre: "Luis",
        }),
      ),
    ).toBe("Luis");
  });

  it("degrada a una referencia legible para órdenes históricas incompletas", () => {
    expect(
      referenciaOrden(
        orden(OrderStatus.EN_PREPARACION, 1, {
          canal: OrderChannel.RETIRAR,
          mesa: null,
        }),
      ),
    ).toBe("Cliente por retirar");
    expect(
      referenciaOrden(
        orden(OrderStatus.EN_PREPARACION, 2, {
          canal: OrderChannel.DELIVERY,
          mesa: null,
        }),
      ),
    ).toBe("Cliente delivery");
  });
});

describe("minutosTranscurridos (R24.3, R24.7)", () => {
  it("cuenta desde la marca de envío a cocina", () => {
    expect(minutosTranscurridos(enCocina(1, 17, 20), AHORA)).toBe(17);
  });

  it("trunca hacia abajo, como un cronómetro", () => {
    const casi = new Date(AHORA.getTime() - 59_000).toISOString();
    expect(
      minutosTranscurridos(orden(OrderStatus.LISTA, 1, { enviadaACocinaEn: casi }), AHORA),
    ).toBe(0);
  });

  it("sin marca de envío no hay nada que contar", () => {
    expect(minutosTranscurridos(orden(OrderStatus.ENVIADA_A_COCINA, 1), AHORA)).toBeNull();
  });

  it("un reloj desfasado no produce minutos negativos", () => {
    const futuro = new Date(AHORA.getTime() + 5 * 60_000).toISOString();
    expect(
      minutosTranscurridos(
        orden(OrderStatus.EN_PREPARACION, 1, { enviadaACocinaEn: futuro }),
        AHORA,
      ),
    ).toBe(0);
  });
});

describe("nivelUrgencia (R24.4)", () => {
  it("clasifica los cuatro niveles", () => {
    expect(nivelUrgencia(5, 20)).toBe("A_TIEMPO"); // 25 %
    expect(nivelUrgencia(14, 20)).toBe("PROXIMA"); // 70 %
    expect(nivelUrgencia(19, 20)).toBe("URGENTE"); // 95 %
    expect(nivelUrgencia(25, 20)).toBe("RETRASADA"); // 125 %
  });

  it("respeta los bordes exactos 60 / 90 / 100 %", () => {
    // Justo por debajo y justo en cada corte.
    expect(nivelUrgencia(59, 100)).toBe("A_TIEMPO");
    expect(nivelUrgencia(CORTE_PROXIMA, 100)).toBe("PROXIMA");
    expect(nivelUrgencia(89, 100)).toBe("PROXIMA");
    expect(nivelUrgencia(CORTE_URGENTE, 100)).toBe("URGENTE");
    // El 100 % todavía es urgente: "urgente" es el tramo 90–100 inclusive.
    expect(nivelUrgencia(CORTE_RETRASADA, 100)).toBe("URGENTE");
    expect(nivelUrgencia(101, 100)).toBe("RETRASADA");
  });

  it("empieza a tiempo y sin estimado no clasifica retraso", () => {
    expect(nivelUrgencia(0, 20)).toBe("A_TIEMPO");
    // Un estimado no positivo no puede convertir la cola entera en retrasada.
    expect(nivelUrgencia(90, 0)).toBe("A_TIEMPO");
    expect(nivelUrgencia(90, -5)).toBe("A_TIEMPO");
  });
});

describe("porcentajeConsumido", () => {
  it("no tiene techo: informa el exceso real", () => {
    expect(porcentajeConsumido(40, 20)).toBe(200);
  });

  it("un estimado no positivo da 0, no infinito", () => {
    expect(porcentajeConsumido(10, 0)).toBe(0);
  });
});

describe("anchoBarra", () => {
  it("recorta al 100 % y redondea", () => {
    expect(anchoBarra(200)).toBe(100);
    expect(anchoBarra(62.4)).toBe(62);
    expect(anchoBarra(-10)).toBe(0);
  });
});

describe("urgenciaDe", () => {
  it("reúne minutos, estimado, porcentaje y nivel", () => {
    expect(urgenciaDe(enCocina(1, 18, 20), AHORA)).toEqual({
      transcurridos: 18,
      estimados: 20,
      porcentaje: 90,
      nivel: "URGENTE",
    });
  });

  it("devuelve null cuando no hay nada que medir", () => {
    // Preferimos omitir el semáforo antes que mostrar "0 min · a tiempo" para
    // una orden cuyo tiempo nadie conoce.
    expect(urgenciaDe(orden(OrderStatus.ENVIADA_A_COCINA, 1), AHORA)).toBeNull();
    expect(
      urgenciaDe(
        orden(OrderStatus.ENVIADA_A_COCINA, 1, { enviadaACocinaEn: haceMinutos(5) }),
        AHORA,
      ),
    ).toBeNull();
    expect(
      urgenciaDe(orden(OrderStatus.ENVIADA_A_COCINA, 1, { minutosEstimados: 20 }), AHORA),
    ).toBeNull();
  });
});

describe("presentación del nivel", () => {
  const NIVELES: NivelUrgencia[] = [
    "A_TIEMPO",
    "PROXIMA",
    "URGENTE",
    "RETRASADA",
  ];

  it("cada nivel tiene etiqueta legible y distinguible (R17.9)", () => {
    const etiquetas = NIVELES.map(etiquetaUrgencia);
    for (const etiqueta of etiquetas) {
      expect(etiqueta).toBeTruthy();
      expect(etiqueta).not.toMatch(/_/);
      expect(etiqueta).not.toMatch(/^[A-Z_]+$/);
    }
    expect(new Set(etiquetas).size).toBe(NIVELES.length);
  });

  it("las clases usan tokens, nunca literales de color (R17.8)", () => {
    for (const nivel of NIVELES) {
      for (const clases of [clasesUrgencia(nivel), clasesBarraUrgencia(nivel)]) {
        expect(clases, nivel).toBeTruthy();
        expect(clases).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        expect(clases).not.toMatch(/\b(rgb|hsl)a?\(/i);
      }
    }
  });

  it("cada nivel usa su propio token de la escala de urgencia", () => {
    // Dos niveles con el mismo relleno son dos niveles que cocina no distingue.
    const rellenos = NIVELES.map((n) => clasesBarraUrgencia(n));
    expect(new Set(rellenos).size).toBe(NIVELES.length);
    expect(new Set(NIVELES.map(clasesUrgencia)).size).toBe(NIVELES.length);
    expect(rellenos).toEqual([
      "bg-success",
      "bg-warning",
      "bg-urgent",
      "bg-overdue",
    ]);
  });

  it("la urgencia no reutiliza tokens que ya significan otra cosa", () => {
    // `primary` es el badge "Nueva", el borde de observación y el aviso de
    // aprobada sin stock, todo en la misma tarjeta; `destructive` es la acción
    // de borrar. Un tono que dice tres cosas no dice ninguna.
    for (const nivel of NIVELES) {
      const clases = `${clasesUrgencia(nivel)} ${clasesBarraUrgencia(nivel)}`;
      expect(clases, nivel).not.toMatch(/\b(bg|text|border)-primary\b/);
      expect(clases, nivel).not.toMatch(/\b(bg|text|border)-destructive\b/);
    }
  });

  it("los rellenos son tonos plenos, no opacidades (WCAG 1.4.11)", () => {
    // `bg-muted-foreground/40` sobre `bg-muted` daba 1.67:1 contra su pista: en
    // el nivel más común la barra era prácticamente invisible.
    for (const nivel of NIVELES) {
      expect(clasesBarraUrgencia(nivel), nivel).not.toMatch(/\/\d+\b/);
    }
  });
});

describe("banderas de estado", () => {
  it("sinAtender solo para ENVIADA_A_COCINA", () => {
    expect(sinAtender(orden(OrderStatus.ENVIADA_A_COCINA, 1))).toBe(true);
    expect(sinAtender(orden(OrderStatus.EN_PREPARACION, 1))).toBe(false);
  });

  it("puedeIniciar solo desde ENVIADA_A_COCINA (R6.2)", () => {
    expect(puedeIniciar(orden(OrderStatus.ENVIADA_A_COCINA, 1))).toBe(true);
    expect(puedeIniciar(orden(OrderStatus.EN_PREPARACION, 1))).toBe(false);
  });

  it("puedeMarcarLista solo desde EN_PREPARACION (R6.3)", () => {
    expect(puedeMarcarLista(orden(OrderStatus.EN_PREPARACION, 1))).toBe(true);
    expect(puedeMarcarLista(orden(OrderStatus.ENVIADA_A_COCINA, 1))).toBe(false);
    expect(puedeMarcarLista(orden(OrderStatus.LISTA, 1))).toBe(false);
  });
});

describe("mensajes", () => {
  it("confirmación de marcar lista usa el número (R15.2)", () => {
    expect(mensajeConfirmarLista(42)).toBe(
      "¿Deseas marcar la orden #42 como terminada?",
    );
  });

  it("toast de orden lista usa el número (R15.3)", () => {
    expect(mensajeOrdenLista(42)).toBe("Orden #42 lista");
  });
});
