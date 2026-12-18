import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  bitacora,
  cargasDatalake,
  documentosRequeridos,
  intermediarios,
  matrizReglas,
  matrizVersiones,
  oficinas,
  parametros,
  productos,
  ramos,
  solicitudes,
  tiposNegocio,
  usuarios,
} from '../db/schema.js';
import { DIA, nivelRequerido, ROLES, TIPOS_MOVIMIENTO, type Nivel, type ReglaMatriz, type Rol } from '../shared/dominio.js';
import type { Usuario } from './auth.js';
import { auditar } from './bitacora.js';
import { entero, invalido, noEncontrado, prohibido, texto } from './http.js';
import { aRegla, leerParametros, matrizVigente, PARAMETROS_BASE, type Parametros } from './parametros.js';
import { esAdmin, puedeVerBitacora } from './permisos.js';

const exigirAdmin = (u: Usuario) => {
  if (!esAdmin(u)) throw prohibido('Solo el administrador funcional puede hacer esta acción.');
};

// ------------------------------------------------------------------ Matriz
export async function verMatriz(db: DB, u: Usuario) {
  if (!esAdmin(u) && u.rol !== 'auditor' && u.rol !== 'gerente_tecnico' && u.rol !== 'vicepresidencia' && u.rol !== 'tecnico_ramo')
    throw prohibido();
  const vig = await matrizVigente(db);
  const versiones = await db.select().from(matrizVersiones).orderBy(desc(matrizVersiones.id)).limit(50);
  return { ...vig, versiones };
}

function validarReglas(entrada: unknown, ramosValidos: Set<string>): ReglaMatriz[] {
  if (!Array.isArray(entrada) || !entrada.length) throw invalido('La matriz debe tener al menos una regla.');
  return entrada.map((r: Record<string, unknown>, i) => {
    const fila = `Regla ${i + 1}`;
    const ramoId = texto(r.ramoId, `${fila}: ramo`);
    if (!ramosValidos.has(ramoId)) throw invalido(`${fila}: ramo no válido.`);
    const tipoMovimiento = texto(r.tipoMovimiento, `${fila}: tipo de movimiento`, { requerido: false }) || null;
    if (tipoMovimiento && !(TIPOS_MOVIMIENTO as readonly string[]).includes(tipoMovimiento)) throw invalido(`${fila}: tipo de movimiento no válido.`);
    const tipoNegocio = texto(r.tipoNegocio, `${fila}: tipo de negocio`, { requerido: false }) || null;
    const valorMin = entero(r.valorMin ?? 0, `${fila}: valor mínimo`, { requerido: false });
    const valorMax = r.valorMax === '' || r.valorMax == null ? null : entero(r.valorMax, `${fila}: valor máximo`);
    if (valorMax != null && valorMax <= valorMin) throw invalido(`${fila}: el valor máximo debe ser mayor que el mínimo.`);
    const nivel = entero(r.nivel, `${fila}: nivel`, { min: 1 });
    if (nivel > 4) throw invalido(`${fila}: el nivel debe estar entre 1 y 4.`);
    return { ramoId, tipoMovimiento, tipoNegocio, valorMin, valorMax, nivel: nivel as Nivel };
  });
}

/** Vista previa del impacto (RF-100): cómo cambiaría el nivel de las solicitudes de los últimos 90 días. */
export async function simularMatriz(db: DB, u: Usuario, body: { reglas?: unknown }) {
  exigirAdmin(u);
  const rs = new Set((await db.select({ id: ramos.id }).from(ramos)).map((r) => r.id));
  const nuevas = validarReglas(body.reglas, rs);
  const actual = await matrizVigente(db);
  const { nivelPorDefecto } = await leerParametros(db);
  const muestra = await db
    .select({
      ramoId: solicitudes.ramoId,
      tipoMovimiento: solicitudes.tipoMovimiento,
      tipoNegocio: solicitudes.tipoNegocio,
      valorAsegurado: solicitudes.valorAsegurado,
    })
    .from(solicitudes)
    .where(gte(solicitudes.creadaEn, Date.now() - 90 * DIA));
  const dist = (reglas: ReglaMatriz[]) => {
    const d: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const s of muestra) d[nivelRequerido(reglas, s, nivelPorDefecto).nivel]++;
    return d;
  };
  let suben = 0;
  let bajan = 0;
  for (const s of muestra) {
    const a = nivelRequerido(actual.reglas, s, nivelPorDefecto).nivel;
    const b = nivelRequerido(nuevas, s, nivelPorDefecto).nivel;
    if (b > a) suben++;
    if (b < a) bajan++;
  }
  return { total: muestra.length, actual: dist(actual.reglas), propuesta: dist(nuevas), suben, bajan };
}

