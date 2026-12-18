/**
 * Pruebas de integración de la API contra una base SQLite temporal,
 * siguiendo los criterios de aceptación del MVP (PRD §10.4).
 */
import { eq } from 'drizzle-orm';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const dir = mkdtempSync(join(tmpdir(), 'portal-'));
process.env.TURSO_DATABASE_URL = `file:${join(dir, 'test.db')}`;
process.env.SESSION_SECRET = 'secreto-de-pruebas-con-mas-de-32-caracteres';
process.env.AUTH_DEMO = 'true';
process.env.ADJUNTOS_DIR = join(dir, 'adjuntos');

const { getDb } = await import('../db/client');
const t = await import('../db/schema');
const { manejar } = await import('../server/router');
const { revisarSla, alertarRenovaciones } = await import('../server/tareas');
const { sembrar } = await import('../scripts/seed');
const { migrate } = await import('drizzle-orm/libsql/migrator');

const BASE = 'http://localhost:8888';
const cookies: Record<string, string> = {};

async function como(usuarioId: string) {
  if (cookies[usuarioId]) return cookies[usuarioId];
  const r = await manejar(new Request(`${BASE}/api/auth/demo`, { method: 'POST', body: JSON.stringify({ usuarioId }) }));
  expect(r.status).toBe(200);
  cookies[usuarioId] = r.headers.get('set-cookie')!.split(';')[0];
  return cookies[usuarioId];
}

async function api(usuarioId: string, metodo: string, ruta: string, body?: unknown) {
  const init: RequestInit = { method: metodo, headers: { cookie: await como(usuarioId) } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) init.body = JSON.stringify(body);
  const r = await manejar(new Request(BASE + ruta, init));
  const tipo = r.headers.get('content-type') ?? '';
  return { status: r.status, data: tipo.includes('json') ? await r.json() : await r.arrayBuffer() };
}

async function adjuntar(usuarioId: string, nombre = 'solicitud.pdf') {
  const fd = new FormData();
  fd.append('archivo', new File(['%PDF-1.4 prueba'], nombre, { type: 'application/pdf' }));
  const r = await api(usuarioId, 'POST', '/api/adjuntos', fd);
  expect(r.status).toBe(200);
  return r.data.id as string;
}

async function radicarCU(usuarioId: string, valor: number) {
  const docs = [
    { id: await adjuntar(usuarioId), documentoRequeridoId: 'SOL-FIRMADA' },
    { id: await adjuntar(usuarioId, 'contrato.pdf'), documentoRequeridoId: 'CU-CONTRATO' },
  ];
  return api(usuarioId, 'POST', '/api/solicitudes', {
    tipoMovimiento: 'Expedición', ramoId: 'CU', tipoNegocio: 'NUEVO', tomadorNombre: 'Constructora Prueba S.A.S.', tomadorId: '900111222-3',
    valorAsegurado: valor, primaEstimada: 5_000_000, vigenciaDesde: '2027-01-15', descripcion: 'Contrato de obra pública.', adjuntos: docs,
  });
}

let db: Awaited<ReturnType<typeof getDb>>;
beforeAll(async () => {
  db = await getDb();
  await migrate(db, { migrationsFolder: join(__dirname, '..', 'drizzle') });
  await sembrar(db);
});

