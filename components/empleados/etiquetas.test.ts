import assert from 'node:assert/strict';
import {
  enRango,
  estadoConsumo,
  etiquetaMovimiento,
  refCorta
} from './etiquetas';

const movimientos: [string, string, 'cargo' | 'abono'][] = [
  ['APERTURA', 'Saldo de apertura', 'cargo'],
  ['ADELANTO', 'Adelanto', 'cargo'],
  ['CONSUMO', 'Consumo', 'cargo'],
  ['REVERSO_LIQUIDACION', 'Reverso de descuento', 'cargo'],
  ['DESCUENTO_SUELDO', 'Descuento de sueldo', 'abono'],
  ['REVERSO_ADELANTO', 'Adelanto anulado', 'abono'],
  ['REVERSO_CONSUMO', 'Devolución de consumo', 'abono'],
  ['FOO_BAR', 'Foo bar', 'cargo']
];
for (const [tipo, texto, tono] of movimientos)
  assert.deepEqual(etiquetaMovimiento(tipo), { texto, tono }, tipo);

const id = '3f2b9c1a-77de-4a10-9b21-000000000000';
assert.equal(refCorta(id, 12), '#12');
assert.equal(refCorta(id), '3f2b9c1a');
assert.equal(refCorta(id, null), '3f2b9c1a');

const gris = 'bg-slate-100 text-slate-600';
assert.deepEqual(estadoConsumo({ anulada: true, estado: 'entregada' }), {
  texto: 'Anulado',
  clase: gris
});
assert.deepEqual(estadoConsumo({ anulada: false, estado: 'entregada' }), {
  texto: 'Entregado',
  clase: 'bg-green-100 text-green-800'
});
assert.deepEqual(estadoConsumo({ anulada: false, estado: 'cancelada' }), {
  texto: 'Cancelado',
  clase: gris
});
assert.deepEqual(estadoConsumo({ anulada: false, estado: 'rechazada' }), {
  texto: 'Cancelado',
  clase: gris
});
assert.deepEqual(estadoConsumo({ anulada: false, estado: 'pendiente' }), {
  texto: 'Por regularizar',
  clase: 'bg-amber-100 text-amber-900'
});

// 03:00 UTC del día 2 es las 22:00 del día 1 en Ecuador; el mediodía UTC de fechaDescuento sigue siendo el mismo día.
const noche = '2026-12-02T03:00:00.000Z';
assert.equal(enRango(noche, '', ''), true, 'sin límites no filtra');
assert.equal(
  enRango(noche, '2026-12-01', '2026-12-01'),
  true,
  'usa el día de Ecuador y ambos límites son inclusivos'
);
assert.equal(enRango(noche, '2026-12-02', ''), false, 'antes de desde');
assert.equal(enRango(noche, '', '2026-11-30'), false, 'después de hasta');
assert.equal(
  enRango('2026-12-01T12:00:00.000Z', '2026-12-01', '2026-12-01'),
  true
);

console.log('etiquetas de empleados: OK');
