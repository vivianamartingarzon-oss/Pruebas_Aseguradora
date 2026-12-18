import type { Config } from '@netlify/functions';
import { getDb } from '../../db/client.js';
import { despacharCorreos } from '../../server/tareas.js';

/** RF-90/91/92: envía por correo las notificaciones pendientes cada 5 minutos. */
export default async () => {
  const r = await despacharCorreos(await getDb());
  console.log('Correos', r);
};

export const config: Config = { schedule: '*/5 * * * *' };
