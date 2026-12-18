import { and, asc, desc, eq, gte, inArray, isNull, like, lte, or, sql, type SQL } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  adjuntos,
  documentosRequeridos,
  eventos,
  gestionRenovaciones,
  intermediarios,
  oficinas,
  polizas,
  productos,
  ramos,
  secuencias,
  solicitudes,
} from '../db/schema.js';
import {
  ACCIONES_APROBADOR,
  NIVELES,
  TIPOS_CON_POLIZA,
  TIPOS_MOVIMIENTO,
  estadoSla,
  nivelRequerido,
  type Nivel,
  type TipoMovimiento,
} from '../shared/dominio.js';
import { aplicarAccion, ErrorFlujo, type Accion, type EstadoFlujo } from '../shared/motor.js';
import { almacen } from './almacen.js';
import type { Usuario } from './auth.js';
import { auditar } from './bitacora.js';
import { entero, fechaIso, HttpError, invalido, noEncontrado, prohibido, texto } from './http.js';
import { notificar, resolverDestinatarios } from './notificaciones.js';
import { leerParametros, matrizVigente } from './parametros.js';
import {
  esIntermediario,
  esOficina,
  filtroAlcance,
  filtroMiTurno,
  puedeAnular,
  puedeCerrar,
  puedeComentar,
  puedeCrear,
  puedeDecidir,
  puedeResponder,
  puedeVer,
} from './permisos.js';

type Solicitud = typeof solicitudes.$inferSelect;

// ------------------------------------------------------------------ Listado
export interface FiltrosSolicitudes {
  q?: string;
  estado?: string;
  tipo?: string;
  ramo?: string;
  oficina?: string;
  intermediario?: string;
  nivel?: string;
  semaforo?: string;
  miTurno?: boolean;
  desde?: string;
  hasta?: string;
}

export function filtrosDeUrl(url: URL): FiltrosSolicitudes {
  const g = (k: string) => url.searchParams.get(k) || undefined;
  return {
    q: g('q'),
    estado: g('estado'),
    tipo: g('tipo'),
    ramo: g('ramo'),
    oficina: g('oficina'),
    intermediario: g('intermediario'),
    nivel: g('nivel'),
    semaforo: g('semaforo'),
    miTurno: url.searchParams.get('miTurno') === 'true',
    desde: g('desde'),
    hasta: g('hasta'),
  };
}

export async function listarSolicitudes(db: DB, u: Usuario, f: FiltrosSolicitudes, limite = 500) {
  const conds: (SQL | undefined)[] = [filtroAlcance(u, solicitudes)];
  if (f.estado) conds.push(eq(solicitudes.estado, f.estado));
  if (f.tipo) conds.push(eq(solicitudes.tipoMovimiento, f.tipo));
  if (f.ramo) conds.push(eq(solicitudes.ramoId, f.ramo));
  if (f.oficina) conds.push(eq(solicitudes.oficinaId, f.oficina));
  if (f.intermediario) conds.push(eq(solicitudes.intermediarioId, f.intermediario));
  if (f.nivel) conds.push(eq(solicitudes.nivelActual, Number(f.nivel)));
  if (f.desde) conds.push(gte(solicitudes.creadaEn, Date.parse(f.desde)));
  if (f.hasta) conds.push(lte(solicitudes.creadaEn, Date.parse(f.hasta) + 86_399_999));
  if (f.miTurno) {
    const turno = filtroMiTurno(u, solicitudes);
    conds.push(
      esIntermediario(u) || esOficina(u)
        ? or(turno, eq(solicitudes.estado, 'Devuelta'))
        : turno,
    );
  }
  if (f.q) {
    const q = `%${f.q.toLowerCase()}%`;
    conds.push(
      or(
        like(sql`lower(${solicitudes.id})`, q),
        like(sql`lower(${solicitudes.tomadorNombre})`, q),
        like(sql`lower(${solicitudes.tomadorId})`, q),
        like(sql`lower(coalesce(${solicitudes.polizaNumero},''))`, q),
        like(sql`lower(coalesce(${intermediarios.nombre},''))`, q),
      ),
    );
  }
  const filas = await db
    .select({
      s: solicitudes,
      ramo: ramos.nombre,
      oficina: oficinas.nombre,
      intermediario: intermediarios.nombre,
      miTurno: sql<number>`case when ${filtroMiTurno(u, solicitudes)} then 1 else 0 end`,
    })
    .from(solicitudes)
    .innerJoin(ramos, eq(ramos.id, solicitudes.ramoId))
    .innerJoin(oficinas, eq(oficinas.id, solicitudes.oficinaId))
    .leftJoin(intermediarios, eq(intermediarios.id, solicitudes.intermediarioId))
    .where(and(...conds))
    .orderBy(desc(sql`case when ${filtroMiTurno(u, solicitudes)} then 1 else 0 end`), desc(solicitudes.creadaEn))
    .limit(limite);
  const { sla } = await leerParametros(db);
  const ahora = Date.now();
  let lista = filas.map((r) => ({
    ...resumen(r.s),
    ramo: r.ramo,
    oficina: r.oficina,
    intermediario: r.intermediario ?? 'Directo (sin intermediario)',
    miTurno: !!r.miTurno,
    sla: estadoSla(r.s, sla, ahora),
  }));
  if (f.semaforo) lista = lista.filter((x) => x.sla.semaforo === f.semaforo);
  return lista;
}

