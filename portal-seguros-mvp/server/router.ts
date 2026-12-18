/**
 * API REST bajo /api/* (una sola Netlify Function para reducir arranques en frío).
 */
import { eq } from 'drizzle-orm';
import { getDb, type DB } from '../db/client.js';
import { usuarios } from '../db/schema.js';
import { ROL_NOMBRE, portalDeRol } from '../shared/dominio.js';
import * as admin from './admin.js';
import {
  cerrarSesion,
  completarOidc,
  crearSesion,
  demoHabilitado,
  exigirUsuario,
  iniciarOidc,
  proveedoresDisponibles,
  type Usuario,
} from './auth.js';
import * as cons from './consultas.js';
import { exportar } from './exportar.js';
import { HttpError, ipDe, json, leerJson, noEncontrado } from './http.js';
import * as sol from './solicitudes.js';

type Ctx = { db: DB; req: Request; url: URL; params: string[]; ip: string | null };
type Handler = (c: Ctx & { u: Usuario }) => Promise<unknown>;
type PublicHandler = (c: Ctx) => Promise<unknown>;

const rutas: { metodo: string; patron: RegExp; h: Handler | PublicHandler; publica?: boolean }[] = [];
const ruta = (metodo: string, patron: string, h: Handler) =>
  rutas.push({ metodo, patron: new RegExp(`^${patron.replace(/:\w+/g, '([^/]+)')}/?$`), h });
const publica = (metodo: string, patron: string, h: PublicHandler) =>
  rutas.push({ metodo, patron: new RegExp(`^${patron.replace(/:\w+/g, '([^/]+)')}/?$`), h, publica: true });

// ------------------------------------------------------------------- Auth
publica('GET', '/api/auth/proveedores', async () => proveedoresDisponibles());
publica('GET', '/api/auth/demo/usuarios', async ({ db }) => {
  if (!demoHabilitado()) throw noEncontrado();
  const us = await db.select().from(usuarios).where(eq(usuarios.activo, true)).orderBy(usuarios.nombre);
  return us.map((u) => ({ id: u.id, nombre: u.nombre, rol: ROL_NOMBRE[u.rol as keyof typeof ROL_NOMBRE], portal: portalDeRol(u.rol as never) }));
});
publica('POST', '/api/auth/demo', async ({ db, req }) => {
  if (!demoHabilitado()) throw noEncontrado();
  const { usuarioId } = await leerJson<{ usuarioId: string }>(req);
  const u = await db.query.usuarios.findFirst({ where: eq(usuarios.id, String(usuarioId)) });
  if (!u || !u.activo) throw new HttpError(400, 'Usuario no válido.');
  return json({ ok: true }, 200, { 'set-cookie': await crearSesion(req, u.id) });
});
publica('POST', '/api/auth/logout', async ({ req }) => json({ ok: true }, 200, { 'set-cookie': cerrarSesion(req) }));
publica('GET', '/api/auth/oidc/:p/login', async ({ req, params }) => iniciarOidc(req, params[0]));
publica('GET', '/api/auth/oidc/:p/callback', async ({ db, req, params }) => completarOidc(db, req, params[0]));
ruta('GET', '/api/auth/yo', async ({ u }) => cons.perfil(u));

// -------------------------------------------------------------- Consultas
ruta('GET', '/api/catalogos', async ({ db, u }) => cons.catalogos(db, u));
ruta('GET', '/api/tablero', async ({ db, u }) => cons.tablero(db, u));
ruta('GET', '/api/contadores', async ({ db, u }) => cons.contadores(db, u));
ruta('GET', '/api/renovaciones', async ({ db, u, url }) => cons.renovaciones(db, u, url));
ruta('GET', '/api/polizas/:numero', async ({ db, u, params }) => cons.poliza(db, u, decodeURIComponent(params[0])));
ruta('GET', '/api/liquidaciones', async ({ db, u, url }) => cons.liquidacionesConsulta(db, u, url));
ruta('GET', '/api/notificaciones', async ({ db, u }) => cons.misNotificaciones(db, u));
ruta('POST', '/api/notificaciones/leer', async ({ db, u, req }) => cons.marcarLeidas(db, u, await leerJson(req)));
ruta('GET', '/api/export/:tipo', async ({ db, u, url, params }) => exportar(db, u, params[0], url));

