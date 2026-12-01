// Mayor deuda primero y luego por nombre. Suma en centavos para no arrastrar error de punto flotante.
export function resumenEmpleados<
  T extends { nombre: string; pendiente: number }
>(empleados: T[]) {
  const filas = [...empleados].sort(
    (a, b) =>
      b.pendiente - a.pendiente || a.nombre.localeCompare(b.nombre, 'es')
  );
  const conDeuda = filas.filter(f => f.pendiente > 0);
  return {
    filas,
    conSaldo: conDeuda.length,
    totalPendiente:
      conDeuda.reduce((suma, f) => suma + Math.round(f.pendiente * 100), 0) /
      100
  };
}
