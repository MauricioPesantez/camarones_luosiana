'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type {
  AccionFacturaAdmin,
  FacturaAdminFila
} from '@/lib/facturacion/admin';
import type { CompradorFactura } from '@/lib/facturacion/contrato';
import { ZONA_HORARIA } from '@/lib/fecha-ecuador';
import DatosFacturaForm, { type ErrorDatosFactura } from './DatosFacturaForm';

const API = '/api/admin/facturas';
const BOTON =
  'inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const PRINCIPAL =
  'inline-flex min-h-10 items-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50';
const CAMPO =
  'block min-h-10 rounded-lg border border-slate-400 bg-white px-3 text-base text-slate-900 aria-invalid:border-red-600';
const ESTADOS: Record<string, { texto: string; color: string }> = {
  SOLICITADA: { texto: 'Solicitada', color: 'bg-slate-100 text-slate-700' },
  PENDIENTE: { texto: 'Pendiente', color: 'bg-amber-100 text-amber-900' },
  EN_PROCESO: { texto: 'En proceso', color: 'bg-blue-100 text-blue-900' },
  AUTORIZADA: { texto: 'Autorizada', color: 'bg-green-100 text-green-900' },
  DEVUELTA: { texto: 'Devuelta', color: 'bg-red-100 text-red-900' },
  NO_EMITIDA: { texto: 'No emitida', color: 'bg-red-100 text-red-900' },
  NO_AUTORIZADA: { texto: 'No autorizada', color: 'bg-red-100 text-red-900' },
  DISCREPANCIA: { texto: 'Discrepancia', color: 'bg-red-100 text-red-900' },
  CANCELADA: { texto: 'Cancelada', color: 'bg-slate-100 text-slate-700' }
};
const ACCIONES: Record<AccionFacturaAdmin, string> = {
  reintentar: 'Reintentar',
  reenviarCorreo: 'Reenviar correo',
  corregir: 'Corregir datos y reenviar',
  marcarAnulada: 'Marcar anulada en SRI'
};
const ESTADOS_CORREO: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  FALLIDO: 'Fallido',
  ENVIADO: 'Enviado'
};
const FORMATO_FECHA = new Intl.DateTimeFormat('es-EC', {
  timeZone: ZONA_HORARIA,
  dateStyle: 'medium',
  timeStyle: 'short'
});
const COMPRADOR_VACIO: CompradorFactura = {
  tipoIdentificacion: '05',
  identificacion: '',
  razonSocial: '',
  correo: ''
};

type Editor =
  | { tipo: 'agregar' }
  | { tipo: 'corregir'; fila: FacturaAdminFila }
  | { tipo: 'marcarAnulada'; fila: FacturaAdminFila };

async function errorRespuesta(respuesta: Response): Promise<ErrorDatosFactura> {
  const datos = await respuesta.json().catch(() => null);
  return datos?.error ? datos : { error: 'No se pudo completar la operación.' };
}

