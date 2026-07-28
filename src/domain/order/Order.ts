import { DomainError } from "../shared/DomainError";
import type { Faltante } from "./Faltante";
import { MetodoPago } from "./MetodoPago";
import { Money } from "./Money";
import { OrderChannel } from "./OrderChannel";
import { OrderStatus } from "./OrderStatus";
import { OrderItem } from "./OrderItem";

/**
 * Propiedades para crear o reconstituir una `Order` (p. ej. desde el
 * repositorio).
 *
 * Los montos (`envio`, `envases`, `subtotal`, `total`) y el `estado` son
 * opcionales: al crear una orden nueva toman sus valores por defecto
 * (cero y `ABIERTA`). El repositorio, al reconstituir, los provee con los
 * valores persistidos.
 */
export interface OrderProps {
  id: string;
  /** Número visible para el usuario ("#N"); autoincremental en persistencia. */
  numero: number;
  canal: OrderChannel;
  estado?: OrderStatus;
  mesa?: number | null;
  clienteNombre?: string | null;
  clienteDireccion?: string | null;
  clienteTelefono?: string | null;
  envio?: Money;
  envases?: Money;
  subtotal?: Money;
  total?: Money;
  /** Método de pago con el que se cobró la orden (null hasta el cobro, R9.1). */
  metodoPago?: MetodoPago | null;
  /** URL del comprobante de transferencia asociado a la orden (R9.3). */
  comprobanteUrl?: string | null;
  items?: OrderItem[];
  /** Indicación de preparación para la orden completa (R19.2). */
  observacion?: string | null;
  /** ¿Fue alterada después de salir a cocina? (R22.4, R22.5). */
  modificada?: boolean;
  /** ¿Se aprobó su producción pese a faltar stock? (R21.4, R21.7). */
  aprobadaSinStock?: boolean;
  /** Snapshot de platos faltantes al pedir la aprobación (R21.2). */
  faltantes?: readonly Faltante[];
  /**
   * Minutos que la cocina debería tardar, congelados al enviar a cocina (R24.2).
   * `null` mientras la orden no haya salido a cocina.
   */
  minutosEstimados?: number | null;
  /**
   * Marca de tiempo del envío a cocina: el origen del cronómetro del KDS
   * (R24.7). `null` mientras la orden no haya salido a cocina.
   */
  enviadaACocinaEn?: Date | null;
  /** Id del usuario que creó la orden. */
  creadoPorId: string;
  /**
   * Nombre legible del usuario creador, enriquecido por el repositorio para
   * superficies operativas como el KDS. No participa en invariantes ni se
   * persiste en `Order`: la fuente de verdad sigue siendo `User.nombre`.
   */
  creadoPorNombre?: string | null;
}

/**
 * Entidad `Order`: el pedido de un cliente con uno o más ítems, un canal y un
 * estado (R4, R5, R6, R8).
 *
 * Esta tarea (4.1) define la estructura de la entidad: identidad, datos de
 * cliente/canal, ítems y los campos de monto mutables con sus getters. La
 * lógica de negocio se incorpora en tareas posteriores dejando "costuras"
 * claras:
 * - `recalcular()` (subtotal, envases por canal, envío, total) → Tarea 4.2.
 * - `transicionarA(estado, contexto)` (máquina de estados) → Tarea 4.3.
 *
 * Los campos de monto se mantienen como privados mutables con getters de solo
 * lectura, de modo que el cálculo de totales sea la única vía para mutarlos
 * (el total nunca se edita a mano; ver Property 2 del diseño).
 */
export class Order {
  private constructor(
    readonly id: string,
    readonly numero: number,
    readonly canal: OrderChannel,
    readonly creadoPorId: string,
    readonly creadoPorNombre: string | null,
    private _estado: OrderStatus,
    private _mesa: number | null,
    private _clienteNombre: string | null,
    private _clienteDireccion: string | null,
    private _clienteTelefono: string | null,
    private _envio: Money,
    private _envases: Money,
    private _subtotal: Money,
    private _total: Money,
    private _metodoPago: MetodoPago | null,
    private _comprobanteUrl: string | null,
    private _observacion: string | null,
    private _modificada: boolean,
    private _aprobadaSinStock: boolean,
    private readonly _faltantes: readonly Faltante[],
    private _minutosEstimados: number | null,
    private _enviadaACocinaEn: Date | null,
    private readonly _items: OrderItem[],
  ) {}

