import type { Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema.js';

export type DB = LibSQLDatabase<typeof schema>;

let cache: { db: DB; client: Client } | null = null;

/**
 * Cliente de Turso. En Netlify se usa el cliente HTTP (`@libsql/client/web`),
 * que no necesita binarios nativos. Para archivos locales (`file:`) se usa el
 * cliente de Node.
 */
export async function getDb(): Promise<DB> {
  if (cache) return cache.db;
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error('Falta la variable de entorno TURSO_DATABASE_URL.');
  const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
  const mod = url.startsWith('file:')
    ? await import('@libsql/client')
    : await import('@libsql/client/web');
  const client = mod.createClient({ url, authToken });
  if (url.startsWith('file:')) await client.execute('PRAGMA foreign_keys = ON');
  const db = drizzle(client, { schema });
  cache = { db, client };
  return db;
}

/** Solo para pruebas. */
export function setDb(db: DB | null) {
  cache = db ? { db, client: undefined as unknown as Client } : null;
}
