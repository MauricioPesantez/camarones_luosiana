import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { getAuthenticatedUser } from '../session';
import { AccountError } from '../employee-account';
import { CajaNoDisponibleError } from '../caja';
import { NominaCalculoError } from './calculo';
import { NominaValidationError } from './validacion';

/** Devuelve el admin autenticado o la respuesta 401/403 que la ruta debe retornar. */
export async function exigirAdmin() {
  const actor = await getAuthenticatedUser();
  if (!actor)
    return {
      error: NextResponse.json({ error: 'Sesión requerida' }, { status: 401 })
    };
  if (actor.rol !== 'admin')
    return {
      error: NextResponse.json({ error: 'Acceso denegado' }, { status: 403 })
    };
  return { actor };
}

export function responderError(error: unknown, etiqueta: string) {
  if (error instanceof NominaValidationError || error instanceof SyntaxError)
    return NextResponse.json({ error: error.message }, { status: 400 });
  if (error instanceof NominaCalculoError || error instanceof AccountError)
    return NextResponse.json(
      { error: error.message },
      { status: error.status }
    );
  if (error instanceof CajaNoDisponibleError)
    return NextResponse.json({ error: error.message }, { status: 409 });
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  )
    return NextResponse.json(
      { error: 'Registro duplicado; vuelve a intentar' },
      { status: 409 }
    );
  console.error(`${etiqueta}:`, error);
  return NextResponse.json({ error: etiqueta }, { status: 500 });
}
