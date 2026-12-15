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
import { diaCorto, diaDeCobro, diaSemana, rangoLegible } from './formato';
import type {
  CalendarioCobro,
  Dia,
  DetalleEmpleado,
  NovedadFila
} from './tipos';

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
  periodoInicial,
  onVolver
}: {
  empleadoId: string;
  periodoInicial: string;
  onVolver: () => void;
}) {
  const [periodo, setPeriodo] = useState(periodoInicial);
  const [det, setDet] = useState<DetalleEmpleado | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  // Día de la novedad que se está corrigiendo; vacío = novedad nueva.
  const [corrigeDia, setCorrigeDia] = useState('');
  const [panel, setPanel] = useState<
    '' | 'novedad' | 'ficha' | 'salida' | 'pago' | 'revertir' | 'calendario'
  >('');

  const [version, setVersion] = useState(0);
  const cargar = async () => setVersion(v => v + 1);

  useEffect(() => {
    let vigente = true;
    leer<DetalleEmpleado>(
      `/api/admin/nomina/${empleadoId}${periodo ? `?periodo=${periodo}` : ''}`
    )
      .then(d => {
        if (!vigente) return;
        setError('');
        setDet(d);
        if (!periodo) setPeriodo(d.periodo);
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
      <nav
        aria-label="Periodos de pago"
        className="flex items-center justify-between gap-2"
      >
        <button
          type="button"
          className={botonSecundario}
          aria-label="Periodo anterior"
          disabled={!det.anterior}
          onClick={() => det.anterior && setPeriodo(det.anterior)}
        >
          ‹
        </button>
        <p className="text-center text-sm text-slate-600">
          {pagada
            ? 'Pagada'
            : det.sePuedePagar
              ? 'Ya se puede pagar'
              : `Se paga el ${diaCorto(det.hasta)}`}
        </p>
        <button
          type="button"
          className={botonSecundario}
          aria-label="Periodo siguiente"
          onClick={() => setPeriodo(det.siguiente)}
        >
          ›
        </button>
      </nav>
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
              Ajuste del pago {diaCorto(a.periodo)}: {dinero(a.monto)}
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
            onClick={() => {
              setCorrigeDia('');
              setPanel('novedad');
            }}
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

      <section className={tarjeta} aria-labelledby="fechas-cobro">
        <h3 id="fechas-cobro" className="font-bold">
          Fechas de cobro
        </h3>
        <p>
          Cobra {diaDeCobro(det.calendario.dia1)} y{' '}
          {diaDeCobro(det.calendario.dia2)} de cada mes · cada cobro es medio
          sueldo.
        </p>
        <p className="text-sm text-slate-600">
          {det.calendario.ultimoCobro
            ? `Último cobro antes del sistema: ${diaCorto(det.calendario.ultimoCobro)} ${det.calendario.ultimoCobro.slice(0, 4)}`
            : 'Sin último cobro anotado.'}
        </p>
        <button
          type="button"
          className={botonSecundario}
          onClick={() => setPanel('calendario')}
        >
          Editar fechas de cobro…
        </button>
      </section>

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
              {!pagada && (
                <button
                  type="button"
                  className="min-h-11 text-sm font-semibold text-blue-700 underline"
                  onClick={() => {
                    setCorrigeDia(d.fecha);
                    setPanel('novedad');
                  }}
                >
                  Corregir esta novedad
                </button>
              )}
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
          corregir={corrigeDia ? historial(corrigeDia).at(-1) : undefined}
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
      {panel === 'calendario' && (
        <CalendarioForm
          empleadoId={empleadoId}
          inicial={det.calendario}
          hoy={det.hoy}
          onCerrar={() => setPanel('')}
          onGuardado={() => {
            setPanel('');
            setAviso('Fechas de cobro guardadas');
            // El periodo mostrado puede dejar de existir con el calendario nuevo: vuelve al que toca ahora.
            setPeriodo('');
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
  corregir,
  onCerrar,
  onGuardada
}: {
  det: DetalleEmpleado;
  /** Novedad vigente del día que se corrige: precarga el formulario y fija el día. */
  corregir?: NovedadFila;
  onCerrar: () => void;
  onGuardada: (msg: string) => void;
}) {
  const enviar = useEnviar();
  // Una novedad nueva reemplaza a la vigente del día completa: se parte de lo ya anotado para no perderlo.
  const vigenteDe = (f: string) => {
    const ultima = det.novedades.filter(n => n.fecha === f).at(-1);
    return ultima && ultima.tipo !== 'ANULACION' ? ultima : undefined;
  };
  const primerDia = corregir?.fecha ?? det.resultado.dias[0]?.fecha ?? '';
  const inicial = corregir ?? vigenteDe(primerDia);
  const [fecha, setFecha] = useState(primerDia);
  const [tipo, setTipo] = useState<'HORARIO' | 'FALTA' | 'ANULACION'>(
    inicial?.tipo ?? 'HORARIO'
  );
  const [entrada, setEntrada] = useState(inicial?.entradaReal ?? '');
  const [salida, setSalida] = useState(inicial?.salidaReal ?? '');
  const [motivo, setMotivo] = useState(inicial?.motivo ?? '');
  const previa = vigenteDe(fecha);
  function elegirDia(f: string) {
    const v = vigenteDe(f);
    setFecha(f);
    setTipo(v?.tipo ?? 'HORARIO');
    setEntrada(v?.entradaReal ?? '');
    setSalida(v?.salidaReal ?? '');
    setMotivo(v?.motivo ?? '');
  }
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
    <ModalFormulario
      titulo={corregir ? 'Corregir novedad' : 'Anotar novedad'}
      onCerrar={onCerrar}
    >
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
            disabled={!!corregir}
            onChange={e => elegirDia(e.target.value)}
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
        {previa && (
          <p
            role="status"
            className="rounded-lg bg-amber-50 p-3 text-amber-900"
          >
            Este día ya tiene una novedad y se cargó aquí para que la completes.
            Lo que guardes la reemplaza entera.
          </p>
        )}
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

const DIAS_MES = Array.from({ length: 31 }, (_, i) => i + 1);

function CalendarioForm({
  empleadoId,
  inicial,
  hoy,
  onCerrar,
  onGuardado
}: {
  empleadoId: string;
  inicial: CalendarioCobro;
  hoy: string;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const enviar = useEnviar();
  const [dia1, setDia1] = useState(inicial.dia1);
  const [dia2, setDia2] = useState(inicial.dia2);
  const [ultimoCobro, setUltimoCobro] = useState(inicial.ultimoCobro ?? '');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const opciones = DIAS_MES.map(d => (
    <option key={d} value={d}>
      {d === 31 ? 'Fin de mes' : d}
    </option>
  ));
  return (
    <ModalFormulario titulo="Fechas de cobro" onCerrar={onCerrar}>
      <form
        className="space-y-4"
        onSubmit={async e => {
          e.preventDefault();
          setOcupado(true);
          setError('');
          try {
            await enviar(`/api/admin/nomina/${empleadoId}/calendario`, {
              dia1,
              dia2,
              ultimoCobro: ultimoCobro || null
            });
            onGuardado();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo guardar');
          } finally {
            setOcupado(false);
          }
        }}
      >
        <ErrorVisible texto={error} />
        <p className="text-sm text-slate-600">
          Cada cobro es la mitad del sueldo. Los pagos ya hechos no cambian; el
          cambio rige desde el siguiente periodo sin pagar.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            Primer día de cobro
            <select
              className={campo}
              name="dia1"
              value={dia1}
              onChange={e => setDia1(Number(e.target.value))}
              data-autofocus
            >
              {opciones}
            </select>
          </label>
          <label className="block">
            Segundo día de cobro
            <select
              className={campo}
              name="dia2"
              value={dia2}
              onChange={e => setDia2(Number(e.target.value))}
            >
              {opciones}
            </select>
          </label>
        </div>
        <label className="block">
          Último cobro antes del sistema (opcional)
          <input
            type="date"
            className={campo}
            name="ultimoCobro"
            max={hoy}
            value={ultimoCobro}
            onChange={e => setUltimoCobro(e.target.value)}
            aria-describedby="ultimo-cobro-ayuda"
          />
        </label>
        <p id="ultimo-cobro-ayuda" className="text-sm text-slate-600">
          Lo trabajado hasta esa fecha se da por pagado; el primer periodo
          empieza al día siguiente.
        </p>
        <div className="flex gap-2">
          <button type="submit" className={boton} disabled={ocupado}>
            Guardar fechas
          </button>
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </form>
    </ModalFormulario>
  );
}