/** Publica una nueva versión de la matriz (RF-29: las solicitudes radicadas conservan su versión). */
export async function publicarMatriz(db: DB, u: Usuario, body: { reglas?: unknown; nota?: unknown }, ip: string | null) {
  exigirAdmin(u);
  const rs = new Set((await db.select({ id: ramos.id }).from(ramos)).map((r) => r.id));
  const reglas = validarReglas(body.reglas, rs);
  const nota = texto(body.nota, 'Nota de la versión', { max: 300 });
  const anterior = await matrizVigente(db);
  const versionId = await db.transaction(async (tx) => {
    await tx.update(matrizVersiones).set({ vigente: false }).where(eq(matrizVersiones.vigente, true));
    const [v] = await tx.insert(matrizVersiones).values({ creadaPor: u.nombre, nota, vigente: true }).returning({ id: matrizVersiones.id });
    await tx.insert(matrizReglas).values(reglas.map((r) => ({ ...r, versionId: v.id })));
    await auditar(tx, u, ip, 'matriz', String(v.id), 'Publicar versión de matriz', { versionId: anterior.versionId, reglas: anterior.reglas }, { versionId: v.id, nota, reglas });
    return v.id;
  });
  return { versionId };
}

export async function reglasDeVersion(db: DB, id: number) {
  const r = await db.select().from(matrizReglas).where(eq(matrizReglas.versionId, id));
  if (!r.length) throw noEncontrado();
  return r.map(aRegla);
}

// -------------------------------------------------------------- Parámetros
export async function guardarParametros(db: DB, u: Usuario, body: Partial<Parametros>, ip: string | null) {
  exigirAdmin(u);
  const antes = await leerParametros(db);
  const nuevos: Partial<Parametros> = {};
  if (body.sla) {
    const sla = {} as Parametros['sla'];
    for (const n of [1, 2, 3, 4] as const) sla[n] = entero(body.sla[n], `SLA nivel ${n} (horas)`, { min: 1 });
    nuevos.sla = sla;
  }
  if (body.alertasRenovacion) {
    const a = body.alertasRenovacion.map((x) => entero(x, 'Días de alerta', { min: 1 }));
    if (!a.length || a.length > 6) throw invalido('Defina entre 1 y 6 umbrales de alerta.');
    nuevos.alertasRenovacion = [...new Set(a)].sort((x, y) => y - x);
  }
  if (body.nivelPorDefecto != null) {
    const n = entero(body.nivelPorDefecto, 'Nivel por defecto', { min: 1 });
    if (n > 4) throw invalido('Nivel por defecto entre 1 y 4.');
    nuevos.nivelPorDefecto = n as Nivel;
  }
  if (body.adjuntoMaxMb != null) {
    const mb = entero(body.adjuntoMaxMb, 'Tamaño máximo de adjuntos (MB)', { min: 1 });
    if (mb > 5) throw invalido('Las funciones de Netlify aceptan cuerpos de hasta ~6 MB: use máximo 5 MB.');
    nuevos.adjuntoMaxMb = mb;
  }
  if (body.ventanaRenovacionDias != null) nuevos.ventanaRenovacionDias = entero(body.ventanaRenovacionDias, 'Ventana de renovaciones (días)', { min: 15 });
  await db.transaction(async (tx) => {
    for (const [clave, valor] of Object.entries(nuevos)) {
      await tx
        .insert(parametros)
        .values({ clave, valor, actualizadoEn: Date.now() })
        .onConflictDoUpdate({ target: parametros.clave, set: { valor, actualizadoEn: Date.now() } });
    }
    await auditar(tx, u, ip, 'parametros', null, 'Actualizar parámetros', pickKeys(antes, Object.keys(nuevos)), nuevos);
  });
  return { ...antes, ...nuevos };
}

const pickKeys = (o: object, k: string[]) => Object.fromEntries(Object.entries(o).filter(([key]) => k.includes(key)));

// --------------------------------------------------------------- Catálogos
const CATALOGOS = {
  ramos: { tabla: ramos, campos: ['nombre', 'activo'] },
  productos: { tabla: productos, campos: ['nombre', 'ramoId', 'activo'] },
  oficinas: { tabla: oficinas, campos: ['nombre', 'codigo', 'activa'] },
  tiposNegocio: { tabla: tiposNegocio, campos: ['nombre', 'activo'] },
  documentosRequeridos: { tabla: documentosRequeridos, campos: ['nombre', 'ramoId', 'tipoMovimiento', 'obligatorio', 'activo'] },
} as const;

export async function guardarCatalogo(db: DB, u: Usuario, tipo: string, body: Record<string, unknown>, ip: string | null) {
  exigirAdmin(u);
  const cat = CATALOGOS[tipo as keyof typeof CATALOGOS];
  if (!cat) throw noEncontrado('Catálogo desconocido.');
  const id = texto(body.id, 'Código', { max: 40 });
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw invalido('El código solo admite letras, números, guion y guion bajo.');
  const valores: Record<string, unknown> = { id };
  for (const c of cat.campos) {
    if (!(c in body)) continue;
    const v = body[c];
    valores[c] = typeof v === 'boolean' ? v : v === '' ? null : v;
  }
  if (!valores.nombre && !(await db.select().from(cat.tabla).where(eq((cat.tabla as typeof ramos).id, id))).length)
    throw invalido('El nombre es obligatorio.');
  const tabla = cat.tabla as typeof ramos;
  const [antes] = await db.select().from(tabla).where(eq(tabla.id, id));
  const { id: _omit, ...set } = valores;
  await db
    .insert(tabla)
    .values(valores as typeof ramos.$inferInsert)
    .onConflictDoUpdate({ target: tabla.id, set });
  await auditar(db, u, ip, `catalogo:${tipo}`, id, antes ? 'Modificar' : 'Crear', antes ?? null, valores);
  return { ok: true };
}

