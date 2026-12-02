import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { pendientesPorDocumento, type MovimientoDeuda } from './employee-debt';

let seq = 0;
const mv = (
  id: string,
  tipo: string,
  monto: string,
  o: Partial<MovimientoDeuda> = {}
): MovimientoDeuda => ({
  id,
  secuencia: ++seq,
  tipo,
  monto: new Prisma.Decimal(monto),
  movimientoOrigenId: null,
  detalle: null,
  fecha: '2026-12-01',
  descripcion: id,
  ...o
});
// Devuelve [id, pendiente] y verifica el invariante Σ pendiente = max(Σ monto, 0).
function run(movs: MovimientoDeuda[]): [string, string][] {
  const res = pendientesPorDocumento(movs);
  const saldo = movs.reduce((a, m) => a.plus(m.monto), new Prisma.Decimal(0));
  const suma = res.reduce((a, p) => a.plus(p.pendiente), new Prisma.Decimal(0));
  assert.equal(suma.toFixed(2), Prisma.Decimal.max(saldo, 0).toFixed(2));
  return res.map(p => [p.movimientoId, p.pendiente.toFixed(2)]);
}
const base = () => [
  mv('m1', 'ADELANTO', '100.00'),
  mv('m2', 'CONSUMO', '6.75')
];

function main() {
  assert.deepEqual(run(base()), [
    ['m1', '100.00'],
    ['m2', '6.75']
  ]);
  // descuento manual sin asignación: cubre el más antiguo
  assert.deepEqual(run([...base(), mv('m3', 'DESCUENTO_SUELDO', '-50.00')]), [
    ['m1', '50.00'],
    ['m2', '6.75']
  ]);
  // descuento con asignación exacta
  const asig = { asignacion: [{ movimientoId: 'm2', monto: '6.75' }] };
  assert.deepEqual(
    run([...base(), mv('m3', 'DESCUENTO_SUELDO', '-6.75', { detalle: asig })]),
    [['m1', '100.00']]
  );
  // descuento revertido (manual y con asignación)
  const m3 = mv('m3', 'DESCUENTO_SUELDO', '-50.00');
  assert.deepEqual(
    run([
      ...base(),
      m3,
      mv('m4', 'REVERSO_LIQUIDACION', '50.00', { movimientoOrigenId: 'm3' })
    ]),
    [
      ['m1', '100.00'],
      ['m2', '6.75']
    ]
  );
  const m5 = mv('m5', 'DESCUENTO_SUELDO', '-6.75', { detalle: asig });
  assert.deepEqual(
    run([
      ...base(),
      m5,
      mv('m6', 'REVERSO_LIQUIDACION', '6.75', { movimientoOrigenId: 'm5' })
    ]),
    [
      ['m1', '100.00'],
      ['m2', '6.75']
    ]
  );
  // reverso con origen baja ese documento; sin origen abona por antigüedad
  assert.deepEqual(
    run([
      ...base(),
      mv('m3', 'REVERSO_CONSUMO', '-6.75', { movimientoOrigenId: 'm2' })
    ]),
    [['m1', '100.00']]
  );
  assert.deepEqual(run([...base(), mv('m3', 'REVERSO_ADELANTO', '-10.00')]), [
    ['m1', '90.00'],
    ['m2', '6.75']
  ]);
  // saldo a favor cubre cargos posteriores
  assert.deepEqual(
    run([
      ...base(),
      mv('m3', 'DESCUENTO_SUELDO', '-120.00'),
      mv('m4', 'CONSUMO', '20.00')
    ]),
    [['m4', '6.75']]
  );
  // apertura cuenta como documento; saldo a favor puro no deja pendientes
  assert.deepEqual(run([mv('m1', 'APERTURA', '30.00')]), [['m1', '30.00']]);
  assert.deepEqual(
    run([
      mv('m1', 'ADELANTO', '10.00'),
      mv('m2', 'DESCUENTO_SUELDO', '-25.00')
    ]),
    []
  );
}
try {
  main();
  console.log('employee debt tests passed');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
