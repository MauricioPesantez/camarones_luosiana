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
import { diaCorto, periodoVecino, rangoLegible } from './formato';
import type { FilaEmpleado, ListaQuincena, PersonaEquipo } from './tipos';

function etiquetaEstado(f: FilaEmpleado) {
  if (f.estado === 'pagada') return 'Pagada';
  return f.resultado.dias.some(d => d.contratado) ? 'Por pagar' : 'Ajuste';
}

export default function NominaQuincenal() {
  const { usuario, loading, logout } = useAuth('admin');
  const [periodo, setPeriodo] = useState<string | null>(null);
  const [lista, setLista] = useState<ListaQuincena | null>(null);
  const [equipo, setEquipo] = useState<PersonaEquipo[]>([]);
  const [error, setError] = useState('');
  const [empleadoId, setEmpleadoId] = useState('');
  const [nuevaFicha, setNuevaFicha] = useState(false);

  const [version, setVersion] = useState(0);
  const cargar = () => setVersion(v => v + 1);

  useEffect(() => {
    if (usuario?.rol !== 'admin') return;
    let vigente = true;
    const q = periodo ? `?periodo=${periodo}` : '';
    Promise.all([
      leer<ListaQuincena>(`/api/admin/nomina${q}`),
      leer<{ empleados: PersonaEquipo[] }>('/api/empleados/cuentas')
    ])
      .then(([l, c]) => {
        if (!vigente) return;
        setError('');
        setLista(l);
        setEquipo(c.empleados);
        if (!periodo) setPeriodo(l.periodo);
      })
      .catch(e => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [usuario, periodo, version]);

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
        {empleadoId && lista ? (
          <DetalleQuincena
            empleadoId={empleadoId}
            periodo={lista.periodo}
            onVolver={() => {
              setEmpleadoId('');
              cargar();
            }}
          />
        ) : (
          lista && (
            <>
              <nav
                aria-label="Quincena"
                className="flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  className={botonSecundario}
                  aria-label="Quincena anterior"
                  onClick={() => setPeriodo(periodoVecino(lista.periodo, -1))}
                >
                  ‹
                </button>
                <div className="text-center">
                  <h2 className="text-lg font-bold">
                    {rangoLegible(lista.desde, lista.hasta)}
                  </h2>
                  <p className="text-sm text-slate-600">
                    {lista.sePuedePagar
                      ? 'Ya se puede pagar'
                      : `Se paga desde el ${diaCorto(lista.hasta)}`}
                  </p>
                </div>
                <button
                  type="button"
                  className={botonSecundario}
                  aria-label="Quincena siguiente"
                  onClick={() => setPeriodo(periodoVecino(lista.periodo, 1))}
                >
                  ›
                </button>
              </nav>

              <dl className="grid grid-cols-3 gap-2 text-center">
                <div className={tarjeta}>
                  <dt className="text-xs text-slate-600">Por pagar</dt>
                  <dd className="font-bold tabular-nums">
                    {dinero(lista.totales.porPagar)}
                  </dd>
                </div>
                <div className={tarjeta}>
                  <dt className="text-xs text-slate-600">Pagados</dt>
                  <dd className="font-bold tabular-nums">
                    {lista.totales.pagados} de {lista.totales.total}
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
                        {etiquetaEstado(f)} · Ganado {dinero(f.resultado.bruto)}{' '}
                        · Deuda −{dinero(f.resultado.descuentoDeuda)}
                      </p>
                    </div>
                    <p className="text-xl font-bold tabular-nums">
                      {dinero(f.resultado.neto)}
                    </p>
                    <button
                      type="button"
                      className={
                        f.estado === 'pagada' ? botonSecundario : boton
                      }
                      onClick={() => setEmpleadoId(f.empleadoId)}
                    >
                      {f.estado === 'pagada' ? 'Ver' : 'Pagar'}
                    </button>
                  </li>
                ))}
                {!lista.empleados.length && (
                  <li className={tarjeta}>
                    No hay empleados en nómina en esta quincena.
                  </li>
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
