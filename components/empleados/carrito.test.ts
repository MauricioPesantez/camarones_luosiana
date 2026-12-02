import assert from 'node:assert/strict';
import { agregarLinea, cambiarCantidad } from './carrito';

const combo = { id: 'combo', precioEmpleado: 11.5 };
const bebida = { id: 'bebida', precioEmpleado: 1 };

// Un producto nuevo entra como una línea con cantidad 1 y sin picante elegido.
const una = agregarLinea([], combo);
assert.deepEqual(una, [
  { productoId: 'combo', cantidad: 1, precioEsperado: 11.5, nivelPicante: '' }
]);

// Repetir el producto sube la cantidad de su línea y conserva el picante ya elegido.
const conPicante = [{ ...una[0], nivelPicante: 'medio' }];
const dos = agregarLinea(conPicante, combo);
assert.equal(dos.length, 1, 'una línea por producto');
assert.equal(dos[0].cantidad, 2);
assert.equal(dos[0].nivelPicante, 'medio');

// Otro producto se agrega al final y el precio de empleado viaja como número.
const mezcla = agregarLinea(dos, {
  id: 'bebida',
  precioEmpleado: '1.00' as unknown as number
});
assert.deepEqual(
  mezcla.map(l => [l.productoId, l.cantidad, l.precioEsperado]),
  [
    ['combo', 2, 11.5],
    ['bebida', 1, 1]
  ]
);

// Stepper: sube, baja y elimina la línea al llegar a 0.
assert.equal(cambiarCantidad(mezcla, 'combo', 1)[0].cantidad, 3);
assert.equal(cambiarCantidad(mezcla, 'combo', -1)[0].cantidad, 1);
assert.deepEqual(
  cambiarCantidad(mezcla, 'bebida', -1).map(l => l.productoId),
  ['combo']
);

// No modifica la lista recibida.
const original = [agregarLinea([], bebida)[0]];
cambiarCantidad(original, 'bebida', -1);
agregarLinea(original, bebida);
assert.equal(original[0].cantidad, 1);

console.log('carrito de consumos: OK');