function FormularioFactura({
  editor,
  ocupado,
  error,
  guardar,
  cerrar
}: {
  editor: Exclude<Editor, { tipo: 'marcarAnulada' }>;
  ocupado: boolean;
  error: ErrorDatosFactura | null;
  guardar: (comprador: CompradorFactura, ordenNumero: string) => void;
  cerrar: () => void;
}) {
  const [ordenNumero, setOrdenNumero] = useState('');
  const [comprador, setComprador] = useState(
    editor.tipo === 'agregar' ? COMPRADOR_VACIO : editor.fila.comprador
  );
  const errorOrden = error?.campo === 'ordenNumero' ? error.error : null;
  return (
    <form
      aria-labelledby="factura-editor-titulo"
      className="rounded-lg bg-white p-4 shadow-sm sm:p-5"
      onSubmit={event => {
        event.preventDefault();
        guardar(comprador, ordenNumero);
      }}
    >
      <h2 id="factura-editor-titulo" className="font-semibold text-slate-900">
        {editor.tipo === 'agregar'
          ? 'Facturar orden pagada'
          : `Corregir factura ${editor.fila.numero ?? ''}`}
      </h2>
      {editor.tipo === 'agregar' && (
        <div className="mt-3">
          <label htmlFor="factura-orden" className="text-sm font-semibold">
            Número de orden
          </label>
          <input
            id="factura-orden"
            name="ordenNumero"
            className={CAMPO}
            type="text"
            inputMode="numeric"
            pattern="[0-9]+"
            maxLength={10}
            autoComplete="off"
            required
            disabled={ocupado}
            value={ordenNumero}
            onChange={event => setOrdenNumero(event.target.value)}
            aria-invalid={Boolean(errorOrden)}
            aria-describedby={
              errorOrden
                ? 'factura-orden-ayuda factura-orden-error'
                : 'factura-orden-ayuda'
            }
          />
          <p id="factura-orden-ayuda" className="mt-1 text-sm text-slate-600">
            Ingresa el número que aparece en la orden cobrada hoy.
          </p>
          {errorOrden && (
            <p
              id="factura-orden-error"
              role="alert"
              className="mt-1 text-sm text-red-700"
            >
              {errorOrden}
            </p>
          )}
        </div>
      )}
      <DatosFacturaForm
        requerida
        valor={comprador}
        onCambio={valor => {
          if (valor) setComprador(valor);
        }}
        error={errorOrden ? null : error}
        disabled={ocupado}
      />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={PRINCIPAL} disabled={ocupado}>
          {ocupado
            ? 'Procesando…'
            : editor.tipo === 'agregar'
              ? 'Solicitar factura'
              : 'Reemitir factura'}
        </button>
        <button
          type="button"
          className={BOTON}
          onClick={cerrar}
          disabled={ocupado}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

export default function ListaFacturas() {
  const [filtros, setFiltros] = useState({
    desde: '',
    atencion: false,
    revision: 0
  });
  const [filas, setFilas] = useState<FacturaAdminFila[]>([]);
  const [listaCargada, setListaCargada] = useState(false);
  const [errorLista, setErrorLista] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    id: string;
    error: ErrorDatosFactura;
  } | null>(null);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (filtros.desde) params.set('desde', filtros.desde);
    if (filtros.atencion) params.set('atencion', '1');
    async function cargar() {
      try {
        const res = await fetch(`${API}?${params}`, {
          signal: controller.signal,
          cache: 'no-store'
        });
        if (!res.ok) throw new Error((await errorRespuesta(res)).error);
        const facturas: FacturaAdminFila[] = await res.json();
        if (!controller.signal.aborted) {
          setFilas(facturas);
          setErrorLista('');
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setErrorLista(
            error instanceof Error
              ? error.message
              : 'No se pudo cargar la lista.'
          );
      } finally {
        if (!controller.signal.aborted) setListaCargada(true);
      }
    }
    void cargar();
    return () => controller.abort();
  }, [filtros]);

  function filtrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const datos = new FormData(event.currentTarget);
    setFiltros(actual => ({
      desde: String(datos.get('desde') ?? ''),
      atencion: datos.has('atencion'),
      revision: actual.revision + 1
    }));
  }

  function abrirEditor(nuevo: Editor | null) {
    setFeedback(null);
    setAviso('');
    setEditor(nuevo);
  }

  async function ejecutar(id: string, datos: object) {
    setOcupado(id);
    setFeedback(null);
    setAviso('');
    try {
      const res = await fetch(id === 'agregar' ? API : `${API}/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(datos)
      });
      if (!res.ok) {
        setFeedback({ id, error: await errorRespuesta(res) });
        return;
      }
      setEditor(null);
      setAviso(
        id === 'agregar'
          ? 'Solicitud de factura registrada.'
          : 'Acción procesada. Revisa el estado de la factura.'
      );
      setFiltros(actual => ({ ...actual, revision: actual.revision + 1 }));
    } catch {
      setFeedback({
        id,
        error: {
          error:
            'No se pudo conectar. Actualiza la lista para consultar el estado.'
        }
      });
    } finally {
      setOcupado(null);
    }
  }

  async function descargar(fila: FacturaAdminFila, tipo: 'xml' | 'pdf') {
    setOcupado(fila.id);
    setFeedback(null);
    try {
      const res = await fetch(`${API}/${fila.id}/archivo?tipo=${tipo}`, {
        cache: 'no-store'
      });
      if (!res.ok) {
        setFeedback({ id: fila.id, error: await errorRespuesta(res) });
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = `${fila.numero ?? 'factura'}.${tipo}`;
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setFeedback({
        id: fila.id,
        error: { error: 'No se pudo descargar el archivo.' }
      });
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="min-h-screen bg-gray-100 px-4 py-5 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <h1 className="sr-only">Facturas</h1>
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg bg-white p-4 shadow-sm sm:p-5">
          <form
            aria-label="Filtros de facturas"
            onSubmit={filtrar}
            className="flex flex-wrap items-end gap-x-4 gap-y-2"
          >
            <label className="block text-sm font-semibold text-slate-700">
              Desde
              <input
                type="date"
                name="desde"
                aria-describedby="facturas-desde-ayuda"
                className={`${CAMPO} mt-1`}
              />
            </label>
            <label className="flex min-h-10 items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                type="checkbox"
                name="atencion"
                className="size-5 accent-blue-700"
              />
              Requieren atención
            </label>
            <button type="submit" className={BOTON}>
              Actualizar
            </button>
            <p
              id="facturas-desde-ayuda"
              className="w-full text-sm text-slate-600"
            >
              Sin fecha se ven los últimos 30 días, o todas las pendientes si
              marcas «Requieren atención».
            </p>
          </form>
          <button
            type="button"
            className={PRINCIPAL}
            disabled={Boolean(ocupado)}
            onClick={() => abrirEditor({ tipo: 'agregar' })}
          >
            Facturar orden pagada
          </button>
        </div>
        {editor?.tipo === 'agregar' && (
          <FormularioFactura
            key="agregar"
            editor={editor}
            ocupado={ocupado === 'agregar'}
            error={feedback?.id === 'agregar' ? feedback.error : null}
            guardar={(comprador, numero) =>
              void ejecutar('agregar', {
                comprador,
                ordenNumero: Number(numero)
              })
            }
            cerrar={() => abrirEditor(null)}
          />
        )}
        <p
          role="status"
          className={
            aviso
              ? 'rounded-lg bg-blue-50 p-3 text-sm text-blue-900'
              : 'sr-only'
          }
        >
          {aviso}
        </p>
        {errorLista && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {errorLista}
          </p>
        )}
        {!listaCargada && (
          <p role="status" className="py-8 text-center text-slate-600">
            Cargando facturas…
          </p>
        )}
        {listaCargada && filas.length === 0 && !errorLista && (
          <p className="rounded-lg bg-white p-6 text-center text-slate-600">
            No hay facturas para los filtros seleccionados.
          </p>
        )}
        <ul aria-label="Facturas" className="space-y-3">
          {filas.map(fila => {
            const estado = ESTADOS[fila.estado];
            const editorFila =
              editor && 'fila' in editor && editor.fila.id === fila.id
                ? editor
                : null;
            const errorFila = feedback?.id === fila.id ? feedback.error : null;
            return (
              <li key={fila.id} className="space-y-2">
                <article className="rounded-lg bg-white p-4 text-slate-900 shadow-sm sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">
                        {fila.numero ?? 'Sin secuencial'}
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        Orden{' '}
                        {fila.ordenNumero === null
                          ? 'sin número'
                          : `#${fila.ordenNumero}`}{' '}
                        ·{' '}
                        <time dateTime={fila.createdAt}>
                          {FORMATO_FECHA.format(new Date(fila.createdAt))}
                        </time>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {fila.ambiente === 'pruebas' && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          Pruebas
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${fila.estadoAnulacion ? 'bg-amber-100 text-amber-900' : (estado?.color ?? 'bg-slate-100 text-slate-700')}`}
                      >
                        {fila.estadoAnulacion ?? estado?.texto ?? fila.estado}
                      </span>
                    </div>
                  </div>
                  <dl className="my-4 grid gap-3 text-sm sm:grid-cols-[minmax(0,2fr)_1fr_1fr]">
                    <div className="min-w-0">
                      <dt className="font-semibold text-slate-600">
                        Comprador
                      </dt>
                      <dd className="break-words">
                        {fila.comprador.razonSocial}
                      </dd>
                      <dd className="break-all text-slate-600">
                        {fila.comprador.correo}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-600">
                        {fila.importeEstimado ? 'Importe estimado' : 'Importe'}
                      </dt>
                      <dd className="tabular-nums">${fila.importeTotal}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-600">Correo</dt>
                      <dd>
                        {fila.estado === 'AUTORIZADA'
                          ? (ESTADOS_CORREO[fila.correoEstado] ??
                            fila.correoEstado)
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                  {fila.estado === 'DISCREPANCIA' && (
                    <p className="mb-2 text-sm font-semibold text-red-800">
                      El SRI tiene otro comprobante con esta clave: revisar en
                      el portal.
                    </p>
                  )}
                  {[fila.ultimoError, fila.correoError]
                    .filter(Boolean)
                    .map((mensaje, indice) => (
                      <p
                        key={indice}
                        className="mb-2 break-words text-sm text-red-800"
                      >
                        {mensaje}
                      </p>
                    ))}
                  <div className="flex flex-wrap gap-2">
                    {fila.acciones.map(accion => (
                      <button
                        key={accion}
                        type="button"
                        className={BOTON}
                        disabled={Boolean(ocupado)}
                        onClick={() => {
                          if (
                            accion === 'corregir' ||
                            accion === 'marcarAnulada'
                          )
                            abrirEditor({ tipo: accion, fila });
                          else void ejecutar(fila.id, { accion });
                        }}
                      >
                        {ACCIONES[accion]}
                      </button>
                    ))}
                    {fila.xmlDisponible && (
                      <button
                        type="button"
                        className={BOTON}
                        disabled={Boolean(ocupado)}
                        onClick={() => void descargar(fila, 'xml')}
                      >
                        Descargar XML
                      </button>
                    )}
                    {fila.rideDisponible && (
                      <button
                        type="button"
                        className={BOTON}
                        disabled={Boolean(ocupado)}
                        onClick={() => void descargar(fila, 'pdf')}
                      >
                        Descargar RIDE
                      </button>
                    )}
                  </div>
                  {ocupado === fila.id && (
                    <p role="status" className="mt-2 text-sm text-slate-600">
                      Procesando…
                    </p>
                  )}
                  {errorFila && editorFila?.tipo !== 'corregir' && (
                    <p role="alert" className="mt-2 text-sm text-red-800">
                      {errorFila.error}
                    </p>
                  )}
                  {editorFila?.tipo === 'marcarAnulada' && (
                    <div className="mt-3 space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                      <p>
                        Confirma esta acción después de anular el comprobante en
                        el portal del SRI.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={PRINCIPAL}
                          disabled={Boolean(ocupado)}
                          onClick={() =>
                            void ejecutar(fila.id, { accion: 'marcarAnulada' })
                          }
                        >
                          Confirmar anulación fiscal
                        </button>
                        <button
                          type="button"
                          className={BOTON}
                          disabled={Boolean(ocupado)}
                          onClick={() => abrirEditor(null)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </article>
                {editorFila?.tipo === 'corregir' && (
                  <FormularioFactura
                    key={fila.id}
                    editor={editorFila}
                    ocupado={ocupado === fila.id}
                    error={errorFila}
                    guardar={comprador =>
                      void ejecutar(fila.id, { accion: 'corregir', comprador })
                    }
                    cerrar={() => abrirEditor(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
