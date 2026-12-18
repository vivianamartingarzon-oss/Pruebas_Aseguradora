import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  cargasDatalake,
  documentosRequeridos,
  gestionRenovaciones,
  intermediarios,
  liquidaciones,
  notificaciones,
  oficinas,
  polizas,
  productos,
  ramos,
  solicitudes,
  tiposNegocio,
} from '../db/schema.js';
import { NIVELES, TIPOS_CON_POLIZA, TIPOS_MOVIMIENTO, DIA, diasParaVencer, estadoSla, portalDeRol, ROL_NOMBRE, type Nivel } from '../shared/dominio.js';
import type { Usuario } from './auth.js';
import { invalido, noEncontrado } from './http.js';
import { leerParametros } from './parametros.js';
import { esIntermediario, esOficina, esOP, filtroAlcance, filtroMiTurno, puedeVer } from './permisos.js';

export function perfil(u: Usuario) {
  return { ...u, portal: portalDeRol(u.rol), rolNombre: ROL_NOMBRE[u.rol] };
}

// --------------------------------------------------------------- Catálogos
export async function catalogos(db: DB, u: Usuario) {
  const [rs, ps, os, its, tn, docs, params, carga] = await Promise.all([
    db.select().from(ramos).orderBy(asc(ramos.nombre)),
    db.select().from(productos).orderBy(asc(productos.nombre)),
    db.select().from(oficinas).orderBy(asc(oficinas.nombre)),
    db
      .select({ id: intermediarios.id, nombre: intermediarios.nombre, oficinaId: intermediarios.oficinaId, activo: intermediarios.activo })
      .from(intermediarios)
      .where(filtroAlcance(u, { oficinaId: intermediarios.oficinaId, intermediarioId: intermediarios.id }))
      .orderBy(asc(intermediarios.nombre)),
    db.select().from(tiposNegocio).orderBy(asc(tiposNegocio.nombre)),
    db.select().from(documentosRequeridos),
    leerParametros(db),
    ultimaCarga(db),
  ]);
  return {
    ramos: rs,
    productos: ps,
    oficinas: os,
    intermediarios: its,
    tiposNegocio: tn,
    documentosRequeridos: docs,
    tiposMovimiento: TIPOS_MOVIMIENTO,
    tiposConPoliza: TIPOS_CON_POLIZA,
    niveles: NIVELES,
    parametros: params,
    ultimaCarga: carga,
  };
}

export async function ultimaCarga(db: DB) {
  return (
    (await db.query.cargasDatalake.findFirst({ where: eq(cargasDatalake.estado, 'Exitosa'), orderBy: desc(cargasDatalake.id) })) ?? null
  );
}

