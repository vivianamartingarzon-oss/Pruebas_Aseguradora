import type { Config } from '@netlify/functions';
import { getDb } from '../../db/client.js';
import { revisarSla } from '../../server/tareas.js';

/** RF-24 / RF-92: revisa SLA cada 15 minutos. */
export default async () => {
  const r = await revisarSla(await getDb());
  console.log('Revisión de SLA', r);
};

export const config: Config = { schedule: '*/15 * * * *' };
