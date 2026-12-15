// Fuente unica de la navegacion. No importa React a proposito: es data mas
// funciones puras, asi el drawer, la barra inferior y la topbar rinden lo
// mismo y esto se puede testear con ts-node.
//
// Escala de z-index de la app (los componentes usan las clases literales):
//   barra inferior / topbar   z-30
//   banner SSE de cocina      z-40
//   overlay del drawer        z-50
//   panel del drawer          z-[51]
//   modales                   z-[60]
//   modal anidado             z-[70]

export type Rol = 'mesero' | 'digital' | 'cocina' | 'admin';

export interface ContextoNav {
  permisoNotificaciones: NotificationPermission | 'no-soportado';
}

export interface EntradaNav {
  id: string;
  label: string;
  emoji: string;
  href: string;
  hijos?: EntradaNav[];
  enBarraInferior?: boolean;
  labelCorto?: string;
  visible?: (ctx: ContextoNav) => boolean;
}

export interface SeccionNav {
  titulo: string;
  items: EntradaNav[];
}

export interface Acento {
  texto: string;
  fondo: string;
  borde: string;
}

export const ACENTO_POR_ROL: Record<Rol, Acento> = {
  mesero: {
    texto: 'text-blue-600',
    fondo: 'bg-blue-50',
    borde: 'border-blue-600'
  },
  digital: {
    texto: 'text-indigo-600',
    fondo: 'bg-indigo-50',
    borde: 'border-indigo-600'
  },
  cocina: {
    texto: 'text-amber-600',
    fondo: 'bg-amber-50',
    borde: 'border-amber-600'
  },
  admin: {
    texto: 'text-slate-700',
    fondo: 'bg-slate-100',
    borde: 'border-slate-700'
  }
};

export const ACENTO_NEUTRO: Acento = {
  texto: 'text-gray-700',
  fondo: 'bg-gray-100',
  borde: 'border-gray-700'
};

const SESION: SeccionNav = {
  titulo: 'Sesión',
  items: [
    { id: 'logout', label: 'Cerrar sesión', emoji: '🚪', href: '#logout' }
  ]
};

const NAV_POR_ROL: Record<Rol, SeccionNav[]> = {
  mesero: [
    {
      titulo: 'Empleados',
      items: [
        {
          id: 'consumos-empleados',
          label: 'Consumos de empleados',
          labelCorto: 'Consumos',
          emoji: '🍽️',
          href: '/consumos-empleados'
        }
      ]
    },
    {
      titulo: 'Operación',
      items: [
        {
          id: 'crear',
          label: 'Crear orden',
          labelCorto: 'Crear',
          emoji: '➕',
          href: '/mesero?vista=crear',
          enBarraInferior: true
        },
        {
          id: 'ordenes',
          label: 'Por cobrar',
          labelCorto: 'Por cobrar',
          emoji: '📋',
          href: '/mesero?vista=ordenes',
          enBarraInferior: true
        }
      ]
    },
    {
      titulo: 'Caja',
      items: [
        {
          id: 'caja',
          label: 'Caja y corte de turno',
          labelCorto: 'Caja',
          emoji: '💵',
          href: '/mesero?vista=caja',
          enBarraInferior: true
        },
        {
          id: 'retiro',
          label: 'Retiro de caja',
          labelCorto: 'Retiro',
          emoji: '💸',
          href: '/mesero?vista=retiro',
          enBarraInferior: true
        }
      ]
    },
    {
      titulo: 'Mi cuenta',
      items: [
        {
          id: 'mis-descuentos',
          label: 'Mis descuentos',
          emoji: '🧾',
          href: '/mis-descuentos'
        }
      ]
    },
    SESION
  ],
  digital: [
    {
      titulo: 'Operación',
      items: [
        {
          id: 'crear',
          label: 'Nuevo pedido',
          labelCorto: 'Nuevo',
          emoji: '➕',
          href: '/digital?vista=crear',
          enBarraInferior: true
        },
        {
          id: 'pedidos',
          label: 'Mis pedidos',
          labelCorto: 'Pedidos',
          emoji: '📋',
          href: '/digital?vista=pedidos',
          enBarraInferior: true
        }
      ]
    },
    {
      titulo: 'Mi cuenta',
      items: [
        {
          id: 'mis-descuentos',
          label: 'Mis descuentos',
          emoji: '🧾',
          href: '/mis-descuentos'
        }
      ]
    },
    SESION
  ],
  cocina: [
    {
      titulo: 'Operación',
      items: [
        {
          id: 'monitor',
          label: 'Monitor de cocina',
          emoji: '🍳',
          href: '/cocina'
        }
      ]
    },
    {
      titulo: 'Preferencias',
      items: [
        {
          id: 'notificaciones',
          label: 'Activar notificaciones',
          emoji: '🔔',
          href: '#notificaciones',
          visible: ctx => ctx.permisoNotificaciones === 'default'
        }
      ]
    },
    {
      titulo: 'Mi cuenta',
      items: [
        {
          id: 'mis-descuentos',
          label: 'Mis descuentos',
          emoji: '🧾',
          href: '/mis-descuentos'
        }
      ]
    },
    SESION
  ],
  admin: [
    {
      titulo: 'Cuadre',
      items: [
        {
          id: 'cuadre',
          label: 'Cuadre de caja',
          labelCorto: 'Cuadre',
          emoji: '💵',
          href: '/admin',
          enBarraInferior: true
        }
      ]
    },
    {
      titulo: 'Empleados',
      items: [
        {
          id: 'empleados',
          label: 'Empleados',
          emoji: '🧾',
          href: '/admin/empleados',
          hijos: [
            {
              id: 'cuentas-empleados',
              label: 'Cuentas de empleados',
              emoji: '🧾',
              href: '/admin/empleados'
            },
            {
              id: 'consumos-empleados',
              label: 'Consumos de empleados',
              emoji: '🍽️',
              href: '/consumos-empleados'
            },
            {
              id: 'nomina',
              label: 'Nómina',
              emoji: '💵',
              href: '/admin/nomina'
            }
          ]
        }
      ]
    },
    {
      titulo: 'Catálogo',
      items: [
        {
          id: 'productos',
          label: 'Productos',
          emoji: '📦',
          href: '/admin/productos?tab=stock',
          enBarraInferior: true,
          hijos: [
            {
              id: 'stock',
              label: 'Stock',
              emoji: '📦',
              href: '/admin/productos?tab=stock'
            },
            {
              id: 'menu',
              label: 'Menú',
              emoji: '🍽️',
              href: '/admin/productos?tab=menu'
            }
          ]
        }
      ]
    },
    {
      titulo: 'Análisis',
      items: [
        {
          id: 'reportes',
          label: 'Reportes',
          emoji: '📊',
          href: '/admin/reportes?tab=modificaciones',
          enBarraInferior: true,
          hijos: [
            {
              id: 'modificaciones',
              label: 'Modificaciones',
              emoji: '✏️',
              href: '/admin/reportes?tab=modificaciones'
            },
            {
              id: 'cortesias',
              label: 'Cortesías',
              emoji: '🎁',
              href: '/admin/reportes?tab=cortesias'
            },
            {
              id: 'bitacora',
              label: 'Bitácora de errores',
              emoji: '📒',
              href: '/admin/reportes?tab=bitacora'
            }
          ]
        },
        {
          id: 'facturas',
          label: 'Facturas',
          emoji: '🧾',
          href: '/admin/facturas'
        }
      ]
    },
    {
      titulo: 'Equipo',
      items: [
        {
          id: 'usuarios',
          label: 'Usuarios',
          emoji: '👥',
          href: '/admin/usuarios',
          enBarraInferior: true
        }
      ]
    },
    {
      titulo: 'Mi cuenta',
      items: [
        {
          id: 'mis-descuentos',
          label: 'Mis descuentos',
          emoji: '🧾',
          href: '/mis-descuentos'
        }
      ]
    },
    SESION
  ]
};

