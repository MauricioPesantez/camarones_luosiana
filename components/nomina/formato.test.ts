import assert from 'node:assert/strict';
import { diaDeCobro, montoATexto, rangoLegible } from './formato';

assert.equal(montoATexto('12,5'), '12.50');
assert.equal(montoATexto(' 7 '), '7.00');
assert.equal(montoATexto('0.05'), '0.05');
assert.equal(montoATexto('1,234'), null);
assert.equal(montoATexto('-1'), null);
assert.equal(montoATexto(''), null);
assert.equal(rangoLegible('2026-12-01', '2026-12-15'), '1 – 15 dic 2026');
assert.equal(rangoLegible('2026-12-27', '2027-01-12'), '27 dic – 12 ene 2027');
assert.equal(diaDeCobro(12), 'el 12');
assert.equal(diaDeCobro(31), 'fin de mes');
console.log('nomina formato tests passed');
