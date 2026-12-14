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
    correo: 'comprador@example.com'
  }
});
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
