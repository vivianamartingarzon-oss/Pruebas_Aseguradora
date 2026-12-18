/**
 * Seguridad a nivel de registro (PRD §4 y §9): rol + oficina + ramo + intermediario.
 */
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { nivelDeRol, portalDeRol, type Nivel } from '../shared/dominio.js';
import type { Usuario } from './auth.js';

export const esIntermediario = (u: Usuario) => u.rol === 'intermediario';
export const esOficina = (u: Usuario) => portalDeRol(u.rol) === 'Oficinas';
export const esOP = (u: Usuario) => portalDeRol(u.rol) === 'Oficina Principal';
export const esAdmin = (u: Usuario) => u.rol === 'admin';
export const puedeVerBitacora = (u: Usuario) => u.rol === 'admin' || u.rol === 'auditor';

interface Alcanzable {
  oficinaId: string | null;
  intermediarioId: string | null;
}

/** ¿El usuario puede ver este registro (solicitud, póliza, liquidación)? */
export function puedeVer(u: Usuario, x: Alcanzable): boolean {
  if (esIntermediario(u)) return !!u.intermediarioId && x.intermediarioId === u.intermediarioId;
  if (esOficina(u)) return !!u.oficinaId && x.oficinaId === u.oficinaId;
  return true;
}

/** Filtro SQL equivalente a `puedeVer` para listados. */
export function filtroAlcance(
  u: Usuario,
  cols: { oficinaId: AnySQLiteColumn; intermediarioId: AnySQLiteColumn },
): SQL | undefined {
  if (esIntermediario(u)) return u.intermediarioId ? eq(cols.intermediarioId, u.intermediarioId) : sql`0`;
  if (esOficina(u)) return u.oficinaId ? eq(cols.oficinaId, u.oficinaId) : sql`0`;
  return undefined;
}

interface SolicitudFlujo extends Alcanzable {
  estado: string;
  nivelActual: number;
  ramoId: string;
  creadaPor: string;
}

/** ¿El usuario es aprobador del nivel actual de la solicitud? (RF-21) */
export function esAprobadorDe(u: Usuario, nivel: number, s: { oficinaId: string | null; ramoId: string }): boolean {
  const n = nivelDeRol(u.rol);
  if (n !== nivel) return false;
  if (n === 1) return !!u.oficinaId && u.oficinaId === s.oficinaId;
  return u.ramos.length === 0 || u.ramos.includes(s.ramoId);
}

export function puedeDecidir(u: Usuario, s: SolicitudFlujo): boolean {
  return s.estado === 'En revisión' && esAprobadorDe(u, s.nivelActual, s);
}

export function puedeCrear(u: Usuario): boolean {
  return esIntermediario(u) || esOficina(u) || esAdmin(u);
}

/** Responder una devolución: el intermediario dueño, la oficina o quien radicó. */
export function puedeResponder(u: Usuario, s: SolicitudFlujo): boolean {
  if (s.estado !== 'Devuelta') return false;
  if (s.creadaPor === u.id) return true;
  if (esIntermediario(u)) return s.intermediarioId === u.intermediarioId;
  if (esOficina(u)) return s.oficinaId === u.oficinaId;
  return false;
}

export function puedeAnular(u: Usuario, s: SolicitudFlujo): boolean {
  return (s.estado === 'Devuelta' || s.estado === 'En revisión') && (s.creadaPor === u.id || puedeResponder(u, { ...s, estado: 'Devuelta' }));
}

/** Registrar la expedición en el core (cierre manual del MVP). */
export function puedeCerrar(u: Usuario, s: SolicitudFlujo): boolean {
  if (s.estado !== 'Enviada al core') return false;
  if (esOficina(u)) return s.oficinaId === u.oficinaId;
  return esOP(u) && u.rol !== 'auditor' && u.rol !== 'analista_comisiones';
}

export function puedeComentar(u: Usuario, s: SolicitudFlujo): boolean {
  return puedeVer(u, s) && u.rol !== 'auditor' && !['Cerrada', 'Anulada', 'Rechazada'].includes(s.estado);
}

/** Condición SQL: solicitudes donde el usuario es aprobador del nivel actual. */
export function filtroMiTurno(
  u: Usuario,
  cols: {
    estado: AnySQLiteColumn;
    nivelActual: AnySQLiteColumn;
    oficinaId: AnySQLiteColumn;
    ramoId: AnySQLiteColumn;
  },
): SQL {
  const n = nivelDeRol(u.rol) as Nivel | null;
  if (!n) return sql`0`;
  const base = and(eq(cols.estado, 'En revisión'), eq(cols.nivelActual, n))!;
  if (n === 1) return u.oficinaId ? and(base, eq(cols.oficinaId, u.oficinaId))! : sql`0`;
  return u.ramos.length ? and(base, inArray(cols.ramoId, u.ramos))! : base;
}
