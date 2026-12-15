'use client';
import { FormEvent, useEffect, useId, useState } from 'react';
import { useAuth } from '@/lib/auth';
import {
  CATEGORIA_ADELANTO,
  METODO_RETIRO_TRANSFERENCIA,
  MONTO_MAXIMO_RETIRO
} from '@/types/retiro';
import AppShell from '@/components/shell/AppShell';
import ModalFormulario from '@/components/admin/ModalFormulario';
import {
  boton,
  botonSecundario,
  botonPeligro,
  campo,
  tarjeta,
  dinero,
  fecha,
  leer,
  useEnviar,
  ErrorVisible,
  AvisoExito
} from './ui';
import RegularizacionConsumos from './RegularizacionConsumos';
import { resumenEmpleados } from './resumen';
import { enRango, etiquetaMovimiento, refCorta } from './etiquetas';

type Empleado = {
  id: string;
  nombre: string;
  activo: boolean;
  cuentaActivadaAt: string | null;
  saldo: number;
};
type EmpleadoResumen = Empleado & {
  pendiente: number;
  saldoAFavor: number;
  ultimaLiquidacion: { id: string; createdAt: string } | null;
  consumosPendientes: number;
  enNomina: boolean;
};
type Movimiento = {
  id: string;
  tipo: string;
  monto: number;
  liquidacionId?: string;
  createdAt: string;
  motivo: string | null;
  orden?: {
    id: string;
    numeroDiario: number | null;
    items: {
      id: string;
      nombreProducto: string | null;
      cantidad: number;
      precioUnitario: number;
      subtotal: number;
    }[];
  } | null;
  retiro?: {
    id: string;
    motivo: string;
    monto: number;
    createdAt: string;
  } | null;
};
type Liquidacion = {
  id: string;
  montoAplicado: number;
  fechaDescuento: string;
  saldoAnterior: number;
  saldoPosterior: number;
  snapshot: {
    saldoArrastrado?: number;
    empleado: { nombre: string };
    autor: { nombre: string };
    liquidacionAnteriorId: string | null;
    movimientos: Movimiento[];
  };
  movimientos?: Movimiento[];
  revertidaAt?: string | null;
};
type AperturaGuardada = {
  razon: string;
  fecha: string;
  autor: { nombre: string };
  limitacion: string;
  detalle: {
    retiroId: string;
    fecha: string;
    estado: string;
    montoOriginal: number;
    descontadoAnteriormente: number;
    pendiente: number;
  }[];
};
type Cuenta = {
  empleado: Empleado;
  revision: number;
  saldo: number;
  pendiente: number;
  saldoAFavor: number;
  movimientos: Movimiento[];
  liquidaciones: Liquidacion[];
  pendientes: { id: string; total: number; estado: string }[];
  adelantos?: {
    id: string;
    monto: number;
    estado: string;
    createdAt: string;
    updatedAt: string;
    motivo: string;
  }[];
  apertura?: AperturaGuardada;
  page: number;
};