function resumen(s: Solicitud) {
  return {
    id: s.id,
    tipoMovimiento: s.tipoMovimiento,
    ramoId: s.ramoId,
    oficinaId: s.oficinaId,
    intermediarioId: s.intermediarioId,
    tomadorNombre: s.tomadorNombre,
    tomadorId: s.tomadorId,
    polizaNumero: s.polizaNumero,
    valorAsegurado: s.valorAsegurado,
    estado: s.estado,
    resultado: s.resultado,
    nivelRequerido: s.nivelRequerido,
    nivelActual: s.nivelActual,
    creadaEn: s.creadaEn,
    asignadaEn: s.asignadaEn,
  };
}

// ------------------------------------------------------------------ Detalle
export async function obtenerVisible(db: DB, u: Usuario, id: string): Promise<Solicitud> {
  const s = await db.query.solicitudes.findFirst({ where: eq(solicitudes.id, id) });
  if (!s || !puedeVer(u, s)) throw noEncontrado('Solicitud no encontrada.');
  return s;
}

export async function detalleSolicitud(db: DB, u: Usuario, id: string) {
  const s = await obtenerVisible(db, u, id);
  const [ramo, oficina, inter, producto, evs, adjs, params] = await Promise.all([
    db.query.ramos.findFirst({ where: eq(ramos.id, s.ramoId) }),
    db.query.oficinas.findFirst({ where: eq(oficinas.id, s.oficinaId) }),
    s.intermediarioId ? db.query.intermediarios.findFirst({ where: eq(intermediarios.id, s.intermediarioId) }) : null,
    s.productoId ? db.query.productos.findFirst({ where: eq(productos.id, s.productoId) }) : null,
    db.select().from(eventos).where(eq(eventos.solicitudId, id)).orderBy(desc(eventos.en), desc(eventos.id)),
    db
      .select({ id: adjuntos.id, nombre: adjuntos.nombre, tamano: adjuntos.tamano, subidoEn: adjuntos.subidoEn, documento: documentosRequeridos.nombre })
      .from(adjuntos)
      .leftJoin(documentosRequeridos, eq(documentosRequeridos.id, adjuntos.documentoRequeridoId))
      .where(eq(adjuntos.solicitudId, id))
      .orderBy(asc(adjuntos.subidoEn)),
    leerParametros(db),
  ]);
  const ruta = [];
  for (let n = 1; n <= s.nivelRequerido; n++) {
    const aprob = evs.find((e) => e.nivel === n && /^Aprobad|Rechazada|Escalad|Escalamiento/.test(e.accion));
    ruta.push({ nivel: n, nombre: NIVELES[n as Nivel], decididoPor: aprob?.usuarioNombre ?? null });
  }
  return {
    ...s,
    ramo: ramo?.nombre,
    oficina: oficina?.nombre,
    intermediario: inter?.nombre ?? 'Directo (sin intermediario)',
    producto: producto?.nombre ?? null,
    sla: estadoSla(s, params.sla),
    ruta,
    eventos: evs,
    adjuntos: adjs,
    permisos: {
      decidir: puedeDecidir(u, s),
      responder: puedeResponder(u, s),
      cerrar: puedeCerrar(u, s),
      anular: puedeAnular(u, s),
      comentar: puedeComentar(u, s),
      adjuntar: puedeResponder(u, s) || puedeDecidir(u, s),
    },
  };
}

