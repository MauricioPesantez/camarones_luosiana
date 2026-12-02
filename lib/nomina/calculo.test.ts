import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import type { FichaVersion, HorarioSemanal, Novedad } from './tipos';
import {
  calcularDia,
  novedadVigente,
  periodoDeFecha,
  rangoPeriodo
} from './calculo';

const t1 = new Date('2026-12-01T10:00:00Z');
const t2 = new Date('2026-12-01T11:00:00Z');
const nov = (o: Partial<Novedad> = {}): Novedad => ({
  id: 'n1',
  fecha: '2026-12-01',
  tipo: 'HORARIO',
  entradaReal: null,
  salidaReal: null,
  createdAt: t1,
  ...o
});

function main() {
  const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
  const semana: HorarioSemanal = [null, H, H, H, H, H, H]; // descansa domingo
  const ficha: FichaVersion = {
    id: 'f1',
    vigenteDesde: '2026-01-01',
    sueldoMensual: new Prisma.Decimal(480),
    horario: semana,
    activa: true
  };

  const dias15 = Array.from(
    { length: 15 },
    (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`
  );
  assert.deepEqual(rangoPeriodo('2026-12-1'), {
    desde: '2026-12-01',
    hasta: '2026-12-15',
    dias: dias15
  });
  assert.equal(rangoPeriodo('2026-02-2').dias.length, 13);
  assert.equal(rangoPeriodo('2026-12-2').dias.length, 16);
  assert.throws(() => rangoPeriodo('2026-13-1'));
  assert.equal(periodoDeFecha('2026-12-16'), '2026-12-2');
  assert.equal(periodoDeFecha('2026-12-15'), '2026-12-1');

  assert.equal(calcularDia('2026-12-01', ficha, null).minutosExtra, 0);
  assert.equal(
    calcularDia('2026-12-01', ficha, nov({ salidaReal: '23:30' })).minutosExtra,
    150
  );
  assert.equal(
    calcularDia('2026-12-01', ficha, nov({ salidaReal: '21:14' })).minutosExtra,
    0
  );
  assert.equal(
    calcularDia('2026-12-01', ficha, nov({ salidaReal: '20:44' }))
      .minutosDescontados,
    15
  );
  assert.equal(
    calcularDia(
      '2026-12-01',
      ficha,
      nov({ entradaReal: '13:00', salidaReal: '22:00' })
    ).minutosExtra,
    0
  );
  assert.equal(
    calcularDia('2026-12-01', ficha, nov({ salidaReal: '00:15' })).minutosExtra,
    195
  );

  // [RF 1] turno nocturno
  const noche: FichaVersion = {
    ...ficha,
    horario: [
      null,
      ...Array(6).fill({ entrada: '18:00', salida: '02:00', almuerzoMin: 0 })
    ] as HorarioSemanal
  };
  assert.equal(
    calcularDia('2026-12-01', noche, nov({ salidaReal: '03:15' })).minutosExtra,
    75
  );

  // domingo de descanso: todo el bloque es extra, menos almuerzo
  assert.equal(
    calcularDia(
      '2026-12-06',
      ficha,
      nov({ fecha: '2026-12-06', entradaReal: '12:00', salidaReal: '16:00' })
    ).minutosExtra,
    180
  );
  const mixta: FichaVersion = {
    ...ficha,
    horario: [null, H, H, H, H, H, { ...H, almuerzoMin: 30 }] as HorarioSemanal
  };
  assert.equal(
    calcularDia(
      '2026-12-06',
      mixta,
      nov({ fecha: '2026-12-06', entradaReal: '12:00', salidaReal: '16:00' })
    ).minutosExtra,
    180
  );

  assert.equal(
    calcularDia('2026-12-01', ficha, nov({ tipo: 'FALTA' })).falta,
    true
  );
  assert.equal(
    novedadVigente(
      [
        nov({ createdAt: t1 }),
        nov({ id: 'n2', tipo: 'ANULACION', createdAt: t2 })
      ],
      '2026-12-01'
    ),
    null
  );
  assert.equal(
    calcularDia('2026-12-01', { ...ficha, activa: false }, null).contratado,
    false
  );
}
try {
  main();
  console.log('nomina calculo tests passed');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
