'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import AppShell from '@/components/shell/AppShell';
import {
  boton,
  botonSecundario,
  dinero,
  ErrorVisible,
  leer,
  tarjeta
} from '@/components/empleados/ui';
import DetalleQuincena from './DetalleQuincena';
import FichaNominaForm from './FichaNominaForm';
import { diaCorto, rangoLegible } from './formato';
import type { FilaEmpleado, ListaQuincena, PersonaEquipo } from './tipos';

function etiquetaEstado(f: FilaEmpleado) {
  if (f.estado === 'pagada') return 'Pagada';
  if (!f.resultado.dias.some(d => d.contratado)) return 'Ajuste';
  return f.sePuedePagar
    ? 'Lista para pagar'
    : `Se paga el ${diaCorto(f.resultado.hasta)}`;
}

export default function NominaQuincenal() {
  const { usuario, loading, logout } = useAuth('admin');
  const [lista, setLista] = useState<ListaQuincena | null>(null);
  const [equipo, setEquipo] = useState<PersonaEquipo[]>([]);
  const [error, setError] = useState('');
  const [elegido, setElegido] = useState<FilaEmpleado | null>(null);
  const [nuevaFicha, setNuevaFicha] = useState(false);

  const [version, setVersion] = useState(0);
  const cargar = () => setVersion(v => v + 1);

  useEffect(() => {
    if (usuario?.rol !== 'admin') return;
    let vigente = true;
    Promise.all([
      leer<ListaQuincena>('/api/admin/nomina'),
      leer<{ empleados: PersonaEquipo[] }>('/api/empleados/cuentas')
    ])
      .then(([l, c]) => {
        if (!vigente) return;
        setError('');
        setLista(l);
        setEquipo(c.empleados);
      })
      .catch(e => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [usuario, version]);

  if (loading || !usuario) return <p className="p-6">Cargando…</p>;
  if (usuario.rol !== 'admin')
    return <p className="p-6">Acceso reservado al administrador.</p>;

  return (
    <AppShell
      usuario={usuario}
      onLogout={logout}
      titulo="Nómina"
      activoId="nomina"
    >
      <div className="mx-auto max-w-3xl space-y-4 p-4 text-gray-900">
        <ErrorVisible texto={error} />
        {elegido ? (
          <DetalleQuincena
            empleadoId={elegido.empleadoId}
            periodoInicial={elegido.resultado.periodo}
            onVolver={() => {
              setElegido(null);
              cargar();
            }}
          />
        ) : (
          lista && (
            <>
              <dl className="grid grid-cols-3 gap-2 text-center">
                <div className={tarjeta}>
                  <dt className="text-xs text-slate-600">Por pagar hoy</dt>
                  <dd className="font-bold tabular-nums">
                    {dinero(lista.totales.porPagar)}
                  </dd>
                </div>
                <div className={tarjeta}>
                  <dt className="text-xs text-slate-600">Listos para pagar</dt>
                  <dd className="font-bold tabular-nums">
                    {lista.totales.listos} de {lista.totales.total}
                  </dd>
                </div>
                <div className={tarjeta}>
                  <dt className="text-xs text-slate-600">Deuda que queda</dt>
                  <dd className="font-bold tabular-nums">
                    {dinero(lista.totales.deudaQueda)}
                  </dd>
                </div>
              </dl>

              <ul className="space-y-2">
                {lista.empleados.map(f => (
                  <li
                    key={f.empleadoId}
                    className={`${tarjeta} flex items-center justify-between gap-3`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{f.nombre}</p>
                      <p className="text-sm text-slate-600">
                        {rangoLegible(f.resultado.desde, f.resultado.hasta)}
                      </p>
                      <p className="text-sm text-slate-600">
                        {etiquetaEstado(f)} · Ganado {dinero(f.resultado.bruto)}{' '}
                        · Deuda −{dinero(f.resultado.descuentoDeuda)}
                      </p>
                    </div>
                    <p className="text-xl font-bold tabular-nums">
                      {dinero(f.resultado.neto)}
                    </p>
                    <button
                      type="button"
                      className={f.sePuedePagar ? boton : botonSecundario}
                      onClick={() => setElegido(f)}
                    >
                      {f.estado === 'pagada' || !f.sePuedePagar
                        ? 'Ver'
                        : 'Pagar'}
                    </button>
                  </li>
                ))}
                {!lista.empleados.length && (
                  <li className={tarjeta}>No hay empleados en nómina.</li>
                )}
              </ul>

              <button
                type="button"
                className={botonSecundario}
                onClick={() => setNuevaFicha(true)}
              >
                + Ficha de empleado
              </button>
            </>
          )
        )}
        {nuevaFicha && (
          <FichaNominaForm
            equipo={equipo}
            onCerrar={() => setNuevaFicha(false)}
            onGuardada={() => {
              setNuevaFicha(false);
              cargar();
            }}
          />
        )}
      </div>
    </AppShell>
  );
}
