'use client';

import AppShell from '@/components/shell/AppShell';
import ListaFacturas from '@/components/facturas/ListaFacturas';
import { useAuth } from '@/lib/auth';

export default function FacturasPage() {
  const { usuario, loading, logout } = useAuth();
  if (loading || usuario?.rol !== 'admin') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-100 text-xl">
        {loading ? 'Cargando…' : 'Acceso denegado'}
      </div>
    );
  }
  return (
    <AppShell
      usuario={usuario}
      onLogout={logout}
      titulo="Facturas"
      activoId="facturas"
    >
      <ListaFacturas />
    </AppShell>
  );
}