  /**
   * Crea una `Order` validando sus invariantes básicas: `id` y `creadoPorId`
   * no vacíos, y `numero` entero. El estado inicial por defecto es `ABIERTA`
   * (R4.1, R4.2, R4.3) y los montos por defecto son cero.
   *
   * Las reglas de datos requeridos por canal (mesa en `SALON`, dirección en
   * `DELIVERY`) se validan en el caso de uso `CrearOrden` (Tarea 13.1).
   */
  static crear(props: OrderProps): Order {
    const id = props.id?.trim();
    if (!id) {
      throw new DomainError("La orden requiere un id", "ORDER_ID_VACIO");
    }
    const creadoPorId = props.creadoPorId?.trim();
    if (!creadoPorId) {
      throw new DomainError(
        "La orden requiere el id del usuario creador",
        "ORDER_CREADO_POR_VACIO",
      );
    }
    if (!Number.isInteger(props.numero)) {
      throw new DomainError(
        "El número de orden debe ser un entero",
        "ORDER_NUMERO_INVALIDO",
      );
    }

    return new Order(
      id,
      props.numero,
      props.canal,
      creadoPorId,
      props.creadoPorNombre?.trim() || null,
      props.estado ?? OrderStatus.ABIERTA,
      props.mesa ?? null,
      props.clienteNombre ?? null,
      props.clienteDireccion ?? null,
      props.clienteTelefono ?? null,
      props.envio ?? Money.cero(),
      props.envases ?? Money.cero(),
      props.subtotal ?? Money.cero(),
      props.total ?? Money.cero(),
      props.metodoPago ?? null,
      props.comprobanteUrl ?? null,
      OrderItem.normalizarObservacion(props.observacion),
      props.modificada ?? false,
      props.aprobadaSinStock ?? false,
      props.faltantes ? [...props.faltantes] : [],
      props.minutosEstimados ?? null,
      props.enviadaACocinaEn ?? null,
      props.items ? [...props.items] : [],
    );
  }

  get estado(): OrderStatus {
    return this._estado;
  }

  /**
   * Tabla de transiciones permitidas de la máquina de estados (R6).
   *
   * Mapea cada estado de origen al conjunto de estados destino alcanzables.
   * Es data-driven y pura: la lógica de `transicionarA` solo consulta este
   * mapa. Los estados terminales (`CERRADA`, `CANCELADA`) tienen una lista
   * vacía y por tanto rechazan toda transición (R6.7).
   *
   * - ABIERTA → ENVIADA_A_COCINA (R6.1) | CANCELADA (R6.8)
   * - PENDIENTE_APROBACION → ENVIADA_A_COCINA (aprobar, R21.4) | CANCELADA
   *   (rechazar, solo admin, R21.5/R21.6)
   * - ENVIADA_A_COCINA → EN_PREPARACION (R6.2) | CANCELADA (solo admin, R7.1/R7.2)
   * - EN_PREPARACION → LISTA (R6.3) | CANCELADA (solo admin, R7.1/R7.2)
   * - LISTA → ENTREGADA (R6.4) | EN_PREPARACION (R6.10, R22.4: la orden recibió
   *   ítems nuevos y vuelve a la cola de cocina)
   * - ENTREGADA → ENTREGADA (cuenta abierta) | COBRADA (R6.5)
   * - COBRADA → CERRADA (R6.6) | CANCELADA (solo admin, R7.2)
   * - CERRADA → (terminal)
   * - CANCELADA → (terminal)
   */
  private static readonly TRANSICIONES: Readonly<
    Record<OrderStatus, readonly OrderStatus[]>
  > = {
    [OrderStatus.ABIERTA]: [OrderStatus.ENVIADA_A_COCINA, OrderStatus.CANCELADA],
    [OrderStatus.PENDIENTE_APROBACION]: [
      OrderStatus.ENVIADA_A_COCINA,
      OrderStatus.CANCELADA,
    ],
    [OrderStatus.ENVIADA_A_COCINA]: [
      OrderStatus.EN_PREPARACION,
      OrderStatus.CANCELADA,
    ],
    [OrderStatus.EN_PREPARACION]: [OrderStatus.LISTA, OrderStatus.CANCELADA],
    [OrderStatus.LISTA]: [OrderStatus.ENTREGADA, OrderStatus.EN_PREPARACION],
    [OrderStatus.ENTREGADA]: [OrderStatus.ENTREGADA, OrderStatus.COBRADA],
    [OrderStatus.COBRADA]: [OrderStatus.CERRADA, OrderStatus.CANCELADA],
    [OrderStatus.CERRADA]: [],
    [OrderStatus.CANCELADA]: [],
  };

