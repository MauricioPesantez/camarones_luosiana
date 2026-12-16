import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import type {
  FichaVersion,
  HorarioSemanal,
  Novedad,
  PagoPrevio
} from './tipos';
import type { PendienteDocumento } from '../employee-debt';
import {
  calcularDia,
  calcularQuincena,
  conSalida,
  EXTRA_HORA_FIJA,
  NominaCalculoError,
  novedadVigente,
  CALENDARIO_DEFECTO,
  cobroAnterior,
  periodoDeFecha,
  periodosSinPagarAntes,
  periodosVecinos,
  primerDiaPagable,
  rangoPeriodo,
  siguienteCobro,
  type LineaCobro
} from './calculo';

const LEGADO: LineaCobro = {
  calendario: CALENDARIO_DEFECTO,
  ancla: null,
  conocidos: []
};
const R = (p: string) => rangoPeriodo(p, LEGADO);
/** calcularQuincena con `periodo` (día de cobro) en vez de `rango`, con el calendario 15/fin de mes. */
type ConPeriodo = Omit<Parameters<typeof calcularQuincena>[0], 'rango'> & {
  periodo: string;
};
const calcular = ({ periodo, ...o }: ConPeriodo) =>
  calcularQuincena({ ...o, rango: R(periodo) });

const t1 = new Date('2026-12-01T10:00:00Z');
const t2 = new Date('2026-12-01T11:00:00Z');
const D = (n: number | string) => new Prisma.Decimal(n);
const pend = (
  id: string,
  tipo: PendienteDocumento['tipo'],
  fecha: string,
  monto: string
): PendienteDocumento => ({
  movimientoId: id,
  tipo,
  fecha,
  descripcion: id,
  montoOriginal: D(monto),
  pendiente: D(monto)
});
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
  assert.deepEqual(R('2026-12-15'), {
    periodo: '2026-12-15',
    desde: dias15[0],
    hasta: dias15[14],
    diasNominales: 15
  });
  assert.equal(R('2026-02-28').diasNominales, 13);
  assert.equal(R('2026-12-31').diasNominales, 16);
  assert.throws(() => R('2026-12-14'), NominaCalculoError);
  assert.equal(periodoDeFecha('2026-12-16', LEGADO), '2026-12-31');
  assert.equal(periodoDeFecha('2026-12-15', LEGADO), '2026-12-15');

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
  // ---- Task 2: totales de quincena ----
  const base = {
    periodo: '2026-12-15',
    fichas: [ficha],
    novedades: [] as Novedad[],
    pendientes: [] as PendienteDocumento[],
    pagosPrevios: [] as PagoPrevio[],
    extraHoraFija: null // estas pruebas cubren el cálculo por sueldo
  };
  const q = (o: Partial<ConPeriodo>) => calcular({ ...base, ...o });
  const falta = (fecha: string) => nov({ fecha, tipo: 'FALTA' });
  assert.equal(q({}).lineas.base.toFixed(2), '240.00');
  assert.equal(
    q({
      periodo: '2026-12-31',
      fichas: [{ ...ficha, sueldoMensual: D(450) }]
    }).lineas.base.toFixed(2),
    '225.00'
  );
  assert.equal(q({ periodo: '2026-02-28' }).lineas.base.toFixed(2), '240.00');
  assert.equal(
    q({ novedades: [nov({ salidaReal: '23:30' })] }).lineas.extras.toFixed(2),
    '5.00'
  );
  assert.equal(
    q({ novedades: [nov({ tipo: 'FALTA' })] }).lineas.faltas.toFixed(2),
    '16.00'
  );
  assert.equal(
    q({
      novedades: [nov({ salidaReal: '20:44' })]
    }).lineas.tiempoDescontado.toFixed(2),
    '0.50'
  );
  const f2 = {
    ...ficha,
    id: 'f2',
    vigenteDesde: '2026-12-08',
    sueldoMensual: D(600)
  };
  assert.equal(q({ fichas: [ficha, f2] }).lineas.base.toFixed(2), '272.00');
  assert.equal(
    q({
      fichas: [{ ...ficha, vigenteDesde: '2026-12-11' }]
    }).lineas.base.toFixed(2),
    '80.00'
  );

  const adel = pend('m1', 'ADELANTO', '2026-12-03', '100.00');
  const c1 = pend('m2', 'CONSUMO', '2026-12-05', '6.75');
  const c2 = pend('m3', 'CONSUMO', '2026-12-09', '43.25');
  const adel2 = pend('m4', 'ADELANTO', '2026-12-13', '40.00');
  const todas = q({ pendientes: [adel, c1, c2, adel2] });
  assert.equal(todas.descuentoDeuda.toFixed(2), '190.00');
  assert.equal(todas.neto.toFixed(2), '50.00');
  assert.equal(todas.quedaPendiente.toFixed(2), '0.00');
  const elegido = q({
    pendientes: [adel, c1, c2, adel2],
    seleccion: [
      { movimientoId: 'm1', monto: '100.00' },
      { movimientoId: 'm2', monto: '6.75' },
      { movimientoId: 'm3', monto: '43.25' }
    ]
  });
  assert.equal(elegido.descuentoDeuda.toFixed(2), '150.00');
  assert.equal(elegido.quedaPendiente.toFixed(2), '40.00');
  assert.equal(elegido.neto.toFixed(2), '90.00');
  assert.equal(
    q({
      pendientes: [pend('m5', 'ADELANTO', '2026-12-02', '150.00')],
      seleccion: [{ movimientoId: 'm5', monto: '100.00' }]
    }).quedaPendiente.toFixed(2),
    '50.00'
  );
  assert.throws(() =>
    q({
      pendientes: [adel],
      seleccion: [{ movimientoId: 'm1', monto: '100.01' }]
    })
  );
  assert.throws(
    () =>
      q({
        pendientes: [adel],
        seleccion: [{ movimientoId: 'otro', monto: '1.00' }]
      }),
    (e: unknown) => e instanceof NominaCalculoError && e.status === 409
  );
  // [RF 5] deuda mayor que lo ganado
  const grande = q({
    pendientes: [pend('m6', 'ADELANTO', '2026-12-02', '300.00'), c1]
  });
  assert.equal(grande.deudas[0].descontar.toFixed(2), '240.00');
  assert.equal(grande.deudas[1].descontar.toFixed(2), '0.00');
  assert.equal(grande.neto.toFixed(2), '0.00');
  assert.throws(
    () =>
      q({
        pendientes: [pend('m6', 'ADELANTO', '2026-12-02', '300.00')],
        seleccion: [{ movimientoId: 'm6', monto: '250.00' }]
      }),
    (e: unknown) => e instanceof NominaCalculoError && e.status === 409
  );
  // bruto negativo
  const malo = q({
    periodo: '2026-12-31',
    fichas: [{ ...ficha, vigenteDesde: '2026-12-31' }],
    novedades: [falta('2026-12-31')]
  });
  assert.equal(malo.bruto.toFixed(2), '-1.00');
  assert.equal(malo.pagable, false);
  // ajustes por pagos previos
  const previo: PagoPrevio = {
    id: 'p1',
    ...R('2026-12-15'),
    lineas: {
      base: D(240),
      extras: D(0),
      tiempoDescontado: D(0),
      faltas: D(0)
    },
    ajustesAplicados: {}
  };
  const nov150 = nov({ salidaReal: '23:30' });
  const q2 = q({
    periodo: '2026-12-31',
    novedades: [nov150],
    pagosPrevios: [previo]
  });
  assert.deepEqual(
    q2.ajustes.map(a => [a.periodo, a.monto.toFixed(2)]),
    [['2026-12-15', '5.00']]
  );
  const yaAplicado: PagoPrevio = {
    id: 'p2',
    ...R('2026-12-31'),
    lineas: q2.lineas,
    ajustesAplicados: { '2026-12-15': '5.00' }
  };
  assert.equal(
    q({
      periodo: '2027-01-15',
      novedades: [nov150],
      pagosPrevios: [previo, yaAplicado]
    }).ajustes.length,
    0
  );
  const repago: PagoPrevio = {
    id: 'p3',
    ...R('2026-12-15'),
    lineas: { ...previo.lineas, extras: D(5) },
    ajustesAplicados: {}
  };
  assert.deepEqual(
    q({
      periodo: '2027-01-15',
      novedades: [nov150],
      pagosPrevios: [repago, yaAplicado]
    }).ajustes.map(a => [a.periodo, a.monto.toFixed(2)]),
    [['2026-12-15', '-5.00']]
  );
  const salio = q({
    periodo: '2026-12-31',
    fichas: [
      ficha,
      { ...ficha, id: 'f9', vigenteDesde: '2026-12-16', activa: false }
    ],
    novedades: [nov150],
    pagosPrevios: [previo]
  });
  assert.equal(salio.lineas.base.toFixed(2), '0.00');
  assert.equal(salio.neto.toFixed(2), '5.00');
  assert.equal(salio.pagable, true);
}
function salidaAMitad() {
  const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
  const f: FichaVersion = {
    id: 'f1',
    vigenteDesde: '2026-12-01',
    sueldoMensual: D(480),
    horario: [null, H, H, H, H, H, H] as HorarioSemanal,
    activa: true
  };
  const base = {
    periodo: '2026-12-15',
    novedades: [],
    pendientes: [],
    pagosPrevios: []
  };
  // sin salida: se paga al cierre de la quincena
  assert.equal(primerDiaPagable([f], '2026-12-15'), '2026-12-15');
  // con salida registrada (ultimo dia 2 dic): se puede pagar ese mismo dia
  const salio = conSalida([f], '2026-12-02');
  assert.equal(salio.length, 2);
  assert.equal(primerDiaPagable(salio, '2026-12-15'), '2026-12-02');
  // salida despues del cierre o en otra quincena: no adelanta nada
  assert.equal(
    primerDiaPagable(conSalida([f], '2026-12-20'), '2026-12-15'),
    '2026-12-15'
  );
  // sin ficha activa ese dia no hay proyeccion
  assert.equal(conSalida([], '2026-12-02').length, 0);
  // lo ganado hasta el 2 dic (martes): solo los dias 1 y 2 de 15, base 480/2/15*2
  const hastaHoy = calcular({ ...base, fichas: salio });
  assert.equal(hastaHoy.lineas.base.toFixed(2), '32.00');
  const completa = calcular({ ...base, fichas: [f] });
  assert.equal(completa.lineas.base.toFixed(2), '240.00');
}
function extraFija() {
  const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
  const f: FichaVersion = {
    id: 'f1',
    vigenteDesde: '2026-12-01',
    sueldoMensual: D(600),
    horario: [null, H, H, H, H, H, H] as HorarioSemanal,
    activa: true
  };
  // martes 1 dic: entra 08:30 y sale 22:30 -> 300 min extra = 5 h
  const n = [
    nov({ fecha: '2026-12-01', entradaReal: '08:30', salidaReal: '22:30' })
  ];
  const base = {
    periodo: '2026-12-15',
    fichas: [f],
    novedades: n,
    pendientes: [],
    pagosPrevios: []
  };
  assert.equal(EXTRA_HORA_FIJA, 2);
  // por defecto: $2 por hora sin importar el sueldo
  assert.equal(calcular(base).lineas.extras.toFixed(2), '10.00');
  assert.equal(
    calcular({
      ...base,
      fichas: [{ ...f, sueldoMensual: D(1200) }]
    }).lineas.extras.toFixed(2),
    '10.00'
  );
  // el cálculo por sueldo sigue disponible: 5 h x (600 / 240)
  assert.equal(
    calcular({ ...base, extraHoraFija: null }).lineas.extras.toFixed(2),
    '12.50'
  );
  // lo descontado por llegar tarde no cambia: sigue por sueldo
  const tarde = [nov({ fecha: '2026-12-01', entradaReal: '13:00' })];
  assert.equal(
    calcular({
      ...base,
      novedades: tarde
    }).lineas.tiempoDescontado.toFixed(2),
    '2.50'
  );
}
function calendarioPropio() {
  // cobra los 12 y 26: cada cobro es medio sueldo, dure lo que dure el periodo
  const cal = { dia1: 12, dia2: 26 };
  assert.equal(siguienteCobro('2026-12-12', cal), '2026-12-26');
  assert.equal(siguienteCobro('2026-12-26', cal), '2027-01-12');
  assert.equal(cobroAnterior('2026-12-12', cal), '2026-11-26');
  // fin de mes y meses cortos: el 31 cae el último día; 30 y 31 en febrero no duplican
  assert.equal(siguienteCobro('2027-02-15', CALENDARIO_DEFECTO), '2027-02-28');
  assert.equal(
    siguienteCobro('2027-02-27', { dia1: 30, dia2: 31 }),
    '2027-02-28'
  );
  assert.equal(
    siguienteCobro('2027-02-28', { dia1: 30, dia2: 31 }),
    '2027-03-30'
  );

  // cobró por última vez el 12 dic: el siguiente periodo es 13–26 dic
  const linea: LineaCobro = {
    calendario: cal,
    ancla: '2026-12-12',
    conocidos: []
  };
  assert.equal(periodoDeFecha('2026-12-14', linea), '2026-12-26');
  assert.equal(periodoDeFecha('2026-12-10', linea), '2026-12-26');
  assert.deepEqual(rangoPeriodo('2026-12-26', linea), {
    periodo: '2026-12-26',
    desde: '2026-12-13',
    hasta: '2026-12-26',
    diasNominales: 14
  });
  assert.throws(() => rangoPeriodo('2026-12-12', linea), NominaCalculoError);
  assert.throws(() => rangoPeriodo('2026-12-31', linea), NominaCalculoError);
  const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
  const ficha: FichaVersion = {
    id: 'f1',
    vigenteDesde: '2026-01-01',
    sueldoMensual: D(480),
    horario: [H, H, H, H, H, H, H] as HorarioSemanal,
    activa: true
  };
  const vacio = { novedades: [], pendientes: [], pagosPrevios: [] };
  const corto = calcularQuincena({
    ...vacio,
    fichas: [ficha],
    rango: rangoPeriodo('2026-12-26', linea)
  });
  assert.equal(corto.lineas.base.toFixed(2), '240.00');
  const largo = calcularQuincena({
    ...vacio,
    fichas: [ficha],
    rango: rangoPeriodo('2027-01-12', linea)
  });
  assert.equal(largo.lineas.base.toFixed(2), '240.00');

  // último cobro fuera de los días de cobro (10 dic): el primer periodo es solo 11–12 dic, proporcional
  const desfasado: LineaCobro = { ...linea, ancla: '2026-12-10' };
  const r = rangoPeriodo('2026-12-12', desfasado);
  assert.deepEqual([r.desde, r.diasNominales], ['2026-12-11', 16]);
  assert.equal(
    calcularQuincena({
      ...vacio,
      fichas: [ficha],
      rango: r
    }).lineas.base.toFixed(2),
    '30.00' // 240 / 16 × 2
  );

  // cambio de días después de un pago con 15/fin: el periodo pagado conserva su rango
  const pagado = R('2026-12-15');
  const cambio: LineaCobro = {
    calendario: cal,
    ancla: '2026-12-15',
    conocidos: [pagado]
  };
  assert.deepEqual(rangoPeriodo('2026-12-15', cambio), pagado);
  const sig = rangoPeriodo('2026-12-26', cambio);
  assert.deepEqual([sig.desde, sig.diasNominales], ['2026-12-16', 14]);
  assert.deepEqual(periodosVecinos('2026-12-26', cambio), {
    anterior: '2026-12-15',
    siguiente: '2027-01-12'
  });
  assert.deepEqual(periodosVecinos('2026-12-15', cambio), {
    anterior: null,
    siguiente: '2026-12-26'
  });
  // un pago revertido queda pendiente aunque esté antes del ancla
  assert.deepEqual(
    periodosSinPagarAntes('2027-01-12', cambio, new Set(), '2026-12-01'),
    ['2026-12-15', '2026-12-26']
  );
  assert.deepEqual(
    periodosSinPagarAntes(
      '2027-01-12',
      cambio,
      new Set(['2026-12-15']),
      '2026-12-01'
    ),
    ['2026-12-26']
  );
}
try {
  main();
  calendarioPropio();
  extraFija();
  salidaAMitad();
  console.log('nomina calculo tests passed');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
