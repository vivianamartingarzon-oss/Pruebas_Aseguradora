import type { DB } from '../db/client.js';
import { bitacora } from '../db/schema.js';
import type { Usuario } from './auth.js';

/** Registro de auditoría (RF-104): usuario, fecha/hora, IP, antes/después. Solo inserciones. */
export async function auditar(
  db: DB | Parameters<Parameters<DB['transaction']>[0]>[0],
  u: Pick<Usuario, 'id' | 'nombre'> | null,
  ip: string | null,
  entidad: string,
  entidadId: string | null,
  accion: string,
  antes?: unknown,
  despues?: unknown,
) {
  await db.insert(bitacora).values({
    en: Date.now(),
    usuarioId: u?.id ?? null,
    usuarioNombre: u?.nombre ?? 'Sistema',
    ip,
    entidad,
    entidadId,
    accion,
    antes: antes ?? null,
    despues: despues ?? null,
  });
}
