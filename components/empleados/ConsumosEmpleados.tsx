'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import AppShell from '@/components/shell/AppShell';
import RegularizacionConsumos from './RegularizacionConsumos';
import {
  calcularRecargoEnvases,
  esCategoriaCombo,
  NIVELES_PICANTE
} from '@/types/orden';
import {
  boton,
  campo,
  tarjeta,
  dinero,
  fecha,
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
type Linea = {
  productoId: string;
  cantidad: number;
  nivelPicante: string;
  precioEsperado: number;
};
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
  const ejecutar = async (f: () => Promise<void>) => {
    setOcupado(true);
    setError('');
    setAviso('');
    try {
      await f();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Error de conexión. Reintente la misma operación.'
      );
    } finally {
      setOcupado(false);
    }
  };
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
      <div className="mx-auto max-w-4xl space-y-4 p-4 text-gray-900">
        <ErrorVisible texto={error} />
        <AvisoExito texto={aviso} />
        <form
          className={tarjeta}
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
          <h2 className="text-lg font-bold">Nuevo consumo a cuenta</h2>
          <p>
            Confirmar registra productos ya entregados y carga el total a la
            cuenta del beneficiario. Los precios especiales son fijos y no se
            editan aquí.
          </p>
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
          <label className="block">
            Consumo
            <select
              className={campo}
              value={tipoOrden}
              onChange={e =>
                setTipoOrden(e.target.value as 'local' | 'para_llevar')
              }
            >
              <option value="local">En el local</option>
              <option value="para_llevar">Para llevar</option>
            </select>
          </label>
          <label className="block">
            Agregar producto
            <select
              className={campo}
              value=""
              onChange={e => {
                const p = productos.find(p => p.id === e.target.value);
                if (p)
                  setItems([
                    ...items,
                    {
                      productoId: p.id,
                      cantidad: 1,
                      precioEsperado: Number(p.precioEmpleado),
                      nivelPicante: ''
                    }
                  ]);
              }}
            >
              <option value="">Seleccione un producto habilitado</option>
              {productos.map(p => (
                <option key={p.id} value={p.id}>
                  {p.nombre} · {dinero(p.precioEmpleado)}
                </option>
              ))}
            </select>
          </label>
          {items.map((i, indice) => {
            const p = productos.find(p => p.id === i.productoId)!;
            return (
              <fieldset key={indice} className="rounded border p-3 space-y-2">
                <legend>
                  {p.nombre} · {dinero(i.precioEsperado)}
                </legend>
                <label className="block">
                  Cantidad
                  <input
                    className={campo}
                    required
                    type="number"
                    min="1"
                    step="1"
                    value={i.cantidad}
                    onChange={e =>
                      setItems(
                        items.map((item, idx) =>
                          idx === indice
                            ? { ...item, cantidad: Number(e.target.value) }
                            : item
                        )
                      )
                    }
                  />
                </label>
                {esCategoriaCombo(p.categoria) && (
                  <label className="block">
                    Salsa Louisiana
                    <select
                      required
                      className={campo}
                      value={i.nivelPicante}
                      onChange={e =>
                        setItems(
                          items.map((item, idx) =>
                            idx === indice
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
                <button
                  type="button"
                  className="p-2 text-red-700 underline"
                  onClick={() =>
                    setItems(items.filter((_, idx) => idx !== indice))
                  }
                >
                  Quitar {p.nombre}
                </button>
              </fieldset>
            );
          })}
          <p>
            Productos: {dinero(subtotal)} · Envases: {dinero(recargo)} ($1,25
            por unidad de combo para llevar)
          </p>
          <p className="text-xl font-bold">
            Total: {dinero(subtotal + recargo)}
          </p>
          <label className="block">
            Observaciones
            <textarea
              className={campo}
              value={observaciones}
              onChange={e => setObservaciones(e.target.value)}
            />
          </label>
          <button className={boton} disabled={ocupado || !items.length}>
            Confirmar entrega y cargo
          </button>
        </form>
        <section className={tarjeta}>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-bold">Consumos registrados</h2>
            <button
              className={boton}
              disabled={ocupado}
              onClick={() => ejecutar(cargar)}
            >
              Actualizar
            </button>
          </div>
          {consumos.map(c => (
            <ConsumoRegistrado
              key={`${c.id}-${c.printRevision}`}
              consumo={c}
              empleados={empleados}
              admin={usuario.rol === 'admin'}
              ocupado={ocupado}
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
        {usuario.rol === 'admin' && (
          <RegularizacionConsumos actualizar={cargar} />
        )}
      </div>
    </AppShell>
  );
}
function ConsumoRegistrado({
  consumo: c,
  admin,
  empleados,
  ocupado,
  accion
}: {
  consumo: Consumo;
  admin: boolean;
  empleados: Empleado[];
  ocupado: boolean;
  accion: (ruta: string, cuerpo: Record<string, unknown>) => Promise<void>;
}) {
  const [razon, setRazon] = useState('');
  const [reponerStock, setReponerStock] = useState(false);
  const [nuevoEmpleadoId, setNuevoEmpleadoId] = useState('');
  const [devoluciones, setDevoluciones] = useState<
    Record<
      string,
      { cantidad: string; reponerStock: boolean; devolverEnvase: boolean }
    >
  >({});
  return (
    <article className="border-t pt-4 space-y-2">
      <p className="font-bold">
        {c.empleadoNombre ??
          c.empleado?.nombre ??
          empleados.find(e => e.id === c.empleadoId)?.nombre}{' '}
        · Importe original: {dinero(c.total)}
        {c.anulada ? ' · Anulado' : ''}
      </p>
      <p className="text-sm">
        {fecha(c.createdAt)} · Ref. {c.numeroDiario ?? c.id}
      </p>
      {c.items.map(i => (
        <p key={i.id}>
          {i.cantidad} × {i.nombreProducto ?? i.producto?.nombre} ·{' '}
          {dinero(i.precioUnitario)}
        </p>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          className={boton}
          disabled={ocupado}
          onClick={() => accion('imprimir', {})}
        >
          Imprimir comprobante
        </button>
      </div>
      {admin &&
        !c.anulada &&
        !['cancelada', 'rechazada'].includes(c.estado) && (
          <details className="rounded border p-3">
            <summary>Corrección administrativa</summary>
            <label className="block my-2">
              Motivo obligatorio
              <input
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
                <label className="flex gap-2 my-2">
                  <input
                    type="checkbox"
                    checked={reponerStock}
                    onChange={e => setReponerStock(e.target.checked)}
                  />
                  Reponer stock utilizable al anular
                </label>
                <button
                  className={boton}
                  disabled={ocupado || razon.trim().length < 3}
                  onClick={() => {
                    if (
                      window.confirm(
                        '¿Anular este consumo conservando su historial y registrando el ajuste correspondiente?'
                      )
                    )
                      void accion('anular', { razon, reponerStock });
                  }}
                >
                  Anular consumo completo
                </button>
              </>
            )}
            {c.estado === 'entregada' && (
              <>
                <h3 className="mt-4 font-semibold">Devolución parcial</h3>
                <p className="text-sm">
                  Seleccione cantidades; reponer existencias y devolver envase
                  son decisiones independientes. Las devoluciones anteriores se
                  conservan en el historial.
                </p>
                {c.items.map(i => {
                  const d = devoluciones[i.id] ?? {
                    cantidad: '0',
                    reponerStock: false,
                    devolverEnvase: false
                  };
                  return (
                    <fieldset key={i.id} className="my-2 border rounded p-2">
                      <legend>{i.nombreProducto ?? i.producto?.nombre}</legend>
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
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={d.reponerStock}
                          onChange={e =>
                            setDevoluciones({
                              ...devoluciones,
                              [i.id]: { ...d, reponerStock: e.target.checked }
                            })
                          }
                        />
                        Reponer stock utilizable
                      </label>
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={d.devolverEnvase}
                          onChange={e =>
                            setDevoluciones({
                              ...devoluciones,
                              [i.id]: { ...d, devolverEnvase: e.target.checked }
                            })
                          }
                        />
                        Abonar también el envase no utilizado
                      </label>
                    </fieldset>
                  );
                })}
                <button
                  className={boton}
                  disabled={
                    ocupado ||
                    razon.trim().length < 3 ||
                    !Object.values(devoluciones).some(
                      d => Number(d.cantidad) > 0
                    )
                  }
                  onClick={() => {
                    if (
                      window.confirm(
                        '¿Confirmar esta devolución parcial y su abono a la cuenta?'
                      )
                    )
                      void accion('corregir', {
                        razon,
                        items: Object.entries(devoluciones)
                          .filter(([, d]) => Number(d.cantidad) > 0)
                          .map(([itemId, d]) => ({
                            itemId,
                            ...d,
                            cantidad: Number(d.cantidad)
                          }))
                      });
                  }}
                >
                  Confirmar devolución parcial
                </button>
                <h3 className="mt-4 font-semibold">Beneficiario incorrecto</h3>
                <label className="block">
                  Reasignar cargo a
                  <select
                    className={campo}
                    value={nuevoEmpleadoId}
                    onChange={e => setNuevoEmpleadoId(e.target.value)}
                  >
                    <option value="">Seleccione beneficiario correcto</option>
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
                  className={boton}
                  disabled={
                    ocupado || !nuevoEmpleadoId || razon.trim().length < 3
                  }
                  onClick={() => {
                    if (
                      window.confirm(
                        '¿Transferir el cargo al empleado seleccionado conservando el historial de ambas cuentas?'
                      )
                    )
                      void accion('corregir', { razon, nuevoEmpleadoId });
                  }}
                >
                  Confirmar reasignación
                </button>
              </>
            )}
          </details>
        )}
    </article>
  );
}