// ---------------------------------------------------------------- Usuarios
export async function listarUsuarios(db: DB, u: Usuario) {
  if (!puedeVerBitacora(u)) throw prohibido();
  return db.select().from(usuarios).orderBy(usuarios.nombre);
}

export async function guardarUsuario(db: DB, u: Usuario, body: Record<string, unknown>, ip: string | null) {
  exigirAdmin(u);
  const id = (texto(body.id, 'Id', { requerido: false, max: 60 }) || crypto.randomUUID()) as string;
  const email = texto(body.email, 'Correo', { max: 200 }).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw invalido('Correo no válido.');
  const nombre = texto(body.nombre, 'Nombre', { max: 120 });
  const rol = texto(body.rol, 'Rol') as Rol;
  if (!ROLES.includes(rol)) throw invalido('Rol no válido.');
  const oficinaId = texto(body.oficinaId, 'Oficina', { requerido: false }) || null;
  const intermediarioId = texto(body.intermediarioId, 'Intermediario', { requerido: false }) || null;
  const ramosAsig = Array.isArray(body.ramos) ? body.ramos.map(String) : [];
  const activo = body.activo !== false;
  if ((rol === 'usuario_oficina' || rol === 'director_oficina') && !oficinaId) throw invalido('Los usuarios de oficina requieren oficina.');
  if (rol === 'intermediario' && !intermediarioId) throw invalido('Los usuarios intermediarios requieren intermediario.');
  if (oficinaId && !(await db.query.oficinas.findFirst({ where: eq(oficinas.id, oficinaId) }))) throw invalido('Oficina no válida.');
  if (intermediarioId && !(await db.query.intermediarios.findFirst({ where: eq(intermediarios.id, intermediarioId) })))
    throw invalido('Intermediario no válido.');
  if (ramosAsig.length) {
    const ok = await db.select({ id: ramos.id }).from(ramos).where(inArray(ramos.id, ramosAsig));
    if (ok.length !== ramosAsig.length) throw invalido('Hay ramos no válidos.');
  }
  const valores = {
    id,
    email,
    nombre,
    rol,
    oficinaId: rol === 'intermediario' ? null : oficinaId,
    intermediarioId: rol === 'intermediario' ? intermediarioId : null,
    ramos: ramosAsig,
    activo,
  };
  const antes = await db.query.usuarios.findFirst({ where: eq(usuarios.id, id) });
  const dup = await db.query.usuarios.findFirst({ where: and(sql`lower(${usuarios.email}) = ${email}`, sql`${usuarios.id} <> ${id}`) });
  if (dup) throw invalido('Ya existe un usuario con ese correo.');
  if (antes && antes.id === u.id && (!activo || rol !== 'admin')) throw invalido('No puede quitarse a sí mismo el rol de administrador ni desactivarse.');
  const { id: _omit, ...set } = valores;
  await db.insert(usuarios).values(valores).onConflictDoUpdate({ target: usuarios.id, set });
  await auditar(db, u, ip, 'usuario', id, antes ? 'Modificar usuario' : 'Crear usuario', antes ?? null, valores);
  return { id };
}

// ----------------------------------------------------------------- Bitácora
export async function verBitacora(db: DB, u: Usuario, url: URL) {
  if (!puedeVerBitacora(u)) throw prohibido();
  const entidad = url.searchParams.get('entidad');
  const entidadId = url.searchParams.get('entidadId');
  return db
    .select()
    .from(bitacora)
    .where(and(entidad ? sql`${bitacora.entidad} like ${entidad + '%'}` : undefined, entidadId ? eq(bitacora.entidadId, entidadId) : undefined))
    .orderBy(desc(bitacora.id))
    .limit(Math.min(Number(url.searchParams.get('limite') || 300), 2000));
}

// ------------------------------------------------------------ Datalake
export async function verCargas(db: DB, u: Usuario) {
  if (!puedeVerBitacora(u)) throw prohibido();
  return db.select().from(cargasDatalake).orderBy(desc(cargasDatalake.id)).limit(50);
}

export async function dispararSync(u: Usuario, req: Request) {
  exigirAdmin(u);
  if (!process.env.SYNC_SECRET) throw invalido('Configure SYNC_SECRET y DATALAKE_EXPORT_URL para sincronizar el datalake.');
  const r = await fetch(new URL('/.netlify/functions/sync-datalake-background', req.url), {
    method: 'POST',
    headers: { 'x-sync-secret': process.env.SYNC_SECRET },
  });
  return { aceptada: r.status === 202 || r.ok, status: r.status };
}

export { PARAMETROS_BASE };
