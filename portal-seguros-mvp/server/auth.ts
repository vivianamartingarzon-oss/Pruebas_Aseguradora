/**
 * Autenticación.
 *  - Sesión: JWT HS256 en cookie HttpOnly, validado en cada llamada a la API.
 *  - Proveedores OIDC genéricos: "internos" (Microsoft Entra ID) y "externos"
 *    (Auth0 u otro proveedor OIDC para intermediarios). Ver README.
 *  - Modo demostración (AUTH_DEMO=true): permite entrar como cualquier usuario
 *    activo. Nunca activarlo en producción.
 */
import { eq, sql } from 'drizzle-orm';
import * as jose from 'jose';
import type { DB } from '../db/client.js';
import { usuarios } from '../db/schema.js';
import type { Rol } from '../shared/dominio.js';
import { HttpError } from './http.js';

export interface Usuario {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  oficinaId: string | null;
  intermediarioId: string | null;
  ramos: string[];
  activo: boolean;
}

const COOKIE = 'sde_session';
const COOKIE_OIDC = 'sde_oidc';
const DURACION_S = 60 * 60 * 10; // 10 horas

function secreto(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET debe tener al menos 32 caracteres.');
  return new TextEncoder().encode(s);
}

const esSeguro = (req: Request) => new URL(req.url).protocol === 'https:';

function cookie(req: Request, nombre: string, valor: string, maxAge: number) {
  return `${nombre}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${esSeguro(req) ? '; Secure' : ''}`;
}

function leerCookie(req: Request, nombre: string): string | null {
  const c = req.headers.get('cookie') ?? '';
  for (const parte of c.split(/;\s*/)) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i) === nombre) return decodeURIComponent(parte.slice(i + 1));
  }
  return null;
}

export async function crearSesion(req: Request, usuarioId: string): Promise<string> {
  const jwt = await new jose.SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(usuarioId)
    .setIssuedAt()
    .setExpirationTime(`${DURACION_S}s`)
    .sign(secreto());
  return cookie(req, COOKIE, jwt, DURACION_S);
}

export const cerrarSesion = (req: Request) => cookie(req, COOKIE, '', 0);

export async function usuarioDeSesion(db: DB, req: Request): Promise<Usuario | null> {
  const token = leerCookie(req, COOKIE) ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null;
  if (!token) return null;
  try {
    const { payload } = await jose.jwtVerify(token, secreto(), { algorithms: ['HS256'] });
    if (!payload.sub) return null;
    const u = await db.query.usuarios.findFirst({ where: eq(usuarios.id, payload.sub) });
    if (!u || !u.activo) return null;
    return u as Usuario;
  } catch {
    return null;
  }
}

export async function exigirUsuario(db: DB, req: Request): Promise<Usuario> {
  const u = await usuarioDeSesion(db, req);
  if (!u) throw new HttpError(401, 'Sesión no válida o vencida. Inicie sesión de nuevo.');
  return u;
}

export const demoHabilitado = () => process.env.AUTH_DEMO === 'true';

// ------------------------------------------------------------------- OIDC
type Proveedor = 'internos' | 'externos';

interface ConfigOidc {
  issuer: string;
  clientId: string;
  clientSecret: string;
}

export function configOidc(p: Proveedor): ConfigOidc | null {
  const pref = p === 'internos' ? 'OIDC_INTERNOS' : 'OIDC_EXTERNOS';
  const issuer = process.env[`${pref}_ISSUER`];
  const clientId = process.env[`${pref}_CLIENT_ID`];
  const clientSecret = process.env[`${pref}_CLIENT_SECRET`];
  return issuer && clientId && clientSecret ? { issuer, clientId, clientSecret } : null;
}

export function proveedoresDisponibles() {
  return {
    internos: !!configOidc('internos'),
    externos: !!configOidc('externos'),
    demo: demoHabilitado(),
  };
}

