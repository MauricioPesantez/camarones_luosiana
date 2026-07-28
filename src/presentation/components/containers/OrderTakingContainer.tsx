"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { MenuItemDTO, OrderDTO } from "@/presentation/http/dto";
import { ApiError } from "@/presentation/api/client";
import {
  agregarItem,
  cambiarItem,
  cancelarOrden,
  crearOrden,
  despacharOrden,
  enviarACocina,
  entregarOrden,
  establecerObservacion,
  listarMenu,
  modificarOrden,
  ordenesActivas,
  quitarItem,
  solicitarAprobacion,
} from "@/presentation/api/orders";
import { useUI } from "@/presentation/components/ui";
import { useAhora } from "@/presentation/hooks/useAhora";

import { Cart } from "@/presentation/components/presenters/order/Cart";
import { EstadoBadge } from "@/presentation/components/presenters/order/EstadoBadge";
import { ChannelFields } from "@/presentation/components/presenters/order/ChannelForm";
import { FaltantesModal } from "@/presentation/components/presenters/order/FaltantesModal";
import { MenuGrid } from "@/presentation/components/presenters/order/MenuGrid";
import { ModificarOrdenModal } from "@/presentation/components/presenters/order/ModificarOrdenModal";
import { ObservacionOrden } from "@/presentation/components/presenters/order/ObservacionOrden";
import { OrdenesActivasList } from "@/presentation/components/presenters/order/OrdenesActivasList";
import {
  accionesDe,
  borradorModificacion,
  mensajeModificada,
  permiteModificar,
  type DraftModificacion,
} from "@/presentation/components/presenters/order/modificacion";
import {
  MENSAJE_CANCELAR,
  agregarAlBorrador,
  borradorAPayload,
  cambiarCantidadBorrador,
  cambiarObservacionBorrador,
  borradorInicial,
  mensajeAgregado,
  mensajeConfirmarDespacho,
  mensajeConfirmarEntrega,
  mensajeConfirmarEnvio,
  mensajeOrdenEnCamino,
  mensajeOrdenEntregada,
  mensajeOrdenEnviada,
  mensajeQuitado,
  faltantesDelBorrador,
  menuConStockLocal,
  permiteEditarItems,
  permiteQuitarItems,
  permiteReducirItems,
  puedeCrearBorrador,
  puedeEnviarACocina,
  MAX_OBSERVACION,
  quitarDelBorrador,
  resumenBorrador,
  totalUnidades,
  totalUnidadesBorrador,
  validarBorrador,
  type OrderDraft,
} from "@/presentation/components/presenters/order/orderTaking";
import { OrderStatus } from "@/domain/order/OrderStatus";

/**
 * Container de la pantalla de toma de orden (Mesero/Operador).
 *
 * Dos fases:
 * 1. **Componer** (`order === null`): se arma la orden completa en memoria
 *    (canal + carrito), descontando el stock localmente sobre el menú ya
 *    cargado (una sola consulta al abrir la pantalla). La orden se crea al final
 *    en una sola operación transaccional (`crearOrden` con `items`).
 * 2. **Editar** (`order !== null`): la orden ya existe; se puede seguir
 *    agregando/quitando ítems (running tab), enviarla a cocina o cancelarla.
 *    Tras enviar o cancelar se vuelve a la pantalla de nueva orden.
 *
 * Una orden activa existente puede reabrirse desde la lista para editarla.
 */
