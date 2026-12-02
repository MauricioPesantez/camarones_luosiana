import { Prisma, type PagoQuincena } from '@prisma/client';
import { requestHash } from '../employee-account';
import {
  pendientesPorDocumento,
  type MovimientoDeuda,
  type PendienteDocumento
} from '../employee-debt';
import { obtenerFechaEcuador } from '../fecha-ecuador';
import {
  calcularLineasTiempo,
  calcularQuincena,
  conSalida,
  periodoDeFecha,
  rangoPeriodo
} from './calculo';
import type {
  FichaVersion,
  HorarioSemanal,
  LineasTiempo,
  Novedad,
  PagoPrevio,
  ResultadoQuincena,
  TipoNovedad
} from './tipos';

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const s2 = (d: Prisma.Decimal) => d.toFixed(2);

export function serializarResultado(r: ResultadoQuincena) {
  return {
    ...r,
    lineas: serLineas(r.lineas),
    ajustes: r.ajustes.map(a => ({ periodo: a.periodo, monto: s2(a.monto) })),
    totalAjustes: s2(r.totalAjustes),
    bruto: s2(r.bruto),
    deudas: r.deudas.map(d => ({
      ...d,
      montoOriginal: s2(d.montoOriginal),
      pendiente: s2(d.pendiente),
      descontar: s2(d.descontar)
    })),
    descuentoDeuda: s2(r.descuentoDeuda),
    pendienteTotal: s2(r.deudas.reduce((a, d) => a.plus(d.pendiente), D(0))),
    quedaPendiente: s2(r.quedaPendiente),
    neto: s2(r.neto)
  };
}
export type ResultadoSerializado = ReturnType<typeof serializarResultado>;

const serLineas = (l: LineasTiempo) => ({
  base: s2(l.base),
  extras: s2(l.extras),
  tiempoDescontado: s2(l.tiempoDescontado),
  faltas: s2(l.faltas)
});
const desLineas = (l: Record<keyof LineasTiempo, string>): LineasTiempo => ({
  base: D(l.base),
  extras: D(l.extras),
  tiempoDescontado: D(l.tiempoDescontado),
  faltas: D(l.faltas)
});

function deserializarResultado(r: ResultadoSerializado): ResultadoQuincena {
  return {
    ...r,
    lineas: desLineas(r.lineas),
    ajustes: r.ajustes.map(a => ({ periodo: a.periodo, monto: D(a.monto) })),
    totalAjustes: D(r.totalAjustes),
    bruto: D(r.bruto),
    deudas: r.deudas.map(d => ({
      ...d,
      montoOriginal: D(d.montoOriginal),
      pendiente: D(d.pendiente),
      descontar: D(d.descontar)
    })),
    descuentoDeuda: D(r.descuentoDeuda),
    quedaPendiente: D(r.quedaPendiente),
    neto: D(r.neto)
  };
}

/** Lo que se guarda en `PagoQuincena.snapshot`: el resultado y los ajustes que este pago aplicó. */
export function snapshotDePago(r: ResultadoQuincena) {
  return {
    version: 1,
    ...serializarResultado(r),
    ajustesAplicados: Object.fromEntries(
      r.ajustes.map(a => [a.periodo, s2(a.monto)])
    )
  };
}

export async function cargarFichas(
  db: Db,
  empleadoId: string
): Promise<FichaVersion[]> {
  const filas = await db.fichaNomina.findMany({
    where: { empleadoId },
    orderBy: { vigenteDesde: 'asc' }
  });
  return filas.map(f => ({
    id: f.id,
    vigenteDesde: f.vigenteDesde,
    sueldoMensual: f.sueldoMensual,
    horario: f.horario as unknown as HorarioSemanal,
    activa: f.activa
  }));
}