  /**
   * Estados de origen desde los cuales una cancelación requiere privilegios de
   * administrador (R7.1, R7.2). Cancelar desde `ABIERTA` no requiere admin
   * (R6.8).
   */
  private static readonly CANCELACION_REQUIERE_ADMIN: readonly OrderStatus[] = [
    OrderStatus.PENDIENTE_APROBACION,
    OrderStatus.ENVIADA_A_COCINA,
    OrderStatus.EN_PREPARACION,
    OrderStatus.COBRADA,
  ];

  /**
   * Estados alcanzables desde `estado`, en solo lectura (R6).
   *
   * Único acceso público a la tabla de transiciones. Existe para que la prueba
   * de contrato de la interfaz derive del dominio las aristas que debe cubrir,
   * en vez de mantener una copia que puede desincronizarse: si aquí aparece una
   * arista nueva, esa prueba falla hasta que se clasifique (Property 10).
   */
  static transicionesDesde(estado: OrderStatus): readonly OrderStatus[] {
    return Order.TRANSICIONES[estado];
  }

  /** Indica si el estado actual es terminal (no admite más transiciones). */
  esTerminal(): boolean {
    return Order.TRANSICIONES[this._estado].length === 0;
  }

  /**
   * Indica si, desde el estado actual, es posible transicionar a `nuevoEstado`
   * bajo el `contexto` dado, sin mutar la orden. Útil para la UI y para evitar
   * `try/catch` cuando solo se quiere consultar.
   */
  puedeTransicionarA(
    nuevoEstado: OrderStatus,
    contexto?: { esAdmin?: boolean },
  ): boolean {
    const permitido = Order.TRANSICIONES[this._estado].includes(nuevoEstado);
    if (!permitido) {
      return false;
    }
    if (
      nuevoEstado === OrderStatus.CANCELADA &&
      Order.CANCELACION_REQUIERE_ADMIN.includes(this._estado)
    ) {
      return contexto?.esAdmin === true;
    }
    return true;
  }

