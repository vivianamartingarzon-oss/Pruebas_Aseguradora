/**
 * Tareas programadas (Netlify Scheduled / Background Functions).
 * Todas son idempotentes: pueden ejecutarse varias veces sin duplicar efectos.
 */
import { and, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  alertasRenovacion,
  cargasDatalake,
  gestionRenovaciones,
  intermediarios,
  liquidaciones,
  notificaciones,
  oficinas,
  polizas,
  solicitudes,
  usuarios,
} from '../db/schema.js';
import { DIA, HORA, UMBRAL_AMBAR, diasParaVencer, umbralAlerta, type Nivel } from '../shared/dominio.js';
import { correoConfigurado, enviarCorreo } from './correo.js';
import { aprobadoresDe, notificar } from './notificaciones.js';
import { leerParametros } from './parametros.js';
import { aplicarYGuardar } from './solicitudes.js';

/** RF-24 y RF-92: recordatorio al 75 % del SLA y escalamiento automático al vencer. */
export async function revisarSla(db: DB, ahora = Date.now()) {
  const { sla } = await leerParametros(db);
  const abiertas = await db.select().from(solicitudes).where(eq(solicitudes.estado, 'En revisión'));
  let escaladas = 0;
  let recordatorios = 0;
  for (const s of abiertas) {
    const limite = sla[s.nivelActual as Nivel] * HORA;
    const transcurrido = ahora - s.asignadaEn;
    if (transcurrido >= limite && s.nivelActual < 4) {
      try {
        await aplicarYGuardar(db, s, { tipo: 'escalamiento_automatico' }, { u: null, ip: null });
        escaladas++;
      } catch (e) {
        console.warn(`No se pudo escalar ${s.id}:`, (e as Error).message);
      }
    } else if (transcurrido >= limite * UMBRAL_AMBAR && s.recordatorioNivel < s.nivelActual) {
      const vencida = transcurrido >= limite;
      const ids = await aprobadoresDe(db, s.nivelActual, s);
      if (vencida && s.nivelActual === 4) {
        // Nivel 4 vencido: no hay nivel superior; se avisa a administradores.
        const admins = await db.select({ id: usuarios.id }).from(usuarios).where(and(eq(usuarios.rol, 'admin'), eq(usuarios.activo, true)));
        ids.push(...admins.map((a) => a.id));
      }
      await notificar(db, ids, {
        titulo: vencida ? `${s.id}: SLA vencido en nivel ${s.nivelActual}` : `${s.id}: recordatorio, el SLA está por vencer`,
        mensaje: `La solicitud lleva ${Math.round(transcurrido / HORA)} h en el nivel ${s.nivelActual} (SLA ${sla[s.nivelActual as Nivel]} h).`,
        enlace: `/solicitudes/${s.id}`,
      });
      await db.update(solicitudes).set({ recordatorioNivel: s.nivelActual }).where(eq(solicitudes.id, s.id));
      recordatorios++;
    }
  }
  return { revisadas: abiertas.length, escaladas, recordatorios };
}

/** RF-41: alertas de renovación a 60/30/15 días al intermediario y a la oficina. */
export async function alertarRenovaciones(db: DB, ahora = Date.now()) {
  const { alertasRenovacion: umbrales } = await leerParametros(db);
  const max = Math.max(...umbrales);
  const hasta = new Date(ahora + (max + 1) * DIA).toISOString().slice(0, 10);
  const hoy = new Date(ahora).toISOString().slice(0, 10);
  const candidatas = await db
    .select({ p: polizas })
    .from(polizas)
    .leftJoin(gestionRenovaciones, eq(gestionRenovaciones.polizaNumero, polizas.numero))
    .where(
      and(
        lte(polizas.vigenciaHasta, hasta),
        sql`${polizas.vigenciaHasta} >= ${hoy}`,
        or(isNull(gestionRenovaciones.estado), eq(gestionRenovaciones.estado, 'Pendiente')),
      ),
    );
  const enviadas = new Set(
    (await db.select().from(alertasRenovacion)).map((a) => `${a.polizaNumero}|${a.umbral}`),
  );
  const usuariosActivos = await db.select().from(usuarios).where(eq(usuarios.activo, true));
  let n = 0;
  for (const { p } of candidatas) {
    const dias = diasParaVencer(p.vigenciaHasta, ahora);
    const umbral = umbralAlerta(dias, umbrales);
    if (umbral == null || enviadas.has(`${p.numero}|${umbral}`)) continue;
    const dest = usuariosActivos
      .filter(
        (u) =>
          (u.rol === 'intermediario' && p.intermediarioId && u.intermediarioId === p.intermediarioId) ||
          ((u.rol === 'director_oficina' || u.rol === 'usuario_oficina') && u.oficinaId === p.oficinaId),
      )
      .map((u) => u.id);
    await notificar(db, dest, {
      titulo: `Renovación: la póliza ${p.numero} vence en ${dias} días`,
      mensaje: `${p.tomadorNombre} · vence el ${p.vigenciaHasta}. Inicie la renovación desde el portal.`,
      enlace: `/renovaciones?poliza=${encodeURIComponent(p.numero)}`,
    });
    // Registrar este umbral y los mayores para no repetir alertas ya superadas.
    const marcar = umbrales.filter((x) => x >= umbral && !enviadas.has(`${p.numero}|${x}`));
    await db
      .insert(alertasRenovacion)
      .values(marcar.map((x) => ({ polizaNumero: p.numero, umbral: x, enviadaEn: ahora })))
      .onConflictDoNothing();
    marcar.forEach((x) => enviadas.add(`${p.numero}|${x}`));
    n++;
  }
  return { candidatas: candidatas.length, alertadas: n };
}

