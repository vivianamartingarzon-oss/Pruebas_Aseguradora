import { getDb } from '../../db/client.js';
import { sincronizarDatalake } from '../../server/tareas.js';

/**
 * Background Function (hasta 15 min): sincroniza la copia de lectura del
 * datalake en Turso. Requiere el encabezado x-sync-secret = SYNC_SECRET.
 */
export default async (req: Request) => {
  if (!process.env.SYNC_SECRET || req.headers.get('x-sync-secret') !== process.env.SYNC_SECRET) {
    console.warn('Sincronización rechazada: secreto inválido.');
    return;
  }
  const r = await sincronizarDatalake(await getDb());
  console.log('Sincronización del datalake', r);
};