// ----------------------------------------------------------------- Tablero
export async function tablero(db: DB, u: Usuario) {
  const alcance = filtroAlcance(u, solicitudes);
  const params = await leerParametros(db);
  const ahora = Date.now();

  const porEstado = await db
    .select({ clave: solicitudes.estado, n: sql<number>`count(*)` })
    .from(solicitudes)
    .where(alcance)
    .groupBy(solicitudes.estado);

  const abiertas = await db
    .select({
      id: solicitudes.id,
      estado: solicitudes.estado,
      nivelActual: solicitudes.nivelActual,
      asignadaEn: solicitudes.asignadaEn,
      ramo: ramos.nombre,
      oficina: oficinas.nombre,
      miTurno: sql<number>`case when ${filtroMiTurno(u, solicitudes)} then 1 else 0 end`,
    })
    .from(solicitudes)
    .innerJoin(ramos, eq(ramos.id, solicitudes.ramoId))
    .innerJoin(oficinas, eq(oficinas.id, solicitudes.oficinaId))
    .where(and(alcance, inArray(solicitudes.estado, ['En revisión', 'Devuelta'])));

  const enRevision = abiertas.filter((s) => s.estado === 'En revisión');
  const conSla = enRevision.map((s) => ({ ...s, sla: estadoSla(s, params.sla, ahora) }));
  const mias = conSla.filter((s) => s.miTurno);
  const base = mias.length ? mias : conSla;

  const [aprobadas30] = await db
    .select({ n: sql<number>`count(*)` })
    .from(solicitudes)
    .where(and(alcance, inArray(solicitudes.resultado, ['Aprobada', 'Aprobada con condiciones']), sql`${solicitudes.actualizadaEn} > ${ahora - 30 * DIA}`));

  const hasta30 = new Date(ahora + 30 * DIA).toISOString().slice(0, 10);
  const hoy = new Date(ahora).toISOString().slice(0, 10);
  const [ren30] = await db
    .select({ n: sql<number>`count(*)` })
    .from(polizas)
    .leftJoin(gestionRenovaciones, eq(gestionRenovaciones.polizaNumero, polizas.numero))
    .where(
      and(
        filtroAlcance(u, polizas),
        lte(polizas.vigenciaHasta, hasta30),
        sql`${polizas.vigenciaHasta} >= ${hoy}`,
        or(isNull(gestionRenovaciones.estado), eq(gestionRenovaciones.estado, 'Pendiente')),
      ),
    );

  const contar = <T,>(xs: T[], k: (x: T) => string) => {
    const o: Record<string, number> = {};
    for (const x of xs) o[k(x)] = (o[k(x)] ?? 0) + 1;
    return o;
  };

  const kpis: { valor: number | string; etiqueta: string; tono?: 'warn' | 'bad' }[] = [];
  const devueltas = abiertas.filter((s) => s.estado === 'Devuelta').length;
  const vencidas = base.filter((s) => s.sla.semaforo === 'rojo').length;
  if (esIntermediario(u)) {
    const [pend] = await db
      .select({ v: sql<number>`coalesce(sum(${liquidaciones.valor}),0)` })
      .from(liquidaciones)
      .where(and(filtroAlcance(u, liquidaciones), sql`${liquidaciones.estado} <> 'Pagada'`));
    kpis.push(
      { valor: enRevision.length, etiqueta: 'Solicitudes en trámite' },
      { valor: devueltas, etiqueta: 'Devueltas: requieren mi acción', tono: devueltas ? 'warn' : undefined },
      { valor: aprobadas30.n, etiqueta: 'Aprobadas últimos 30 días' },
      { valor: ren30.n, etiqueta: 'Renovaciones ≤ 30 días sin gestionar', tono: ren30.n ? 'warn' : undefined },
      { valor: pend.v, etiqueta: 'Comisiones por pagar (COP)' },
    );
  } else {
    kpis.push(
      { valor: mias.length, etiqueta: 'Pendientes de mi aprobación', tono: mias.length ? 'warn' : undefined },
      { valor: vencidas, etiqueta: mias.length ? 'Mías fuera de SLA' : 'Fuera de SLA', tono: vencidas ? 'bad' : undefined },
      { valor: enRevision.length, etiqueta: esOficina(u) ? 'En trámite en mi oficina' : 'En trámite (país)' },
      { valor: devueltas, etiqueta: 'Devueltas al solicitante' },
      { valor: aprobadas30.n, etiqueta: 'Aprobadas últimos 30 días' },
      { valor: ren30.n, etiqueta: 'Renovaciones ≤ 30 días sin gestionar', tono: ren30.n ? 'warn' : undefined },
    );
  }

  const semaforo = contar(conSla, (s) => ({ verde: 'Dentro del tiempo', ambar: '≥ 75 % del tiempo', rojo: 'Vencidas', na: '—' })[s.sla.semaforo]);
  return {
    kpis,
    porEstado: Object.fromEntries(porEstado.map((r) => [r.clave, r.n])),
    porRamo: contar(enRevision, (s) => s.ramo),
    porNivel: contar(enRevision, (s) => `Nivel ${s.nivelActual} · ${NIVELES[s.nivelActual as Nivel]}`),
    porOficina: esOP(u) ? contar(enRevision, (s) => s.oficina) : null,
    porSemaforo: semaforo,
  };
}

// ----------------------------------------------------------- Renovaciones
export async function renovaciones(db: DB, u: Usuario, url: URL) {
  const params = await leerParametros(db);
  const ventana = Number(url.searchParams.get('ventana') || params.ventanaRenovacionDias);
  const estado = url.searchParams.get('estado') || '';
  const ahora = Date.now();
  const hasta = new Date(ahora + ventana * DIA).toISOString().slice(0, 10);
  const desde = new Date(ahora - 30 * DIA).toISOString().slice(0, 10);
  const filas = await db
    .select({
      p: polizas,
      ramo: ramos.nombre,
      oficina: oficinas.nombre,
      intermediario: intermediarios.nombre,
      estado: gestionRenovaciones.estado,
      solicitudId: gestionRenovaciones.solicitudId,
    })
    .from(polizas)
    .leftJoin(ramos, eq(ramos.id, polizas.ramoId))
    .leftJoin(oficinas, eq(oficinas.id, polizas.oficinaId))
    .leftJoin(intermediarios, eq(intermediarios.id, polizas.intermediarioId))
    .leftJoin(gestionRenovaciones, eq(gestionRenovaciones.polizaNumero, polizas.numero))
    .where(and(filtroAlcance(u, polizas), lte(polizas.vigenciaHasta, hasta), sql`${polizas.vigenciaHasta} >= ${desde}`))
    .orderBy(asc(polizas.vigenciaHasta))
    .limit(2000);
  let lista = filas.map((r) => ({
    ...r.p,
    ramo: r.ramo,
    oficina: r.oficina,
    intermediario: r.intermediario ?? 'Directo',
    estado: r.estado ?? 'Pendiente',
    solicitudId: r.solicitudId,
    dias: diasParaVencer(r.p.vigenciaHasta, ahora),
  }));
  if (estado) lista = lista.filter((x) => x.estado === estado);
  return { alertas: params.alertasRenovacion, ventana, polizas: lista, ultimaCarga: await ultimaCarga(db) };
}