/** Despacha por correo las notificaciones pendientes (cola en tabla). */
export async function despacharCorreos(db: DB, lote = 50) {
  const pendientes = await db
    .select({ n: notificaciones, email: usuarios.email })
    .from(notificaciones)
    .innerJoin(usuarios, eq(usuarios.id, notificaciones.usuarioId))
    .where(and(eq(notificaciones.correo, 'pendiente'), lte(notificaciones.intentosCorreo, 4)))
    .limit(lote);
  if (!correoConfigurado()) {
    if (pendientes.length)
      await db.update(notificaciones).set({ correo: 'omitido' }).where(inArray(notificaciones.id, pendientes.map((p) => p.n.id)));
    return { enviados: 0, omitidos: pendientes.length };
  }
  let enviados = 0;
  for (const { n, email } of pendientes) {
    try {
      await enviarCorreo(email, n.titulo, n.mensaje, n.enlace);
      await db.update(notificaciones).set({ correo: 'enviado' }).where(eq(notificaciones.id, n.id));
      enviados++;
    } catch (e) {
      console.error(`Correo ${n.id} falló:`, (e as Error).message);
      await db
        .update(notificaciones)
        .set({ intentosCorreo: n.intentosCorreo + 1, correo: n.intentosCorreo >= 4 ? 'error' : 'pendiente' })
        .where(eq(notificaciones.id, n.id));
    }
  }
  return { enviados, omitidos: 0 };
}

// --------------------------------------------------------------- Datalake
export interface ExportDatalake {
  fechaCorte: string;
  oficinas?: { id: string; nombre: string; codigo?: string }[];
  intermediarios?: { id: string; nombre: string; nit?: string; oficinaId: string; activo?: boolean }[];
  polizas?: (typeof polizas.$inferInsert)[];
  liquidaciones?: (Omit<typeof liquidaciones.$inferInsert, 'porcentaje'> & { porcentaje: number })[];
}

/**
 * Sincroniza la copia de lectura con un export JSON del datalake (PRD §8.4).
 * Formato esperado: ver `ExportDatalake` y el README.
 */
export async function sincronizarDatalake(db: DB, datos?: ExportDatalake) {
  const [carga] = await db.insert(cargasDatalake).values({ inicio: Date.now(), estado: 'En curso' }).returning();
  try {
    if (!datos) {
      const url = process.env.DATALAKE_EXPORT_URL;
      if (!url) throw new Error('DATALAKE_EXPORT_URL no está configurada.');
      const r = await fetch(url, { headers: process.env.DATALAKE_TOKEN ? { authorization: `Bearer ${process.env.DATALAKE_TOKEN}` } : {} });
      if (!r.ok) throw new Error(`El datalake respondió ${r.status}.`);
      datos = (await r.json()) as ExportDatalake;
    }
    const corte = datos.fechaCorte;
    if (!corte) throw new Error('El export no trae fechaCorte.');
    const cuenta: Record<string, number> = {};
    const lotes = <T>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

    for (const lote of lotes(datos.oficinas ?? [])) {
      await db.batch(
        lote.map((o) =>
          db.insert(oficinas).values({ id: o.id, nombre: o.nombre, codigo: o.codigo ?? null }).onConflictDoUpdate({ target: oficinas.id, set: { nombre: o.nombre, codigo: o.codigo ?? null } }),
        ) as [any, ...any[]],
      );
      cuenta.oficinas = (cuenta.oficinas ?? 0) + lote.length;
    }
    for (const lote of lotes(datos.intermediarios ?? [])) {
      await db.batch(
        lote.map((i) => {
          const v = { id: i.id, nombre: i.nombre, nit: i.nit ?? null, oficinaId: i.oficinaId, activo: i.activo ?? true, fechaCorte: corte };
          return db.insert(intermediarios).values(v).onConflictDoUpdate({ target: intermediarios.id, set: v });
        }) as [any, ...any[]],
      );
      cuenta.intermediarios = (cuenta.intermediarios ?? 0) + lote.length;
    }
    for (const lote of lotes(datos.polizas ?? [])) {
      await db.batch(
        lote.map((p) => {
          const v = { ...p, fechaCorte: corte };
          return db.insert(polizas).values(v).onConflictDoUpdate({ target: polizas.numero, set: v });
        }) as [any, ...any[]],
      );
      cuenta.polizas = (cuenta.polizas ?? 0) + lote.length;
    }
    for (const lote of lotes(datos.liquidaciones ?? [])) {
      await db.batch(
        lote.map((l) => {
          const v = { ...l, porcentaje: Math.round(l.porcentaje * 100), fechaCorte: corte };
          return db.insert(liquidaciones).values(v).onConflictDoUpdate({ target: liquidaciones.id, set: v });
        }) as [any, ...any[]],
      );
      cuenta.liquidaciones = (cuenta.liquidaciones ?? 0) + lote.length;
    }
    await db
      .update(cargasDatalake)
      .set({ fin: Date.now(), estado: 'Exitosa', fechaCorte: corte, detalle: JSON.stringify(cuenta) })
      .where(eq(cargasDatalake.id, carga.id));
    return { ok: true, fechaCorte: corte, ...cuenta };
  } catch (e) {
    await db
      .update(cargasDatalake)
      .set({ fin: Date.now(), estado: 'Fallida', detalle: (e as Error).message })
      .where(eq(cargasDatalake.id, carga.id));
    throw e;
  }
}

