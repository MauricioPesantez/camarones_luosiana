'use client';
import { useEffect, useRef, useState } from 'react';
import ModalFormulario from '@/components/admin/ModalFormulario';
import {
  boton,
  botonSecundario,
  campo,
  dinero,
  ErrorVisible,
  segmento,
  useEnviar
} from '@/components/empleados/ui';
import { diaCorto, montoATexto, rangoLegible } from './formato';
import type { DetalleEmpleado, Previsualizacion, Resultado } from './tipos';

type Modo = 'caja' | 'fuera' | 'mixto';
const TIPO = {
  ADELANTO: 'Adelanto',
  CONSUMO: 'Consumo',
  APERTURA: 'Saldo inicial'
};

/** Propuesta del servidor: las deudas que ya vienen con `descontar > 0`. */
const propuesta = (r: Resultado) =>
  Object.fromEntries(
    r.deudas
      .filter(d => Number(d.descontar) > 0)
      .map(d => [d.movimientoId, d.descontar])
  ) as Record<string, string>;

export default function PagoQuincenaDialog({
  det,
  onCerrar,
  onRecargar,
  onPagado
}: {
  det: DetalleEmpleado;
  onCerrar: () => void;
  onRecargar: () => Promise<void>;
  onPagado: () => void;
}) {
  const enviar = useEnviar();
  const cajaCerrada = det.efectivoEnCaja === null;
  const [sel, setSel] = useState<Record<string, string>>(() =>
    propuesta(det.resultado)
  );
  const [parcial, setParcial] = useState<Record<string, string>>({});
  const [modo, setModo] = useState<Modo>(cajaCerrada ? 'fuera' : 'caja');
  const [mixto, setMixto] = useState('');
  const [nota, setNota] = useState('');
  const [prev, setPrev] = useState<
    (Previsualizacion & { clave: string }) | null
  >(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const turno = useRef(0);

  const montoMixto = modo === 'mixto' ? montoATexto(mixto) : null;
  const seleccion = Object.entries(sel).map(([movimientoId, monto]) => ({
    movimientoId,
    monto
  }));
  const claveSeleccion = JSON.stringify(seleccion);
  const clave = `${claveSeleccion}|${montoMixto}`;
  const calculando = prev?.clave !== clave;

  // El servidor recalcula cada vez que cambia la selección o el monto de caja.
  useEffect(() => {
    const mio = ++turno.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/admin/nomina/${det.empleadoId}/previsualizar`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              periodo: det.periodo,
              seleccion: JSON.parse(claveSeleccion),
              montoCaja: montoMixto
            })
          }
        );
        const data = await res.json();
        if (mio !== turno.current) return;
        if (!res.ok) throw new Error(data.error || 'No se pudo calcular');
        setPrev({ ...data, clave });
        setError('');
      } catch (e) {
        if (mio === turno.current)
          setError(e instanceof Error ? e.message : 'No se pudo calcular');
      }
    }, 250);
    return () => clearTimeout(t);
  }, [det.empleadoId, det.periodo, claveSeleccion, montoMixto, clave]);

  const r = prev?.resultado ?? det.resultado;
  const hash = prev?.calculoHash ?? det.calculoHash;
  const parcialInvalido = Object.entries(parcial).some(
    ([id, txt]) => id in sel && txt !== '' && !montoATexto(txt)
  );
  const mixtoListo =
    modo !== 'mixto' || (montoMixto !== null && prev?.montoFuera != null);
  const errores = [...(prev?.errores ?? [])];
  const puedePagar =
    det.sePuedePagar &&
    !!prev &&
    !calculando &&
    !ocupado &&
    errores.length === 0 &&
    !parcialInvalido &&
    mixtoListo;

  function alternar(id: string, marcado: boolean, pendiente: string) {
    const sin = <T,>(o: Record<string, T>) =>
      Object.fromEntries(Object.entries(o).filter(([k]) => k !== id));
    setSel(marcado ? { ...sel, [id]: pendiente } : sin(sel));
    setParcial(sin(parcial));
  }

  async function pagar() {
    setOcupado(true);
    setError('');
    const montoCaja =
      modo === 'caja'
        ? r.neto
        : modo === 'fuera'
          ? '0.00'
          : (montoMixto as string);
    const montoFuera =
      modo === 'caja'
        ? '0.00'
        : modo === 'fuera'
          ? r.neto
          : (prev?.montoFuera as string);
    try {
      await enviar('/api/admin/nomina/pagos', {
        empleadoId: det.empleadoId,
        periodo: det.periodo,
        calculoHash: hash,
        montoCaja,
        montoFuera,
        notaFuera: nota.trim() || null,
        seleccion
      });
      onPagado();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo pagar';
      if (msg.includes('La quincena cambió')) {
        setError(
          'Algo cambió (una novedad o un consumo nuevo). Revisa y vuelve a confirmar.'
        );
        await onRecargar();
      } else setError(msg);
    } finally {
      setOcupado(false);
    }
  }

  const marcadas = seleccion.length;
  return (
    <ModalFormulario
      titulo={`Pagar a ${det.nombre} · ${rangoLegible(det.desde, det.hasta)}`}
      onCerrar={onCerrar}
    >
      <div className="space-y-4">
        <ErrorVisible texto={error} />
        {!det.sePuedePagar && (
          <p
            role="status"
            className="rounded-lg bg-amber-50 p-3 text-amber-900"
          >
            Esta quincena se paga desde el {diaCorto(det.hasta)}.
          </p>
        )}

        <details className="rounded-lg border border-slate-200 p-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">
            Ganado en la quincena · {dinero(r.bruto)}
          </summary>
          <dl className="grid grid-cols-2 gap-1 text-sm tabular-nums">
            <dt>Base</dt>
            <dd className="text-right">{dinero(r.lineas.base)}</dd>
            <dt>Extras</dt>
            <dd className="text-right">{dinero(r.lineas.extras)}</dd>
            <dt>Tiempo descontado</dt>
            <dd className="text-right">−{dinero(r.lineas.tiempoDescontado)}</dd>
            <dt>Faltas</dt>
            <dd className="text-right">−{dinero(r.lineas.faltas)}</dd>
            <dt>Ajustes anteriores</dt>
            <dd className="text-right">{dinero(r.totalAjustes)}</dd>
          </dl>
        </details>

        <fieldset className="space-y-2">
          <legend className="font-semibold">Qué le descuento</legend>
          {r.deudas.length === 0 ? (
            <p className="text-slate-600">No tiene deudas pendientes.</p>
          ) : (
            <>
              <p className="text-sm text-slate-600">
                {marcadas} de {r.deudas.length} · pendiente total{' '}
                {dinero(r.pendienteTotal)}
              </p>
              <ul className="space-y-2">
                {det.resultado.deudas.map(d => {
                  const marcado = d.movimientoId in sel;
                  return (
                    <li
                      key={d.movimientoId}
                      className="flex items-stretch gap-2 rounded-lg border border-slate-200"
                    >
                      <label className="flex min-h-[52px] flex-1 cursor-pointer items-center gap-3 p-2">
                        <input
                          type="checkbox"
                          className="size-[22px] shrink-0"
                          checked={marcado}
                          onChange={e =>
                            alternar(
                              d.movimientoId,
                              e.target.checked,
                              d.pendiente
                            )
                          }
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold">
                            {TIPO[d.tipo]} · {d.descripcion}
                          </span>
                          <span className="block text-sm text-slate-600">
                            {diaCorto(d.fecha)}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums">
                          {dinero(marcado ? sel[d.movimientoId] : d.pendiente)}
                        </span>
                      </label>
                      {marcado && (
                        <div className="flex flex-col justify-center pr-2">
                          {d.movimientoId in parcial ? (
                            <input
                              className={`${campo} w-24`}
                              inputMode="decimal"
                              aria-label={`Monto a descontar de ${d.descripcion}`}
                              value={parcial[d.movimientoId]}
                              onChange={e => {
                                const txt = e.target.value;
                                setParcial({
                                  ...parcial,
                                  [d.movimientoId]: txt
                                });
                                const m = montoATexto(txt);
                                if (m) setSel({ ...sel, [d.movimientoId]: m });
                              }}
                            />
                          ) : (
                            <button
                              type="button"
                              className="min-h-11 px-2 text-sm font-semibold text-blue-700 underline"
                              onClick={() =>
                                setParcial({
                                  ...parcial,
                                  [d.movimientoId]: sel[d.movimientoId].replace(
                                    '.',
                                    ','
                                  )
                                })
                              }
                            >
                              Descontar menos
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </fieldset>

        <dl className="space-y-1 rounded-lg bg-slate-50 p-3 tabular-nums">
          <div className="flex justify-between">
            <dt>Ganado</dt>
            <dd>{dinero(r.bruto)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Descuento de deuda</dt>
            <dd>−{dinero(r.descuentoDeuda)}</dd>
          </div>
          <div className="flex justify-between text-sm text-slate-600">
            <dt>Queda pendiente para la próxima</dt>
            <dd>{dinero(r.quedaPendiente)}</dd>
          </div>
          <div className="flex items-baseline justify-between border-t pt-2">
            <dt className="font-semibold">A pagar</dt>
            <dd className="text-3xl font-bold" aria-live="polite">
              {dinero(r.neto)}
            </dd>
          </div>
        </dl>
        {errores.map(m => (
          <p
            key={m}
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-red-800"
          >
            {m}
          </p>
        ))}

        <fieldset className="space-y-2">
          <legend className="font-semibold">Cómo se paga</legend>
          <div className="flex gap-2">
            {(['caja', 'fuera', 'mixto'] as const).map(m => (
              <button
                key={m}
                type="button"
                className={`${segmento} flex-1`}
                aria-pressed={modo === m}
                disabled={cajaCerrada && m !== 'fuera'}
                onClick={() => setModo(m)}
              >
                {m === 'caja'
                  ? 'Caja'
                  : m === 'fuera'
                    ? 'Fuera de caja'
                    : 'Mixto'}
              </button>
            ))}
          </div>
          <p className="text-sm text-slate-600">
            {cajaCerrada
              ? 'Caja cerrada'
              : `En caja hay ${dinero(det.efectivoEnCaja as string)}`}
          </p>
          {modo === 'mixto' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                Sale de la caja ($)
                <input
                  className={campo}
                  inputMode="decimal"
                  autoComplete="off"
                  value={mixto}
                  onChange={e => setMixto(e.target.value)}
                />
              </label>
              <p className="self-end">
                Fuera de caja:{' '}
                <span className="font-bold tabular-nums">
                  {prev?.montoFuera != null ? dinero(prev.montoFuera) : '—'}
                </span>
              </p>
            </div>
          )}
          {modo !== 'caja' && (
            <label className="block">
              Nota (opcional)
              <input
                className={campo}
                value={nota}
                placeholder="Ej.: transferencia Pichincha"
                onChange={e => setNota(e.target.value)}
              />
            </label>
          )}
        </fieldset>

        <div className="flex gap-2">
          <button
            type="button"
            className={`${boton} flex-1`}
            disabled={!puedePagar}
            onClick={pagar}
          >
            Pagar {dinero(r.neto)} a {det.nombre}
          </button>
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </div>
    </ModalFormulario>
  );
}
