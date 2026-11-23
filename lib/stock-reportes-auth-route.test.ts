import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

type Handler = (request: Request) => Promise<Response>;
type Dependencies = Record<string, unknown>;

function loadModule<T>(file: string, dependencies: Dependencies): T {
  const js = transpileModule(readFileSync(resolve(file), 'utf8'), {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2017 },
  }).outputText;
  const routeModule = { exports: {} };
  new Function('require', 'module', 'exports', js)((name: string) => {
    if (!(name in dependencies)) throw new Error(`Dependencia no simulada: ${name}`);
    return dependencies[name];
  }, routeModule, routeModule.exports);
  return routeModule.exports as T;
}

const ROLES = ['admin', 'mesero', 'digital', 'cocina'];

const RUTAS: Array<{ file: string; metodo: 'GET' | 'POST'; roles: string[]; body?: unknown }> = [
  { file: 'app/api/stock/actualizar/route.ts', metodo: 'POST', roles: ['admin'], body: { productoId: 'p1', cantidad: 7, operacion: 'establecer' } },
  { file: 'app/api/stock/bajo/route.ts', metodo: 'GET', roles: ['admin'] },
  // CrearOrden la llama desde /mesero y /digital: mismos roles que POST /api/ordenes.
  { file: 'app/api/stock/validar/route.ts', metodo: 'POST', roles: ['admin', 'mesero', 'digital'], body: { items: [{ productoId: 'p1', cantidad: 1 }] } },
  { file: 'app/api/admin/reportes/modificaciones/route.ts', metodo: 'GET', roles: ['admin'] },
  { file: 'app/api/admin/reportes/cortesias/route.ts', metodo: 'GET', roles: ['admin'] },
];

async function run() {
  let token: string | undefined;
  let rol = 'admin';
  let consultas = 0;
  const producto = { id: 'p1', nombre: 'Arroz', categoria: 'x', stock: 3, stockMinimo: 5 };
  const consulta = <T>(valor: T) => async () => { consultas++; return valor; };

  const prisma = {
    sesionUsuario: {
      findUnique: async () => ({
        id: 's1',
        expiresAt: new Date(Date.now() + 60_000),
        usuario: { id: 'u1', nombre: 'Ana', rol, activo: true },
      }),
      update: async () => undefined,
    },
    producto: {
      findUnique: consulta(producto),
      findMany: consulta([producto]),
      update: async ({ data }: { data: { stock: number } }) => { consultas++; return { ...producto, ...data }; },
    },
    historialOrden: { findMany: consulta([]) },
  };

  // Se usa lib/session real: solo se simulan la cookie y la base.
  const session = loadModule<Record<string, unknown>>('lib/session.ts', {
    'server-only': {},
    'node:crypto': await import('node:crypto'),
    'next/headers': { cookies: async () => ({ get: () => (token ? { value: token } : undefined) }) },
    '@/lib/db': { prisma },
  });

  for (const ruta of RUTAS) {
    const handler = loadModule<Record<string, Handler>>(ruta.file, {
      'next/server': { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
      '@prisma/client': {},
      '@/lib/db': { prisma },
      '@/lib/session': session,
      '@/lib/ordenes-anulacion': { ORDENES_VIGENTES: { anulada: false } },
      '@/types/stock': {},
    })[ruta.metodo];
    const llamar = () => {
      consultas = 0;
      return handler(new Request('http://x/api', {
        method: ruta.metodo,
        body: ruta.body ? JSON.stringify(ruta.body) : undefined,
      }));
    };

    token = undefined;
    assert.equal((await llamar()).status, 401, `${ruta.file}: sin sesion`);
    assert.equal(consultas, 0, `${ruta.file}: sin sesion no toca la base`);

    token = 't';
    for (rol of ROLES) {
      const permitido = ruta.roles.includes(rol);
      assert.equal((await llamar()).status, permitido ? 200 : 403, `${ruta.file}: ${rol}`);
      assert.equal(consultas > 0, permitido, `${ruta.file}: ${rol} y acceso a la base`);
    }
  }

  console.log('stock-reportes-auth-route: ok');
}

run().catch((error) => { console.error(error); process.exit(1); });