export function OrderTakingContainer() {
  const { toast, confirm } = useUI();
  const [menu, setMenu] = useState<MenuItemDTO[]>([]);
  const [draft, setDraft] = useState<OrderDraft>(borradorInicial);
  const [order, setOrder] = useState<OrderDTO | null>(null);
  const [creando, setCreando] = useState(false);
  const [errorBorrador, setErrorBorrador] = useState<string | null>(null);
  const [mostrarActivas, setMostrarActivas] = useState(false);
  const [activas, setActivas] = useState<OrderDTO[]>([]);
  // Reloj local para el "Lista hace N min" de las órdenes de salón: el tiempo
  // en el pase avanza aunque la lista no se vuelva a pedir al servidor.
  const ahora = useAhora();

  // Carga el menú una sola vez al abrir la pantalla (no por cada ítem).
  const cargarMenu = useCallback(() => {
    return listarMenu()
      .then(setMenu)
      .catch((e) => toast(mensajeError(e)));
  }, [toast]);

  useEffect(() => {
    cargarMenu();
  }, [cargarMenu]);

  // -------------------------------------------------------------------------
  // Fase 1: componer el borrador
  // -------------------------------------------------------------------------

  const cambiarDraft = useCallback((patch: Partial<OrderDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrorBorrador(null);
  }, []);

  const agregarABorrador = useCallback((item: MenuItemDTO) => {
    setDraft((prev) => ({ ...prev, lineas: agregarAlBorrador(prev.lineas, item) }));
  }, []);

  const cantidadEnBorrador = useCallback(
    (menuItemId: string, cantidad: number) => {
      setDraft((prev) => ({
        ...prev,
        lineas: cambiarCantidadBorrador(prev.lineas, menuItemId, cantidad),
      }));
    },
    [],
  );

  const observacionEnBorrador = useCallback(
    (menuItemId: string, observacion: string) => {
      setDraft((prev) => ({
        ...prev,
        lineas: cambiarObservacionBorrador(prev.lineas, menuItemId, observacion),
      }));
    },
    [],
  );

  const quitarDeBorrador = useCallback((menuItemId: string) => {
    setDraft((prev) => ({
      ...prev,
      lineas: quitarDelBorrador(prev.lineas, menuItemId),
    }));
  }, []);

  // Si el borrador excede el stock, el "Crear orden" no crea: abre el modal de
  // faltantes para ofrecer la Aprobacion_Stock (R21.1).
  const [pidiendoAprobacion, setPidiendoAprobacion] = useState(false);

  const crear = useCallback(async () => {
    const errorValidacion = validarBorrador(draft);
    if (errorValidacion) {
      setErrorBorrador(errorValidacion);
      return;
    }
    if (faltantesDelBorrador(draft.lineas, menu).length > 0) {
      setPidiendoAprobacion(true);
      return;
    }
    setCreando(true);
    try {
      const nueva = await crearOrden(borradorAPayload(draft));
      // El servidor ya descontó el stock de los ítems creados; refléjalo local.
      setMenu((prev) => menuConStockLocal(prev, draft.lineas));
      setOrder(nueva);
      setDraft(borradorInicial());
      setErrorBorrador(null);
    } catch (e) {
      if (e instanceof ApiError) setErrorBorrador(e.message);
      else toast(mensajeError(e));
    } finally {
      setCreando(false);
    }
  }, [draft, menu, toast]);

  // Solicita la aprobación de la orden con faltantes (R21.2). La orden queda
  // `PENDIENTE_APROBACION` y no descuenta stock; volvemos a la pantalla en blanco.
  const solicitar = useCallback(async () => {
    setCreando(true);
    try {
      await solicitarAprobacion(borradorAPayload(draft));
      setPidiendoAprobacion(false);
      setDraft(borradorInicial());
      setErrorBorrador(null);
      toast("Orden enviada a aprobación");
    } catch (e) {
      setPidiendoAprobacion(false);
      if (e instanceof ApiError) setErrorBorrador(e.message);
      else toast(mensajeError(e));
    } finally {
      setCreando(false);
    }
  }, [draft, toast]);

  // -------------------------------------------------------------------------
  // Fase 2: editar la orden creada / reabierta
  // -------------------------------------------------------------------------

  const agregar = useCallback(
    async (item: MenuItemDTO) => {
      if (!order) return;
      try {
        const actualizada = await agregarItem(order.id, item.id, 1);
        setOrder(actualizada);
        // Descuento local del stock (sin volver a consultar el menú completo).
        setMenu((prev) => ajustarStockLocal(prev, item.id, -1));
        toast(mensajeAgregado(item.nombre));
      } catch (e) {
        toast(mensajeError(e));
      }
    },
    [order, toast],
  );

  const quitar = useCallback(
    async (itemId: string) => {
      if (!order) return;
      const item = order.items.find((i) => i.id === itemId);
      try {
        const actualizada = await quitarItem(order.id, itemId);
        setOrder(actualizada);
        if (item) {
          setMenu((prev) => ajustarStockLocal(prev, item.menuItemId, item.cantidad));
          toast(mensajeQuitado(item.nombrePlato));
        }
      } catch (e) {
        toast(mensajeError(e));
      }
    },
    [order, toast],
  );

  // ---- Agrupador de cambios de línea (R5.6) -------------------------------
  //
  // El stepper puede dispararse varias veces por segundo. En vez de una
  // petición por toque, se pinta el valor local y se envía el último tras una
  // pausa. Es seguro porque el endpoint recibe la cantidad **absoluta**: si dos
  // peticiones se cruzan, gana la última y el stock no se descuenta dos veces.
  const [pendientes, setPendientes] = useState<Record<string, number>>({});
  const temporizadores = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  // Cancela los envíos en vuelo al desmontar o al cambiar de orden.
  useEffect(() => {
    const timers = temporizadores.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [order?.id]);

  const enviarCambio = useCallback(
    async (
      orderId: string,
      itemId: string,
      cambios: { cantidad?: number; observacion?: string | null },
    ) => {
      try {
        const actualizada = await cambiarItem(orderId, itemId, cambios);
        setOrder(actualizada);
        // El stock del servidor cambió por la diferencia; recárgalo.
        if (cambios.cantidad !== undefined) cargarMenu();
      } catch (e) {
        toast(mensajeError(e));
        // Descarta el valor optimista: la orden del servidor manda.
        setOrder(await recargarOrden(orderId, toast));
      } finally {
        setPendientes((prev) => {
          const { [itemId]: _descartado, ...resto } = prev;
          return resto;
        });
      }
    },
    [cargarMenu, toast],
  );

  const cambiarCantidad = useCallback(
    (itemId: string, cantidad: number) => {
      if (!order || cantidad < 1) return;
      setPendientes((prev) => ({ ...prev, [itemId]: cantidad }));

      const anterior = temporizadores.current.get(itemId);
      if (anterior) clearTimeout(anterior);
      const orderId = order.id;
      temporizadores.current.set(
        itemId,
        setTimeout(() => {
          temporizadores.current.delete(itemId);
          void enviarCambio(orderId, itemId, { cantidad });
        }, RETARDO_AGRUPACION_MS),
      );
    },
    [order, enviarCambio],
  );

  const cambiarObservacionItem = useCallback(
    (itemId: string, observacion: string) => {
      if (!order) return;
      const texto = observacion.slice(0, MAX_OBSERVACION);
      // Pintado inmediato mientras se escribe.
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === itemId ? { ...it, observacion: texto } : it,
              ),
            }
          : prev,
      );

      const clave = `obs:${itemId}`;
      const anterior = temporizadores.current.get(clave);
      if (anterior) clearTimeout(anterior);
      const orderId = order.id;
      temporizadores.current.set(
        clave,
        setTimeout(() => {
          temporizadores.current.delete(clave);
          void enviarCambio(orderId, itemId, { observacion: texto || null });
        }, RETARDO_AGRUPACION_MS),
      );
    },
    [order, enviarCambio],
  );

  const cambiarObservacionOrden = useCallback(
    (texto: string) => {
      if (!order) return;
      const valor = texto.slice(0, MAX_OBSERVACION);
      setOrder((prev) => (prev ? { ...prev, observacion: valor } : prev));

      const anterior = temporizadores.current.get(CLAVE_OBS_ORDEN);
      if (anterior) clearTimeout(anterior);
      const orderId = order.id;
      temporizadores.current.set(
        CLAVE_OBS_ORDEN,
        setTimeout(() => {
          temporizadores.current.delete(CLAVE_OBS_ORDEN);
          establecerObservacion(orderId, valor || null)
            .then(setOrder)
            .catch((e) => toast(mensajeError(e)));
        }, RETARDO_AGRUPACION_MS),
      );
    },
    [order, toast],
  );

  // ---- Modificación de una orden ya enviada a cocina (R22) ----------------
  //
  // No hay guardado optimista ni agrupación aquí: el diff viaja entero en una
  // petición porque el ajuste de stock, los cambios y la auditoría tienen que
  // caer en la misma transacción (R22.8).
  const [modificacion, setModificacion] = useState<DraftModificacion | null>(
    null,
  );
  const [guardandoModificacion, setGuardandoModificacion] = useState(false);

  const confirmarModificacion = useCallback(async () => {
    if (!order || !modificacion) return;
    setGuardandoModificacion(true);
    try {
      const resultado = await modificarOrden(
        order.id,
        modificacion.razon,
        accionesDe(modificacion, order),
      );
      setOrder(resultado.order);
      setModificacion(null);
      toast(mensajeModificada(resultado.diferencia));
      // El stock del servidor cambió por la diferencia neta de cada plato.
      cargarMenu();
    } catch (e) {
      toast(mensajeError(e));
    } finally {
      setGuardandoModificacion(false);
    }
  }, [order, modificacion, toast, cargarMenu]);

  // Vuelve a la pantalla de nueva orden y refresca el stock (p. ej. tras una
  // cancelación que restaura stock en el servidor).
  const volverANuevaOrden = useCallback(() => {
    setOrder(null);
    setDraft(borradorInicial());
    setErrorBorrador(null);
    cargarMenu();
  }, [cargarMenu]);

  const enviar = useCallback(async () => {
    if (!order) return;
    const ok = await confirm({
      title: "Enviar a cocina",
      message: mensajeConfirmarEnvio(totalUnidades(order)),
    });
    if (!ok) return;
    try {
      await enviarACocina(order.id);
      toast(mensajeOrdenEnviada);
      volverANuevaOrden();
    } catch (e) {
      toast(mensajeError(e));
    }
  }, [order, confirm, toast, volverANuevaOrden]);

  const cancelar = useCallback(async () => {
    if (!order) return;
    const ok = await confirm({
      title: "Cancelar orden",
      message: MENSAJE_CANCELAR,
      danger: true,
      confirmLabel: "Cancelar orden",
      cancelLabel: "Volver",
    });
    if (!ok) return;
    try {
      await cancelarOrden(order.id);
      toast("Orden cancelada");
      volverANuevaOrden();
    } catch (e) {
      toast(mensajeError(e));
    }
  }, [order, confirm, toast, volverANuevaOrden]);

  // -------------------------------------------------------------------------
  // Reabrir una orden activa existente para editarla
  // -------------------------------------------------------------------------

  const refrescarActivas = useCallback(async () => {
    try {
      setActivas(await ordenesActivas());
    } catch (e) {
      toast(mensajeError(e));
    }
  }, [toast]);

  const abrirActivas = useCallback(async () => {
    setMostrarActivas(true);
    await refrescarActivas();
  }, [refrescarActivas]);

  // Entrega al cliente (R6.4). El estado de partida depende del canal: en
  // `RETIRAR` la orden viene de `LISTA`; en `DELIVERY`, de `EN_CAMINO`. Si ya
  // venía pagada, el servidor cierra el ciclo en la misma transacción (R9.6).
  const entregar = useCallback(
    async (o: OrderDTO) => {
      const ok = await confirm({
        title: "Entregar orden",
        message: mensajeConfirmarEntrega(o.numero, o.canal),
        confirmLabel: "Entregar",
      });
      if (!ok) return;
      try {
        await entregarOrden(o.id);
        toast(mensajeOrdenEntregada(o.canal));
      } catch (e) {
        toast(mensajeError(e));
      }
      // Refresca siempre: si otro terminal ya la despachó, la lista lo refleja.
      await refrescarActivas();
    },
    [confirm, toast, refrescarActivas],
  );

  // Salida a reparto (R6.4): `LISTA → EN_CAMINO`, solo en delivery.
  const despachar = useCallback(
    async (o: OrderDTO) => {
      const ok = await confirm({
        title: "Marcar en camino",
        message: mensajeConfirmarDespacho(o.numero),
        confirmLabel: "Marcar en camino",
      });
      if (!ok) return;
      try {
        await despacharOrden(o.id);
        toast(mensajeOrdenEnCamino);
      } catch (e) {
        toast(mensajeError(e));
      }
      await refrescarActivas();
    },
    [confirm, toast, refrescarActivas],
  );

  const reabrir = useCallback(
    (o: OrderDTO) => {
      setMostrarActivas(false);
      setOrder(o);
      // Stock fresco del servidor: refleja los descuentos ya confirmados.
      cargarMenu();
    },
    [cargarMenu],
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  if (mostrarActivas) {
    return (
      <section className="mx-auto max-w-2xl p-4">
        <header className="mb-4 flex items-center justify-between">
          <h1 className="text-xl font-bold text-foreground">Órdenes activas</h1>
          <button
            type="button"
            onClick={() => setMostrarActivas(false)}
            className="min-h-[44px] rounded-md border border-input px-4 text-sm font-medium text-foreground hover:bg-muted"
          >
            Volver
          </button>
        </header>
        <OrdenesActivasList
          orders={activas}
          onReabrir={reabrir}
          onEntregar={entregar}
          onDespachar={despachar}
          ahora={ahora}
        />
      </section>
    );
  }

  // Fase 1: componer
  if (!order) {
    const menuLocal = menuConStockLocal(menu, draft.lineas);
    const resumen = resumenBorrador(draft);
    const cartView = {
      items: draft.lineas.map((l) => ({
        id: l.menuItemId,
        nombrePlato: l.nombre,
        precioUnit: l.precioUnit,
        cantidad: l.cantidad,
        observacion: l.observacion,
      })),
      ...resumen,
    };

    return (
      <section className="mx-auto grid max-w-4xl gap-6 p-4 md:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-4">
          <header className="flex items-center justify-between">
            <h1 className="text-xl font-bold text-foreground">Nueva orden</h1>
            <button
              type="button"
              onClick={abrirActivas}
              className="min-h-[44px] rounded-md border border-input px-4 text-sm font-medium text-foreground hover:bg-muted"
            >
              Órdenes activas
            </button>
          </header>
          <ChannelFields draft={draft} onChange={cambiarDraft} />
          {/* Composición permite sobre-pedir stock: dispara la aprobación (R21.1). */}
          <MenuGrid
            items={menuLocal}
            onAgregar={agregarABorrador}
            permitirSinStock
          />
        </div>

        <aside className="flex flex-col gap-4 rounded-lg border border-border p-4">
          <h2 className="font-semibold text-foreground">
            Carrito ({totalUnidadesBorrador(draft.lineas)})
          </h2>
          <Cart
            view={cartView}
            onQuitar={quitarDeBorrador}
            onCantidad={cantidadEnBorrador}
            onObservacion={observacionEnBorrador}
          />

          <ObservacionOrden
            valor={draft.observacion}
            onCambio={(texto) => cambiarDraft({ observacion: texto })}
          />

          {errorBorrador && (
            <p className="text-sm text-destructive">{errorBorrador}</p>
          )}

          <button
            type="button"
            onClick={crear}
            disabled={creando || !puedeCrearBorrador(draft)}
            className="mt-auto min-h-[44px] rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {creando ? "Creando…" : "Crear orden"}
          </button>
        </aside>

        {pidiendoAprobacion && (
          <FaltantesModal
            faltantes={faltantesDelBorrador(draft.lineas, menu)}
            onSolicitar={solicitar}
            onSeguirEditando={() => setPidiendoAprobacion(false)}
            enviando={creando}
          />
        )}
      </section>
    );
  }

  // Fase 2: editar la orden
  const editable = permiteEditarItems(order);
  const modificable = permiteModificar(order.estado);
  const puedeCancelar = order.estado === OrderStatus.ABIERTA;

  return (
    <section className="mx-auto grid max-w-4xl gap-6 p-4 md:grid-cols-[1fr_20rem]">
      <div>
        <header className="mb-4 flex items-center justify-between">
          <h1 className="text-xl font-bold text-foreground">
            Orden #{order.numero || "—"}
          </h1>
          <EstadoBadge estado={order.estado} />
        </header>
        <MenuGrid items={menu} onAgregar={agregar} disabled={!editable} />
      </div>

      <aside className="flex flex-col gap-4 rounded-lg border border-border p-4">
        <h2 className="font-semibold text-foreground">Carrito</h2>
        <Cart
          view={{
            ...order,
            items: order.items.map((it) => ({
              ...it,
              cantidad: pendientes[it.id] ?? it.cantidad,
            })),
          }}
          onQuitar={permiteQuitarItems(order.estado) ? quitar : undefined}
          onCantidad={editable ? cambiarCantidad : undefined}
          onObservacion={editable ? cambiarObservacionItem : undefined}
          editable={editable}
          permiteReducir={permiteReducirItems(order)}
        />

        {editable && (
          <ObservacionOrden
            valor={order.observacion ?? ""}
            onCambio={cambiarObservacionOrden}
          />
        )}

        <div className="mt-auto flex flex-col gap-2">
          {modificable && (
            <button
              type="button"
              onClick={() => setModificacion(borradorModificacion(order))}
              className="min-h-[44px] rounded-md border border-primary px-4 font-medium text-primary hover:bg-primary/10"
            >
              Modificar orden
            </button>
          )}
          <button
            type="button"
            onClick={enviar}
            disabled={!puedeEnviarACocina(order)}
            className="min-h-[44px] rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Enviar a cocina
          </button>
          {puedeCancelar && (
            <button
              type="button"
              onClick={cancelar}
              className="min-h-[44px] rounded-md border border-destructive px-4 font-medium text-destructive hover:bg-destructive/10"
            >
              Cancelar orden
            </button>
          )}
          <button
            type="button"
            onClick={volverANuevaOrden}
            className="min-h-[44px] rounded-md border border-input px-4 font-medium text-foreground hover:bg-muted"
          >
            Nueva orden
          </button>
        </div>
      </aside>

      {modificacion && (
        <ModificarOrdenModal
          order={order}
          menu={menu}
          draft={modificacion}
          onDraft={setModificacion}
          onConfirmar={confirmarModificacion}
          onCancelar={() => setModificacion(null)}
          enviando={guardandoModificacion}
        />
      )}
    </section>
  );
}

/** Ajusta el stock local de un plato del menú (sin consultar el servidor). */
function ajustarStockLocal(
  menu: MenuItemDTO[],
  menuItemId: string,
  delta: number,
): MenuItemDTO[] {
  return menu.map((m) =>
    m.id === menuItemId
      ? { ...m, stockDelDia: Math.max(0, m.stockDelDia + delta) }
      : m,
  );
}

/**
 * Pausa antes de enviar un cambio de línea. Suficiente para agrupar toques
 * seguidos del stepper y para no mandar una petición por tecla al escribir una
 * observación, sin que se note al soltar.
 */
const RETARDO_AGRUPACION_MS = 500;

/** Clave del temporizador de la observación de la orden completa. */
const CLAVE_OBS_ORDEN = "obs:orden";

/** Relee la orden del servidor tras un fallo, para descartar lo optimista. */
async function recargarOrden(
  orderId: string,
  toast: (t: string) => void,
): Promise<OrderDTO | null> {
  try {
    const activas = await ordenesActivas();
    return activas.find((o) => o.id === orderId) ?? null;
  } catch (e) {
    toast(mensajeError(e));
    return null;
  }
}

function mensajeError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "Ocurrió un error. Intenta de nuevo.";
}
