import { Prisma, type PagoQuincena } from '@prisma/client';
import { requestHash } from '../employee-account';
import {
  pendientesPorDocumento,
  type MovimientoDeuda,
  type PendienteDocumento
} from '../employee-debt';
import { obtenerFechaEcuador } from '../fecha-ecuador';
import {
  CALENDARIO_DEFECTO,
  primerDiaPagable,
  calcularLineasTiempo,
  calcularQuincena,
  conSalida,
  periodoDeFecha,
  periodosSinPagarAntes,
  rangoPeriodo,
  type LineaCobro,
  type RangoPeriodo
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

type Snapshot = ResultadoSerializado & {
  ajustesAplicados?: Record<string, string>;
};

/** Rango con que se pagó; los pagos anteriores al calendario no guardaban `diasNominales` (periodo completo). */
function rangoDePago(p: PagoQuincena): RangoPeriodo {
  const snap = p.snapshot as unknown as Snapshot;
  return {
    periodo: p.periodo,
    desde: snap.desde,
    hasta: snap.hasta,
    diasNominales: snap.diasNominales ?? snap.dias.length
  };
}

function pagoPrevio(p: PagoQuincena): PagoPrevio {
  const snap = p.snapshot as unknown as Snapshot;
  return {
    id: p.id,
    ...rangoDePago(p),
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

export async function cargarCalendario(db: Db, empleadoId: string) {
  const c = await db.calendarioCobro.findUnique({ where: { empleadoId } });
  return {
    dia1: c?.dia1 ?? CALENDARIO_DEFECTO.dia1,
    dia2: c?.dia2 ?? CALENDARIO_DEFECTO.dia2,
    ultimoCobro: c?.ultimoCobro ?? null
  };
}

/** Todo lo que el cálculo de un empleado necesita, leído una vez. */
async function cargarEmpleado(db: Db, empleadoId: string) {
  const [fichas, novedades, todos, pendientes, cal] = await Promise.all([
    cargarFichas(db, empleadoId),
    cargarNovedades(db, empleadoId),
    db.pagoQuincena.findMany({
      where: { empleadoId },
      orderBy: { createdAt: 'asc' }
    }),
    cargarPendientes(db, empleadoId),
    cargarCalendario(db, empleadoId)
  ]);
  const pagos = todos.filter(p => p.estado === 'pagado');
  // Un periodo revertido conserva su rango para poder pagarlo otra vez.
  const conocidos = [
    ...new Map(todos.map(p => [p.periodo, rangoDePago(p)])).values()
  ];
  const ancla =
    [cal.ultimoCobro, ...conocidos.map(p => p.hasta)]
      .filter((f): f is string => !!f)
      .sort()
      .at(-1) ?? null;
  const linea: LineaCobro = {
    calendario: { dia1: cal.dia1, dia2: cal.dia2 },
    ancla,
    conocidos
  };
  return { fichas, novedades, pagos, pendientes, cal, linea };
}
type DatosEmpleado = Awaited<ReturnType<typeof cargarEmpleado>>;

function calcular(
  d: DatosEmpleado,
  periodo: string,
  seleccion?: import('./tipos').SeleccionDeuda[]
) {
  const rango = rangoPeriodo(periodo, d.linea);
  const pago = d.pagos.find(p => p.periodo === periodo) ?? null;
  const resultado = pago
    ? deserializarResultado(pago.snapshot as unknown as ResultadoSerializado)
    : calcularQuincena({
        rango,
        fichas: d.fichas,
        novedades: d.novedades,
        pendientes: d.pendientes,
        seleccion,
        pagosPrevios: d.pagos.map(pagoPrevio)
      });
  // No incluye la selección (decisión del admin) pero sí todo lo que puede cambiar por detrás.
  const calculoHash = requestHash({
    rango: [rango.desde, rango.hasta, rango.diasNominales],
    lineas: serLineas(resultado.lineas),
    ajustes: resultado.ajustes.map(a => [a.periodo, s2(a.monto)]),
    pendientes: d.pendientes.map(p => [p.movimientoId, s2(p.pendiente)])
  });
  return { resultado, calculoHash, pago };
}

export async function cargarQuincena(
  db: Db,
  empleadoId: string,
  periodo: string,
  seleccion?: import('./tipos').SeleccionDeuda[]
) {
  return calcular(await cargarEmpleado(db, empleadoId), periodo, seleccion);
}

/** Periodo en curso hoy y la línea de cobro, para elegir qué mostrar y navegar. */
export async function lineaDeCobro(db: Db, empleadoId: string) {
  const d = await cargarEmpleado(db, empleadoId);
  return { linea: d.linea, calendario: d.cal };
}

/** Lo ganado y lo que se pagaría si el empleado se fuera `hoy`; null si la quincena no está en curso o hoy no tenía ficha activa. */
export async function proyeccionSalidaHoy(
  db: Db,
  empleadoId: string,
  periodo: string,
  hoy: string
) {
  const d = await cargarEmpleado(db, empleadoId);
  const rango = rangoPeriodo(periodo, d.linea);
  if (hoy < rango.desde || hoy >= rango.hasta) return null;
  const proyectadas = conSalida(d.fichas, hoy);
  if (!proyectadas.length) return null;
  return serializarResultado(
    calcularQuincena({
      rango,
      fichas: proyectadas,
      novedades: d.novedades,
      pendientes: d.pendientes,
      pagosPrevios: d.pagos.map(pagoPrevio)
    })
  );
}

function pendienteAnterior(d: DatosEmpleado, periodo: string): string | null {
  if (!d.fichas.length) return null;
  const previos = d.pagos.map(pagoPrevio);
  const pagados = new Set(d.pagos.map(p => p.periodo));
  for (const p of periodosSinPagarAntes(
    periodo,
    d.linea,
    pagados,
    d.fichas[0].vigenteDesde
  )) {
    const rango = rangoPeriodo(p, d.linea);
    if (
      calcularLineasTiempo(rango, d.fichas, d.novedades).dias.some(
        x => x.contratado
      ) ||
      !calcularQuincena({
        rango,
        fichas: d.fichas,
        novedades: d.novedades,
        pendientes: [],
        pagosPrevios: previos
      }).totalAjustes.isZero()
    )
      return p;
  }
  return null;
}

/** Periodo más antiguo anterior a `periodo` con días contratados (o ajustes) y sin pago `pagado`. */
export async function quincenaPendienteAnterior(
  db: Db,
  empleadoId: string,
  periodo: string
): Promise<string | null> {
  return pendienteAnterior(await cargarEmpleado(db, empleadoId), periodo);
}

/** Por empleado, su periodo más antiguo sin pagar o, si está al día, el que está en curso `hoy`. */
export async function listarQuincena(db: Db, hoy: string) {
  const conFicha = await db.fichaNomina.findMany({
    distinct: ['empleadoId'],
    select: { empleadoId: true, empleado: { select: { nombre: true } } }
  });
  const filas = [];
  for (const e of conFicha) {
    const d = await cargarEmpleado(db, e.empleadoId);
    const actual = periodoDeFecha(hoy, d.linea);
    const periodo = pendienteAnterior(d, actual) ?? actual;
    const { resultado, calculoHash, pago } = calcular(d, periodo);
    if (
      !pago &&
      !resultado.dias.some(x => x.contratado) &&
      resultado.totalAjustes.isZero()
    )
      continue;
    filas.push({
      empleadoId: e.empleadoId,
      nombre: e.empleado.nombre,
      estado: pago ? ('pagada' as const) : ('abierta' as const),
      sePuedePagar: !pago && hoy >= primerDiaPagable(d.fichas, periodo),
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
  const listas = filas.filter(f => f.sePuedePagar);
  return {
    porPagar: s2(suma(listas.map(f => f.resultado.neto))),
    listos: listas.length,
    total: filas.length,
    deudaQueda: s2(suma(filas.map(f => f.resultado.quedaPendiente)))
  };
}