// --------------------------------------------------------------- Evaluación
export async function evaluarNivel(db: DB, d: { ramoId: string; tipoMovimiento: string; tipoNegocio: string; valorAsegurado: number }) {
  const [{ reglas, versionId }, params] = await Promise.all([matrizVigente(db), leerParametros(db)]);
  const r = nivelRequerido(reglas, d, params.nivelPorDefecto);
  const ruta = Array.from({ length: r.nivel }, (_, i) => ({ nivel: i + 1, nombre: NIVELES[(i + 1) as Nivel], sla: params.sla[(i + 1) as Nivel] }));
  return { ...r, versionId, ruta, slaTotal: ruta.reduce((a, x) => a + x.sla, 0) };
}

export async function documentosAplicables(db: DB, ramoId: string, tipoMovimiento: string) {
  return db
    .select()
    .from(documentosRequeridos)
    .where(
      and(
        eq(documentosRequeridos.activo, true),
        or(isNull(documentosRequeridos.ramoId), eq(documentosRequeridos.ramoId, ramoId)),
        or(isNull(documentosRequeridos.tipoMovimiento), eq(documentosRequeridos.tipoMovimiento, tipoMovimiento)),
      ),
    );
}

// ------------------------------------------------------------------ Creación
export async function crearSolicitud(db: DB, u: Usuario, body: Record<string, unknown>, ip: string | null) {
  if (!puedeCrear(u)) throw prohibido();
  const tipoMovimiento = texto(body.tipoMovimiento, 'Tipo de movimiento') as TipoMovimiento;
  if (!TIPOS_MOVIMIENTO.includes(tipoMovimiento)) throw invalido('Tipo de movimiento no válido.');
  const ramoId = texto(body.ramoId, 'Ramo');
  const ramo = await db.query.ramos.findFirst({ where: and(eq(ramos.id, ramoId), eq(ramos.activo, true)) });
  if (!ramo) throw invalido('Ramo no válido.');
  const productoId = texto(body.productoId, 'Producto', { requerido: false }) || null;
  if (productoId) {
    const p = await db.query.productos.findFirst({ where: and(eq(productos.id, productoId), eq(productos.ramoId, ramoId)) });
    if (!p) throw invalido('El producto no corresponde al ramo.');
  }
  const tipoNegocio = texto(body.tipoNegocio, 'Tipo de negocio', { max: 60 });

  // Oficina e intermediario según el alcance del usuario
  let intermediarioId = texto(body.intermediarioId, 'Intermediario', { requerido: false }) || null;
  let oficinaId = texto(body.oficinaId, 'Oficina', { requerido: false }) || null;
  if (esIntermediario(u)) intermediarioId = u.intermediarioId;
  if (intermediarioId) {
    const it = await db.query.intermediarios.findFirst({ where: eq(intermediarios.id, intermediarioId) });
    if (!it || !it.activo) throw invalido('Intermediario no válido.');
    if (esOficina(u) && it.oficinaId !== u.oficinaId) throw invalido('El intermediario no está asociado a su oficina.');
    oficinaId = it.oficinaId;
  }
  if (esOficina(u)) oficinaId = u.oficinaId;
  if (!oficinaId) throw invalido('Indique la oficina.');
  if (!(await db.query.oficinas.findFirst({ where: eq(oficinas.id, oficinaId) }))) throw invalido('Oficina no válida.');

  let polizaNumero = texto(body.polizaNumero, 'Número de póliza', { requerido: false, max: 40 }) || null;
  if (TIPOS_CON_POLIZA.includes(tipoMovimiento) && !polizaNumero)
    throw invalido('Indique el número de póliza para este tipo de movimiento.');
  if (polizaNumero) {
    const pol = await db.query.polizas.findFirst({ where: eq(polizas.numero, polizaNumero) });
    if (pol && !puedeVer(u, pol)) throw invalido('La póliza no pertenece a su alcance.');
  }

  const valorAsegurado = entero(body.valorAsegurado, 'Valor asegurado', { min: 1 });
  const primaEstimada = entero(body.primaEstimada, 'Prima estimada', { requerido: false });
  const vigenciaDesde = fechaIso(body.vigenciaDesde, 'Vigencia desde');
  const vigenciaHasta = body.vigenciaHasta
    ? fechaIso(body.vigenciaHasta, 'Vigencia hasta')
    : new Date(Date.parse(vigenciaDesde) + 365 * 86_400_000).toISOString().slice(0, 10);
  if (vigenciaHasta <= vigenciaDesde) throw invalido('La vigencia hasta debe ser posterior a la vigencia desde.');
  const tomadorNombre = texto(body.tomadorNombre, 'Tomador', { max: 200 });
  const tomadorId = texto(body.tomadorId, 'Identificación del tomador', { max: 30 });
  const descripcion = texto(body.descripcion, 'Descripción y justificación', { max: 5000 });

  // Adjuntos (RF-02, RF-06): deben haberse cargado antes por el mismo usuario
  const adjIn = Array.isArray(body.adjuntos) ? (body.adjuntos as { id: string; documentoRequeridoId?: string | null }[]) : [];
  const adjIds = adjIn.map((a) => String(a.id));
  const adjDb = adjIds.length
    ? await db.select().from(adjuntos).where(and(inArray(adjuntos.id, adjIds), isNull(adjuntos.solicitudId), eq(adjuntos.subidoPor, u.id)))
    : [];
  if (adjDb.length !== adjIds.length) throw invalido('Hay adjuntos no válidos o ya asociados a otra solicitud.');
  const docs = await documentosAplicables(db, ramoId, tipoMovimiento);
  const faltantes = docs.filter((d) => d.obligatorio && !adjIn.some((a) => a.documentoRequeridoId === d.id));
  if (faltantes.length) throw invalido(`Faltan documentos obligatorios: ${faltantes.map((d) => d.nombre).join(', ')}.`);

  const ev = await evaluarNivel(db, { ramoId, tipoMovimiento, tipoNegocio, valorAsegurado });
  const ahora = Date.now();
  const anio = new Date().getFullYear();

  const id = await db.transaction(async (tx) => {
    const [{ valor }] = await tx
      .insert(secuencias)
      .values({ nombre: `SOL-${anio}`, valor: 1 })
      .onConflictDoUpdate({ target: secuencias.nombre, set: { valor: sql`${secuencias.valor} + 1` } })
      .returning({ valor: secuencias.valor });
    const id = `SOL-${anio}-${String(valor).padStart(6, '0')}`;
    const nueva = {
      id,
      tipoMovimiento,
      ramoId,
      productoId,
      tipoNegocio,
      tomadorNombre,
      tomadorId,
      intermediarioId,
      oficinaId: oficinaId!,
      valorAsegurado,
      primaEstimada,
      vigenciaDesde,
      vigenciaHasta,
      polizaNumero,
      descripcion,
      estado: 'En revisión',
      nivelRequerido: ev.nivel,
      nivelActual: 1,
      matrizVersionId: ev.versionId,
      nivelPorDefecto: ev.porDefecto,
      asignadaEn: ahora,
      creadaPor: u.id,
      creadaEn: ahora,
      actualizadaEn: ahora,
    } satisfies typeof solicitudes.$inferInsert;
    await tx.insert(solicitudes).values(nueva);
    for (const a of adjIn) {
      await tx
        .update(adjuntos)
        .set({ solicitudId: id, documentoRequeridoId: a.documentoRequeridoId ?? null })
        .where(eq(adjuntos.id, String(a.id)));
    }
    await tx.insert(eventos).values({
      solicitudId: id,
      en: ahora,
      usuarioId: u.id,
      usuarioNombre: u.nombre,
      accion: 'Radicada',
      comentario: `Nivel requerido según matriz${ev.versionId ? ` (versión ${ev.versionId})` : ''}: ${ev.nivel} · ${NIVELES[ev.nivel]}${ev.porDefecto ? ' (sin regla aplicable: nivel por defecto)' : ''}.`,
      nivel: null,
    });
    if (tipoMovimiento === 'Renovación' && polizaNumero) {
      await tx
        .insert(gestionRenovaciones)
        .values({ polizaNumero, estado: 'En trámite', solicitudId: id, actualizadaEn: ahora })
        .onConflictDoUpdate({ target: gestionRenovaciones.polizaNumero, set: { estado: 'En trámite', solicitudId: id, actualizadaEn: ahora } });
    }
    await auditar(tx, u, ip, 'solicitud', id, 'Radicar', null, nueva);
    const dest = await resolverDestinatarios(tx, ['aprobadores_nivel_actual'], nueva, 0);
    await notificar(tx, dest, {
      titulo: `Nueva solicitud ${id} para aprobación (nivel 1)`,
      mensaje: `${tipoMovimiento} · ${ramo.nombre} · ${tomadorNombre}. Nivel requerido: ${ev.nivel}.`,
      enlace: `/solicitudes/${id}`,
    });
    return id;
  });
  return { id, nivelRequerido: ev.nivel };
}

