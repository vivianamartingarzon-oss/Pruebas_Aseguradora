/**
 * Notificaciones (RF-90 a RF-93). Se guardan en la tabla `notificaciones`
 * (centro de notificaciones) y la función programada `enviar-correos` las
 * despacha por correo: la tabla funciona como cola.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { notificaciones, usuarios } from '../db/schema.js';
import type { Destinatario } from '../shared/motor.js';
import { esAprobadorDe } from './permisos.js';
import type { Usuario } from './auth.js';

type Tx = DB | Parameters<Parameters<DB['transaction']>[0]>[0];

export async function notificar(
  db: Tx,
  usuarioIds: Iterable<string>,
  n: { titulo: string; mensaje: string; enlace?: string | null },
) {
  const ids = [...new Set(usuarioIds)];
  if (!ids.length) return;
  const creadaEn = Date.now();
  await db.insert(notificaciones).values(
    ids.map((usuarioId) => ({ usuarioId, titulo: n.titulo, mensaje: n.mensaje, enlace: n.enlace ?? null, creadaEn })),
  );
}

/** Usuarios aprobadores de un nivel para una solicitud (ruteo RF-21). */
export async function aprobadoresDe(db: Tx, nivel: number, s: { oficinaId: string; ramoId: string }): Promise<string[]> {
  const roles = { 1: 'director_oficina', 2: 'tecnico_ramo', 3: 'gerente_tecnico', 4: 'vicepresidencia' } as const;
  const rol = roles[nivel as 1 | 2 | 3 | 4];
  if (!rol) return [];
  const candidatos = await db.select().from(usuarios).where(and(eq(usuarios.rol, rol), eq(usuarios.activo, true)));
  return candidatos.filter((u) => esAprobadorDe(u as Usuario, nivel, s)).map((u) => u.id);
}

/** Solicitante: quien radicó y los usuarios del intermediario del negocio. */
export async function solicitantesDe(db: Tx, s: { creadaPor: string; intermediarioId: string | null }): Promise<string[]> {
  const conds = [eq(usuarios.id, s.creadaPor)];
  if (s.intermediarioId) conds.push(and(eq(usuarios.intermediarioId, s.intermediarioId), eq(usuarios.rol, 'intermediario'))!);
  const filas = await db.select({ id: usuarios.id }).from(usuarios).where(and(eq(usuarios.activo, true), or(...conds)));
  return filas.map((f) => f.id);
}

export async function resolverDestinatarios(
  db: Tx,
  a: Destinatario[],
  s: { oficinaId: string; ramoId: string; creadaPor: string; intermediarioId: string | null; nivelActual: number },
  nivelAnterior: number,
): Promise<string[]> {
  const ids: string[] = [];
  for (const d of a) {
    if (d === 'aprobadores_nivel_actual') ids.push(...(await aprobadoresDe(db, s.nivelActual, s)));
    if (d === 'aprobadores_nivel_anterior') ids.push(...(await aprobadoresDe(db, nivelAnterior, s)));
    if (d === 'solicitante') ids.push(...(await solicitantesDe(db, s)));
  }
  return [...new Set(ids)];
}

export async function usuariosPorIds(db: Tx, ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(usuarios).where(inArray(usuarios.id, ids));
}
