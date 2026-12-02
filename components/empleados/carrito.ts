export type Linea = {
  productoId: string;
  cantidad: number;
  nivelPicante: string;
  precioEsperado: number;
};

// Una línea por producto: repetir suma 1 a la cantidad; el payload sigue siendo items[] como antes.
export function agregarLinea(
  items: Linea[],
  producto: { id: string; precioEmpleado: number }
): Linea[] {
  if (items.some(i => i.productoId === producto.id))
    return cambiarCantidad(items, producto.id, 1);
  return [
    ...items,
    {
      productoId: producto.id,
      cantidad: 1,
      precioEsperado: Number(producto.precioEmpleado),
      nivelPicante: ''
    }
  ];
}

// Al llegar a 0 la línea se elimina.
export function cambiarCantidad(
  items: Linea[],
  productoId: string,
  delta: number
): Linea[] {
  return items
    .map(i =>
      i.productoId === productoId ? { ...i, cantidad: i.cantidad + delta } : i
    )
    .filter(i => i.cantidad > 0);
}