// ------------------------------------------------------------------- Acciones
const ACCIONES_VALIDAS = [...ACCIONES_APROBADOR, 'reenviar', 'registrar_expedicion', 'anular'] as const;

export async function ejecutarAccion(db: DB, u: Usuario, id: string, body: Record<string, unknown>, ip: string | null) {
  const s = await obtenerVisible(db, u, id);
  const tipo = String(body.accion ?? '');
  if (!(ACCIONES_VALIDAS as readonly string[]).includes(tipo)) throw invalido('Acción no válida.');
  const esDecision = (ACCIONES_APROBADOR as readonly string[]).includes(tipo);
  if (esDecision && !puedeDecidir(u, s)) throw prohibido('No es el aprobador del nivel actual de esta solicitud.');
  if (tipo === 'reenviar' && !puedeResponder(u, s)) throw prohibido();
  if (tipo === 'registrar_expedicion' && !puedeCerrar(u, s)) throw prohibido();
  if (tipo === 'anular' && !puedeAnular(u, s)) throw prohibido();

  const accion = { tipo, comentario: String(body.comentario ?? ''), polizaExpedida: String(body.polizaExpedida ?? '') } as Accion;
  const adjIds = Array.isArray(body.adjuntos) ? (body.adjuntos as string[]).map(String) : [];
  return aplicarYGuardar(db, s, accion, { u, ip, adjIds });
}

