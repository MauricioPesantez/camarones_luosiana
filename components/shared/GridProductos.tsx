'use client';

import { useState } from 'react';

export interface ProductoGrid {
  id: string;
  nombre: string;
  categoria: string;
  stock: number;
  stockMinimo?: number | null;
}

interface Props<P extends ProductoGrid> {
  productos: P[];
  /** Precio que se muestra en la tarjeta (público, de empleado, etc.). */
  precio: (producto: P) => number;
  onAgregar: (producto: P) => void;
}

// Sin tildes ni mayúsculas: "camaron" encuentra "Camarón".
const sinTildes = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const getStockColor = (producto: ProductoGrid) => {
  if (producto.stock === 0) return 'text-red-600';
  if (producto.stockMinimo && producto.stock <= producto.stockMinimo)
    return 'text-yellow-600';
  return 'text-green-600';
};

const getStockBadge = (producto: ProductoGrid) => {
  if (producto.stock === 0)
    return (
      <span className="text-xs bg-red-100 text-red-800 px-2 py-1 rounded">
        Sin Stock
      </span>
    );
  if (producto.stockMinimo && producto.stock <= producto.stockMinimo)
    return (
      <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded">
        Stock Bajo
      </span>
    );
  return null;
};

export default function GridProductos<P extends ProductoGrid>({
  productos,
  precio,
  onAgregar
}: Props<P>) {
  const [categoriaActiva, setCategoriaActiva] = useState('Todas');
  const [busqueda, setBusqueda] = useState('');
  const [agregadoReciente, setAgregadoReciente] = useState<Set<string>>(
    new Set()
  );

  const categorias = [
    'Todas',
    ...Array.from(new Set(productos.map(p => p.categoria)))
  ];
  const textoBusqueda = sinTildes(busqueda.trim());
  const productosFiltrados = productos.filter(
    p =>
      (categoriaActiva === 'Todas' || p.categoria === categoriaActiva) &&
      sinTildes(p.nombre).includes(textoBusqueda)
  );

  const agregar = (producto: P) => {
    // Feedback visual: marcar como agregado
    setAgregadoReciente(prev => new Set(prev).add(producto.id));
    setTimeout(() => {
      setAgregadoReciente(prev => {
        const next = new Set(prev);
        next.delete(producto.id);
        return next;
      });
    }, 800);
    onAgregar(producto);
  };

  const tarjeta = (producto: P) => {
    const fueAgregado = agregadoReciente.has(producto.id);
    return (
      <button
        key={producto.id}
        type="button"
        onClick={() => agregar(producto)}
        className={`text-white p-4 rounded-lg transition-all duration-200 shadow-lg relative ${
          fueAgregado
            ? 'bg-linear-to-br from-green-500 to-green-600 scale-95'
            : producto.categoria === 'Combos'
              ? 'bg-linear-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700'
              : 'bg-linear-to-br from-orange-400 to-orange-500 hover:from-orange-500 hover:to-orange-600'
        }`}
      >
        {fueAgregado && (
          <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-green-500">
            <span className="text-3xl font-bold">✓</span>
          </div>
        )}
        <div className="font-semibold text-sm mb-2">{producto.nombre}</div>
        <div className="text-lg font-bold mb-1">
          ${precio(producto).toFixed(2)}
        </div>
        <div className={`text-xs font-semibold ${getStockColor(producto)}`}>
          Stock: {producto.stock}
        </div>
        {getStockBadge(producto) && (
          <div className="absolute top-2 right-2">
            {getStockBadge(producto)}
          </div>
        )}
      </button>
    );
  };

  return (
    <>
      <input
        type="search"
        value={busqueda}
        onChange={e => setBusqueda(e.target.value)}
        // Dentro de un <form> (consumos), Enter no debe enviarlo.
        onKeyDown={e => e.key === 'Enter' && e.preventDefault()}
        placeholder="🔍 Buscar producto..."
        aria-label="Buscar producto"
        className="w-full mb-3 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-400"
      />

      {/* Filtros de categoría */}
      <div className="flex gap-2 mb-4 overflow-x-auto pb-2">
        {categorias.map(cat => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoriaActiva(cat)}
            className={`px-4 py-2 rounded-lg whitespace-nowrap ${
              categoriaActiva === cat
                ? 'bg-blue-600 text-white'
                : 'bg-gray-200 text-gray-700'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Grid de productos */}
      {categoriaActiva === 'Todas' ? (
        // Vista agrupada por categoría
        <div className="space-y-6">
          {productosFiltrados.length === 0 && textoBusqueda && (
            <p className="text-center text-gray-500 py-8">
              Sin productos para &quot;{busqueda}&quot;
            </p>
          )}
          {Array.from(new Set(productosFiltrados.map(p => p.categoria))).map(
            categoria => {
              const grupoProductos = productosFiltrados.filter(
                p => p.categoria === categoria
              );
              const esCombos = categoria === 'Combos';
              return (
                <div key={categoria}>
                  <div
                    className={`flex items-center gap-3 mb-3 pb-2 border-b-2 ${esCombos ? 'border-blue-500' : 'border-orange-400'}`}
                  >
                    <span
                      className={`text-lg font-bold ${esCombos ? 'text-blue-700' : 'text-orange-600'}`}
                    >
                      {esCombos ? '🦐' : '➕'} {categoria}
                    </span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-semibold ${esCombos ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700'}`}
                    >
                      {grupoProductos.length} items
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {grupoProductos.map(tarjeta)}
                  </div>
                </div>
              );
            }
          )}
        </div>
      ) : (
        // Vista filtrada por categoría (lista plana)
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {productosFiltrados.map(tarjeta)}
        </div>
      )}
    </>
  );
}