const descubrimiento = new Map<string, Promise<Record<string, string>>>();
function descubrir(issuer: string) {
  if (!descubrimiento.has(issuer)) {
    descubrimiento.set(
      issuer,
      fetch(issuer.replace(/\/$/, '') + '/.well-known/openid-configuration').then((r) => {
        if (!r.ok) throw new Error(`No se pudo leer la configuración OIDC de ${issuer}`);
        return r.json();
      }),
    );
  }
  return descubrimiento.get(issuer)!;
}

const b64url = (b: Uint8Array) => jose.base64url.encode(b);
const aleatorio = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

function validarProveedor(p: string): Proveedor {
  if (p !== 'internos' && p !== 'externos') throw new HttpError(404, 'Proveedor desconocido.');
  return p;
}

export async function iniciarOidc(req: Request, proveedor: string): Promise<Response> {
  const p = validarProveedor(proveedor);
  const cfg = configOidc(p);
  if (!cfg) throw new HttpError(404, 'Proveedor de identidad no configurado.');
  const meta = await descubrir(cfg.issuer);
  const state = aleatorio();
  const nonce = aleatorio();
  const verifier = aleatorio();
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const redirectUri = new URL(`/api/auth/oidc/${p}/callback`, req.url).toString();
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    scope: 'openid email profile',
    redirect_uri: redirectUri,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  const tx = await new jose.SignJWT({ state, nonce, verifier, p })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('10m')
    .sign(secreto());
  return new Response(null, {
    status: 302,
    headers: { location: url.toString(), 'set-cookie': cookie(req, COOKIE_OIDC, tx, 600) },
  });
}

export async function completarOidc(db: DB, req: Request, proveedor: string): Promise<Response> {
  const p = validarProveedor(proveedor);
  const cfg = configOidc(p);
  if (!cfg) throw new HttpError(404, 'Proveedor de identidad no configurado.');
  const q = new URL(req.url).searchParams;
  const txCookie = leerCookie(req, COOKIE_OIDC);
  if (!txCookie) throw new HttpError(400, 'La transacción de inicio de sesión venció. Intente de nuevo.');
  const { payload: tx } = await jose.jwtVerify(txCookie, secreto(), { algorithms: ['HS256'] });
  if (tx.p !== p || tx.state !== q.get('state')) throw new HttpError(400, 'Estado OIDC inválido.');
  const code = q.get('code');
  if (!code) throw new HttpError(400, q.get('error_description') ?? 'Inicio de sesión cancelado.');

  const meta = await descubrir(cfg.issuer);
  const redirectUri = new URL(`/api/auth/oidc/${p}/callback`, req.url).toString();
  const tokenRes = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code_verifier: String(tx.verifier),
    }),
  });
  if (!tokenRes.ok) throw new HttpError(401, 'El proveedor de identidad rechazó el inicio de sesión.');
  const { id_token } = (await tokenRes.json()) as { id_token?: string };
  if (!id_token) throw new HttpError(401, 'El proveedor no devolvió id_token.');
  const jwks = jose.createRemoteJWKSet(new URL(meta.jwks_uri));
  const { payload: claims } = await jose.jwtVerify(id_token, jwks, { issuer: meta.issuer, audience: cfg.clientId });
  if (claims.nonce !== tx.nonce) throw new HttpError(401, 'Nonce OIDC inválido.');
  const email = String(claims.email ?? claims.preferred_username ?? claims.upn ?? '').toLowerCase();
  if (!email) throw new HttpError(401, 'El proveedor no entregó el correo del usuario.');

  const u = await db.query.usuarios.findFirst({ where: sql`lower(${usuarios.email}) = ${email}` });
  const valido = u && u.activo && (p === 'externos' ? u.rol === 'intermediario' : u.rol !== 'intermediario');
  if (!valido) {
    return new Response(null, { status: 302, headers: { location: '/login?error=usuario_no_habilitado' } });
  }
  const headers = new Headers({ location: '/' });
  headers.append('set-cookie', await crearSesion(req, u.id));
  headers.append('set-cookie', cookie(req, COOKIE_OIDC, '', 0));
  return new Response(null, { status: 302, headers });
}