/** Aplica una acción del motor con control de concurrencia optimista. */
export async function aplicarYGuardar(
  db: DB,
  s: Solicitud,
  accion: Accion,
  ctx: { u: Usuario | null; ip: string | null; adjIds?: string[] },
) {
  let r;
  try {
    r = aplicarAccion(s as EstadoFlujo, accion);
  } catch (e) {
    if (e instanceof ErrorFlujo) throw new HttpError(e.status, e.message);
    throw e;
  }
  const ahora = Date.now();
  const cambios = { ...r.cambios, actualizadaEn: ahora, ...(r.cambios.nivelActual ? { recordatorioNivel: 0 } : {}) };
  await db.transaction(async (tx) => {
    const res = await tx
      .update(solicitudes)
      .set(cambios)
      .where(and(eq(solicitudes.id, s.id), eq(solicitudes.estado, s.estado), eq(solicitudes.nivelActual, s.nivelActual)))
      .returning({ id: solicitudes.id });
    if (!res.length) throw new HttpError(409, 'La solicitud cambió mientras la revisaba. Recargue e intente de nuevo.');
    if (ctx.adjIds?.length && ctx.u) {
      await tx
        .update(adjuntos)
        .set({ solicitudId: s.id })
        .where(and(inArray(adjuntos.id, ctx.adjIds), isNull(adjuntos.solicitudId), eq(adjuntos.subidoPor, ctx.u.id)));
    }
    const adjNota = ctx.adjIds?.length ? ` (${ctx.adjIds.length} adjunto(s) nuevo(s))` : '';
    await tx.insert(eventos).values({
      solicitudId: s.id,
      en: ahora,
      usuarioId: ctx.u?.id ?? null,
      usuarioNombre: ctx.u?.nombre ?? 'Sistema (tarea programada)',
      accion: r.evento.accion,
      comentario: r.evento.comentario + adjNota,
      nivel: r.evento.nivel,
    });
    // Renovaciones: reflejar el resultado en la gestión de la póliza
    if (s.tipoMovimiento === 'Renovación' && s.polizaNumero) {
      const estadoRen =
        cambios.estado === 'Cerrada' ? 'Renovada' : cambios.estado === 'Rechazada' || cambios.estado === 'Anulada' ? 'No renovada' : null;
      if (estadoRen)
        await tx
          .update(gestionRenovaciones)
          .set({ estado: estadoRen, actualizadaEn: ahora })
          .where(eq(gestionRenovaciones.polizaNumero, s.polizaNumero));
    }
    await auditar(tx, ctx.u, ctx.ip, 'solicitud', s.id, r.evento.accion, pick(s, Object.keys(cambios)), cambios);
    const nueva = { ...s, ...cambios };
    const dest = (await resolverDestinatarios(tx, r.notificar.a, nueva, s.nivelActual)).filter((x) => x !== ctx.u?.id);
    await notificar(tx, dest, {
      titulo: `${s.id}: ${r.notificar.titulo}`,
      mensaje: `${r.evento.accion}${ctx.u ? ` por ${ctx.u.nombre}` : ''}. ${r.evento.comentario}`,
      enlace: `/solicitudes/${s.id}`,
    });
  });
  return { ok: true, ...cambios };
}

