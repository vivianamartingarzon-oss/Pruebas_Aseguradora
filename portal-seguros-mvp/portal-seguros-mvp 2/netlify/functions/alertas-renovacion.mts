import type { Config } from '@netlify/functions';
import { getDb } from '../../db/client.js';
import { alertarRenovaciones } from '../../server/tareas.js';

/** RF-41: alertas diarias de renovación (11:00 UTC = 6:00 a. m. en Colombia). */
export default async () => {
  const r = await alertarRenovaciones(await getDb());
  console.log('Alertas de renovación', r);
};

export const config: Config = { schedule: '0 11 * * *' };
