import assert from 'node:assert/strict';
import {
  accionSri,
  cambiosPorRespuesta,
  facturaBloqueaEdicion
} from './estado';
import type { RespuestaSri } from './contrato';

const fecha = '2026-12-14T10:53:25-05:00';
const autorizada: RespuestaSri = {
  estado: 'AUTORIZADO',
  enviado: false,
  claveAcceso: '1'.repeat(49),
  fechaAutorizacion: fecha,
  importeTotal: '10.75',
  xmlAutorizado: '<autorizacion />'
};
assert.deepEqual(cambiosPorRespuesta('PENDIENTE', autorizada), {
  estado: 'AUTORIZADA',
  claveAcceso: autorizada.claveAcceso,
  xmlAutorizado: autorizada.xmlAutorizado,
  fechaAutorizacion: new Date(fecha),
  importeTotal: '10.75',
  ultimoError: null
});
assert.equal(
  cambiosPorRespuesta('PENDIENTE', { ...autorizada, xmlAutorizado: undefined })
    .estado,
  'EN_PROCESO'
);

for (const [respuesta, estado] of [
  ['DEVUELTA', 'DEVUELTA'],
  ['NO_AUTORIZADO', 'NO_AUTORIZADA'],
  ['DISCREPANCIA', 'DISCREPANCIA']
] as const) {
  const mensajes = [
    {
      identificador: '99',
      tipo: 'ERROR',
      mensaje: 'Respuesta de prueba',
      informacionAdicional: ''
    }
  ];
  assert.deepEqual(
    cambiosPorRespuesta('PENDIENTE', {
      estado: respuesta,
      mensajes,
      enviado: false
    }),
    { estado, mensajesSri: mensajes, ultimoError: 'Respuesta de prueba' }
  );
}
assert.equal(
  cambiosPorRespuesta('PENDIENTE', { estado: 'EN_PROCESO', enviado: false })
    .estado,
  'EN_PROCESO'
);

const fallo = {
  estado: '',
  enviado: false,
  error: { tipo: 'transitorio', mensaje: 'Conexión interrumpida' }
} as const;
assert.deepEqual(cambiosPorRespuesta('PENDIENTE', fallo), {
  estado: 'PENDIENTE',
  ultimoError: fallo.error.mensaje
});
assert.equal(cambiosPorRespuesta('EN_PROCESO', fallo).estado, 'EN_PROCESO');
assert.deepEqual(
  cambiosPorRespuesta('PENDIENTE', {
    ...fallo,
    error: { tipo: 'validacion', mensaje: 'El XML no es válido' }
  }),
  { estado: 'DEVUELTA', ultimoError: 'El XML no es válido' }
);

assert.equal(accionSri('PENDIENTE'), 'emitir');
assert.equal(accionSri('EN_PROCESO'), 'consultar');
assert.equal(accionSri('DISCREPANCIA'), null);
assert.equal(accionSri('AUTORIZADA'), null);
for (const estado of [
  'PENDIENTE',
  'EN_PROCESO',
  'AUTORIZADA',
  'DEVUELTA',
  'NO_AUTORIZADA',
  'DISCREPANCIA'
]) {
  assert.equal(facturaBloqueaEdicion(estado), true, estado);
}
for (const estado of [
  'SOLICITADA',
  'NO_EMITIDA',
  'CANCELADA',
  null,
  undefined
]) {
  assert.equal(facturaBloqueaEdicion(estado), false, String(estado));
}

console.log('estado.test.ts OK');
