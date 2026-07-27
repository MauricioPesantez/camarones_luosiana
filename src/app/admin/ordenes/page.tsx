import { HistorialOrdenContainer } from "@/presentation/components/containers/HistorialOrdenContainer";

/**
 * Ruta del historial de órdenes (R23.3, R23.4). Solo admin: el middleware y el
 * endpoint restringen el acceso; el container lo revalida.
 */
export default function AdminOrdenesPage() {
  return <HistorialOrdenContainer />;
}
