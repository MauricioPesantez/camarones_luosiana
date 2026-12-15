import { NextResponse } from 'next/server';
import { FacturaAdminError } from '@/lib/facturacion/emision';
import { LambdaNoDisponibleError } from '@/lib/facturacion/lambda';
import { getAuthenticatedUser, type AuthenticatedUser } from '@/lib/session';

export async function conAdminFacturas(
  ejecutar: (usuario: AuthenticatedUser) => Promise<Response>
) {
  try {
    const usuario = await getAuthenticatedUser();
    if (!usuario)
      return NextResponse.json({ error: 'Sesión requerida' }, { status: 401 });
    if (usuario.rol !== 'admin')
      return NextResponse.json({ error: 'Rol no autorizado' }, { status: 403 });
    return await ejecutar(usuario);
  } catch (error) {
    if (error instanceof FacturaAdminError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    if (error instanceof LambdaNoDisponibleError)
      return NextResponse.json({ error: error.message }, { status: 502 });
    console.error(
      'Error al administrar facturas',
      error instanceof Error ? error.name : 'desconocido'
    );
    return NextResponse.json(
      { error: 'No se pudo completar la operación' },
      { status: 500 }
    );
  }
}