describe('criterios de aceptación del MVP', () => {
  it('una solicitud de Cumplimiento de nivel 2 muestra "Nivel 2" y pasa por director y técnico', async () => {
    const r = await radicarCU('u1', 1_200_000_000);
    expect(r.status).toBe(200);
    expect(r.data.nivelRequerido).toBe(2);
    const id = r.data.id;

    // El técnico (nivel 2) aún no puede decidir
    expect((await api('u5', 'POST', `/api/solicitudes/${id}/acciones`, { accion: 'aprobar', comentario: 'ok' })).status).toBe(403);
    // El director de Bogotá aprueba → pasa a nivel 2
    const a1 = await api('u3', 'POST', `/api/solicitudes/${id}/acciones`, { accion: 'aprobar', comentario: 'Cumple políticas de la oficina.' });
    expect(a1.status).toBe(200);
    expect(a1.data.nivelActual).toBe(2);
    // La técnica de Cumplimiento aprueba → enviada al core
    const a2 = await api('u5', 'POST', `/api/solicitudes/${id}/acciones`, { accion: 'aprobar', comentario: 'Aprobado técnicamente.' });
    expect(a2.data.estado).toBe('Enviada al core');
    // Registrar la expedición (cierre manual)
    const c = await api('u3', 'POST', `/api/solicitudes/${id}/acciones`, { accion: 'registrar_expedicion', comentario: 'Expedida', polizaExpedida: 'CU-11-999999' });
    expect(c.data.estado).toBe('Cerrada');

    const det = await api('u1', 'GET', `/api/solicitudes/${id}`);
    expect(det.data.eventos.map((e: { accion: string }) => e.accion)).toEqual(['Cerrada (expedida en el core)', 'Aprobada', 'Aprobado', 'Radicada']);
    expect(det.data.adjuntos).toHaveLength(2);
    // Toda acción queda en la bitácora
    const bit = await api('u10', 'GET', `/api/admin/bitacora?entidad=solicitud&entidadId=${id}`);
    expect(bit.data.length).toBe(4);
    // El intermediario recibió notificaciones
    const n = await api('u1', 'GET', '/api/notificaciones');
    expect(n.data.notificaciones.some((x: { titulo: string }) => x.titulo.includes(id))).toBe(true);
  });

  it('ningún aprobador puede decidir sin comentario', async () => {
    const { data } = await radicarCU('u1', 100_000_000);
    const r = await api('u3', 'POST', `/api/solicitudes/${data.id}/acciones`, { accion: 'rechazar', comentario: '' });
    expect(r.status).toBe(400);
  });

  it('faltan documentos obligatorios → no se radica', async () => {
    const r = await api('u1', 'POST', '/api/solicitudes', {
      tipoMovimiento: 'Expedición', ramoId: 'CU', tipoNegocio: 'NUEVO', tomadorNombre: 'X', tomadorId: '1', valorAsegurado: 1e6,
      vigenciaDesde: '2027-01-01', descripcion: 'x', adjuntos: [],
    });
    expect(r.status).toBe(400);
    expect(r.data.error).toMatch(/documentos obligatorios/);
  });

  it('si el nivel 1 no actúa dentro del SLA, se escala al nivel 2 y ambos reciben notificación', async () => {
    const { data } = await radicarCU('u1', 1_500_000_000);
    await db.update(t.solicitudes).set({ asignadaEn: Date.now() - 25 * 3600e3 }).where(eq(t.solicitudes.id, data.id));
    await revisarSla(db);
    const s = await db.query.solicitudes.findFirst({ where: eq(t.solicitudes.id, data.id) });
    expect(s!.nivelActual).toBe(2);
    const n3 = await db.select().from(t.notificaciones).where(eq(t.notificaciones.usuarioId, 'u3'));
    const n5 = await db.select().from(t.notificaciones).where(eq(t.notificaciones.usuarioId, 'u5'));
    expect(n3.some((n) => n.titulo.includes(data.id) && n.titulo.includes('Escalamiento'))).toBe(true);
    expect(n5.some((n) => n.titulo.includes(data.id) && n.titulo.includes('Escalamiento'))).toBe(true);
    const bandeja = await api('u5', 'GET', '/api/solicitudes?miTurno=true');
    expect(bandeja.data.some((x: { id: string }) => x.id === data.id)).toBe(true);
  });

  it('un intermediario nunca ve solicitudes, pólizas ni comisiones de otro', async () => {
    const sols = await api('u2', 'GET', '/api/solicitudes');
    expect(sols.data.length).toBeGreaterThan(0);
    expect(sols.data.every((s: { intermediarioId: string }) => s.intermediarioId === 'I3')).toBe(true);
    const ajena = await db.query.solicitudes.findFirst({ where: eq(t.solicitudes.intermediarioId, 'I1') });
    expect((await api('u2', 'GET', `/api/solicitudes/${ajena!.id}`)).status).toBe(404);
    const ren = await api('u2', 'GET', '/api/renovaciones');
    expect(ren.data.polizas.every((p: { intermediarioId: string }) => p.intermediarioId === 'I3')).toBe(true);
    const liq = await api('u2', 'GET', '/api/liquidaciones');
    expect(liq.data.liquidaciones.every((l: { intermediarioId: string }) => l.intermediarioId === 'I3')).toBe(true);
    const pol = await db.query.polizas.findFirst({ where: eq(t.polizas.intermediarioId, 'I1') });
    expect((await api('u2', 'GET', `/api/polizas/${pol!.numero}`)).status).toBe(404);
  });

  it('un cambio en la matriz no altera el nivel de las solicitudes ya radicadas', async () => {
    const { data } = await radicarCU('u1', 300_000_000);
    expect(data.nivelRequerido).toBe(1);
    const m = await api('u10', 'GET', '/api/admin/matriz');
    const reglas = m.data.reglas.map((r: { ramoId: string; nivel: number }) => (r.ramoId === 'CU' ? { ...r, nivel: Math.max(r.nivel, 3) } : r));
    const sim = await api('u10', 'POST', '/api/admin/matriz/simular', { reglas });
    expect(sim.data.suben).toBeGreaterThan(0);
    const pub = await api('u10', 'POST', '/api/admin/matriz', { reglas, nota: 'Prueba: CU mínimo nivel 3' });
    expect(pub.status).toBe(200);
    const s = await db.query.solicitudes.findFirst({ where: eq(t.solicitudes.id, data.id) });
    expect(s!.nivelRequerido).toBe(1);
    expect(s!.matrizVersionId).toBe(m.data.versionId);
    const nueva = await radicarCU('u1', 300_000_000);
    expect(nueva.data.nivelRequerido).toBe(3);
    // Solo el administrador publica matrices
    expect((await api('u7', 'POST', '/api/admin/matriz', { reglas, nota: 'x' })).status).toBe(403);
  });

  it('las pólizas que vencen en 60, 30 y 15 días generan alerta al intermediario y a la oficina', async () => {
    const hoy = Date.now();
    const iso = (d: number) => new Date(hoy + d * 864e5).toISOString().slice(0, 10);
    await db.insert(t.polizas).values({
      numero: 'CU-11-ALERTA', ramoId: 'CU', tomadorNombre: 'Prueba', tomadorId: '1', intermediarioId: 'I1', oficinaId: 'BOG',
      valorAsegurado: 1e8, prima: 1e6, vigenciaDesde: iso(-335), vigenciaHasta: iso(29),
    });
    await alertarRenovaciones(db);
    const n1 = await db.select().from(t.notificaciones).where(eq(t.notificaciones.usuarioId, 'u1'));
    const n3 = await db.select().from(t.notificaciones).where(eq(t.notificaciones.usuarioId, 'u3'));
    expect(n1.filter((n) => n.titulo.includes('CU-11-ALERTA'))).toHaveLength(1);
    expect(n3.filter((n) => n.titulo.includes('CU-11-ALERTA'))).toHaveLength(1);
    // Idempotente: una segunda corrida no repite la alerta
    await alertarRenovaciones(db);
    const otra = await db.select().from(t.notificaciones).where(eq(t.notificaciones.usuarioId, 'u1'));
    expect(otra.filter((n) => n.titulo.includes('CU-11-ALERTA'))).toHaveLength(1);
  });

  it('devolver y reenviar con ajustes; renovación desde póliza', async () => {
    const pol = await db.query.polizas.findFirst({ where: eq(t.polizas.intermediarioId, 'I1') });
    const docs = [{ id: await adjuntar('u1'), documentoRequeridoId: 'SOL-FIRMADA' }];
    if (pol!.ramoId === 'CU') docs.push({ id: await adjuntar('u1', 'c.pdf'), documentoRequeridoId: 'CU-CONTRATO' });
    const r = await api('u1', 'POST', '/api/solicitudes', {
      tipoMovimiento: 'Renovación', ramoId: pol!.ramoId, tipoNegocio: 'RENOVACION_CAMBIOS', tomadorNombre: pol!.tomadorNombre, tomadorId: pol!.tomadorId,
      polizaNumero: pol!.numero, valorAsegurado: pol!.valorAsegurado, vigenciaDesde: pol!.vigenciaHasta, descripcion: 'Renovación', adjuntos: docs,
    });
    expect(r.status).toBe(200);
    const ren = await api('u1', 'GET', '/api/renovaciones?ventana=400');
    expect(ren.data.polizas.find((p: { numero: string }) => p.numero === pol!.numero).estado).toBe('En trámite');
    const dev = await api('u3', 'POST', `/api/solicitudes/${r.data.id}/acciones`, { accion: 'devolver', comentario: 'Falta inspección.' });
    expect(dev.data.estado).toBe('Devuelta');
    const adj = await adjuntar('u1', 'inspeccion.pdf');
    const re = await api('u1', 'POST', `/api/solicitudes/${r.data.id}/acciones`, { accion: 'reenviar', comentario: 'Se adjunta inspección.', adjuntos: [adj] });
    expect(re.data.estado).toBe('En revisión');
  });

  it('tablero, catálogos, exportación a Excel y contadores responden por portal', async () => {
    for (const u of ['u1', 'u3', 'u5', 'u9', 'u10', 'u16']) {
      expect((await api(u, 'GET', '/api/tablero')).status).toBe(200);
      expect((await api(u, 'GET', '/api/catalogos')).status).toBe(200);
      expect((await api(u, 'GET', '/api/contadores')).status).toBe(200);
    }
    const x = await api('u10', 'GET', '/api/export/solicitudes');
    expect(x.status).toBe(200);
    expect((x.data as ArrayBuffer).byteLength).toBeGreaterThan(1000);
    expect((await api('u1', 'GET', '/api/export/liquidaciones')).status).toBe(200);
    expect((await api('u1', 'GET', '/api/export/renovaciones')).status).toBe(200);
  });

  it('sin sesión la API responde 401', async () => {
    const r = await manejar(new Request(`${BASE}/api/solicitudes`));
    expect(r.status).toBe(401);
  });
});
