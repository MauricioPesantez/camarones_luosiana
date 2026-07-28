// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Order } from "@/domain/order/Order";
import { OrderChannel } from "@/domain/order/OrderChannel";
import { OrderStatus } from "@/domain/order/OrderStatus";
import type { OrderDTO } from "@/presentation/http/dto";
import { UIProvider } from "@/presentation/components/ui";

import { AprobacionesContainer } from "./AprobacionesContainer";
import { CobroContainer } from "./CobroContainer";
import { KdsContainer } from "./KdsContainer";
import { OrderTakingContainer } from "./OrderTakingContainer";

/**
 * Prueba de contrato: toda transición de la máquina de estados que deba
 * dispararse desde la interfaz tiene un control que lo hace (R6.9, Property 10).
 *
 * Es la red que faltaba en la V1. Allí `EntregarOrden`, su endpoint y la arista
 * `LISTA → ENTREGADA` existían y estaban probados hacia adentro, pero ningún
 * control de la interfaz los invocaba: el sistema compilaba, pasaba sus 282
 * pruebas y no podía cobrar una sola orden.
 *
 * Cómo evita que se repita:
 *
 * 1. Las aristas exigidas se **derivan del dominio** (`Order.transicionesDesde`),
 *    no de una lista escrita a mano. Una arista nueva rompe la prueba hasta que
 *    se clasifique.
 * 2. Cada arista `CUBIERTA` se ejerce de verdad: se renderiza la pantalla, se
 *    pulsa el control y se verifica la petición HTTP resultante. Borrar el botón
 *    rompe la prueba aunque la clasificación siga en su sitio.
 * 3. La aserción se hace sobre `fetch`, no sobre el módulo cliente. Recablear un
 *    botón al endpoint equivocado se detecta; con `vi.mock` del módulo, no.
 *
 * Desde 1.7 la unidad es la arista **por canal**: la misma arista puede existir
 * en `DELIVERY` y no en `SALON`, y el control que la dispara puede ser otro.
 */

type Arista = `${OrderStatus}→${OrderStatus}`;
type AristaCanal = `${OrderChannel}·${Arista}`;

const arista = (
  canal: OrderChannel,
  desde: OrderStatus,
  hasta: OrderStatus,
): AristaCanal => `${canal}·${desde}→${hasta}`;

const CANALES = Object.values(OrderChannel);

/* -------------------------------------------------------------------------- */
/*  Datos de apoyo                                                             */
/* -------------------------------------------------------------------------- */

function orden(
  estado: OrderStatus,
  canal: OrderChannel = OrderChannel.SALON,
  overrides: Partial<OrderDTO> = {},
): OrderDTO {
  return {
    id: "o1",
    numero: 7,
    canal,
    estado,
    mesa: canal === OrderChannel.SALON ? 3 : null,
    clienteNombre: canal === OrderChannel.SALON ? null : "Ana",
    clienteDireccion: canal === OrderChannel.DELIVERY ? "Av. 1" : null,
    clienteTelefono: null,
    subtotal: 10,
    envases: 0,
    envio: 0,
    total: 10,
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
        id: "i1",
        menuItemId: "m1",
        nombrePlato: "Ceviche",
        precioUnit: 10,
        cantidad: 1,
        observacion: null,
      },
    ],
    ...overrides,
  };
}

const MENU = [
  {
    id: "m1",
    nombre: "Ceviche",
    categoriaId: "cat-1",
    precio: 10,
    fotoUrl: null,
    stockDelDia: 5,
    disponible: true,
  },
];

// Superusuario para el stub de sesión: cobra (CobroContainer) y es admin
// (AprobacionesContainer). Los escenarios solo ejercen controles, no permisos.
const USUARIO_COBRADOR = {
  id: "u1",
  usuario: "jefe",
  nombre: "Jefa",
  roles: ["ADMIN"],
  puedeCobrar: true,
};

interface Peticion {
  readonly url: string;
  readonly method: string;
}

const peticiones: Peticion[] = [];

/**
 * `fetch` de mentira que resuelve las lecturas que hacen los containers al
 * montarse y registra cualquier mutación. La orden activa se inyecta por
 * escenario; el resto de respuestas son fijas.
 */
