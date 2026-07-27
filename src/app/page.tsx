import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SESSION_COOKIE } from "@/infrastructure/auth/session";
import { getAuthService } from "@/infrastructure/di/container";
import { landingPara } from "@/presentation/components/presenters/nav/nav";

export const runtime = "nodejs";
/** Depende de la cookie de sesión: nunca se puede prerenderizar. */
export const dynamic = "force-dynamic";

/**
 * Raíz de la aplicación: lleva a cada usuario a su pantalla de trabajo.
 *
 * Se resuelve en el servidor para que no haya parpadeo de carga ni JavaScript
 * innecesario. El middleware ya redirige al login cuando no hay sesión válida
 * (R1.5); la comprobación se repite aquí como defensa en profundidad, igual que
 * hacen los route handlers (Property 8).
 */
export default async function Home() {
  const token = cookies().get(SESSION_COOKIE)?.value;
  const sesion = token ? await getAuthService().verificarSesion(token) : null;

  if (!sesion) {
    redirect("/login");
  }

  const destino = landingPara(sesion);

  // `landingPara` cae a "/" cuando el perfil no tiene ninguna pantalla visible.
  // Redirigir ahí sería un bucle infinito: se muestra el aviso en su lugar.
  if (destino !== "/") {
    redirect(destino);
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-3xl font-bold text-foreground">Camarones Louisiana</h1>
      <p className="max-w-md text-muted-foreground">
        Tu usuario no tiene ninguna pantalla asignada. Pide a un administrador
        que revise tu rol y tus permisos.
      </p>
    </main>
  );
}
