import type { Config } from '@netlify/functions';

/** Dispara la sincronización diaria del datalake (10:00 UTC = 5:00 a. m. en Colombia). */
export default async () => {
  const base = process.env.URL;
  if (!base || !process.env.SYNC_SECRET || !process.env.DATALAKE_EXPORT_URL) {
    console.log('Sincronización del datalake no configurada; se omite.');
    return;
  }
  const r = await fetch(`${base}/.netlify/functions/sync-datalake-background`, {
    method: 'POST',
    headers: { 'x-sync-secret': process.env.SYNC_SECRET },
  });
  console.log('Sincronización disparada', r.status);
};

export const config: Config = { schedule: '0 10 * * *' };