export default function CuentasEmpleados({
  admin = false
}: {
  admin?: boolean;
}) {
  const { usuario, loading, logout } = useAuth(admin ? 'admin' : undefined);
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [huerfanos, setHuerfanos] = useState<
    {
      id: string;
      monto: number;
      estado: string;
      createdAt: string;
      beneficiarioNombre: string | null;
    }[]
  >([]);
  const [aviso, setAviso] = useState('');
  const [seleccionado, setSeleccionado] = useState('');
  // Cada cuenta se abre con el historial sin filtrar y en la primera pestaña.
  const abrirCuenta = (id: string) => {
    setSeleccionado(id);
    setCuenta(null);
    setDesde('');
    setHasta('');
    setPestana('movimientos');
  };
  const [cuenta, setCuenta] = useState<Cuenta | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [pestana, setPestana] = useState<'movimientos' | 'descuentos'>(
    'movimientos'
  );
  const enviar = useEnviar();
  const empleadoId = admin ? seleccionado : usuario?.id;
  const base = `/api/empleados/${empleadoId}`;
  const cargar = async () => {
    if (empleadoId) setCuenta(await leer<Cuenta>(`${base}/cuenta`));
  };
  const cargarLista = () =>
    leer<{
      empleados: EmpleadoResumen[];
      adelantosSinBeneficiario?: typeof huerfanos;
    }>('/api/empleados/cuentas').then(d => {
      setEmpleados(d.empleados);
      setHuerfanos(d.adelantosSinBeneficiario ?? []);
    });
  const actualizar = async () => {
    await cargar();
    await cargarLista();
  };
  useEffect(() => {
    if (loading || !usuario || !admin || usuario.rol !== 'admin') return;
    cargarLista().catch(e => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cargarLista solo usa setters estables
  }, [admin, loading, usuario]);
  useEffect(() => {
    if (loading || !empleadoId) return;
    let vigente = true;
    leer<Cuenta>(`/api/empleados/${empleadoId}/cuenta`)
      .then(d => {
        if (vigente) {
          setCuenta(d);
          setError('');
        }
      })
      .catch(e => {
        if (vigente) setError(e.message);
      });
    return () => {
      vigente = false;
    };
  }, [empleadoId, loading]);
  const resumen = resumenEmpleados(empleados);
  const movimientosVisibles =
    cuenta?.movimientos.filter(m => enRango(m.createdAt, desde, hasta)) ?? [];
  const descuentosVisibles =
    cuenta?.liquidaciones.filter(l =>
      enRango(l.fechaDescuento, desde, hasta)
    ) ?? [];
  const pestanas = [
    { id: 'movimientos', texto: 'Movimientos' },
    { id: 'descuentos', texto: `Descuentos (${descuentosVisibles.length})` }
  ] as const;
  const teclaPestana = (e: React.KeyboardEvent) => {
    const i = pestanas.findIndex(t => t.id === pestana);
    const destino =
      e.key === 'ArrowRight'
        ? i + 1
        : e.key === 'ArrowLeft'
          ? i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? pestanas.length - 1
              : null;
    if (destino === null) return;
    e.preventDefault();
    const nueva = pestanas[(destino + pestanas.length) % pestanas.length].id;
    setPestana(nueva);
    document.getElementById(`pestana-${nueva}`)?.focus();
  };
  const ejecutar = async (accion: () => Promise<void>) => {
    setOcupado(true);
    setError('');
    try {
      await accion();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Error de conexión. Reintente la misma operación.'
      );
      if (e instanceof Error && e.message.includes('cuenta cambió'))
        await cargar().catch(() => undefined);
    } finally {
      setOcupado(false);
    }
  };
  if (loading || !usuario) return <p className="p-6">Cargando sesión…</p>;
  if (admin && usuario.rol !== 'admin')
    return <p className="p-6">Acceso reservado al administrador.</p>;
  return (
    <AppShell
      usuario={usuario}
      onLogout={logout}
      titulo={admin ? 'Cuentas de empleados' : 'Mis descuentos'}
      activoId={admin ? 'cuentas-empleados' : 'mis-descuentos'}
    >
      <div className="mx-auto max-w-4xl space-y-4 p-4 text-gray-900">
        <ErrorVisible texto={error} />
        <AvisoExito texto={aviso} />
        {admin && seleccionado && (
          <div>
            <button
              type="button"
              className={botonSecundario}
              onClick={() => abrirCuenta('')}
              disabled={ocupado}
            >
              ← Todos los empleados
            </button>
          </div>
        )}
        {admin && !seleccionado && (
          <section className={tarjeta}>
            <h2 id="tabla-empleados" className="font-bold">
              Empleados
            </h2>
            <p className="text-sm text-slate-600">
              Total pendiente:{' '}
              <span className="font-semibold tabular-nums">
                {dinero(resumen.totalPendiente)}
              </span>{' '}
              · {resumen.conSaldo}{' '}
              {resumen.conSaldo === 1 ? 'empleado' : 'empleados'} con saldo
            </p>
            <div
              role="region"
              tabIndex={0}
              aria-labelledby="tabla-empleados"
              className="overflow-x-auto"
            >
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-slate-600">
                  <tr>
                    <th scope="col" className="py-2 font-medium">
                      Empleado
                    </th>
                    <th scope="col" className="text-right font-medium">
                      Pendiente
                    </th>
                    <th scope="col" className="text-right font-medium">
                      A favor
                    </th>
                    <th scope="col" className="pl-4 font-medium">
                      Último descuento
                    </th>
                    <th scope="col" className="text-right font-medium">
                      Por regularizar
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {resumen.filas.map(e => (
                    <tr key={e.id}>
                      <th scope="row" className="text-left font-normal">
                        <button
                          type="button"
                          className="flex min-h-11 w-full items-center gap-2 text-left font-semibold"
                          onClick={() => abrirCuenta(e.id)}
                        >
                          {e.nombre}
                          {!e.activo ? (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                              Inactivo
                            </span>
                          ) : (
                            !e.cuentaActivadaAt && (
                              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                                Sin activar
                              </span>
                            )
                          )}
                        </button>
                      </th>
                      <td
                        className={`text-right ${e.pendiente > 0 ? 'font-semibold' : 'text-slate-400'}`}
                      >
                        {dinero(e.pendiente)}
                      </td>
                      <td
                        className={`text-right ${e.saldoAFavor > 0 ? '' : 'text-slate-400'}`}
                      >
                        {dinero(e.saldoAFavor)}
                      </td>
                      <td className="pl-4">
                        {e.ultimaLiquidacion
                          ? fecha(e.ultimaLiquidacion.createdAt)
                          : '—'}
                      </td>
                      <td className="text-right">
                        {e.consumosPendientes > 0 ? e.consumosPendientes : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {admin && !seleccionado && huerfanos.length > 0 && (
          <details className={tarjeta}>
            <summary>
              Adelantos sin beneficiario identificado: requieren revisión (
              {huerfanos.length})
            </summary>
            <p>
              No se asignan automáticamente por parecido de nombre ni se
              importan como deuda de otro empleado.
            </p>
            {huerfanos.map(a => (
              <p key={a.id}>
                {fecha(a.createdAt)} · {dinero(a.monto)} · {a.estado} ·{' '}
                {a.beneficiarioNombre ?? 'Sin nombre'} · Ref.{' '}
                <span title={a.id}>{refCorta(a.id)}</span>
              </p>
            ))}
          </details>
        )}
        {admin && !seleccionado && (
          <RegularizacionConsumos actualizar={cargarLista} />
        )}
        {cuenta && (
          <>
            <section className={tarjeta}>
              <h2 className="text-xl font-bold">{cuenta.empleado.nombre}</h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-slate-600">
                    Pendiente de descuento
                  </p>
                  <p
                    className={`text-3xl font-bold tabular-nums ${cuenta.pendiente > 0 ? 'text-red-700' : ''}`}
                  >
                    {dinero(cuenta.pendiente)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-slate-600">Saldo a favor</p>
                  <p
                    className={`text-3xl font-bold tabular-nums ${cuenta.saldoAFavor > 0 ? 'text-green-700' : 'text-slate-400'}`}
                  >
                    {dinero(cuenta.saldoAFavor)}
                  </p>
                </div>
              </div>
              {!cuenta.empleado.cuentaActivadaAt && (
                <p className="font-semibold text-amber-800">
                  Cuenta pendiente de revisión y activación por el
                  administrador.
                </p>
              )}
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-slate-700">
                  ¿Cómo se calcula?
                </summary>
                <p className="text-sm text-slate-600">
                  Incluye el arrastre de períodos anteriores. Los filtros solo
                  afectan el historial. Los consumos confirmados se incorporan
                  al saldo; los antecedentes con incidencias requieren
                  regularización administrativa.
                </p>
              </details>
            </section>
            {admin && !cuenta.empleado.cuentaActivadaAt && (
              <Apertura
                cuenta={cuenta}
                ocupado={ocupado}
                confirmar={cuerpo =>
                  ejecutar(async () => {
                    await enviar(`${base}/activar`, cuerpo);
                    await actualizar();
                  })
                }
              />
            )}
            {admin &&
              cuenta.empleado.cuentaActivadaAt &&
              cuenta.empleado.activo && (
                <AdelantoTransferencia
                  key={cuenta.empleado.id}
                  ocupado={ocupado}
                  confirmar={async datos => {
                    let aviso = '';
                    await ejecutar(async () => {
                      const resultado = await enviar<{
                        impresionError?: string | null;
                      }>('/api/retiros', {
                        ...datos,
                        categoria: CATEGORIA_ADELANTO,
                        metodoPago: METODO_RETIRO_TRANSFERENCIA,
                        beneficiarioId: cuenta.empleado.id
                      });
                      const mensaje = 'Adelanto por transferencia registrado.';
                      aviso = resultado.impresionError
                        ? `${mensaje} ${resultado.impresionError}.`
                        : mensaje;
                      await actualizar();
                    });
                    return aviso;
                  }}
                />
              )}
            {admin &&
              cuenta.empleado.cuentaActivadaAt &&
              cuenta.pendiente > 0 &&
              empleados.find(e => e.id === empleadoId)?.enNomina && (
                <p className={tarjeta}>
                  Se descuenta al pagar la quincena en Nómina
                </p>
              )}
            {admin &&
              cuenta.empleado.cuentaActivadaAt &&
              cuenta.pendiente > 0 &&
              !empleados.find(e => e.id === empleadoId)?.enNomina && (
                <Cierre
                  key={`${empleadoId}-${cuenta.revision}`}
                  cuenta={cuenta}
                  ocupado={ocupado}
                  confirmar={cuerpo =>
                    ejecutar(async () => {
                      const resultado = await enviar<{
                        impresionError?: string;
                      }>(`${base}/liquidaciones`, cuerpo);
                      setAviso(
                        resultado.impresionError
                          ? `Descuento registrado. No se pudo imprimir: ${resultado.impresionError}`
                          : 'Descuento registrado. Puede consultar su comprobante guardado.'
                      );
                      await actualizar();
                    })
                  }
                />
              )}
            {cuenta.pendientes.length > 0 && (
              <section className={tarjeta}>
                <h2 className="font-bold text-amber-900">
                  Antecedentes por regularizar: {cuenta.pendientes.length}
                </h2>
                <p>
                  Estos documentos históricos todavía no se han conciliado.{' '}
                  {admin
                    ? 'Revise la regularización de consumos anteriores al final de la lista de empleados.'
                    : 'Solicite al administrador revisar su regularización.'}
                </p>
                {cuenta.pendientes.map(p => (
                  <p key={p.id}>
                    Ref. <span title={p.id}>{refCorta(p.id)}</span> · Importe
                    histórico: {dinero(p.total)}
                  </p>
                ))}
              </section>
            )}
            <section className={tarjeta}>
              <h2 className="font-bold">Historial de la cuenta</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  Desde
                  <input
                    type="date"
                    className={campo}
                    value={desde}
                    onChange={e => setDesde(e.target.value)}
                  />
                </label>
                <label>
                  Hasta
                  <input
                    type="date"
                    className={campo}
                    value={hasta}
                    onChange={e => setHasta(e.target.value)}
                  />
                </label>
              </div>
              <div
                role="tablist"
                aria-label="Historial de la cuenta"
                className="flex border-b border-slate-200"
                onKeyDown={teclaPestana}
              >
                {pestanas.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`pestana-${t.id}`}
                    aria-selected={pestana === t.id}
                    tabIndex={pestana === t.id ? 0 : -1}
                    onClick={() => setPestana(t.id)}
                    className="relative min-h-11 flex-none px-4 font-semibold text-slate-600 aria-selected:text-blue-700 aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-[3px] aria-selected:after:border-blue-700"
                  >
                    {t.texto}
                  </button>
                ))}
              </div>
              {pestana === 'movimientos' && (
                <div
                  role="tabpanel"
                  aria-labelledby="pestana-movimientos"
                  tabIndex={movimientosVisibles.length === 0 ? 0 : undefined}
                >
                  {movimientosVisibles.length === 0 && (
                    <p className="py-3 text-slate-600">
                      Sin movimientos en este período.
                    </p>
                  )}
                  {movimientosVisibles.map(m => {
                    const { texto, tono } = etiquetaMovimiento(m.tipo);
                    return (
                      <div
                        className="border-t border-slate-100 py-2"
                        key={m.id}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-medium ${tono === 'abono' ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-700'}`}
                          >
                            {texto}
                          </span>
                          <span className="font-semibold tabular-nums">
                            {dinero(m.monto)}
                          </span>
                        </div>
                        <p className="text-sm text-slate-600">
                          {fecha(m.createdAt)} · {m.motivo}
                        </p>
                        {m.orden && (
                          <details className="mt-2 rounded border border-slate-200 p-2 text-sm">
                            <summary>
                              Documento original · consumo{' '}
                              <span title={m.orden.id}>
                                {refCorta(m.orden.id, m.orden.numeroDiario)}
                              </span>
                            </summary>
                            <p>
                              Artículos originales; el importe de este
                              movimiento figura arriba y puede corresponder a un
                              ajuste parcial.
                            </p>
                            {m.orden.items.map(i => (
                              <p key={i.id}>
                                {i.cantidad} ×{' '}
                                {i.nombreProducto ?? 'Producto histórico'} ·{' '}
                                {dinero(i.precioUnitario)} por unidad ·{' '}
                                {dinero(i.subtotal)}
                              </p>
                            ))}
                          </details>
                        )}
                        {m.retiro && (
                          <p className="mt-2 text-sm">
                            Documento original · retiro{' '}
                            <span title={m.retiro.id}>
                              {refCorta(m.retiro.id)}
                            </span>{' '}
                            · {fecha(m.retiro.createdAt)} · {m.retiro.motivo} ·{' '}
                            {dinero(m.retiro.monto)}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {pestana === 'descuentos' && (
                <div
                  role="tabpanel"
                  aria-labelledby="pestana-descuentos"
                  tabIndex={descuentosVisibles.length === 0 ? 0 : undefined}
                >
                  {descuentosVisibles.length === 0 && (
                    <p className="py-3 text-slate-600">
                      {cuenta.liquidaciones.length === 0
                        ? 'No hay descuentos registrados.'
                        : 'Sin descuentos en este período.'}
                    </p>
                  )}
                  {descuentosVisibles.map(l => (
                    <Comprobante
                      key={l.id}
                      liquidacion={l}
                      admin={
                        admin &&
                        !cuenta.movimientos.some(
                          m =>
                            m.liquidacionId === l.id &&
                            m.tipo === 'REVERSO_LIQUIDACION'
                        )
                      }
                      base={base}
                      ocupado={ocupado}
                      error={error}
                      limpiarError={() => setError('')}
                      ejecutar={ejecutar}
                      enviar={enviar}
                      actualizar={actualizar}
                    />
                  ))}
                </div>
              )}
              {(cuenta.movimientos.length >= 50 * cuenta.page ||
                cuenta.liquidaciones.length >= 50 * cuenta.page) && (
                <button
                  className={boton}
                  disabled={ocupado}
                  onClick={() =>
                    ejecutar(async () => {
                      const siguiente = await leer<Cuenta>(
                        `${base}/cuenta?page=${cuenta.page + 1}`
                      );
                      setCuenta({
                        ...siguiente,
                        movimientos: [
                          ...cuenta.movimientos,
                          ...siguiente.movimientos
                        ],
                        liquidaciones: [
                          ...cuenta.liquidaciones,
                          ...siguiente.liquidaciones
                        ]
                      });
                    })
                  }
                >
                  Cargar más historial
                </button>
              )}
            </section>
            {!!cuenta.apertura && (
              <details className={tarjeta}>
                <summary>Revisión de apertura conservada</summary>
                <p>
                  {fecha(cuenta.apertura.fecha)} ·{' '}
                  {cuenta.apertura.autor.nombre} · {cuenta.apertura.razon}
                </p>
                {cuenta.apertura.detalle.map(a => (
                  <p key={a.retiroId}>
                    {fecha(a.fecha)} · {a.estado} · Original:{' '}
                    {dinero(a.montoOriginal)} · Recuperado antes:{' '}
                    {dinero(a.descontadoAnteriormente)} · Pendiente confirmado:{' '}
                    {dinero(a.pendiente)}
                  </p>
                ))}
                <p>{cuenta.apertura.limitacion}</p>
              </details>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function Apertura({
  cuenta,
  ocupado,
  confirmar
}: {
  cuenta: Cuenta;
  ocupado: boolean;
  confirmar: (cuerpo: Record<string, unknown>) => void;
}) {
  const [pendientes, setPendientes] = useState<Record<string, string>>({});
  const [razon, setRazon] = useState('');
  const [revisado, setRevisado] = useState(false);
  return (
    <form
      className={tarjeta}
      onSubmit={e => {
        e.preventDefault();
        confirmar({
          expectedRetiros: (cuenta.adelantos ?? []).map(a => ({
            id: a.id,
            updatedAt: a.updatedAt,
            estado: a.estado
          })),
          adelantos: (cuenta.adelantos ?? []).map(a => ({
            retiroId: a.id,
            pendiente: Number(pendientes[a.id] ?? 0)
          })),
          razon
        });
      }}
    >
      <h2 className="font-bold">Revisar y activar cuenta</h2>
      <p>
        No se presume deuda histórica. Revise cada adelanto, incluidos los ya
        descontados: deje cero si está saldado. Los anulados quedan excluidos.
      </p>
      {(cuenta.adelantos ?? []).map(a => (
        <label key={a.id} className="block border-t pt-2">
          {fecha(a.createdAt)} · {dinero(a.monto)} · {a.estado} · {a.motivo}
          <span className="block text-sm">Pendiente confirmado ($)</span>
          <input
            aria-label={`Pendiente del adelanto ${a.id}`}
            className={campo}
            type="number"
            min="0"
            max={Number(a.monto)}
            step="0.01"
            disabled={a.estado === 'anulado'}
            value={pendientes[a.id] ?? '0'}
            onChange={e => {
              setRevisado(false);
              setPendientes({ ...pendientes, [a.id]: e.target.value });
            }}
            required
          />
        </label>
      ))}
      <p className="text-sm">
        Anular después un adelanto parcialmente recuperado solo revierte su
        pendiente importado. Una devolución de lo recuperado antes requiere
        revisión administrativa documentada.
      </p>
      <label className="block">
        Motivo de la revisión
        <textarea
          required
          className={campo}
          value={razon}
          onChange={e => setRazon(e.target.value)}
        />
      </label>
      <label className="flex gap-2">
        <input
          required
          type="checkbox"
          checked={revisado}
          onChange={e => setRevisado(e.target.checked)}
        />
        Revisé todos los registros y confirmo los pendientes, incluso si todos
        son cero.
      </label>
      <button className={boton} disabled={ocupado || !revisado}>
        Confirmar apertura y activar
      </button>
    </form>
  );
}
function AdelantoTransferencia({
  ocupado,
  confirmar
}: {
  ocupado: boolean;
  confirmar: (datos: { monto: number; motivo: string }) => Promise<string>;
}) {
  const id = useId();
  const [confirmado, setConfirmado] = useState(false);
  const [aviso, setAviso] = useState('');

  const guardar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (ocupado) return;

    const formulario = evento.currentTarget;
    const datos = new FormData(formulario);
    setAviso('');
    const mensaje = await confirmar({
      monto: Number(datos.get('monto')),
      motivo: String(datos.get('motivo')).trim()
    });
    if (mensaje) {
      formulario.reset();
      setConfirmado(false);
      setAviso(mensaje);
    }
  };

  return (
    <form
      aria-labelledby={id}
      aria-busy={ocupado}
      onSubmit={guardar}
      className={tarjeta}
    >
      <h2 id={id} className="font-bold">
        Registrar adelanto por transferencia
      </h2>
      <div>
        <label htmlFor={`${id}-monto`}>Monto transferido ($) *</label>
        <input
          id={`${id}-monto`}
          name="monto"
          required
          type="number"
          inputMode="decimal"
          min="0.01"
          max={MONTO_MAXIMO_RETIRO}
          step="0.01"
          className={campo}
          readOnly={ocupado}
          onChange={() => setConfirmado(false)}
        />
      </div>
      <div>
        <label htmlFor={`${id}-motivo`}>Motivo *</label>
        <input
          id={`${id}-motivo`}
          name="motivo"
          required
          type="text"
          pattern=".*\S.*"
          className={campo}
          readOnly={ocupado}
          onChange={() => setConfirmado(false)}
        />
      </div>
      <div className="flex items-center gap-2">
        <input
          id={`${id}-confirmacion`}
          name="confirmacion"
          required
          type="checkbox"
          className="size-4 shrink-0 accent-blue-700"
          checked={confirmado}
          disabled={ocupado}
          onChange={e => setConfirmado(e.target.checked)}
        />
        <label
          htmlFor={`${id}-confirmacion`}
          className="flex min-h-12 cursor-pointer items-center"
        >
          Confirmo que ya hice la transferencia.
        </label>
      </div>
      <AvisoExito texto={aviso} />
      <button type="submit" className={boton} disabled={ocupado}>
        {ocupado ? 'Registrando…' : 'Registrar adelanto'}
      </button>
    </form>
  );
}

function Cierre({
  cuenta,
  ocupado,
  confirmar
}: {
  cuenta: Cuenta;
  ocupado: boolean;
  confirmar: (cuerpo: Record<string, unknown>) => void;
}) {
  const [monto, setMonto] = useState(String(cuenta.pendiente));
  const [fechaDescuento, setFecha] = useState('');
  const [revisado, setRevisado] = useState(false);
  const guardar = (e: FormEvent) => {
    e.preventDefault();
    confirmar({
      expectedRevision: cuenta.revision,
      monto: Number(monto),
      fechaDescuento
    });
  };
  return (
    <form onSubmit={guardar} className={tarjeta}>
      <h2 className="font-bold">Registrar descuento de sueldo</h2>
      <p>
        Saldo revisado: {dinero(cuenta.saldo)}. Registre únicamente lo
        efectivamente descontado; el resto se arrastra.
      </p>
      <label className="block">
        Monto descontado ($)
        <input
          required
          type="number"
          min="0.01"
          max={cuenta.pendiente}
          step="0.01"
          className={campo}
          value={monto}
          onChange={e => {
            setMonto(e.target.value);
            setRevisado(false);
          }}
        />
      </label>
      <label className="block">
        Fecha real del descuento
        <input
          required
          type="date"
          className={campo}
          value={fechaDescuento}
          onChange={e => {
            setFecha(e.target.value);
            setRevisado(false);
          }}
        />
      </label>
      <p>
        Saldo posterior previsto: {dinero(cuenta.saldo - Number(monto || 0))}
      </p>
      <label className="flex gap-2">
        <input
          required
          type="checkbox"
          checked={revisado}
          onChange={e => setRevisado(e.target.checked)}
        />
        Confirmo el saldo revisado, la fecha y el descuento{' '}
        {Number(monto) < cuenta.pendiente ? 'parcial' : 'total'} indicado.
      </label>
      <button className={boton} disabled={ocupado || !revisado}>
        Confirmar descuento
      </button>
    </form>
  );
}
function Comprobante({
  liquidacion: l,
  admin,
  base,
  ocupado,
  error,
  limpiarError,
  ejecutar,
  enviar,
  actualizar
}: {
  liquidacion: Liquidacion;
  admin: boolean;
  base: string;
  ocupado: boolean;
  error: string;
  limpiarError: () => void;
  ejecutar: (f: () => Promise<void>) => Promise<void>;
  enviar: ReturnType<typeof useEnviar>;
  actualizar: () => Promise<void>;
}) {
  const [documento, setDocumento] = useState<Liquidacion | null>(null);
  const [razon, setRazon] = useState('');
  const [revirtiendo, setRevirtiendo] = useState(false);
  return (
    <div className="border-t py-3 space-y-2">
      <p>
        {fecha(l.fechaDescuento)} · {dinero(l.montoAplicado)} · Ref.{' '}
        <span title={l.id}>{refCorta(l.id)}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className={botonSecundario}
          disabled={ocupado}
          onClick={() =>
            ejecutar(async () => {
              const data = await leer<
                Liquidacion | { liquidacion: Liquidacion }
              >(`${base}/liquidaciones/${l.id}`);
              setDocumento('liquidacion' in data ? data.liquidacion : data);
            })
          }
        >
          Ver comprobante guardado
        </button>
        <button
          className={botonSecundario}
          disabled={ocupado}
          onClick={() =>
            ejecutar(async () => {
              const resultado = await enviar<{
                impresionError?: string | null;
                impresionEnCola: boolean;
                impresionEnviada: boolean;
              }>(`${base}/liquidaciones/${l.id}/imprimir`, {});
              if (resultado.impresionError)
                throw new Error(
                  `Comprobante conservado. No se pudo imprimir: ${resultado.impresionError}`
                );
              if (!resultado.impresionEnCola && !resultado.impresionEnviada)
                throw new Error(
                  'Comprobante conservado. No hay impresión confirmada; revise la configuración de impresoras.'
                );
            })
          }
        >
          Imprimir copia
        </button>
      </div>
      {documento && (
        <div className="rounded border p-3">
          <p>
            Saldo anterior: {dinero(documento.saldoAnterior)} · Descuento:{' '}
            {dinero(documento.montoAplicado)} · Saldo posterior:{' '}
            {dinero(documento.saldoPosterior)}
          </p>
          <p>
            Empleado: {documento.snapshot.empleado.nombre} · Registrado por:{' '}
            {documento.snapshot.autor.nombre}
          </p>
          <p>
            Cierre anterior:{' '}
            {documento.snapshot.liquidacionAnteriorId
              ? refCorta(documento.snapshot.liquidacionAnteriorId)
              : 'Primera liquidación'}{' '}
            · Saldo arrastrado:{' '}
            {dinero(documento.snapshot.saldoArrastrado ?? 0)}
          </p>
          {documento.snapshot.movimientos.map(m => (
            <p key={m.id} className="border-t py-1 text-sm">
              {fecha(m.createdAt)} · {etiquetaMovimiento(m.tipo).texto} ·{' '}
              {dinero(m.monto)} · {m.motivo}
            </p>
          ))}
          <p className="text-sm">
            Comprobante histórico inmutable. La firma se conserva en el ticket
            físico.
          </p>
        </div>
      )}
      {admin && !l.revertidaAt && (
        <>
          <div>
            <button
              type="button"
              className={botonPeligro}
              disabled={ocupado}
              onClick={() => {
                limpiarError(); // el error de la página no es de esta operación
                setRevirtiendo(true);
              }}
            >
              Revertir…
            </button>
          </div>
          {revirtiendo && (
            <ModalFormulario
              titulo="Revertir descuento"
              onCerrar={() => setRevirtiendo(false)}
            >
              <form
                className="space-y-4"
                onSubmit={e => {
                  e.preventDefault();
                  void ejecutar(async () => {
                    await enviar(`${base}/liquidaciones/${l.id}/revertir`, {
                      razon
                    });
                    setRazon('');
                    setRevirtiendo(false);
                    await actualizar();
                  });
                }}
              >
                <ErrorVisible texto={error} />
                <p>
                  Se registrará un cargo de {dinero(l.montoAplicado)} a la
                  cuenta. El comprobante {refCorta(l.id)} se conserva.
                </p>
                <label className="block">
                  Motivo del reverso
                  <input
                    required
                    minLength={3}
                    className={campo}
                    value={razon}
                    onChange={e => setRazon(e.target.value)}
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    data-autofocus
                    className={botonSecundario}
                    onClick={() => setRevirtiendo(false)}
                  >
                    Cancelar
                  </button>
                  <button
                    className={botonPeligro}
                    disabled={ocupado || razon.trim().length < 3}
                  >
                    Confirmar reverso
                  </button>
                </div>
              </form>
            </ModalFormulario>
          )}
        </>
      )}
    </div>
  );
}