// ------------------------------------------------------------ Solicitudes
ruta('GET', '/api/solicitudes', async ({ db, u, url }) => sol.listarSolicitudes(db, u, sol.filtrosDeUrl(url)));
ruta('POST', '/api/solicitudes', async ({ db, u, req, ip }) => sol.crearSolicitud(db, u, await leerJson(req), ip));
ruta('GET', '/api/solicitudes/evaluar', async ({ db, url }) =>
  sol.evaluarNivel(db, {
    ramoId: url.searchParams.get('ramoId') ?? '',
    tipoMovimiento: url.searchParams.get('tipoMovimiento') ?? '',
    tipoNegocio: url.searchParams.get('tipoNegocio') ?? '',
    valorAsegurado: Number(url.searchParams.get('valorAsegurado') ?? 0),
  }),
);
ruta('GET', '/api/solicitudes/documentos', async ({ db, url }) =>
  sol.documentosAplicables(db, url.searchParams.get('ramoId') ?? '', url.searchParams.get('tipoMovimiento') ?? ''),
);
ruta('GET', '/api/solicitudes/:id', async ({ db, u, params }) => sol.detalleSolicitud(db, u, params[0]));
ruta('POST', '/api/solicitudes/:id/acciones', async ({ db, u, req, params, ip }) => sol.ejecutarAccion(db, u, params[0], await leerJson(req), ip));
ruta('POST', '/api/solicitudes/:id/comentarios', async ({ db, u, req, params }) => sol.comentar(db, u, params[0], await leerJson(req)));
ruta('POST', '/api/adjuntos', async ({ db, u, req }) => sol.subirAdjunto(db, u, req));
ruta('GET', '/api/adjuntos/:id', async ({ db, u, params }) => sol.descargarAdjunto(db, u, params[0]));

// ---------------------------------------------------------- Administración
ruta('GET', '/api/admin/matriz', async ({ db, u }) => admin.verMatriz(db, u));
ruta('GET', '/api/admin/matriz/:version', async ({ db, params }) => admin.reglasDeVersion(db, Number(params[0])));
ruta('POST', '/api/admin/matriz', async ({ db, u, req, ip }) => admin.publicarMatriz(db, u, await leerJson(req), ip));
ruta('POST', '/api/admin/matriz/simular', async ({ db, u, req }) => admin.simularMatriz(db, u, await leerJson(req)));
ruta('PUT', '/api/admin/parametros', async ({ db, u, req, ip }) => admin.guardarParametros(db, u, await leerJson(req), ip));
ruta('PUT', '/api/admin/catalogos/:tipo', async ({ db, u, req, params, ip }) => admin.guardarCatalogo(db, u, params[0], await leerJson(req), ip));
ruta('GET', '/api/admin/usuarios', async ({ db, u }) => admin.listarUsuarios(db, u));
ruta('PUT', '/api/admin/usuarios', async ({ db, u, req, ip }) => admin.guardarUsuario(db, u, await leerJson(req), ip));
ruta('GET', '/api/admin/bitacora', async ({ db, u, url }) => admin.verBitacora(db, u, url));
ruta('GET', '/api/admin/cargas', async ({ db, u }) => admin.verCargas(db, u));
ruta('POST', '/api/admin/cargas', async ({ u, req }) => admin.dispararSync(u, req));

export async function manejar(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const r = rutas.find((x) => x.metodo === req.method && x.patron.test(url.pathname));
  if (!r) return json({ error: 'Ruta no encontrada.' }, 404);
  try {
    // Defensa CSRF básica: las escrituras deben venir del mismo origen.
    if (req.method !== 'GET') {
      const origen = req.headers.get('origin');
      if (origen && origen !== url.origin) return json({ error: 'Origen no permitido.' }, 403);
    }
    const db = await getDb();
    const params = url.pathname.match(r.patron)!.slice(1);
    const ctx: Ctx = { db, req, url, params, ip: ipDe(req) };
    const res = r.publica ? await (r.h as PublicHandler)(ctx) : await (r.h as Handler)({ ...ctx, u: await exigirUsuario(db, req) });
    return res instanceof Response ? res : json(res);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Error interno. Intente de nuevo o contacte a soporte.' }, 500);
  }
}
