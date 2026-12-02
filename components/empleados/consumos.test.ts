import assert from 'node:assert/strict';
import { filtrarConsumos, montoDevolucion } from './consumos';

// "Ahora" = 15:00 del 1 dic en Ecuador (20:00 UTC).
const ahora = new Date('2026-12-01T20:00:00.000Z');
const c = (id: string, createdAt: string, empleadoId = 'e1') => ({
  id,
  createdAt,
  empleadoId
});
const lista = [
  c('hoy-noche', '2026-12-02T03:00:00.000Z'), // 22:00 del 1 dic en Ecuador
  c('ayer-noche', '2026-12-01T04:00:00.000Z'), // 23:00 del 30 nov en Ecuador
  c('hace-6', '2026-11-25T17:00:00.000Z', 'e2'),
  c('hace-7', '2026-11-24T17:00:00.000Z'),
  c('hace-29', '2026-11-02T17:00:00.000Z'),
  c('hace-30', '2026-11-01T17:00:00.000Z')
];
const ids = (periodo: 'hoy' | '7' | '30', emp = '') =>
  filtrarConsumos(lista, periodo, emp, ahora).map(x => x.id);

assert.deepEqual(ids('hoy'), ['hoy-noche'], 'hoy usa el día de Ecuador');
assert.deepEqual(
  ids('7'),
  ['hoy-noche', 'ayer-noche', 'hace-6'],
  'hoy + 6 días'
);
assert.deepEqual(
  ids('30'),
  ['hoy-noche', 'ayer-noche', 'hace-6', 'hace-7', 'hace-29'],
  'hoy + 29 días'
);
assert.deepEqual(ids('30', 'e2'), ['hace-6'], 'filtra por empleado');

const items = [
  { id: 'a', precioUnitario: 10.1, cantidad: 3 },
  { id: 'b', precioUnitario: 0.75, cantidad: 2 }
];
assert.equal(
  montoDevolucion(items, { a: { cantidad: '3' } }),
  30.3,
  'sin error de punto flotante'
);
assert.equal(
  montoDevolucion(items, { a: { cantidad: '0' }, b: { cantidad: '' } }),
  0
);
assert.equal(
  montoDevolucion(items, { a: { cantidad: '1' }, b: { cantidad: '2' } }),
  11.6
);
assert.equal(
  montoDevolucion(items, { a: { cantidad: '-2' }, b: { cantidad: '1' } }),
  0.75,
  'una cantidad negativa no resta'
);
assert.equal(
  montoDevolucion(items, { a: { cantidad: '9' } }),
  30.3,
  'no pasa de la cantidad de la línea'
);

console.log('consumos de empleados: OK');
