import assert from 'node:assert/strict';
import {
  esCedulaValida,
  esRucPersonaNatural,
  validarComprador
} from './comprador';

assert.equal(esCedulaValida('1710034065'), true);
assert.equal(esCedulaValida('1710034066'), false);
assert.equal(esCedulaValida('3010000002'), true);
assert.equal(esCedulaValida('2510000009'), false);
assert.equal(esRucPersonaNatural('1728831635001'), true);
assert.equal(esRucPersonaNatural('1728831635002'), false);
assert.equal(esRucPersonaNatural('1790012345001'), false);

const cedula = {
  tipoIdentificacion: '05',
  identificacion: ' 1710034065 ',
  razonSocial: ' Persona de prueba ',
  correo: ' Comprador@Example.com '
};

assert.deepEqual(validarComprador(cedula), {
  ok: true,
  comprador: {
    tipoIdentificacion: '05',
    identificacion: '1710034065',
    razonSocial: 'Persona de prueba',
    correo: 'comprador@example.com',
    direccion: null,
    telefono: null
  }
});
const conDireccion = validarComprador({
  ...cedula,
  direccion: ' Av. Loja 1-23 y Remigio Crespo '
});
assert.equal(
  conDireccion.ok && conDireccion.comprador.direccion,
  'Av. Loja 1-23 y Remigio Crespo'
);
const sinDireccion = validarComprador({ ...cedula, direccion: '   ' });
assert.equal(sinDireccion.ok && sinDireccion.comprador.direccion, null);
assert.equal(
  validarComprador({ ...cedula, direccion: 'x'.repeat(301) }).ok,
  false
);
assert.equal(
  validarComprador({ ...cedula, direccion: 'x'.repeat(300) }).ok,
  true
);
for (const [entrada, esperado] of [
  [' 099 123-4567 ', '0991234567'],
  ['+593 (99) 123 4567', '+593991234567'],
  ['', null]
] as const) {
  const r = validarComprador({ ...cedula, telefono: entrada });
  assert.equal(r.ok && r.comprador.telefono, esperado, entrada);
}
for (const telefono of [
  '12345',
  '099-ABC-4567',
  '+5939912345678901',
  '09+91234567'
]) {
  assert.equal(validarComprador({ ...cedula, telefono }).ok, false, telefono);
}
assert.equal(validarComprador({ ...cedula, correo: 'sin-arroba' }).ok, false);
for (const correo of [
  'a..b@x.com',
  '.a@x.com',
  'a.@x.com',
  '"a"@x.com',
  'a(b)@x.com',
  'josé@x.com'
]) {
  assert.equal(validarComprador({ ...cedula, correo }).ok, false, correo);
}
assert.equal(validarComprador({ ...cedula, correo: 'a+b@gmail.com' }).ok, true);
assert.equal(validarComprador({ ...cedula, razonSocial: ' ' }).ok, false);
assert.equal(
  validarComprador({ ...cedula, tipoIdentificacion: '07' }).ok,
  false
);
assert.equal(validarComprador(null).ok, false);
assert.equal(
  validarComprador({
    ...cedula,
    tipoIdentificacion: '04',
    identificacion: '1728831635001'
  }).ok,
  true
);
assert.equal(
  validarComprador({
    ...cedula,
    tipoIdentificacion: '06',
    identificacion: 'AB123456'
  }).ok,
  true
);

console.log('comprador.test.ts OK');
