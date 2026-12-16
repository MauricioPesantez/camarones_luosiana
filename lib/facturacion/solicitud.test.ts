import assert from 'node:assert/strict';
import {
  armarSolicitudFactura,
  SolicitudInvalidaError,
  type FacturaReservada,
  type OrdenParaFactura
} from './solicitud';

const factura: FacturaReservada = {
  estab: '001',
  ptoEmi: '002',
  secuencial: 7,
  fechaEmision: '2026-12-14',
  codigoNumerico: '00000042',
  comprador: {
    tipoIdentificacion: '05',
    identificacion: '1710034065',
    razonSocial: 'Persona de prueba',
    correo: 'comprador@example.com'
  }
};

const producto = {
  productoId: 'P01',
  nombre: 'Combo',
  cantidad: 2,
  precioUnitario: '4.50',
  precioCarta: null,
  esCortesia: false
};

const efectivo = {
  metodoPago: 'efectivo',
  monto: '10.75',
  estado: 'CONFIRMADO'
};
const transferencia = {
  metodoPago: 'transferencia',
  monto: '8.00',
  estado: 'CONFIRMADO'
};
const local: OrdenParaFactura = {
  numeroDiario: 12,
  tipoOrden: 'local',
  total: '10.75',
  costoEnvio: null,
  recargo: null,
  descuento: '0.00',
  metodoPagoPrevisto: null,
  items: [
    producto,
    {
      ...producto,
      productoId: 'P02',
      nombre: 'Bebida',
      cantidad: 1,
      precioUnitario: '1.75'
    }
  ],
  cobros: [efectivo]
};

const solicitud = armarSolicitudFactura(local, factura);
assert.equal(solicitud.accion, 'emitir');
assert.equal(solicitud.secuencial, '000000007');
assert.deepEqual(solicitud.lineas[0], {
  codigo: 'P01',
  descripcion: 'Combo',
  cantidad: '2',
  precioUnitario: '4.50',
  descuento: '0.00'
});
assert.deepEqual(solicitud.pagos, [{ formaPago: '01', total: '10.75' }]);
assert.deepEqual(solicitud.infoAdicional, {
  Orden: '#12',
  Email: 'comprador@example.com'
});

for (const nombre of ['', '   ']) {
  assert.throws(
    () =>
      armarSolicitudFactura(
        {
          ...local,
          items: [{ ...producto, nombre }, local.items[1]]
        },
        factura
      ),
    SolicitudInvalidaError
  );
}

const envases = armarSolicitudFactura(
  {
    ...local,
    total: '12.00',
    recargo: '1.25',
    cobros: [{ ...efectivo, monto: '12.00' }]
  },
  factura
);
assert.deepEqual(envases.lineas.at(-1), {
  codigo: 'ENVASE',
  descripcion: 'Envases',
  cantidad: '1',
  precioUnitario: '1.25',
  descuento: '0.00'
});

const prorrateada = armarSolicitudFactura(
  {
    ...local,
    total: '8.99',
    descuento: '1.00',
    items: ['P1', 'P2', 'P3'].map(productoId => ({
      ...producto,
      productoId,
      cantidad: 1,
      precioUnitario: '3.33'
    })),
    cobros: [{ ...efectivo, monto: '8.99' }]
  },
  factura
);
assert.deepEqual(
  prorrateada.lineas.map(({ descuento }) => descuento),
  ['0.34', '0.33', '0.33']
);

const cortesia = armarSolicitudFactura(
  {
    ...local,
    total: '0.00',
    items: [
      {
        ...producto,
        cantidad: 1,
        precioUnitario: '0.00',
        precioCarta: '3.50',
        esCortesia: true
      }
    ],
    cobros: []
  },
  factura
);
assert.equal(cortesia.lineas[0].precioUnitario, '3.50');
assert.equal(cortesia.lineas[0].descuento, '3.50');
assert.deepEqual(cortesia.pagos, [{ formaPago: '01', total: '0.00' }]);

const domicilio: OrdenParaFactura = {
  ...local,
  tipoOrden: 'domicilio',
  total: '13.00',
  costoEnvio: '3.00',
  metodoPagoPrevisto: 'efectivo',
  items: [{ ...producto, precioUnitario: '5.00' }],
  cobros: [{ ...efectivo, monto: '13.00' }]
};
assert.deepEqual(armarSolicitudFactura(domicilio, factura).pagos, [
  { formaPago: '01', total: '10.00' }
]);
assert.deepEqual(
  armarSolicitudFactura(
    {
      ...domicilio,
      metodoPagoPrevisto: 'transferencia',
      cobros: [transferencia, { ...efectivo, monto: '5.00' }]
    },
    factura
  ).pagos,
  [
    { formaPago: '20', total: '5.00' },
    { formaPago: '01', total: '5.00' }
  ]
);
assert.deepEqual(
  armarSolicitudFactura(
    {
      ...domicilio,
      metodoPagoPrevisto: 'transferencia',
      cobros: [
        { ...transferencia, monto: '2.00' },
        { ...efectivo, monto: '11.00' }
      ]
    },
    factura
  ).pagos,
  [{ formaPago: '01', total: '10.00' }]
);
assert.deepEqual(
  armarSolicitudFactura(
    {
      ...local,
      cobros: [
        ...local.cobros,
        { ...transferencia, estado: 'REEMBOLSO_PENDIENTE' }
      ]
    },
    factura
  ).pagos,
  solicitud.pagos
);
assert.throws(
  () =>
    armarSolicitudFactura(
      { ...local, cobros: [{ ...efectivo, monto: '10.00' }] },
      factura
    ),
  SolicitudInvalidaError
);
assert.throws(
  () => armarSolicitudFactura({ ...local, total: '11.00' }, factura),
  SolicitudInvalidaError
);

console.log('solicitud.test.ts OK');