  /**
   * Aplica una transición de la máquina de estados (R6, R7).
   *
   * Reglas:
   * - Si el par (origen → `nuevoEstado`) no está en la tabla de transiciones
   *   permitidas, lanza `DomainError` (`ORDER_TRANSICION_INVALIDA`) y conserva
   *   el estado actual (R6.7). Los estados terminales (`CERRADA`, `CANCELADA`)
   *   rechazan toda transición.
   * - Cancelar desde `ENVIADA_A_COCINA`, `EN_PREPARACION` o `COBRADA` requiere
   *   `contexto.esAdmin === true`; en caso contrario lanza `DomainError`
   *   (`ORDER_CANCELACION_REQUIERE_ADMIN`) y conserva el estado (R7.1, R7.2).
   *   Cancelar desde `ABIERTA` no requiere admin (R6.8).
   *
   * Este método solo hace cumplir la máquina de estados y la regla de admin.
   * Los efectos colaterales (restauración de stock, auditoría) viven en los
   * casos de uso (Tareas 13.x).
   */
  transicionarA(
    nuevoEstado: OrderStatus,
    contexto?: { esAdmin?: boolean },
  ): void {
    const permitidos = Order.TRANSICIONES[this._estado];
    if (!permitidos.includes(nuevoEstado)) {
      throw new DomainError(
        `Transición no permitida de ${this._estado} a ${nuevoEstado}`,
        "ORDER_TRANSICION_INVALIDA",
      );
    }

    if (
      nuevoEstado === OrderStatus.CANCELADA &&
      Order.CANCELACION_REQUIERE_ADMIN.includes(this._estado) &&
      contexto?.esAdmin !== true
    ) {
      throw new DomainError(
        `Cancelar una orden en estado ${this._estado} requiere privilegios de administrador`,
        "ORDER_CANCELACION_REQUIERE_ADMIN",
      );
    }

    this._estado = nuevoEstado;
  }

  /**
   * Registra el cobro de la orden (R6.5, R9.2, R9.3): transiciona el estado de
   * `ENTREGADA` a `COBRADA` (haciendo cumplir la máquina de estados) y asienta
   * el `metodoPago` y, cuando aplica, la `comprobanteUrl` del comprobante de
   * transferencia asociado.
   *
   * Delega en `transicionarA` la validación de estado: si la orden no está en
   * `ENTREGADA` lanza `ORDER_TRANSICION_INVALIDA` sin mutar el método de pago
   * (idempotencia: una orden ya `COBRADA` no admite un segundo cobro). Los
   * efectos sobre la caja (movimientos) los orquesta el caso de uso
   * `CobrarOrden` dentro de la misma transacción.
   */
  registrarCobro(metodoPago: MetodoPago, comprobanteUrl?: string | null): void {
    this.transicionarA(OrderStatus.COBRADA);
    this._metodoPago = metodoPago;
    this._comprobanteUrl = comprobanteUrl ?? null;
  }

  get mesa(): number | null {
    return this._mesa;
  }

  get clienteNombre(): string | null {
    return this._clienteNombre;
  }

  get clienteDireccion(): string | null {
    return this._clienteDireccion;
  }

  get clienteTelefono(): string | null {
    return this._clienteTelefono;
  }

  get envio(): Money {
    return this._envio;
  }

  get envases(): Money {
    return this._envases;
  }

  get subtotal(): Money {
    return this._subtotal;
  }

  get total(): Money {
    return this._total;
  }

  /** Método de pago con el que se cobró la orden, o `null` si aún no se cobra (R9.1). */
  get metodoPago(): MetodoPago | null {
    return this._metodoPago;
  }

  /** URL del comprobante de transferencia asociado, o `null` si no aplica (R9.3). */
  get comprobanteUrl(): string | null {
    return this._comprobanteUrl;
  }

  /** Copia defensiva de los ítems de la orden (no permite mutar el arreglo interno). */
  get items(): readonly OrderItem[] {
    return [...this._items];
  }

  /** Indicación de preparación de la orden completa, o `null` (R19.2). */
  get observacion(): string | null {
    return this._observacion;
  }

  /** Registra o borra la indicación de preparación de la orden (R19.2). */
  cambiarObservacion(observacion: string | null): void {
    this._observacion = OrderItem.normalizarObservacion(observacion);
  }

  /**
   * ¿La orden fue alterada después de salir a cocina? (R22.5).
   *
   * Cocina lo necesita para no servir una comanda desactualizada: la tarjeta del
   * KDS destaca las órdenes modificadas (R22.4).
   */
  get modificada(): boolean {
    return this._modificada;
  }

  /**
   * Marca la orden como modificada (R22.5). Es un pestillo: una vez encendido no
   * se apaga, porque la señal es "esta comanda ya no es la que imprimimos" y eso
   * sigue siendo cierto tras cualquier cambio posterior.
   */
  marcarModificada(): void {
    this._modificada = true;
  }