export async function poliza(db: DB, u: Usuario, numero: string) {
  const p = await db.query.polizas.findFirst({ where: eq(polizas.numero, numero) });
  if (!p || !puedeVer(u, p)) throw noEncontrado('Póliza no encontrada en la copia del datalake o fuera de su alcance.');
  return p;
}

// ------------------------------------------------------------- Comisiones
export async function liquidacionesConsulta(db: DB, u: Usuario, url: URL) {
  const periodo = url.searchParams.get('periodo');
  const estado = url.searchParams.get('estado');
  const inter = url.searchParams.get('intermediario');
  if (periodo && !/^\d{4}-\d{2}$/.test(periodo)) throw invalido('Periodo inválido.');
  const filas = await db
    .select({ l: liquidaciones, intermediario: intermediarios.nombre, ramo: ramos.nombre })
    .from(liquidaciones)
    .leftJoin(intermediarios, eq(intermediarios.id, liquidaciones.intermediarioId))
    .leftJoin(ramos, eq(ramos.id, liquidaciones.ramoId))
    .where(
      and(
        filtroAlcance(u, liquidaciones),
        periodo ? eq(liquidaciones.periodo, periodo) : undefined,
        estado ? eq(liquidaciones.estado, estado) : undefined,
        inter ? eq(liquidaciones.intermediarioId, inter) : undefined,
      ),
    )
    .orderBy(desc(liquidaciones.periodo), asc(intermediarios.nombre))
    .limit(5000);
  const periodos = await db
    .selectDistinct({ p: liquidaciones.periodo })
    .from(liquidaciones)
    .where(filtroAlcance(u, liquidaciones))
    .orderBy(desc(liquidaciones.periodo));
  const lista = filas.map((r) => ({ ...r.l, porcentaje: r.l.porcentaje / 100, intermediario: r.intermediario, ramo: r.ramo }));
  const suma = (est?: string) => lista.filter((l) => !est || l.estado === est).reduce((a, l) => a + l.valor, 0);
  return {
    periodos: periodos.map((p) => p.p),
    totales: { total: suma(), pagada: suma('Pagada'), liquidada: suma('Liquidada'), enProceso: suma('En proceso'), retenida: suma('Retenida') },
    liquidaciones: lista,
    ultimaCarga: await ultimaCarga(db),
  };
}

// --------------------------------------------------------- Notificaciones
export async function misNotificaciones(db: DB, u: Usuario) {
  const lista = await db
    .select()
    .from(notificaciones)
    .where(eq(notificaciones.usuarioId, u.id))
    .orderBy(desc(notificaciones.creadaEn))
    .limit(100);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(notificaciones)
    .where(and(eq(notificaciones.usuarioId, u.id), eq(notificaciones.leida, false)));
  return { noLeidas: n, notificaciones: lista };
}

export async function marcarLeidas(db: DB, u: Usuario, body: { ids?: number[]; todas?: boolean }) {
  const cond = body.todas ? undefined : inArray(notificaciones.id, (body.ids ?? []).map(Number));
  if (!body.todas && !body.ids?.length) return { ok: true };
  await db.update(notificaciones).set({ leida: true }).where(and(eq(notificaciones.usuarioId, u.id), cond));
  return { ok: true };
}

export async function contadores(db: DB, u: Usuario) {
  const [turno] = await db.select({ n: sql<number>`count(*)` }).from(solicitudes).where(filtroMiTurno(u, solicitudes));
  const [dev] =
    esIntermediario(u) || esOficina(u)
      ? await db.select({ n: sql<number>`count(*)` }).from(solicitudes).where(and(filtroAlcance(u, solicitudes), eq(solicitudes.estado, 'Devuelta')))
      : [{ n: 0 }];
  const [notif] = await db
    .select({ n: sql<number>`count(*)` })
    .from(notificaciones)
    .where(and(eq(notificaciones.usuarioId, u.id), eq(notificaciones.leida, false)));
  return { pendientes: turno.n + dev.n, notificaciones: notif.n };
}
