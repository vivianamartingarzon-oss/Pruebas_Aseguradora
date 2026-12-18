export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function solicitar<T>(metodo: string, ruta: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method: metodo, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  const r = await fetch(ruta, init);
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok) {
    if (r.status === 401 && !ruta.startsWith('/api/auth')) window.dispatchEvent(new Event('sesion-vencida'));
    throw new ErrorApi(r.status, data?.error ?? `Error ${r.status}`);
  }
  return data as T;
}

export const api = {
  get: <T,>(ruta: string) => solicitar<T>('GET', ruta),
  post: <T,>(ruta: string, body?: unknown) => solicitar<T>('POST', ruta, body ?? {}),
  put: <T,>(ruta: string, body?: unknown) => solicitar<T>('PUT', ruta, body ?? {}),
};

export function qs(o: Record<string, string | number | boolean | undefined | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export async function subirArchivo(archivo: File): Promise<{ id: string; nombre: string; tamano: number }> {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api.post('/api/adjuntos', fd);
}
