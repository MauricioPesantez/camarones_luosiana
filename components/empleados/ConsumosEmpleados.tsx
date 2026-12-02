'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import AppShell from '@/components/shell/AppShell';
import GridProductos from '@/components/shared/GridProductos';
import { agregarLinea, cambiarCantidad, Linea } from './carrito';
import { estadoConsumo, refCorta } from './etiquetas';
import ModalFormulario from '@/components/admin/ModalFormulario';
import { filtrarConsumos, montoDevolucion, Periodo } from './consumos';
import {
  calcularRecargoEnvases,
  esCategoriaCombo,
  NIVELES_PICANTE
} from '@/types/orden';
import {
  boton,
  botonSecundario,
  botonPeligro,
  segmento,
  campo,
  tarjeta,
  dinero,
  leer,
  useEnviar,
  ErrorVisible,
  AvisoExito
} from './ui';
type Producto = {
  id: string;
  nombre: string;
  categoria: string;
  precioEmpleado: number;
  requierePreparacionEmpleado: boolean;
  stock: number;
};
type Empleado = { id: string; nombre: string };
type Consumo = {
  id: string;
  numeroDiario?: number;
  anulada: boolean;
  empleadoId: string;
  empleadoNombre?: string;
  empleado?: Empleado;
  estado: string;
  total: number;
  createdAt: string;
  printRevision: number;
  items: {
    id: string;
    cantidad: number;
    nombreProducto?: string;
    producto: { nombre: string };
    precioUnitario: number;
  }[];
};
export default function ConsumosEmpleados() {
  const { usuario, loading, logout } = useAuth();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [consumos, setConsumos] = useState<Consumo[]>([]);
  const [empleadoId, setEmpleadoId] = useState('');
  const [tipoOrden, setTipoOrden] = useState<'local' | 'para_llevar'>('local');
  const [items, setItems] = useState<Linea[]>([]);
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [periodo, setPeriodo] = useState<Periodo>('hoy');
  const [filtroEmpleado, setFiltroEmpleado] = useState('');
  const enviar = useEnviar();
  const permitido = usuario?.rol === 'admin' || usuario?.rol === 'mesero';
  const cargar = async () => {
    const d = await leer<{ consumos: Consumo[] }>('/api/consumos-empleados');
    setConsumos(d.consumos);
  };
  useEffect(() => {
    if (loading || !permitido) return;
    let vigente = true;
    Promise.all([
      leer<{ productos: Producto[]; empleados: Empleado[] }>(
        '/api/consumos-empleados?catalogo=1'
      ),
      leer<{ consumos: Consumo[] }>('/api/consumos-empleados')
    ])
      .then(([c, l]) => {
        if (vigente) {
          setProductos(c.productos);
          setEmpleados(c.empleados);
          setConsumos(l.consumos);
        }
      })
      .catch(e => {
        if (vigente) setError(e.message);
      });
    return () => {
      vigente = false;
    };
  }, [loading, permitido]);
  const ejecutar = async (f: () => Promise<void>): Promise<boolean> => {
    setOcupado(true);
    setError('');
    setAviso('');
    try {
      await f();
      return true;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Error de conexión. Reintente la misma operación.'
      );
      return false;
    } finally {
      setOcupado(false);
    }
  };
  const visibles = filtrarConsumos(consumos, periodo, filtroEmpleado);
  // La API devuelve los pendientes aunque sean viejos; el filtro puede ocultarlos.
  const pendientesFuera = consumos.filter(
    c => estadoConsumo(c).texto === 'Por regularizar' && !visibles.includes(c)
  ).length;
  const recargo = calcularRecargoEnvases(
    tipoOrden,
    items.map(i => ({
      cantidad: i.cantidad,
      categoria: productos.find(p => p.id === i.productoId)?.categoria ?? ''
    }))
  );
  const subtotal =
    items.reduce(
      (s, i) => s + Math.round(i.precioEsperado * 100) * i.cantidad,
      0
    ) / 100;
  if (loading || !usuario) return <p className="p-6">Cargando sesión…</p>;
  if (!permitido)
    return (
      <p className="p-6">
        Solo mesero y administrador pueden registrar consumos.
      </p>
    );
  return (
    <AppShell
      usuario={usuario}
      onLogout={logout}
      titulo="Consumos de empleados"
      activoId="consumos-empleados"
    >
      <div className="mx-auto max-w-6xl space-y-4 p-4 text-gray-900">
        <ErrorVisible texto={error} />
        <AvisoExito texto={aviso} />
        <form
          className="grid grid-cols-1 gap-6 lg:grid-cols-3"
          onSubmit={e => {
            e.preventDefault();
            if (!items.length) {
              setError('Agregue al menos un producto');
              return;
            }
            void ejecutar(async () => {
              await enviar('/api/consumos-empleados', {
                empleadoId,
                tipoOrden,
                items: items.map(i => ({
                  ...i,
                  nivelPicante: i.nivelPicante || undefined
                })),
                observaciones
              });
              setItems([]);
              setObservaciones('');
              setAviso(
                'Consumo entregado y cargado a la cuenta del empleado. Puede solicitar su comprobante desde el registro.'
              );
              await cargar();
            });
          }}
        >
          <div className={`${tarjeta} lg:col-span-2`}>
            <h2 className="text-lg font-bold">Nuevo consumo a cuenta</h2>
            <label className="block">
              Empleado beneficiario
              <select
                className={campo}
                value={empleadoId}
                required
                onChange={e => setEmpleadoId(e.target.value)}
              >
                <option value="">Seleccione un empleado activo</option>
                {empleados.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend className="mb-1">Consumo</legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['local', 'En el local'],
                    ['para_llevar', 'Para llevar']
                  ] as const
                ).map(([valor, texto]) => (
                  <button
                    key={valor}
                    type="button"
                    aria-pressed={tipoOrden === valor}
                    onClick={() => setTipoOrden(valor)}
                    className={segmento}
                  >
                    {tipoOrden === valor && '✓ '}
                    {texto}
                  </button>
                ))}
              </div>
            </fieldset>
            <GridProductos
              productos={productos}
              precio={p => Number(p.precioEmpleado)}
              onAgregar={p => setItems(agregarLinea(items, p))}
            />
          </div>
          <div className={`${tarjeta} self-start`}>
            <h2 className="text-lg font-bold">Carrito</h2>
            {items.length === 0 && (
              <p className="py-6 text-center text-slate-600">
                Toque un producto para agregarlo.
              </p>
            )}
            {items.map(i => {
              const p = productos.find(p => p.id === i.productoId)!;
              return (
                <div
                  key={i.productoId}
                  className="space-y-2 border-t border-slate-100 pt-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{p.nombre}</span>
                    <span className="font-semibold tabular-nums">
                      {dinero(
                        (Math.round(i.precioEsperado * 100) * i.cantidad) / 100
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Quitar una unidad de ${p.nombre}`}
                      className={`${botonSecundario} min-w-11 px-0 text-lg`}
                      onClick={() =>
                        setItems(cambiarCantidad(items, i.productoId, -1))
                      }
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-bold tabular-nums">
                      {i.cantidad}
                    </span>
                    <button
                      type="button"
                      aria-label={`Agregar una unidad de ${p.nombre}`}
                      className={`${botonSecundario} min-w-11 px-0 text-lg`}
                      onClick={() =>
                        setItems(cambiarCantidad(items, i.productoId, 1))
                      }
                    >
                      +
                    </button>
                  </div>
                  {esCategoriaCombo(p.categoria) && (
                    <label className="block text-sm">
                      Salsa Louisiana
                      <select
                        required
                        className={campo}
                        value={i.nivelPicante}
                        onChange={e =>
                          setItems(
                            items.map(item =>
                              item.productoId === i.productoId
                                ? { ...item, nivelPicante: e.target.value }
                                : item
                            )
                          )
                        }
                      >
                        <option value="">Seleccione nivel de picante</option>
                        {NIVELES_PICANTE.map(n => (
                          <option key={n.value} value={n.value}>
                            {n.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              );
            })}
            <div className="space-y-1 border-t border-slate-200 pt-3">
              <p className="flex justify-between text-sm">
                <span>Productos</span>
                <span className="tabular-nums">{dinero(subtotal)}</span>
              </p>
              <p className="flex justify-between text-sm">
                <span>Envases ($1,25 por combo para llevar)</span>
                <span className="tabular-nums">{dinero(recargo)}</span>
              </p>
              <p className="flex justify-between text-xl font-bold">
                <span>Total</span>
                <span className="tabular-nums">
                  {dinero(subtotal + recargo)}
                </span>
              </p>
            </div>
            <details open={observaciones.length > 0}>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-slate-700">
                Agregar observación
              </summary>
              <textarea
                aria-label="Observaciones"
                className={campo}
                value={observaciones}
                onChange={e => setObservaciones(e.target.value)}
              />
            </details>
            <button
              className={`${boton} w-full`}
              disabled={ocupado || !items.length}
            >
              Confirmar entrega y cargo
            </button>
            <p className="text-sm text-slate-600">
              Carga a la cuenta del empleado productos ya entregados, a precio
              de empleado.
            </p>
          </div>
        </form>
        <section className={tarjeta}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold">Consumos registrados</h2>
            <button
              className={botonSecundario}
              disabled={ocupado}
              onClick={() => ejecutar(cargar)}
            >
              Actualizar
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Período"
              className="grid grid-cols-3 gap-2"
            >
              {(
                [
                  ['hoy', 'Hoy'],
                  ['7', '7 días'],
                  ['30', '30 días']
                ] as const
              ).map(([valor, texto]) => (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={periodo === valor}
                  onClick={() => setPeriodo(valor)}
                  className={segmento}
                >
                  {periodo === valor && '✓ '}
                  {texto}
                </button>
              ))}
            </div>
            <select
              aria-label="Filtrar por empleado"
              className={`${campo} sm:w-auto`}
              value={filtroEmpleado}
              onChange={e => setFiltroEmpleado(e.target.value)}
            >
              <option value="">Todos los empleados</option>
              {empleados.map(e => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </div>
          {pendientesFuera > 0 && (
            <p
              role="status"
              className="rounded-lg bg-amber-50 p-3 text-amber-900"
            >
              Hay {pendientesFuera}{' '}
              {pendientesFuera === 1 ? 'consumo' : 'consumos'} por regularizar
              fuera de este filtro. Cambie el período o el empleado para verlos.
            </p>
          )}
          {visibles.length === 0 && (
            <p className="py-3 text-slate-600">Sin consumos en este período.</p>
          )}
          {visibles.map(c => (
            <ConsumoRegistrado
              key={`${c.id}-${c.printRevision}`}
              consumo={c}
              empleados={empleados}
              admin={usuario.rol === 'admin'}
              ocupado={ocupado}
              error={error}
              limpiarError={() => setError('')}
              periodo={periodo}
              accion={(ruta, cuerpo) =>
                ejecutar(async () => {
                  try {
                    const resultado = await enviar<{
                      impresionError?: string | null;
                      impresionEnCola?: boolean;
                      impresionEnviada?: boolean;
                    }>(`/api/consumos-empleados/${c.id}/${ruta}`, cuerpo);
                    if (ruta === 'imprimir') {
                      if (resultado.impresionError)
                        throw new Error(resultado.impresionError);
                      setAviso(
                        resultado.impresionEnCola
                          ? 'Comprobante en cola; revise el estado de la impresora.'
                          : resultado.impresionEnviada
                            ? 'Comprobante enviado a la impresora.'
                            : 'Comprobante guardado. No hay impresión confirmada; revise la configuración de impresoras.'
                      );
                    } else setAviso('Operación confirmada.');
                  } catch (e) {
                    if (ruta === 'imprimir')
                      throw new Error(
                        `El consumo sigue registrado. No se pudo confirmar la impresión del comprobante: ${e instanceof Error ? e.message : 'Error de conexión'}. Reintente desde este mismo registro.`
                      );
                    throw e;
                  }
                  await cargar();
                })
              }
            />
          ))}
        </section>
      </div>
    </AppShell>
  );
}
type Paso = 'anular' | 'devolucion' | 'reasignar';
const hora = (iso: string, periodo: Periodo) =>
  new Date(iso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    hour: '2-digit',
    minute: '2-digit',
    ...(periodo === 'hoy' ? {} : { day: '2-digit', month: '2-digit' })
  });
function ConsumoRegistrado({
  consumo: c,
  admin,
  empleados,
  ocupado,
  error,
  limpiarError,
  periodo,
  accion
}: {
  consumo: Consumo;
  admin: boolean;
  empleados: Empleado[];
  ocupado: boolean;
  error: string;
  limpiarError: () => void;
  periodo: Periodo;
  accion: (ruta: string, cuerpo: Record<string, unknown>) => Promise<boolean>;
}) {
  const [abierto, setAbierto] = useState(false);
  const [paso, setPaso] = useState<Paso | null>(null);
  const [razon, setRazon] = useState('');
  const [reponerStock, setReponerStock] = useState(false);
  const [nuevoEmpleadoId, setNuevoEmpleadoId] = useState('');
  const [devoluciones, setDevoluciones] = useState<
    Record<
      string,
      { cantidad: string; reponerStock: boolean; devolverEnvase: boolean }
    >
  >({});
  const nombre =
    c.empleadoNombre ??
    c.empleado?.nombre ??
    empleados.find(e => e.id === c.empleadoId)?.nombre ??
    'el empleado';
  const estado = estadoConsumo(c);
  const ref = refCorta(c.id, c.numeroDiario);
  const puedeCorregir =
    admin && !c.anulada && !['cancelada', 'rechazada'].includes(c.estado);
  const cerrar = () => {
    setAbierto(false);
    setPaso(null);
  };
  const cuerpos: Record<Paso, [string, Record<string, unknown>]> = {
    anular: ['anular', { razon, reponerStock }],
    devolucion: [
      'corregir',
      {
        razon,
        items: Object.entries(devoluciones)
          .filter(([, d]) => Number(d.cantidad) > 0)
          .map(([itemId, d]) => ({
            itemId,
            ...d,
            cantidad: Number(d.cantidad)
          }))
      }
    ],
    reasignar: ['corregir', { razon, nuevoEmpleadoId }]
  };
  const resumen: Record<Paso, string> = {
    anular: `Se anula el consumo completo de ${dinero(c.total)}. Se conserva su historial.`,
    devolucion: `Se abonarán ${dinero(montoDevolucion(c.items, devoluciones))}${
      Object.values(devoluciones).some(
        d => Number(d.cantidad) > 0 && d.devolverEnvase
      )
        ? ', más el envase de las unidades marcadas,'
        : ''
    } a ${nombre}.`,
    reasignar: `Se moverá el cargo de ${dinero(c.total)} de ${nombre} a ${
      empleados.find(e => e.id === nuevoEmpleadoId)?.nombre ??
      'el empleado seleccionado'
    }.`
  };
  const confirmar = async (p: Paso) => {
    if (await accion(...cuerpos[p])) cerrar();
  };
  const etiquetaCheck = 'flex min-h-11 items-center gap-2';
  return (
    <article className="border-t border-slate-100 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm tabular-nums text-slate-600">
          {hora(c.createdAt, periodo)}
        </span>
        <span className="font-semibold" title={c.id}>
          {ref}
        </span>
        <span className="min-w-0 flex-1">{nombre}</span>
        <span className="font-semibold tabular-nums">{dinero(c.total)}</span>
        <span
          className={`rounded px-2 py-0.5 text-xs font-medium ${estado.clase}`}
        >
          {estado.texto}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-slate-700">
            {c.items.length} {c.items.length === 1 ? 'producto' : 'productos'}
          </summary>
          {c.items.map(i => (
            <p key={i.id}>
              {i.cantidad} × {i.nombreProducto ?? i.producto?.nombre} ·{' '}
              {dinero(i.precioUnitario)}
            </p>
          ))}
        </details>
        <div className="flex gap-2">
          <button
            className={botonSecundario}
            disabled={ocupado}
            onClick={() => accion('imprimir', {})}
          >
            Imprimir
          </button>
          {puedeCorregir && (
            <button
              className={botonSecundario}
              disabled={ocupado}
              onClick={() => {
                limpiarError(); // el error de la página no es de esta operación
                setAbierto(true);
              }}
            >
              Corregir…
            </button>
          )}
        </div>
      </div>
      {abierto && (
        <ModalFormulario titulo={`Corregir consumo ${ref}`} onCerrar={cerrar}>
          <div className="space-y-4">
            <ErrorVisible texto={error} />
            {paso ? (
              <>
                <p>{resumen[paso]}</p>
                <p className="text-sm text-slate-600">Motivo: {razon}</p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    ref={el => el?.focus()}
                    className={botonSecundario}
                    onClick={() => setPaso(null)}
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    className={paso === 'devolucion' ? boton : botonPeligro}
                    disabled={ocupado}
                    onClick={() => confirmar(paso)}
                  >
                    Confirmar
                  </button>
                </div>
              </>
            ) : (
              <>
                <label className="block">
                  Motivo obligatorio
                  <input
                    data-autofocus
                    minLength={3}
                    className={campo}
                    value={razon}
                    onChange={e => setRazon(e.target.value)}
                  />
                </label>
                {c.estado !== 'entregada' && (
                  <>
                    <p className="text-sm">
                      Antecedente sin regularizar: revise sus incidencias en la
                      regularización administrativa. La anulación conserva su
                      evidencia histórica.
                    </p>
                    <label className={etiquetaCheck}>
                      <input
                        type="checkbox"
                        checked={reponerStock}
                        onChange={e => setReponerStock(e.target.checked)}
                      />
                      Reponer stock utilizable al anular
                    </label>
                    <button
                      type="button"
                      className={botonPeligro}
                      disabled={ocupado || razon.trim().length < 3}
                      onClick={() => setPaso('anular')}
                    >
                      Anular consumo completo
                    </button>
                  </>
                )}
                {c.estado === 'entregada' && (
                  <>
                    <h3 className="font-semibold">Devolución parcial</h3>
                    <p className="text-sm">
                      Seleccione cantidades; reponer existencias y devolver
                      envase son decisiones independientes. Las devoluciones
                      anteriores se conservan en el historial.
                    </p>
                    {c.items.map(i => {
                      const d = devoluciones[i.id] ?? {
                        cantidad: '0',
                        reponerStock: false,
                        devolverEnvase: false
                      };
                      return (
                        <fieldset
                          key={i.id}
                          className="space-y-1 rounded border border-slate-200 p-2"
                        >
                          <legend>
                            {i.nombreProducto ?? i.producto?.nombre}
                          </legend>
                          <label>
                            Cantidad a devolver
                            <input
                              type="number"
                              min="0"
                              max={i.cantidad}
                              step="1"
                              className={campo}
                              value={d.cantidad}
                              onChange={e =>
                                setDevoluciones({
                                  ...devoluciones,
                                  [i.id]: { ...d, cantidad: e.target.value }
                                })
                              }
                            />
                          </label>
                          <label className={etiquetaCheck}>
                            <input
                              type="checkbox"
                              checked={d.reponerStock}
                              onChange={e =>
                                setDevoluciones({
                                  ...devoluciones,
                                  [i.id]: {
                                    ...d,
                                    reponerStock: e.target.checked
                                  }
                                })
                              }
                            />
                            Reponer stock utilizable
                          </label>
                          <label className={etiquetaCheck}>
                            <input
                              type="checkbox"
                              checked={d.devolverEnvase}
                              onChange={e =>
                                setDevoluciones({
                                  ...devoluciones,
                                  [i.id]: {
                                    ...d,
                                    devolverEnvase: e.target.checked
                                  }
                                })
                              }
                            />
                            Abonar también el envase no utilizado
                          </label>
                        </fieldset>
                      );
                    })}
                    <button
                      type="button"
                      className={boton}
                      disabled={
                        ocupado ||
                        razon.trim().length < 3 ||
                        !Object.values(devoluciones).some(
                          d => Number(d.cantidad) > 0
                        )
                      }
                      onClick={() => setPaso('devolucion')}
                    >
                      Confirmar devolución parcial
                    </button>
                    <h3 className="font-semibold">Beneficiario incorrecto</h3>
                    <label className="block">
                      Reasignar cargo a
                      <select
                        className={campo}
                        value={nuevoEmpleadoId}
                        onChange={e => setNuevoEmpleadoId(e.target.value)}
                      >
                        <option value="">
                          Seleccione beneficiario correcto
                        </option>
                        {empleados
                          .filter(e => e.id !== c.empleadoId)
                          .map(e => (
                            <option key={e.id} value={e.id}>
                              {e.nombre}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className={botonPeligro}
                      disabled={
                        ocupado || !nuevoEmpleadoId || razon.trim().length < 3
                      }
                      onClick={() => setPaso('reasignar')}
                    >
                      Confirmar reasignación
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </ModalFormulario>
      )}
    </article>
  );
}
