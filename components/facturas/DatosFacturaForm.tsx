'use client';

import { useEffect, useId, useRef } from 'react';
import type { CompradorFactura } from '@/lib/facturacion/contrato';

export type ErrorDatosFactura = { error: string; campo?: string };

const CAMPOS = [
  {
    nombre: 'identificacion',
    etiqueta: 'Identificación',
    tipo: 'text',
    requerido: true
  },
  {
    nombre: 'razonSocial',
    etiqueta: 'Nombre o razón social',
    tipo: 'text',
    requerido: true
  },
  {
    nombre: 'correo',
    etiqueta: 'Correo de entrega',
    tipo: 'email',
    requerido: true
  },
  {
    nombre: 'telefono',
    etiqueta: 'Teléfono (opcional)',
    tipo: 'tel',
    requerido: false
  },
  {
    nombre: 'direccion',
    etiqueta: 'Dirección (opcional)',
    tipo: 'text',
    requerido: false
  }
] as const;

export default function DatosFacturaForm({
  valor,
  onCambio,
  error,
  disabled,
  requerida = false,
  telefonoSugerido
}: {
  valor: CompradorFactura | null;
  onCambio: (valor: CompradorFactura | null) => void;
  error: ErrorDatosFactura | null;
  disabled?: boolean;
  requerida?: boolean;
  /** Teléfono de la orden, para que el cajero solo lo confirme. */
  telefonoSugerido?: string | null;
}) {
  const id = useId();
  const campos = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (!error) return;
    const destino = campos.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]'
    );
    (
      destino ?? campos.current?.querySelector<HTMLElement>('[role="alert"]')
    )?.focus();
  }, [error, disabled]);

  const campoError = error?.campo?.replace(/^factura\./, '');
  const estado = (nombre: string) => ({
    'aria-invalid': campoError === nombre,
    'aria-describedby': campoError === nombre ? `${id}-error` : undefined
  });
  const claseCampo =
    'block min-h-12 w-full rounded-lg border border-gray-500 bg-white px-3 text-base text-slate-900 aria-invalid:border-red-600';

  return (
    <fieldset
      ref={campos}
      disabled={disabled}
      className="my-4 rounded-xl border border-gray-300 px-3 pb-3 text-slate-900"
    >
      <legend className="px-1 text-sm font-semibold">Datos fiscales</legend>
      {!requerida && (
        <div className="flex min-h-12 items-center gap-2">
          <input
            id={`${id}-activar`}
            name="solicitarFactura"
            type="checkbox"
            checked={valor !== null}
            aria-controls={`${id}-campos`}
            className="size-5 accent-blue-700"
            onChange={event =>
              onCambio(
                event.target.checked
                  ? {
                      tipoIdentificacion: '05',
                      identificacion: '',
                      razonSocial: '',
                      correo: '',
                      telefono: telefonoSugerido?.trim() || null
                    }
                  : null
              )
            }
          />
          <label
            htmlFor={`${id}-activar`}
            className="flex min-h-12 items-center font-semibold"
          >
            Factura
          </label>
        </div>
      )}
      <div
        id={`${id}-campos`}
        hidden={!valor}
        className={requerida ? 'mt-2' : undefined}
      >
        {valor && (
          <div className="grid gap-2">
            <div>
              <label
                htmlFor={`${id}-tipo`}
                className="block text-sm font-medium"
              >
                Tipo de identificación
              </label>
              <select
                id={`${id}-tipo`}
                name="tipoIdentificacion"
                className={claseCampo}
                value={valor.tipoIdentificacion}
                {...estado('tipoIdentificacion')}
                onChange={event =>
                  onCambio({
                    ...valor,
                    tipoIdentificacion: event.target
                      .value as CompradorFactura['tipoIdentificacion']
                  })
                }
              >
                <option value="05">Cédula</option>
                <option value="04">RUC de persona natural</option>
                <option value="06">Pasaporte</option>
              </select>
            </div>
            {CAMPOS.map(({ nombre, etiqueta, tipo, requerido }) => (
              <div key={nombre}>
                <label
                  htmlFor={`${id}-${nombre}`}
                  className="block text-sm font-medium"
                >
                  {etiqueta}
                </label>
                <input
                  id={`${id}-${nombre}`}
                  name={nombre}
                  type={tipo}
                  inputMode={
                    nombre === 'identificacion' &&
                    valor.tipoIdentificacion !== '06'
                      ? 'numeric'
                      : nombre === 'telefono'
                        ? 'tel'
                        : undefined
                  }
                  autoComplete="off"
                  spellCheck={nombre === 'razonSocial'}
                  maxLength={nombre === 'direccion' ? 300 : undefined}
                  className={claseCampo}
                  value={valor[nombre] ?? ''}
                  required={requerido}
                  {...estado(nombre)}
                  onChange={event =>
                    onCambio({ ...valor, [nombre]: event.target.value })
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          tabIndex={-1}
          className="mt-2 text-sm font-semibold text-red-700"
        >
          {error.error}
        </p>
      )}
    </fieldset>
  );
}
