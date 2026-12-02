'use client';
import { FormEvent, useState } from 'react';
import ModalFormulario from '@/components/admin/ModalFormulario';
import {
  boton,
  botonSecundario,
  campo,
  ErrorVisible,
  useEnviar
} from '@/components/empleados/ui';
import { DIAS_SEMANA, montoATexto } from './formato';
import type { Ficha, PersonaEquipo } from './tipos';

type FilaDia = {
  trabaja: boolean;
  entrada: string;
  salida: string;
  almuerzo: string;
};

const porDefecto = (d: number): FilaDia => ({
  trabaja: d >= 1 && d <= 5,
  entrada: '09:00',
  salida: '17:00',
  almuerzo: '60'
});

function desdeFicha(f?: Ficha): FilaDia[] {
  return Array.from({ length: 7 }, (_, d) => {
    const h = f?.horario[d];
    return h
      ? {
          trabaja: true,
          entrada: h.entrada,
          salida: h.salida,
          almuerzo: String(h.almuerzoMin)
        }
      : { ...porDefecto(d), trabaja: f ? false : porDefecto(d).trabaja };
  });
}

/** Ficha nueva (o nueva versión) de un empleado; con `fichaBase` precarga sueldo y horario. */
export default function FichaNominaForm({
  equipo,
  empleadoId,
  fichaBase,
  ultimoDiaInicial,
  onCerrar,
  onGuardada
}: {
  equipo: PersonaEquipo[];
  empleadoId?: string;
  fichaBase?: Ficha;
  /** Precarga el último día trabajado (p. ej. hoy) en "El empleado sale". */
  ultimoDiaInicial?: string;
  onCerrar: () => void;
  onGuardada: () => void;
}) {
  const enviar = useEnviar();
  const [persona, setPersona] = useState(empleadoId ?? '');
  const [sueldo, setSueldo] = useState(
    fichaBase ? fichaBase.sueldoMensual.replace('.', ',') : ''
  );
  const [desde, setDesde] = useState('');
  const [dias, setDias] = useState<FilaDia[]>(() => desdeFicha(fichaBase));
  const [ultimoDia, setUltimoDia] = useState(ultimoDiaInicial ?? '');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cambiar = (d: number, parcial: Partial<FilaDia>) =>
    setDias(dias.map((x, i) => (i === d ? { ...x, ...parcial } : x)));

  async function ejecutar(cuerpo: Record<string, unknown>) {
    setOcupado(true);
    setError('');
    try {
      await enviar('/api/admin/nomina/fichas', cuerpo);
      onGuardada();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setOcupado(false);
    }
  }

  function guardar(e: FormEvent) {
    e.preventDefault();
    const monto = montoATexto(sueldo);
    if (!persona) return setError('Elige un empleado');
    if (!monto) return setError('El sueldo debe tener hasta 2 decimales');
    if (!desde) return setError('Indica desde cuándo rige');
    if (!dias.some(d => d.trabaja))
      return setError('Marca al menos un día laborable');
    void ejecutar({
      empleadoId: persona,
      vigenteDesde: desde,
      sueldoMensual: monto,
      horario: dias.map(d =>
        d.trabaja
          ? {
              entrada: d.entrada,
              salida: d.salida,
              almuerzoMin: Number(d.almuerzo)
            }
          : null
      )
    });
  }

  return (
    <ModalFormulario
      titulo={empleadoId ? 'Cambiar condiciones' : 'Ficha de empleado'}
      onCerrar={onCerrar}
    >
      <form className="space-y-4" onSubmit={guardar} noValidate>
        <ErrorVisible texto={error} />
        {!empleadoId && (
          <label className="block">
            Empleado
            <select
              className={campo}
              value={persona}
              onChange={e => setPersona(e.target.value)}
              required
              data-autofocus
            >
              <option value="">Elige…</option>
              {equipo
                .filter(p => p.activo)
                .map(p => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            Sueldo mensual ($)
            <input
              className={campo}
              inputMode="decimal"
              autoComplete="off"
              value={sueldo}
              onChange={e => setSueldo(e.target.value)}
              required
            />
          </label>
          <label className="block">
            Rige desde
            <input
              className={campo}
              type="date"
              value={desde}
              onChange={e => setDesde(e.target.value)}
              required
            />
          </label>
        </div>
        <fieldset className="space-y-2">
          <legend className="font-semibold">Horario semanal</legend>
          {dias.map((d, i) => (
            <div
              key={DIAS_SEMANA[i]}
              className="grid grid-cols-[7rem_1fr_1fr_5rem] items-center gap-2 max-sm:grid-cols-2"
            >
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={d.trabaja}
                  onChange={e => cambiar(i, { trabaja: e.target.checked })}
                />
                {DIAS_SEMANA[i]}
              </label>
              {d.trabaja ? (
                <>
                  <input
                    className={campo}
                    type="time"
                    aria-label={`Entrada ${DIAS_SEMANA[i]}`}
                    value={d.entrada}
                    onChange={e => cambiar(i, { entrada: e.target.value })}
                    required
                  />
                  <input
                    className={campo}
                    type="time"
                    aria-label={`Salida ${DIAS_SEMANA[i]}`}
                    value={d.salida}
                    onChange={e => cambiar(i, { salida: e.target.value })}
                    required
                  />
                  <input
                    className={campo}
                    inputMode="numeric"
                    aria-label={`Minutos de almuerzo ${DIAS_SEMANA[i]}`}
                    title="Minutos de almuerzo"
                    value={d.almuerzo}
                    onChange={e => cambiar(i, { almuerzo: e.target.value })}
                  />
                </>
              ) : (
                <span className="col-span-3 text-slate-600 max-sm:col-span-1">
                  Descanso
                </span>
              )}
            </div>
          ))}
        </fieldset>
        <div className="flex gap-2">
          <button type="submit" className={boton} disabled={ocupado}>
            Guardar ficha
          </button>
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
        {empleadoId && (
          <fieldset className="space-y-2 border-t pt-3">
            <legend className="font-semibold">El empleado sale</legend>
            <label className="block">
              Último día trabajado
              <input
                className={campo}
                type="date"
                value={ultimoDia}
                onChange={e => setUltimoDia(e.target.value)}
              />
            </label>
            <button
              type="button"
              className={botonSecundario}
              disabled={ocupado || !ultimoDia}
              onClick={() => void ejecutar({ empleadoId, ultimoDia })}
            >
              Registrar salida
            </button>
          </fieldset>
        )}
      </form>
    </ModalFormulario>
  );
}
