import { PUBLIC_PRODUCT_SELECT } from '@/lib/product-select';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { facturaBloqueaEdicion } from '@/lib/facturacion/estado';
import { notificarClientes } from '@/lib/sse';
import { getAuthenticatedUser } from '@/lib/session';

const ESTADOS_EDITABLES = ['pendiente', 'en_preparacion', 'lista', 'entregada'];

class CortesiaError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await getAuthenticatedUser();
    if (!admin) {
      return NextResponse.json({ error: 'Sesion requerida' }, { status: 401 });
    }
    if (admin.rol !== 'admin') {
      return NextResponse.json(
        { error: 'Solo los administradores pueden aplicar cortesías' },
        { status: 403 }
      );
    }
    const { id } = await params;
    const body = await request.json();
    const { productoId, cantidad, razon } = body;

    if (!productoId || !productoId.trim()) {
      return NextResponse.json(
        { error: 'El producto es requerido' },
        { status: 400 }
      );
    }
    if (!cantidad || cantidad < 1 || !Number.isInteger(cantidad)) {
      return NextResponse.json(
        { error: 'La cantidad debe ser un número entero mayor a 0' },
        { status: 400 }
      );
    }
    const { productoNombre } = await prisma.$transaction(async tx => {
      // El cobro actualiza esta misma fila antes de congelar los ítems.
      await tx.$queryRaw`SELECT "id" FROM "Orden" WHERE "id" = ${id} FOR UPDATE`;
      const orden = await tx.orden.findUnique({
        where: { id },
        select: {
          tipoOperacion: true,
          empleadoId: true,
          anulada: true,
          estado: true,
          factura: { select: { estado: true } }
        }
      });
      if (!orden) {
        throw new CortesiaError('Orden no encontrada', 404);
      }
      if (orden.tipoOperacion === 'CONSUMO_EMPLEADO') {
        throw new CortesiaError(
          'Utiliza la gestion de consumos de empleados',
          409
        );
      }
      if (orden.empleadoId) {
        throw new CortesiaError(
          'Orden a cuenta de empleado: anúlala y créala de nuevo',
          409
        );
      }
      if (orden.anulada) {
        throw new CortesiaError(
          'No se puede agregar cortesía a una orden anulada',
          409
        );
      }
      if (facturaBloqueaEdicion(orden.factura?.estado)) {
        throw new CortesiaError('La orden tiene factura emitida', 409);
      }
      if (!ESTADOS_EDITABLES.includes(orden.estado)) {
        throw new CortesiaError(
          `No se puede agregar cortesía a una orden en estado "${orden.estado}"`,
          400
        );
      }

      const producto = await tx.producto.findUnique({
        where: { id: productoId },
        select: { nombre: true, disponible: true, stock: true }
      });
      if (!producto) {
        throw new CortesiaError('Producto no encontrado', 404);
      }
      if (!producto.disponible) {
        throw new CortesiaError('El producto no está disponible', 400);
      }
      if (producto.stock < cantidad) {
        throw new CortesiaError(
          `Stock insuficiente. Disponible: ${producto.stock}`,
          409
        );
      }

      const nuevoItem = await tx.item.create({
        data: {
          ordenId: id,
          productoId,
          cantidad,
          precioUnitario: 0,
          subtotal: 0,
          esCortesia: true,
          adminCortesia: admin.nombre
        }
      });

      await tx.producto.update({
        where: { id: productoId },
        data: { stock: { decrement: cantidad } }
      });

      await tx.historialOrden.create({
        data: {
          ordenId: id,
          tipoAccion: 'cortesia_aplicada',
          descripcion: `Cortesía aplicada: ${cantidad}x ${producto.nombre}`,
          itemAfectado: {
            id: nuevoItem.id,
            nombre: producto.nombre,
            cantidad,
            precio: 0
          },
          datosDespues: {
            productoId,
            productoNombre: producto.nombre,
            cantidad,
            esCortesia: true,
            razon: razon ?? null
          },
          usuarioNombre: admin.nombre,
          usuarioRol: 'admin',
          razon: razon ?? 'Cortesía aplicada por admin',
          diferenciaTotal: 0
        }
      });
      return { productoNombre: producto.nombre };
    });

    // Devolver la orden actualizada con todos sus items
    const ordenActualizada = await prisma.orden.findUnique({
      where: { id },
      include: {
        items: {
          include: { producto: { select: PUBLIC_PRODUCT_SELECT } }
        }
      }
    });

    // Notificar a cocina en tiempo real
    const tituloOrden =
      !ordenActualizada?.tipoOrden || ordenActualizada.tipoOrden === 'local'
        ? `Mesa ${ordenActualizada?.numeroMesa}`
        : (ordenActualizada?.nombreCliente ?? 'Cliente');

    notificarClientes('cortesia-aplicada', {
      ordenId: id,
      tituloOrden,
      productoNombre,
      cantidad,
      adminNombre: admin.nombre
    });

    return NextResponse.json({ orden: ordenActualizada });
  } catch (error) {
    if (error instanceof CortesiaError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Error al aplicar cortesía:', error);
    return NextResponse.json(
      { error: 'Error al aplicar cortesía' },
      { status: 500 }
    );
  }
}
