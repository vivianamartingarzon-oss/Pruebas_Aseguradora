export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export async function leerJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Cuerpo JSON inválido.');
  }
}

export const prohibido = (msg = 'No tiene permiso para esta acción.') => new HttpError(403, msg);
export const noEncontrado = (msg = 'No encontrado.') => new HttpError(404, msg);
export const invalido = (msg: string) => new HttpError(400, msg);

export function ipDe(req: Request): string | null {
  return req.headers.get('x-nf-client-connection-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

export function texto(v: unknown, campo: string, { requerido = true, max = 500 } = {}): string {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (requerido && !s) throw invalido(`El campo "${campo}" es obligatorio.`);
  if (s.length > max) throw invalido(`El campo "${campo}" supera ${max} caracteres.`);
  return s;
}

export function entero(v: unknown, campo: string, { min = 0, requerido = true } = {}): number {
  if ((v === '' || v == null) && !requerido) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(Math.round(n))) throw invalido(`El campo "${campo}" debe ser numérico.`);
  if (n < min) throw invalido(`El campo "${campo}" debe ser mayor o igual a ${min}.`);
  return Math.round(n);
}

export function fechaIso(v: unknown, campo: string): string {
  const s = texto(v, campo, { max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw invalido(`El campo "${campo}" debe ser una fecha AAAA-MM-DD.`);
  return s;
}