  /** ¿Se aprobó su producción pese a faltar stock? (R21.7). */
  get aprobadaSinStock(): boolean {
    return this._aprobadaSinStock;
  }

  /**
   * Snapshot de los platos faltantes al pedir la aprobación (R21.2). Copia
   * defensiva: es evidencia congelada, no se muta después.
   */
  get faltantes(): readonly Faltante[] {
    return [...this._faltantes];
  }

  /**
   * Marca la orden como producida con aprobación pese a faltar stock (R21.4).
   * El KDS lo muestra (R21.7). Pestillo: refleja un hecho histórico que no se
   * revierte.
   */
  marcarAprobadaSinStock(): void {
    this._aprobadaSinStock = true;
  }

  /**
   * Minutos que la cocina debería tardar en esta orden, o `null` si aún no salió
   * a cocina (R24.2). Se congela al enviar: es la referencia contra la que el
   * semáforo mide, así que no se recalcula después.
   */
  get minutosEstimados(): number | null {
    return this._minutosEstimados;
  }

  /**
   * Momento en que la orden salió a cocina, o `null` si aún no salió (R24.7).
   *
   * Es el origen del cronómetro del KDS. Deliberadamente **no** es `updatedAt`:
   * en producción la métrica se falseaba con cualquier actualización de la fila,
   * de modo que una orden retrasada volvía a marcar cero al tocarla.
   */
  get enviadaACocinaEn(): Date | null {
    return this._enviadaACocinaEn;
  }

  /**
   * Registra la salida a cocina (R6.1, R24.2, R24.7): transiciona a
   * `ENVIADA_A_COCINA` haciendo cumplir la máquina de estados y, solo si la
   * transición se acepta, congela el estimado y arranca el cronómetro.
   *
   * Espejo de `registrarCobro`: la transición valida primero, de modo que una
   * orden que no puede salir a cocina no queda con marca de tiempo. Sirve a las
   * dos vías de entrada al estado —`EnviarACocina` desde `ABIERTA` y
   * `AprobarOrdenSinStock` desde `PENDIENTE_APROBACION`— para que ninguna pueda
   * dejar la orden en cocina sin cronómetro.
   */
  registrarEnvioACocina(minutosEstimados: number, cuando: Date): void {
    if (!Number.isInteger(minutosEstimados) || minutosEstimados < 1) {
      throw new DomainError(
        "Los minutos estimados deben ser un entero positivo",
        "ORDER_MINUTOS_ESTIMADOS_INVALIDOS",
      );
    }
    this.transicionarA(OrderStatus.ENVIADA_A_COCINA);
    this._minutosEstimados = minutosEstimados;
    this._enviadaACocinaEn = cuando;
  }

  /**
   * Extiende el estimado cuando una modificación en cocina mete un plato más
   * lento que todo lo que la orden ya tenía (R22.4 × R24.2).
   *
   * **Solo puede crecer.** Recalcular de cero dejaría que el estimado encogiera
   * al quitar el plato lento, y una orden que iba a tiempo pasaría a `RETRASADA`
   * por trabajo que la cocina ya hizo: el semáforo castigaría hacia atrás.
   *
   * **No toca `enviadaACocinaEn`.** Reiniciar el cronómetro al modificar es
   * exactamente el fallo de producción que R24.7 corrige, y con el agravante de
   * que perdonaría justo a las órdenes que más se manipulan.
   *
   * Una orden sin estimado (nunca salió a cocina, o es anterior a R24) no gana
   * uno aquí: sin marca de envío no habría contra qué medirlo.
   */
  extenderEstimadoDePreparacion(minutos: number): void {
    if (this._minutosEstimados === null) {
      return;
    }
    if (!Number.isInteger(minutos) || minutos < 1) {
      throw new DomainError(
        "Los minutos estimados deben ser un entero positivo",
        "ORDER_MINUTOS_ESTIMADOS_INVALIDOS",
      );
    }
    this._minutosEstimados = Math.max(this._minutosEstimados, minutos);
  }

