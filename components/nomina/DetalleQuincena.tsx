'use client';
import { FormEvent, useEffect, useState } from 'react';
import ModalFormulario from '@/components/admin/ModalFormulario';
import {
  AvisoExito,
  boton,
  botonPeligro,
  botonSecundario,
  campo,
  dinero,
  ErrorVisible,
  leer,
  tarjeta,
  useEnviar
} from '@/components/empleados/ui';
import FichaNominaForm from './FichaNominaForm';
import PagoQuincenaDialog from './PagoQuincenaDialog';
import { diaCorto, diaSemana, rangoLegible } from './formato';
import type { Dia, DetalleEmpleado, NovedadFila } from './tipos';

const hhmm = (n: NovedadFila) =>
  n.tipo === 'FALTA'
    ? 'Falta'
    : n.tipo === 'ANULACION'
      ? 'Novedad anulada'
      : `Entrada ${n.entradaReal ?? 'según horario'} · Salida ${n.salidaReal ?? 'según horario'}`;

function efecto(d: Dia) {
  if (d.falta) return 'Falta';
  if (d.minutosExtra) return `+${d.minutosExtra} min extra`;
  if (d.minutosDescontados) return `−${d.minutosDescontados} min descontados`;
  return 'Sin diferencia';
}

export default function DetalleQuincena({
  empleadoId,
  periodo,
  onVolver
}: {
  empleadoId: string;
  periodo: string;
  onVolver: () => void;
}) {
  const [det, setDet] = useState<DetalleEmpleado | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [panel, setPanel] = useState<
    '' | 'novedad' | 'ficha' | 'salida' | 'pago' | 'revertir'
  >('');

  const [version, setVersion] = useState(0);
  const cargar = async () => setVersion(v => v + 1);

  useEffect(() => {
    let vigente = true;
    leer<DetalleEmpleado>(`/api/admin/nomina/${empleadoId}?periodo=${periodo}`)
      .then(d => {
        if (!vigente) return;
        setError('');
        setDet(d);
      })
      .catch(e => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [empleadoId, periodo, version]);

  if (!det)
    return (
      <>
        <ErrorVisible texto={error} />
        <p>Cargando…</p>
      </>
    );

  const r = det.resultado;
  const pagada = det.estado === 'pagada';
  const conNovedad = r.dias.filter(d => d.novedadId !== null);
  const normales = r.dias.filter(d => d.novedadId === null && d.contratado);
  const historial = (f: string) => det.novedades.filter(n => n.fecha === f);

  return (
    <div className="space-y-4">
      <ErrorVisible texto={error} />
      <AvisoExito texto={aviso} />
      <button type="button" className={botonSecundario} onClick={onVolver}>
        ← Todos los empleados
      </button>
      <header className={tarjeta}>
        <h2 className="text-lg font-bold">
          {det.nombre} · {rangoLegible(det.desde, det.hasta)}
        </h2>
        <p className="text-3xl font-bold tabular-nums">{dinero(r.neto)}</p>
        <p className="text-sm text-slate-600">
          {pagada ? 'Pagada' : 'Por pagar'} · Ganado {dinero(r.bruto)} · Deuda −
          {dinero(r.descuentoDeuda)}
        </p>
        <ul className="flex flex-wrap gap-2 text-sm">
          <li className="rounded-full bg-slate-100 px-3 py-1">
            Base {dinero(r.lineas.base)}
          </li>
          <li className="rounded-full bg-slate-100 px-3 py-1">
            Extras {dinero(r.lineas.extras)}
          </li>
          <li className="rounded-full bg-slate-100 px-3 py-1">
            Tiempo −{dinero(r.lineas.tiempoDescontado)}
          </li>
          <li className="rounded-full bg-slate-100 px-3 py-1">
            Faltas −{dinero(r.lineas.faltas)}
          </li>
          {r.ajustes.map(a => (
            <li
              key={a.periodo}
              className="rounded-full bg-amber-100 px-3 py-1 text-amber-900"
            >
              Ajuste {a.periodo}: {dinero(a.monto)}
            </li>
          ))}
        </ul>
        {!r.pagable && r.motivoNoPagable && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
            {r.motivoNoPagable}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {pagada ? (
            <button
              type="button"
              className={botonPeligro}
              onClick={() => setPanel('revertir')}
            >
              Revertir pago…
            </button>
          ) : (
            <button
              type="button"
              className={boton}
              onClick={() => setPanel('pago')}
            >
              Pagar…
            </button>
          )}
          <button
            type="button"
            className={botonSecundario}
            onClick={() => setPanel('novedad')}
          >
            + Anotar novedad
          </button>
          <button
            type="button"
            className={botonSecundario}
            onClick={() => setPanel('ficha')}
          >
            Cambiar condiciones
          </button>
        </div>
      </header>

      {det.saleHoy && !pagada && (
        <section className={tarjeta} aria-labelledby="sale-hoy">
          <h3 id="sale-hoy" className="font-bold">
            Si se va hoy · {diaSemana(det.hoy)} {diaCorto(det.hoy)}
          </h3>
          <p className="text-3xl font-bold tabular-nums">
            {dinero(det.saleHoy.neto)}
          </p>
          <p className="text-sm text-slate-600">
            Ganado hasta hoy {dinero(det.saleHoy.bruto)} · Deuda −
            {dinero(det.saleHoy.descuentoDeuda)}
          </p>
          <p className="text-sm text-slate-600">
            {det.sePuedePagar
              ? 'Su salida ya está registrada: se le puede pagar.'
              : `La quincena completa se paga desde el ${diaCorto(det.hasta)}. Si se va antes, registra su salida y se le paga hasta ese día.`}
          </p>
          {!det.sePuedePagar && (
            <button
              type="button"
              className={botonSecundario}
              onClick={() => setPanel('salida')}
            >
              Registrar salida hoy…
            </button>
          )}
        </section>
      )}

      <section className={tarjeta} aria-labelledby="dias-novedad">
        <h3 id="dias-novedad" className="font-bold">
          Días con novedad
        </h3>
        {!conNovedad.length && (
          <p className="text-slate-600">
            Todos los días cumplieron su horario.
          </p>
        )}
        <ul className="space-y-3">
          {conNovedad.map(d => (
            <li key={d.fecha} className="rounded-lg bg-amber-50 p-3">
              <p className="font-semibold">
                {diaSemana(d.fecha)} {diaCorto(d.fecha)} · {efecto(d)}
              </p>
              <ul className="mt-1 space-y-1 text-sm text-slate-700">
                {historial(d.fecha).map(n => (
                  <li key={n.id}>
                    {hhmm(n)}
                    {n.motivo ? ` — ${n.motivo}` : ''} · {n.autorNombre}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <details>
          <summary className="min-h-11 cursor-pointer py-2">
            Ver los {normales.length} días
          </summary>
          <ul className="space-y-1 text-sm text-slate-700">
            {normales.map(d => (
              <li key={d.fecha}>
                {diaSemana(d.fecha)} {diaCorto(d.fecha)} ·{' '}
                {d.laborable ? 'Según horario' : 'Descanso'}
              </li>
            ))}
          </ul>
        </details>
      </section>

      {panel === 'novedad' && (
        <NovedadForm
          det={det}
          onCerrar={() => setPanel('')}
          onGuardada={msg => {
            setPanel('');
            setAviso(msg);
            void cargar();
          }}
        />
      )}
      {(panel === 'ficha' || panel === 'salida') && (
        <FichaNominaForm
          equipo={[]}
          empleadoId={empleadoId}
          fichaBase={det.fichas[det.fichas.length - 1]}
          ultimoDiaInicial={panel === 'salida' ? det.hoy : undefined}
          onCerrar={() => setPanel('')}
          onGuardada={() => {
            setPanel('');
            void cargar();
          }}
        />
      )}
      {panel === 'pago' && (
        <PagoQuincenaDialog
          key={det.calculoHash}
          det={det}
          onCerrar={() => setPanel('')}
          onRecargar={cargar}
          onPagado={() => {
            setPanel('');
            setAviso('Pago registrado');
            void cargar();
          }}
        />
      )}
      {panel === 'revertir' && det.pagoId && (
        <RevertirForm
          pagoId={det.pagoId}
          onCerrar={() => setPanel('')}
          onRevertido={() => {
            setPanel('');
            setAviso('Pago revertido');
            void cargar();
          }}
        />
      )}
    </div>
  );
}

function NovedadForm({
  det,
  onCerrar,
  onGuardada
}: {
  det: DetalleEmpleado;
  onCerrar: () => void;
  onGuardada: (msg: string) => void;
}) {
  const enviar = useEnviar();
  const [fecha, setFecha] = useState(det.resultado.dias[0]?.fecha ?? '');
  const [tipo, setTipo] = useState<'HORARIO' | 'FALTA' | 'ANULACION'>(
    'HORARIO'
  );
  const [entrada, setEntrada] = useState('');
  const [salida, setSalida] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError('');
    try {
      await enviar('/api/admin/nomina/novedades', {
        empleadoId: det.empleadoId,
        fecha,
        tipo,
        entradaReal: tipo === 'HORARIO' ? entrada : '',
        salidaReal: tipo === 'HORARIO' ? salida : '',
        motivo
      });
      onGuardada(
        det.estado === 'pagada'
          ? 'Novedad guardada. Se aplicará como ajuste en la próxima quincena.'
          : 'Novedad guardada'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <ModalFormulario titulo="Anotar novedad" onCerrar={onCerrar}>
      <form className="space-y-4" onSubmit={guardar}>
        <ErrorVisible texto={error} />
        {det.estado === 'pagada' && (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
            Esta quincena ya está pagada. Se aplicará como ajuste en la próxima
            quincena.
          </p>
        )}
        <label className="block">
          Día
          <select
            className={campo}
            value={fecha}
            onChange={e => setFecha(e.target.value)}
            data-autofocus
          >
            {det.resultado.dias
              .filter(d => d.contratado)
              .map(d => (
                <option key={d.fecha} value={d.fecha}>
                  {diaSemana(d.fecha)} {diaCorto(d.fecha)}
                </option>
              ))}
          </select>
        </label>
        <label className="block">
          Qué pasó
          <select
            className={campo}
            value={tipo}
            onChange={e => setTipo(e.target.value as typeof tipo)}
          >
            <option value="HORARIO">Entrada o salida distinta</option>
            <option value="FALTA">Faltó</option>
            <option value="ANULACION">Anular la novedad del día</option>
          </select>
        </label>
        {tipo === 'HORARIO' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              Entrada real
              <input
                className={campo}
                type="time"
                value={entrada}
                onChange={e => setEntrada(e.target.value)}
              />
            </label>
            <label className="block">
              Salida real
              <input
                className={campo}
                type="time"
                value={salida}
                onChange={e => setSalida(e.target.value)}
              />
            </label>
            <p className="col-span-2 text-sm text-slate-600">
              Lo que dejes vacío se toma del horario. Una salida anterior a la
              entrada se cuenta como del día siguiente.
            </p>
          </div>
        )}
        <label className="block">
          Motivo (opcional)
          <input
            className={campo}
            value={motivo}
            onChange={e => setMotivo(e.target.value)}
          />
        </label>
        <div className="flex gap-2">
          <button type="submit" className={boton} disabled={ocupado}>
            Guardar novedad
          </button>
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </form>
    </ModalFormulario>
  );
}

function RevertirForm({
  pagoId,
  onCerrar,
  onRevertido
}: {
  pagoId: string;
  onCerrar: () => void;
  onRevertido: () => void;
}) {
  const enviar = useEnviar();
  const [razon, setRazon] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return (
    <ModalFormulario titulo="Revertir pago" onCerrar={onCerrar}>
      <form
        className="space-y-4"
        onSubmit={async e => {
          e.preventDefault();
          setOcupado(true);
          setError('');
          try {
            await enviar(`/api/admin/nomina/pagos/${pagoId}/revertir`, {
              razon
            });
            onRevertido();
          } catch (err) {
            setError(
              err instanceof Error ? err.message : 'No se pudo revertir'
            );
          } finally {
            setOcupado(false);
          }
        }}
      >
        <ErrorVisible texto={error} />
        <p>
          Se anula el retiro de caja y se restituye la deuda descontada. La
          quincena queda lista para pagarse otra vez.
        </p>
        <label className="block">
          Motivo
          <input
            className={campo}
            value={razon}
            onChange={e => setRazon(e.target.value)}
            required
            data-autofocus
          />
        </label>
        <div className="flex gap-2">
          <button type="submit" className={botonPeligro} disabled={ocupado}>
            Revertir pago
          </button>
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </form>
    </ModalFormulario>
  );
}