function instalarFetch(activa: OrderDTO): void {
  globalThis.fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
    const ruta = String(url);
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      peticiones.push({ url: ruta, method });
    }
    const cuerpo = respuesta(ruta, method, activa);
    return { ok: true, json: async () => cuerpo } as Response;
  }) as unknown as typeof fetch;
}

function respuesta(ruta: string, method: string, activa: OrderDTO): unknown {
  // La modificación responde con el impacto económico, no con la orden pelada.
  if (ruta.endsWith("/modificar")) {
    return {
      order: activa,
      totalAnterior: activa.total,
      totalNuevo: activa.total,
      diferencia: 0,
    };
  }
  if (method !== "GET") return activa;
  if (ruta.startsWith("/api/orders/active")) return { orders: [activa] };
  if (ruta.startsWith("/api/orders/pendientes-aprobacion")) {
    return { orders: [activa] };
  }
  if (ruta.startsWith("/api/menu/categorias")) return { categorias: [] };
  if (ruta.startsWith("/api/menu")) return { items: MENU };
  if (ruta.startsWith("/api/auth/session")) return { user: USUARIO_COBRADOR };
  return {};
}

/* -------------------------------------------------------------------------- */
/*  Escenarios: una arista de un canal, una pantalla, un control               */
/* -------------------------------------------------------------------------- */

/** Usuario simulado de Testing Library. */
type Usuario = ReturnType<typeof userEvent.setup>;

interface Escenario {
  /** Dónde vive el control, para que el fallo diga a quién culpar. */
  readonly pantalla: string;
  readonly Container: () => JSX.Element;
  /** Pasos previos hasta que el control queda visible (abrir la lista, etc.). */
  readonly navegar?: (usuario: Usuario) => Promise<void>;
  /** Nombre accesible del control que dispara la transición. */
  readonly control: RegExp;
  /** Etiqueta del botón de confirmación, si la acción abre un modal. */
  readonly confirmar?: RegExp;
  readonly espera: Peticion;
}

/** Declara el mismo escenario para varios canales, sin repetirlo tres veces. */
function enCanales(
  canales: readonly OrderChannel[],
  desde: OrderStatus,
  hasta: OrderStatus,
  escenario: Escenario,
): Partial<Record<AristaCanal, Escenario>> {
  return Object.fromEntries(
    canales.map((canal) => [arista(canal, desde, hasta), escenario]),
  );
}

/** Igual, para las clasificaciones que solo llevan un motivo escrito. */
function motivoEnCanales(
  canales: readonly OrderChannel[],
  desde: OrderStatus,
  hasta: OrderStatus,
  motivo: string,
): Partial<Record<AristaCanal, string>> {
  return Object.fromEntries(
    canales.map((canal) => [arista(canal, desde, hasta), motivo]),
  );
}

/** Abre la lista de órdenes activas de la pantalla de toma de orden. */
async function abrirActivas(usuario: Usuario): Promise<void> {
  await usuario.click(await screen.findByRole("button", { name: /Órdenes activas/i }));
}

/**
 * Abre la lista y reabre la orden para editarla (fase 2 del container).
 *
 * El `·` no es decorativo en el selector: la fila trae también las acciones de
 * despacho ("Entregar orden #7"), y un `/#7/` a secas casa con las dos.
 */
