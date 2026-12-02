import assert from 'node:assert/strict';
import { montoATexto, periodoVecino, rangoLegible } from './formato';

assert.equal(montoATexto('12,5'), '12.50');
assert.equal(montoATexto(' 7 '), '7.00');
assert.equal(montoATexto('0.05'), '0.05');
assert.equal(montoATexto('1,234'), null);
assert.equal(montoATexto('-1'), null);
assert.equal(montoATexto(''), null);
assert.equal(periodoVecino('2026-12-1', 1), '2026-12-2');
assert.equal(periodoVecino('2026-12-2', 1), '2027-01-1');
assert.equal(periodoVecino('2027-01-1', -1), '2026-12-2');
assert.equal(periodoVecino('2026-01-1', -1), '2025-12-2');
assert.equal(rangoLegible('2026-12-01', '2026-12-15'), '1 – 15 dic 2026');
console.log('nomina formato tests passed');