function pick(o: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
}

export async function comentar(db: DB, u: Usuario, id: string, body: Record<string, unknown>) {
  const s = await obtenerVisible(db, u, id);
  if (!puedeComentar(u, s)) throw prohibido();
  const comentario = texto(body.comentario, 'Comentario', { max: 5000 });
  await db.insert(eventos).values({ solicitudId: id, en: Date.now(), usuarioId: u.id, usuarioNombre: u.nombre, accion: 'Comentario', comentario, nivel: null });
  return { ok: true };
}

// ------------------------------------------------------------------ Adjuntos
const EXTENSIONES = ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'xls', 'xlsx', 'csv'];

export async function subirAdjunto(db: DB, u: Usuario, req: Request) {
  if (u.rol === 'auditor') throw prohibido();
  const { adjuntoMaxMb } = await leerParametros(db);
  const form = await req.formData().catch(() => {
    throw invalido('Se esperaba un formulario multipart con el campo "archivo".');
  });
  const archivo = form.get('archivo');
  if (!(archivo instanceof File)) throw invalido('Falta el archivo.');
  const ext = archivo.name.split('.').pop()?.toLowerCase() ?? '';
  if (!EXTENSIONES.includes(ext)) throw invalido(`Tipo de archivo no permitido. Permitidos: ${EXTENSIONES.join(', ')}.`);
  if (archivo.size > adjuntoMaxMb * 1024 * 1024) throw invalido(`El archivo supera el límite de ${adjuntoMaxMb} MB.`);
  if (archivo.size === 0) throw invalido('El archivo está vacío.');
  const id = crypto.randomUUID();
  const blobKey = `${new Date().toISOString().slice(0, 7)}/${id}`;
  await almacen().guardar(blobKey, await archivo.arrayBuffer(), archivo.type || 'application/octet-stream');
  await db.insert(adjuntos).values({
    id,
    nombre: archivo.name.slice(0, 200),
    tipoMime: archivo.type || 'application/octet-stream',
    tamano: archivo.size,
    blobKey,
    subidoPor: u.id,
    subidoEn: Date.now(),
  });
  return { id, nombre: archivo.name, tamano: archivo.size };
}

export async function descargarAdjunto(db: DB, u: Usuario, id: string): Promise<Response> {
  const a = await db.query.adjuntos.findFirst({ where: eq(adjuntos.id, id) });
  if (!a) throw noEncontrado();
  if (a.solicitudId) await obtenerVisible(db, u, a.solicitudId);
  else if (a.subidoPor !== u.id) throw noEncontrado();
  const datos = await almacen().leer(a.blobKey);
  if (!datos) throw noEncontrado('El archivo no está disponible.');
  return new Response(datos, {
    headers: {
      'content-type': a.tipoMime,
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
      'cache-control': 'private, no-store',
    },
  });
}

