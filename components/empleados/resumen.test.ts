import assert from 'node:assert/strict';
import { resumenEmpleados } from './resumen';

const e = (nombre: string, pendiente: number) => ({ nombre, pendiente });

const r = resumenEmpleados([
  e('Zoe', 0),
  e('Ana', 10.1),
  e('Beto', 25),
  e('Carla', 10.1),
  e('Álvaro', 0)
]);
assert.deepEqual(
  r.filas.map(f => f.nombre),
  ['Beto', 'Ana', 'Carla', 'Álvaro', 'Zoe'],
  'mayor deuda primero y luego por nombre'
);
assert.equal(
  r.totalPendiente,
  45.2,
  'suma sin error de punto flotante (10.1 + 25 + 10.1)'
);
assert.equal(r.conSaldo, 3);

const vacio = resumenEmpleados([e('Ana', 0)]);
assert.deepEqual(
  { t: vacio.totalPendiente, n: vacio.conSaldo },
  { t: 0, n: 0 }
);

const original = [e('B', 1), e('A', 2)];
resumenEmpleados(original);
assert.deepEqual(
  original.map(f => f.nombre),
  ['B', 'A'],
  'no modifica la lista recibida'
);

console.log('resumen de empleados: OK');