async function reabrirOrden(usuario: Usuario): Promise<void> {
  await abrirActivas(usuario);
  await usuario.click(await screen.findByRole("button", { name: /#7 ·/ }));
}

/** Abre el modal de modificación con una unidad nueva y su motivo (R22.2). */
async function modificarConUnidadNueva(usuario: Usuario): Promise<void> {
  await reabrirOrden(usuario);
  await usuario.click(
    await screen.findByRole("button", { name: /Modificar orden/i }),
  );
  // Agregar unidades es lo que devuelve la orden a cocina (R6.10, R22.4);
  // en LISTA es además lo único que R22.3 permite.
  await usuario.click(
    await screen.findByRole("button", {
      name: /Agregar una unidad de Ceviche/i,
    }),
  );
  await usuario.type(
    screen.getByLabelText(/Motivo de la modificación/i),
    "El cliente pidió otro",
  );
}

/** Pantalla de cobro: seleccionar la orden y registrar el pago (R9.4). */
const COBRO: Omit<Escenario, "espera"> = {
  pantalla: "/cobrar · CobroContainer",
  Container: CobroContainer,
  navegar: async (usuario: Usuario) => {
    await usuario.click(await screen.findByRole("button", { name: /#7/ }));
  },
  control: /Registrar cobro/i,
  confirmar: /Continuar/i,
};

const PETICION_COBRO: Peticion = {
  url: "/api/orders/o1/cobrar",
  method: "POST",
};

const CUBIERTAS: Partial<Record<AristaCanal, Escenario>> = {
  ...enCanales(CANALES, OrderStatus.ABIERTA, OrderStatus.ENVIADA_A_COCINA, {
    pantalla: "/orden · OrderTakingContainer",
    Container: OrderTakingContainer,
    navegar: reabrirOrden,
    control: /Enviar a cocina/i,
    confirmar: /Continuar/i,
    espera: { url: "/api/orders/o1/enviar-cocina", method: "POST" },
  }),
  ...enCanales(CANALES, OrderStatus.ABIERTA, OrderStatus.CANCELADA, {
    pantalla: "/orden · OrderTakingContainer",
    Container: OrderTakingContainer,
    navegar: reabrirOrden,
    control: /Cancelar orden/i,
    confirmar: /Cancelar orden/i,
    espera: { url: "/api/orders/o1/cancelar", method: "POST" },
  }),
  ...enCanales(
    CANALES,
    OrderStatus.ENVIADA_A_COCINA,
    OrderStatus.EN_PREPARACION,
    {
      pantalla: "/kds · KdsContainer",
      Container: KdsContainer,
      control: /Iniciar preparación/i,
      espera: { url: "/api/orders/o1/iniciar", method: "POST" },
    },
  ),
  ...enCanales(CANALES, OrderStatus.EN_PREPARACION, OrderStatus.LISTA, {
    pantalla: "/kds · KdsContainer",
    Container: KdsContainer,
    control: /Marcar lista/i,
    confirmar: /Continuar/i,
    espera: { url: "/api/orders/o1/lista", method: "POST" },
  }),
  ...enCanales(
    CANALES,
    OrderStatus.PENDIENTE_APROBACION,
    OrderStatus.ENVIADA_A_COCINA,
    {
      pantalla: "/admin/aprobaciones · AprobacionesContainer",
      Container: AprobacionesContainer,
      // Aprobar/rechazar exigen razón; sin ella los botones están deshabilitados.
      navegar: async (usuario: Usuario) => {
        await usuario.type(
          await screen.findByLabelText(/Razón para la orden/i),
          "Reposición en camino",
        );
      },
      control: /Aprobar/i,
      espera: { url: "/api/orders/o1/aprobar", method: "POST" },
    },
  ),
  ...enCanales(
    CANALES,
    OrderStatus.PENDIENTE_APROBACION,
    OrderStatus.CANCELADA,
    {
      pantalla: "/admin/aprobaciones · AprobacionesContainer",
      Container: AprobacionesContainer,
      navegar: async (usuario: Usuario) => {
        await usuario.type(
          await screen.findByLabelText(/Razón para la orden/i),
          "Sin reposición hoy",
        );
      },
      control: /Rechazar/i,
      espera: { url: "/api/orders/o1/rechazar", method: "POST" },
    },
  ),

  // --- Ruta de entrega: aquí cada canal hace algo distinto (R6.4) -----------

  // SALON no tiene paso de entrega: el mesero sirve y cobra desde `LISTA`.
  [arista(OrderChannel.SALON, OrderStatus.LISTA, OrderStatus.COBRADA)]: {
    ...COBRO,
    espera: PETICION_COBRO,
  },
  // SALON, running tab (R5.5): agregar un plato a la orden ya lista la devuelve
  // a cocina sin exigir motivo. Es el único canal donde eso ocurre.
  [arista(OrderChannel.SALON, OrderStatus.LISTA, OrderStatus.EN_PREPARACION)]: {
    pantalla: "/orden · MenuGrid (running tab)",
    Container: OrderTakingContainer,
    navegar: reabrirOrden,
    control: /^Ceviche/,
    espera: { url: "/api/orders/o1/items", method: "POST" },
  },

  // RETIRAR: el cliente recoge en el local, sin paso por la calle.
  [arista(OrderChannel.RETIRAR, OrderStatus.LISTA, OrderStatus.ENTREGADA)]: {
    pantalla: "/orden · OrdenesActivasList",
    Container: OrderTakingContainer,
    navegar: abrirActivas,
    control: /Entregar orden #7/i,
    confirmar: /Entregar/i,
    espera: { url: "/api/orders/o1/entregar", method: "POST" },
  },
  [arista(OrderChannel.RETIRAR, OrderStatus.LISTA, OrderStatus.EN_PREPARACION)]:
    {
      pantalla: "/orden · ModificarOrdenModal",
      Container: OrderTakingContainer,
      navegar: modificarConUnidadNueva,
      control: /Guardar cambios/i,
      espera: { url: "/api/orders/o1/modificar", method: "POST" },
    },
  [arista(OrderChannel.RETIRAR, OrderStatus.ENTREGADA, OrderStatus.COBRADA)]: {
    ...COBRO,
    espera: PETICION_COBRO,
  },

  // DELIVERY: primero sale a reparto, y solo entonces se entrega.
  [arista(OrderChannel.DELIVERY, OrderStatus.LISTA, OrderStatus.EN_CAMINO)]: {
    pantalla: "/orden · OrdenesActivasList",
    Container: OrderTakingContainer,
    navegar: abrirActivas,
    control: /Marcar en camino la orden #7/i,
    confirmar: /Marcar en camino/i,
    espera: { url: "/api/orders/o1/en-camino", method: "POST" },
  },
  [arista(OrderChannel.DELIVERY, OrderStatus.EN_CAMINO, OrderStatus.ENTREGADA)]:
    {
      pantalla: "/orden · OrdenesActivasList",
      Container: OrderTakingContainer,
      navegar: abrirActivas,
      control: /Entregar orden #7/i,
      confirmar: /Entregar/i,
      espera: { url: "/api/orders/o1/entregar", method: "POST" },
    },
  [arista(OrderChannel.DELIVERY, OrderStatus.LISTA, OrderStatus.EN_PREPARACION)]:
    {
      pantalla: "/orden · ModificarOrdenModal",
      Container: OrderTakingContainer,
      navegar: modificarConUnidadNueva,
      control: /Guardar cambios/i,
      espera: { url: "/api/orders/o1/modificar", method: "POST" },
    },
  [arista(OrderChannel.DELIVERY, OrderStatus.ENTREGADA, OrderStatus.COBRADA)]: {
    ...COBRO,
    espera: PETICION_COBRO,
  },
};

/**
 * Aristas que ningún control de transición dispara, con el motivo. No son
 * huecos: son transiciones que la operación provoca por otra vía.
 */
const NO_OPERADOR: Partial<Record<AristaCanal, string>> = {
  ...motivoEnCanales(
    CANALES,
    OrderStatus.COBRADA,
    OrderStatus.CERRADA,
    "La ejecuta el cierre de caja sobre todas las órdenes cobradas a la vez, dentro de su misma transacción (R6.6, R13.4). No es una acción por orden.",
  ),
};

/**
 * Aristas que **deberían** tener control y todavía no lo tienen. La prueba exige
 * que este conjunto coincida exactamente: falla si aparece una nueva y falla
 * también si se arregla una sin sacarla de aquí. Solo puede encoger.
 */
const PENDIENTES: Partial<Record<AristaCanal, string>> = {
  ...motivoEnCanales(
    CANALES,
    OrderStatus.ENVIADA_A_COCINA,
    OrderStatus.CANCELADA,
    "R7.1 — cancelación por admin. Tarea 1.9 del plan V2.",
  ),
  ...motivoEnCanales(
    CANALES,
    OrderStatus.EN_PREPARACION,
    OrderStatus.CANCELADA,
    "R7.1 — cancelación por admin. Tarea 1.9 del plan V2.",
  ),
  ...motivoEnCanales(
    CANALES,
    OrderStatus.COBRADA,
    OrderStatus.CANCELADA,
    "R7.2 — cancelación por admin de una orden ya cobrada. Tarea 1.9 del plan V2.",
  ),
};

/** Todas las aristas de la máquina de estados, por canal, leídas del dominio. */
function aristasDelDominio(): AristaCanal[] {
  return CANALES.flatMap((canal) =>
    Object.values(OrderStatus).flatMap((desde) =>
      Order.transicionesDesde(canal, desde).map((hasta) =>
        arista(canal, desde, hasta),
      ),
    ),
  );
}

/* -------------------------------------------------------------------------- */
/*  Pruebas                                                                    */
/* -------------------------------------------------------------------------- */

const fetchOriginal = globalThis.fetch;

describe("contrato: cobertura de las transiciones desde la interfaz (R6.9)", () => {
  beforeEach(() => {
    peticiones.length = 0;
  });

  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    vi.restoreAllMocks();
  });

  it("toda arista de la máquina de estados está clasificada", () => {
    const sinClasificar = aristasDelDominio().filter(
      (a) => !(a in CUBIERTAS) && !(a in NO_OPERADOR) && !(a in PENDIENTES),
    );

    expect(
      sinClasificar,
      "Se agregó una transición al dominio sin decidir quién la dispara desde la interfaz. " +
        "Cablea un control y añádela a CUBIERTAS, o justifícala en NO_OPERADOR / PENDIENTES.",
    ).toEqual([]);
  });

  it("ninguna clasificación apunta a una arista que ya no existe", () => {
    const existentes = new Set(aristasDelDominio());
    const huerfanas = [
      ...Object.keys(CUBIERTAS),
      ...Object.keys(NO_OPERADOR),
      ...Object.keys(PENDIENTES),
    ].filter((a) => !existentes.has(a as AristaCanal));

    expect(huerfanas, "Clasificación obsoleta: la arista ya no está en el dominio").toEqual([]);
  });

  it("el conjunto de aristas pendientes es exactamente el conocido", () => {
    // Trinquete: si se cablea una de estas, hay que sacarla de PENDIENTES y
    // llevarla a CUBIERTAS, con su escenario. La lista solo puede encoger.
    expect(Object.keys(PENDIENTES).sort()).toEqual(
      CANALES.flatMap((canal) => [
        arista(canal, OrderStatus.COBRADA, OrderStatus.CANCELADA),
        arista(canal, OrderStatus.EN_PREPARACION, OrderStatus.CANCELADA),
        arista(canal, OrderStatus.ENVIADA_A_COCINA, OrderStatus.CANCELADA),
      ])
        .sort(),
    );
  });

  it("cada motivo de exención está escrito", () => {
    for (const [a, motivo] of Object.entries({ ...NO_OPERADOR, ...PENDIENTES })) {
      expect(motivo.trim().length, `${a} necesita un motivo`).toBeGreaterThan(20);
    }
  });

  it("salón no alcanza la ruta de entrega de los pedidos externos (R6.4)", () => {
    // Corolario de que `LISTA` tenga un sucesor por canal: si algún día
    // reapareciera una arista de salón hacia `ENTREGADA` o `EN_CAMINO`, el
    // mesero recuperaría el clic que esta tarea eliminó y nadie se enteraría.
    const salon = aristasDelDominio().filter((a) =>
      a.startsWith(`${OrderChannel.SALON}·`),
    );
    expect(
      salon.filter(
        (a) =>
          a.endsWith(`→${OrderStatus.ENTREGADA}`) ||
          a.endsWith(`→${OrderStatus.EN_CAMINO}`),
      ),
    ).toEqual([]);
  });

  describe.each(Object.entries(CUBIERTAS) as [AristaCanal, Escenario][])(
    "%s",
    (a, escenario) => {
      const [canal, transicion] = a.split("·") as [OrderChannel, Arista];
      const [desde] = transicion.split("→") as [OrderStatus, OrderStatus];

      it(`tiene un control en ${escenario.pantalla} que emite la petición`, async () => {
        instalarFetch(orden(desde, canal));
        const usuario = userEvent.setup();

        render(
          <UIProvider>
            <escenario.Container />
          </UIProvider>,
        );

        await escenario.navegar?.(usuario);

        const control = await screen.findByRole("button", {
          name: escenario.control,
        });
        await usuario.click(control);

        if (escenario.confirmar) {
          const dialogo = await screen.findByRole("dialog");
          const { getByRole } = within(dialogo);
          await usuario.click(
            getByRole("button", { name: escenario.confirmar }),
          );
        }

        await waitFor(() => {
          expect(peticiones).toContainEqual(escenario.espera);
        });
      });
    },
  );
});
