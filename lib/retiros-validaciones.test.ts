import assert from 'node:assert/strict';
import { validarAnulacion, validarRetiroNuevo } from './retiros-validaciones';
import { MONTO_MAXIMO_RETIRO } from '../types/retiro';

function base(extra: Record<string, unknown> = {}) {
  return {
    categoria: 'insumos',
    motivo: 'Compra de guantes',
    monto: 12.5,
    clientRequestId: 'req-1',
    ...extra
  };
}

function error(body: unknown, rol = 'mesero'): string {
  const resultado = validarRetiroNuevo(body, rol);
  assert.equal(resultado.ok, false, 'se esperaba un rechazo');
  return resultado.ok ? '' : resultado.error;
}

// Caso feliz: el monto queda normalizado a centavos exactos.
const valido = validarRetiroNuevo(base(), 'mesero');
assert.ok(valido.ok);
assert.equal(valido.data.metodoPago, 'efectivo');
assert.deepEqual(valido.data, {
  categoria: 'insumos',
  metodoPago: 'efectivo',
  motivo: 'Compra de guantes',
  monto: 12.5,
  beneficiarioId: null,
  clientRequestId: 'req-1'
});

// Los textos se recortan.
const conEspacios = validarRetiroNuevo(
  base({ motivo: '  Taxi al mercado  ' }),
  'mesero'
);
assert.ok(conEspacios.ok);
assert.equal(conEspacios.data.motivo, 'Taxi al mercado');

// Montos que no pueden salir de la caja.
assert.match(error(base({ monto: 0 })), /mayor que 0/);
assert.match(error(base({ monto: -5 })), /mayor que 0/);
assert.match(error(base({ monto: 'abc' })), /mayor que 0/);
assert.match(error(base({ monto: Infinity })), /mayor que 0/);
assert.match(error(base({ monto: 12.345 })), /2 decimales/);
assert.match(
  error(base({ monto: MONTO_MAXIMO_RETIRO + 0.01 })),
  /no puede superar/
);

// El techo exacto si pasa.
const enElTecho = validarRetiroNuevo(
  base({ monto: MONTO_MAXIMO_RETIRO }),
  'mesero'
);
assert.ok(enElTecho.ok);

// Un monto valido cuyo producto por 100 no es exacto en coma flotante.
const centavosIncomodos = validarRetiroNuevo(base({ monto: 18.35 }), 'mesero');
assert.ok(centavosIncomodos.ok, '18.35 es un monto valido');
assert.equal(centavosIncomodos.data.monto, 18.35);

// El monto puede llegar como texto desde un formulario.
const montoTexto = validarRetiroNuevo(base({ monto: '7.05' }), 'mesero');
assert.ok(montoTexto.ok);
assert.equal(montoTexto.data.monto, 7.05);

// Campos obligatorios.
assert.match(error(base({ motivo: '' })), /motivo/i);
assert.match(error(base({ motivo: '   ' })), /motivo/i);
assert.match(error(base({ clientRequestId: '' })), /identificador/i);
assert.match(error(base({ categoria: 'sueldos' })), /categoria/i);
assert.match(error(base({ categoria: undefined })), /categoria/i);
assert.match(error(null), /invalido/i);
assert.match(error([]), /invalido/i);
assert.match(error('retiro'), /invalido/i);

// La regla del adelanto va en los dos sentidos.
assert.match(error(base({ categoria: 'adelanto' })), /a quien se le entrega/i);
assert.match(
  error(base({ categoria: 'adelanto', beneficiarioId: '' })),
  /a quien se le entrega/i
);
assert.match(
  error(base({ categoria: 'insumos', beneficiarioId: 'usuario-2' })),
  /solo los adelantos/i
);

const adelanto = validarRetiroNuevo(
  base({
    categoria: 'adelanto',
    beneficiarioId: 'usuario-2',
    motivo: 'Adelanto quincena'
  }),
  'mesero'
);
assert.ok(adelanto.ok);
assert.equal(adelanto.data.beneficiarioId, 'usuario-2');

// Un beneficiario nulo o ausente fuera de adelanto es normal, no un error.
assert.ok(validarRetiroNuevo(base({ beneficiarioId: null }), 'mesero').ok);
assert.ok(validarRetiroNuevo(base({ beneficiarioId: undefined }), 'mesero').ok);

// El rol autenticado determina qué método y categoría puede registrar.
const datosAdelanto = { categoria: 'adelanto', beneficiarioId: 'u1' };
const porTransferencia = base({
  ...datosAdelanto,
  metodoPago: 'transferencia'
});
const adelantoAdmin = validarRetiroNuevo(porTransferencia, 'admin');
assert.ok(adelantoAdmin.ok);
assert.equal(adelantoAdmin.data.metodoPago, 'transferencia');
assert.match(error(porTransferencia), /solo.*efectivo/i);
assert.match(
  error(base({ ...datosAdelanto, metodoPago: 'efectivo' }), 'admin'),
  /transferencia/
);
assert.match(error(base(datosAdelanto), 'admin'), /transferencia/);
assert.match(error(base({ metodoPago: 'transferencia' }), 'admin'), /adelanto/);
assert.match(error(base({ metodoPago: 'cheque' })), /método/i);
assert.match(error(base({ metodoPago: null })), /método/i);
assert.match(error(base(), 'cocina'), /no puede registrar/);

// Anulacion.
const anulacion = validarAnulacion({ razon: ' Gasto duplicado ' });
assert.ok(anulacion.ok);
assert.deepEqual(anulacion.data, { razon: 'Gasto duplicado' });

assert.equal(validarAnulacion({ razon: '' }).ok, false);
assert.equal(validarAnulacion({ razon: '   ' }).ok, false);
assert.equal(validarAnulacion({}).ok, false);

// El autor de la anulacion sale de la sesion: un adminId en el cuerpo se ignora
// sin que eso convierta a nadie en administrador.
const conAdminIdEnElCuerpo = validarAnulacion({
  adminId: 'usuario-cualquiera',
  razon: 'Gasto duplicado'
});
assert.ok(conAdminIdEnElCuerpo.ok);
assert.deepEqual(conAdminIdEnElCuerpo.data, { razon: 'Gasto duplicado' });

console.log('retiros-validaciones tests passed');