const MAX_BARRA_INFERIOR = 4;
const MIN_BARRA_INFERIOR = 2;

export function esRolConocido(rol: string): rol is Rol {
  return rol in NAV_POR_ROL;
}

export function acentoDeRol(rol: string): Acento {
  return esRolConocido(rol) ? ACENTO_POR_ROL[rol] : ACENTO_NEUTRO;
}

export function resolverNav(rol: string, ctx: ContextoNav): SeccionNav[] {
  // `Usuario.rol` es String en el schema, no un enum, asi que un rol nuevo en
  // la BD no debe romper la app: cae a un nav con solo cerrar sesion.
  const secciones = esRolConocido(rol) ? NAV_POR_ROL[rol] : [SESION];

  return secciones
    .map(seccion => ({
      ...seccion,
      items: seccion.items.filter(item => item.visible?.(ctx) ?? true)
    }))
    .filter(seccion => seccion.items.length > 0);
}

// Un padre queda activo cuando lo esta cualquiera de sus hijos: en
// /admin/productos?tab=menu el destino activo es "menu", pero la barra
// inferior y el drawer listan "productos".
export function esItemActivo(item: EntradaNav, activoId: string): boolean {
  return (
    item.id === activoId ||
    (item.hijos?.some(hijo => hijo.id === activoId) ?? false)
  );
}

const SECCIONES_DE_CUENTA = ['Mi cuenta', SESION.titulo];

// La topbar de escritorio solo navega: las acciones de pagina ("#...") se
// quedan en el drawer, salvo cerrar sesion.
export function itemsTopBar(secciones: SeccionNav[]): {
  principales: EntradaNav[];
  cuenta: EntradaNav[];
} {
  const esCuenta = (s: SeccionNav) => SECCIONES_DE_CUENTA.includes(s.titulo);
  return {
    principales: secciones
      .filter(s => !esCuenta(s))
      .flatMap(s => s.items)
      .filter(item => !item.href.startsWith('#')),
    cuenta: secciones.filter(esCuenta).flatMap(s => s.items)
  };
}

export function itemsBarraInferior(secciones: SeccionNav[]): EntradaNav[] {
  const items = secciones
    .flatMap(seccion => seccion.items)
    .filter(item => item.enBarraInferior)
    .slice(0, MAX_BARRA_INFERIOR);

  return items.length >= MIN_BARRA_INFERIOR ? items : [];
}
