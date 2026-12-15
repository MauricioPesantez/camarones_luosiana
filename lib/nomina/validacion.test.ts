import assert from 'node:assert/strict';
import {
  NominaValidationError,
  validarFicha,
  validarNovedad,
  validarPago,
  validarInicioPrimeraFicha,
  validarPrevisualizar,
  validarCalendario
} from './validacion';
import { CALENDARIO_DEFECTO } from './calculo';

const H = { entrada: '12:00', salida: '21:00', almuerzoMin: 60 };
const fichaOk = {
  empleadoId: 'e1',
  vigenteDesde: '2026-12-01',
  sueldoMensual: '480.00',
  horario: [null, H, H, H, H, H, H],
  activa: true
};
const novOk = {
  empleadoId: 'e1',
  fecha: '2026-12-01',
  tipo: 'HORARIO',
  salidaReal: '23:30',
  clientRequestId: 'k1'
};
const pagoOk = {
  empleadoId: 'e1',
  periodo: '2026-12-15',
  calculoHash: 'abc',
  montoCaja: '100.00',
  montoFuera: '140.00',
  seleccion: [],
  clientRequestId: 'k2'
};
const rechaza = (fn: () => unknown) => assert.throws(fn, NominaValidationError);

function main() {
  // ficha
  assert.equal(validarFicha(fichaOk).sueldoMensual, '480.00');
  assert.equal(
    validarFicha({ ...fichaOk, sueldoMensual: 480 }).sueldoMensual,
    '480'
  );
  rechaza(() =>
    validarFicha({
      ...fichaOk,
      horario: [null, H, H, H, H, H, { ...H, entrada: '24:00' }]
    })
  );
  rechaza(() =>
    validarFicha({
      ...fichaOk,
      horario: [null, H, H, H, H, H, { ...H, salida: '9:00' }]
    })
  );
  rechaza(() => validarFicha({ ...fichaOk, sueldoMensual: '0' }));
  rechaza(() => validarFicha({ ...fichaOk, sueldoMensual: '10000' }));
  rechaza(() => validarFicha({ ...fichaOk, sueldoMensual: '480.123' }));
  rechaza(() => validarFicha({ ...fichaOk, horario: Array(7).fill(null) }));
  rechaza(() => validarFicha({ ...fichaOk, horario: [null, H] }));
  rechaza(() =>
    validarFicha({
      ...fichaOk,
      horario: [null, { ...H, almuerzoMin: 181 }, H, H, H, H, H]
    })
  );
  rechaza(() => validarFicha({ ...fichaOk, vigenteDesde: '2026-02-30' }));

  // novedad
  assert.equal(validarNovedad(novOk, '2026-12-01').entradaReal, null);
  assert.equal(
    validarNovedad(
      { ...novOk, tipo: 'FALTA', salidaReal: undefined },
      '2026-12-01'
    ).tipo,
    'FALTA'
  );
  rechaza(() =>
    validarNovedad({ ...novOk, fecha: '2026-12-02' }, '2026-12-01')
  );
  rechaza(() =>
    validarNovedad({ ...novOk, salidaReal: undefined }, '2026-12-01')
  );
  rechaza(() => validarNovedad({ ...novOk, tipo: 'OTRO' }, '2026-12-01'));
  rechaza(() =>
    validarNovedad({ ...novOk, clientRequestId: '' }, '2026-12-01')
  );
  rechaza(() =>
    validarNovedad({ ...novOk, salidaReal: '25:00' }, '2026-12-01')
  );

  // pago
  assert.equal(validarPago(pagoOk).montoCaja, '100.00');
  rechaza(() => validarPago({ ...pagoOk, periodo: '2026-12-32' }));
  rechaza(() => validarPago({ ...pagoOk, montoCaja: '-1' }));
  rechaza(() => validarPago({ ...pagoOk, montoFuera: '1.234' }));
  rechaza(() => validarPago({ ...pagoOk, seleccion: 'm1' }));
  rechaza(() => validarPago({ ...pagoOk, seleccion: undefined }));
  rechaza(() =>
    validarPago({
      ...pagoOk,
      seleccion: [
        { movimientoId: 'm1', monto: '1.00' },
        { movimientoId: 'm1', monto: '2.00' }
      ]
    })
  );
  rechaza(() =>
    validarPago({ ...pagoOk, seleccion: [{ movimientoId: 'm1', monto: '0' }] })
  );
  rechaza(() => validarPago({ ...pagoOk, calculoHash: '' }));

  // previsualizar
  assert.equal(
    validarPrevisualizar({ periodo: '2026-12-15', seleccion: [] }).montoCaja,
    null
  );
  rechaza(() =>
    validarPrevisualizar({
      periodo: '2026-12-15',
      seleccion: [],
      montoCaja: '-5'
    })
  );
}
function inicioPrimeraFicha() {
  // hoy 2026-12-20 → quincena vigente desde 2026-12-16
  const cal = CALENDARIO_DEFECTO;
  validarInicioPrimeraFicha('2026-12-16', '2026-12-20', cal);
  validarInicioPrimeraFicha('2027-01-05', '2026-12-20', cal);
  rechaza(() => validarInicioPrimeraFicha('2026-12-15', '2026-12-20', cal));
  rechaza(() => validarInicioPrimeraFicha('2024-03-01', '2026-12-20', cal));
  // cobra 12 y 26: hoy 20 dic → periodo vigente desde el 13
  validarInicioPrimeraFicha('2026-12-13', '2026-12-20', { dia1: 12, dia2: 26 });
  rechaza(() =>
    validarInicioPrimeraFicha('2026-12-12', '2026-12-20', {
      dia1: 12,
      dia2: 26
    })
  );
}
function calendario() {
  const hoy = '2026-12-14';
  assert.deepEqual(
    validarCalendario({ dia1: 12, dia2: 26, ultimoCobro: '2026-12-12' }, hoy),
    {
      dia1: 12,
      dia2: 26,
      ultimoCobro: '2026-12-12'
    }
  );
  assert.equal(
    validarCalendario({ dia1: 15, dia2: 31, ultimoCobro: '' }, hoy).ultimoCobro,
    null
  );
  rechaza(() => validarCalendario({ dia1: 26, dia2: 12 }, hoy));
  rechaza(() => validarCalendario({ dia1: 12, dia2: 12 }, hoy));
  rechaza(() => validarCalendario({ dia1: 0, dia2: 12 }, hoy));
  rechaza(() => validarCalendario({ dia1: 12, dia2: 32 }, hoy));
  rechaza(() => validarCalendario({ dia1: '12', dia2: 26 }, hoy));
  rechaza(() =>
    validarCalendario({ dia1: 12, dia2: 26, ultimoCobro: '2026-12-15' }, hoy)
  );
}
try {
  inicioPrimeraFicha();
  calendario();
  main();
  console.log('nomina validacion tests passed');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