export async function cargarNovedades(
  db: Db,
  empleadoId: string
): Promise<Novedad[]> {
  const filas = await db.novedadAsistencia.findMany({
    where: { empleadoId },
    orderBy: { createdAt: 'asc' }
  });
  return filas.map(n => ({
    id: n.id,
    fecha: n.fecha,
    tipo: n.tipo as TipoNovedad,
    entradaReal: n.entradaReal,
    salidaReal: n.salidaReal,
    createdAt: n.createdAt
  }));
}

function pagoPrevio(p: PagoQuincena): PagoPrevio {
  const snap = p.snapshot as unknown as ResultadoSerializado & {
    ajustesAplicados?: Record<string, string>;
  };
  return {
    id: p.id,
    periodo: p.periodo,
    lineas: desLineas(snap.lineas),
    ajustesAplicados: snap.ajustesAplicados ?? {}
  };
}

/** Pendientes por documento con su descripción legible (productos del consumo, motivo del adelanto). */
export async function cargarPendientes(
  db: Db,
  empleadoId: string
): Promise<PendienteDocumento[]> {
  const movs = await db.movimientoCuentaEmpleado.findMany({
    where: { empleadoId },
    orderBy: { secuencia: 'asc' }
  });
  const ordenIds = movs
    .filter(m => m.tipo === 'CONSUMO' && m.ordenId)
    .map(m => m.ordenId as string);
  const retiroIds = movs
    .filter(m => m.tipo === 'ADELANTO' && m.retiroId)
    .map(m => m.retiroId as string);
  const [ordenes, retiros] = await Promise.all([
    ordenIds.length
      ? db.orden.findMany({
          where: { id: { in: ordenIds } },
          select: {
            id: true,
            items: {
              select: {
                cantidad: true,
                nombreProducto: true,
                producto: { select: { nombre: true } }
              }
            }
          }
        })
      : [],
    retiroIds.length
      ? db.retiroCaja.findMany({
          where: { id: { in: retiroIds } },
          select: { id: true, motivo: true }
        })
      : []
  ]);
  const productos = new Map(
    ordenes.map(o => [
      o.id,
      o.items
        .map(i => `${i.cantidad} ${i.nombreProducto ?? i.producto.nombre}`)
        .join(', ')
    ])
  );
  const motivos = new Map(retiros.map(r => [r.id, r.motivo]));
  const deuda: MovimientoDeuda[] = movs.map(m => ({
    id: m.id,
    secuencia: m.secuencia,
    tipo: m.tipo,
    monto: m.monto,
    movimientoOrigenId: m.movimientoOrigenId,
    detalle: m.detalle,
    fecha: obtenerFechaEcuador(m.fechaHecho ?? m.createdAt),
    descripcion:
      (m.ordenId && productos.get(m.ordenId)) ||
      (m.retiroId && motivos.get(m.retiroId)) ||
      m.motivo
  }));
  return pendientesPorDocumento(deuda);
}

export async function cargarQuincena(
  db: Db,
  empleadoId: string,
  periodo: string,
  seleccion?: import('./tipos').SeleccionDeuda[]
) {
  rangoPeriodo(periodo);
  const [fichas, novedades, pagos, pendientes] = await Promise.all([
    cargarFichas(db, empleadoId),
    cargarNovedades(db, empleadoId),
    db.pagoQuincena.findMany({ where: { empleadoId, estado: 'pagado' } }),
    cargarPendientes(db, empleadoId)
  ]);
  const pago = pagos.find(p => p.periodo === periodo) ?? null;
  const resultado = pago
    ? deserializarResultado(pago.snapshot as unknown as ResultadoSerializado)
    : calcularQuincena({
        periodo,
        fichas,
        novedades,
        pendientes,
        seleccion,
        pagosPrevios: pagos.map(pagoPrevio)
      });
  // No incluye la selección (decisión del admin) pero sí todo lo que puede cambiar por detrás.
  const calculoHash = requestHash({
    lineas: serLineas(resultado.lineas),
    ajustes: resultado.ajustes.map(a => [a.periodo, s2(a.monto)]),
    pendientes: pendientes.map(p => [p.movimientoId, s2(p.pendiente)])
  });
  return { resultado, calculoHash, pago };
}

