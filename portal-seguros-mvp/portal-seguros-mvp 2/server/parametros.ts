import { desc, eq } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { matrizReglas, matrizVersiones, parametros } from '../db/schema.js';
import { ALERTAS_RENOVACION_BASE, SLA_BASE, type Nivel, type ReglaMatriz, type SlaHoras } from '../shared/dominio.js';

export interface Parametros {
  sla: SlaHoras;
  alertasRenovacion: number[];
  nivelPorDefecto: Nivel;
  adjuntoMaxMb: number;
  ventanaRenovacionDias: number;
}

export const PARAMETROS_BASE: Parametros = {
  sla: SLA_BASE,
  alertasRenovacion: ALERTAS_RENOVACION_BASE,
  nivelPorDefecto: 2,
  // Las Netlify Functions síncronas aceptan cuerpos de hasta ~6 MB.
  adjuntoMaxMb: 4,
  ventanaRenovacionDias: 90,
};

export async function leerParametros(db: DB): Promise<Parametros> {
  const filas = await db.select().from(parametros);
  const p: Record<string, unknown> = { ...PARAMETROS_BASE };
  for (const f of filas) p[f.clave] = f.valor;
  return p as unknown as Parametros;
}

export async function matrizVigente(db: DB): Promise<{ versionId: number | null; reglas: ReglaMatriz[] }> {
  const v = await db.query.matrizVersiones.findFirst({
    where: eq(matrizVersiones.vigente, true),
    orderBy: desc(matrizVersiones.id),
  });
  if (!v) return { versionId: null, reglas: [] };
  const reglas = await db.select().from(matrizReglas).where(eq(matrizReglas.versionId, v.id));
  return { versionId: v.id, reglas: reglas.map(aRegla) };
}

export function aRegla(r: typeof matrizReglas.$inferSelect): ReglaMatriz {
  return {
    ramoId: r.ramoId,
    tipoMovimiento: r.tipoMovimiento,
    tipoNegocio: r.tipoNegocio,
    valorMin: r.valorMin,
    valorMax: r.valorMax,
    nivel: r.nivel as Nivel,
  };
}
