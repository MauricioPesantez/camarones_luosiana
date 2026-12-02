'use client';

import { useState } from 'react';
import { crearEnvioIdempotente } from './envio';
export const campo =
  'w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900';
export const boton =
  'min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50';
export const botonSecundario =
  'min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 disabled:opacity-50';
export const botonPeligro =
  'min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 font-semibold text-red-700 disabled:opacity-50';
export const segmento =
  'min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white';
export const tarjeta =
  'rounded-xl bg-white p-4 shadow-sm border border-slate-200 space-y-3';
export const dinero = (valor: number | string) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(
    Number(valor)
  );
export const fecha = (valor: string) =>
  new Date(valor).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' });
export async function leer<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok)
    throw new Error(data.error || 'No se pudo consultar la información');
  return data;
}
export function useEnviar() {
  const [enviar] = useState(() => crearEnvioIdempotente());
  return enviar;
}
export function ErrorVisible({ texto }: { texto: string }) {
  return texto ? (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
      {texto}
    </p>
  ) : null;
}
export function AvisoExito({ texto }: { texto: string }) {
  return texto ? (
    <p role="status" className="rounded-lg bg-green-50 p-3 text-green-900">
      {texto}
    </p>
  ) : null;
}
