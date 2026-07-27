import { AprobacionesContainer } from "@/presentation/components/containers/AprobacionesContainer";

/**
 * Ruta del panel de aprobaciones de stock (R21.3–R21.8). Solo admin: el
 * middleware y el endpoint restringen el acceso; el container lo revalida.
 */
export default function AdminAprobacionesPage() {
  return <AprobacionesContainer />;
}