  /** Busca una línea por su id, o `null` si no está en la orden. */
  itemPorId(itemId: string): OrderItem | null {
    return this._items.find((it) => it.id === itemId) ?? null;
  }

  /**
   * Agrega un ítem a la orden y devuelve la línea resultante.
   *
   * Si ya existe una línea del mismo plato **y con la misma observación**, se
   * incrementa su cantidad en vez de crear una línea duplicada (R5.7); el
   * `item` recibido se descarta y se devuelve la línea existente. Con
   * observaciones distintas no se fusiona: para cocina son platos diferentes.
   *
   * El recálculo de totales lo realiza `recalcular()`, invocado por el caso de
   * uso.
   */
  agregarItem(item: OrderItem): OrderItem {
    const fusionable = this._items.find((it) =>
      it.fusionableCon(item.menuItemId, item.observacion),
    );
    if (fusionable) {
      fusionable.cambiarCantidad(fusionable.cantidad + item.cantidad);
      return fusionable;
    }
    this._items.push(item);
    return item;
  }

  /**
   * Quita un ítem de la orden por su id y lo devuelve (o `null` si no existe).
   * El recálculo de totales y la restauración de stock los gestiona el caso de
   * uso `QuitarItem` (Tarea 4.2 / Tarea 13.2).
   */
  quitarItem(itemId: string): OrderItem | null {
    const indice = this._items.findIndex((it) => it.id === itemId);
    if (indice === -1) {
      return null;
    }
    const [removido] = this._items.splice(indice, 1);
    return removido;
  }

  /** Recargo_Envases fijo aplicado a las órdenes `DELIVERY` y `RETIRAR` (R8.2). */
  private static readonly RECARGO_ENVASES = Money.de(0.5);

  /**
   * Registra el valor variable del Envio (carrera) de una orden de delivery
   * (R8.4). El monto debe ser no negativo y solo se admite cuando el canal es
   * `DELIVERY`; en otros canales no existe envío y se rechaza la operación.
   *
   * Tras establecer el envío conviene invocar `recalcular()` para reflejar el
   * nuevo valor en el `total`.
   */
  establecerEnvio(monto: Money): void {
    if (this.canal !== OrderChannel.DELIVERY) {
      throw new DomainError(
        "El envío solo aplica a órdenes de canal DELIVERY",
        "ORDER_ENVIO_CANAL_INVALIDO",
      );
    }
    if (monto.esNegativo()) {
      throw new DomainError(
        "El envío no puede ser negativo",
        "ORDER_ENVIO_NEGATIVO",
      );
    }
    this._envio = monto;
  }

  /**
   * Recalcula los montos derivados de la orden a partir de sus ítems y su canal
   * (R8). Es la única vía para mutar `subtotal`, `envases`, `envio` y `total`
   * (el total nunca se edita a mano; ver Property 2 del diseño):
   *
   * - `subtotal` = Σ (`precioUnit` × `cantidad`) de todos los ítems (R8.1).
   * - `envases` = $0.50 si el canal es `DELIVERY` o `RETIRAR`; $0.00 en `SALON`
   *   (R8.2, R8.3).
   * - `envio` = el valor variable ya registrado solo en `DELIVERY`; se fuerza a
   *   cero en los demás canales (R8.4).
   * - `total` = `subtotal` + `envases` + `envio` (R8.5).
   *
   * Es idempotente: invocarla dos veces sin cambiar ítems ni canal produce los
   * mismos montos.
   */
  recalcular(): void {
    this._subtotal = this._items.reduce(
      (acc, item) => acc.suma(item.importe()),
      Money.cero(),
    );

    this._envases =
      this.canal === OrderChannel.DELIVERY || this.canal === OrderChannel.RETIRAR
        ? Order.RECARGO_ENVASES
        : Money.cero();

    // El envío solo aplica a DELIVERY; en otros canales se anula.
    if (this.canal !== OrderChannel.DELIVERY) {
      this._envio = Money.cero();
    }

    this._total = this._subtotal.suma(this._envases).suma(this._envio);
  }
}