/** Lo ganado y lo que se pagaría si el empleado se fuera `hoy`; null si la quincena no está en curso o hoy no tenía ficha activa. */
export async function proyeccionSalidaHoy(
  db: Db,
  empleadoId: string,
  periodo: string,
  hoy: string
) {
  const { desde, hasta } = rangoPeriodo(periodo);
  if (hoy < desde || hoy >= hasta) return null;
  const [fichas, novedades, pagos, pendientes] = await Promise.all([
    cargarFichas(db, empleadoId),
    cargarNovedades(db, empleadoId),
    db.pagoQuincena.findMany({ where: { empleadoId, estado: 'pagado' } }),
    cargarPendientes(db, empleadoId)
  ]);
  const proyectadas = conSalida(fichas, hoy);
  if (!proyectadas.length) return null;
  return serializarResultado(
    calcularQuincena({
      periodo,
      fichas: proyectadas,
      novedades,
      pendientes,
      pagosPrevios: pagos.map(pagoPrevio)
    })
  );
}

/** Periodo más antiguo anterior a `periodo` con días contratados y sin pago `pagado`. */
export async function quincenaPendienteAnterior(
  db: Db,
  empleadoId: string,
  periodo: string
): Promise<string | null> {
  const [fichas, pagos] = await Promise.all([
    cargarFichas(db, empleadoId),
    db.pagoQuincena.findMany({ where: { empleadoId, estado: 'pagado' } })
  ]);
  if (!fichas.length) return null;
  const pagados = new Set(pagos.map(p => p.periodo));
  const previos = pagos.map(pagoPrevio);
  const novedades = await cargarNovedades(db, empleadoId);
  let p = periodoDeFecha(fichas[0].vigenteDesde);
  while (p < periodo) {
    if (
      !pagados.has(p) &&
      (calcularLineasTiempo(p, fichas, novedades).dias.some(
        d => d.contratado
      ) ||
        !calcularQuincena({
          periodo: p,
          fichas,
          novedades,
          pendientes: [],
          pagosPrevios: previos
        }).totalAjustes.isZero())
    )
      return p;
    const { hasta } = rangoPeriodo(p);
    p = periodoDeFecha(
      new Date(Date.parse(`${hasta}T12:00:00Z`) + 86400000)
        .toISOString()
        .slice(0, 10)
    );
  }
  return null;
}

/** Empleados con días contratados en el periodo, ajustes pendientes o un pago ya hecho. */
export async function listarQuincena(db: Db, periodo: string) {
  const conFicha = await db.fichaNomina.findMany({
    distinct: ['empleadoId'],
    select: { empleadoId: true, empleado: { select: { nombre: true } } }
  });
  const filas = [];
  for (const e of conFicha) {
    const { resultado, calculoHash, pago } = await cargarQuincena(
      db,
      e.empleadoId,
      periodo
    );
    if (
      !pago &&
      !resultado.dias.some(d => d.contratado) &&
      resultado.totalAjustes.isZero()
    )
      continue;
    filas.push({
      empleadoId: e.empleadoId,
      nombre: e.empleado.nombre,
      estado: pago ? ('pagada' as const) : ('abierta' as const),
      resultado: serializarResultado(resultado),
      calculoHash,
      pagoId: pago?.id ?? null
    });
  }
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Totales de la lista de la quincena; los calcula el servidor para que la UI solo los muestre. */
export function totalesQuincena(
  filas: Awaited<ReturnType<typeof listarQuincena>>
) {
  const suma = (xs: string[]) => xs.reduce((a, x) => a.plus(x), D(0));
  const abiertas = filas.filter(f => f.estado === 'abierta');
  return {
    porPagar: s2(suma(abiertas.map(f => f.resultado.neto))),
    pagados: filas.length - abiertas.length,
    total: filas.length,
    deudaQueda: s2(suma(filas.map(f => f.resultado.quedaPendiente)))
  };
}
