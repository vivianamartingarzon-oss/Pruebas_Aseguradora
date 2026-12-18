/**
 * Reglas de dominio compartidas entre el frontend y las funciones.
 * Funciones puras: sin acceso a base de datos ni a la red.
 */

export const TIPOS_MOVIMIENTO = [
  'Cotización',
  'Expedición',
  'Renovación',
  'Endoso / modificación',
  'Cancelación / revocación',
  'Prórroga',
] as const;
export type TipoMovimiento = (typeof TIPOS_MOVIMIENTO)[number];

/** Movimientos que exigen número de póliza existente. */
export const TIPOS_CON_POLIZA: readonly TipoMovimiento[] = [
  'Renovación',
  'Endoso / modificación',
  'Cancelación / revocación',
  'Prórroga',
];

export const ESTADOS_SOLICITUD = [
  'En revisión',
  'Devuelta',
  'Rechazada',
  'Enviada al core',
  'Cerrada',
  'Anulada',
] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

export const ESTADOS_ABIERTOS: readonly EstadoSolicitud[] = ['En revisión', 'Devuelta'];

export type Nivel = 1 | 2 | 3 | 4;
export const NIVELES: Record<Nivel, string> = {
  1: 'Director de oficina',
  2: 'Técnico de ramo',
  3: 'Gerencia técnica de ramo',
  4: 'Vicepresidencia / Comité',
};

export const ROLES = [
  'intermediario',
  'usuario_oficina',
  'director_oficina',
  'tecnico_ramo',
  'gerente_tecnico',
  'vicepresidencia',
  'analista_comisiones',
  'analista_renovaciones',
  'admin',
  'auditor',
] as const;
export type Rol = (typeof ROLES)[number];

export const ROL_NOMBRE: Record<Rol, string> = {
  intermediario: 'Intermediario',
  usuario_oficina: 'Usuario de oficina',
  director_oficina: 'Director de oficina (nivel 1)',
  tecnico_ramo: 'Técnico de ramo (nivel 2)',
  gerente_tecnico: 'Gerente / director técnico (nivel 3)',
  vicepresidencia: 'Vicepresidencia / Comité (nivel 4)',
  analista_comisiones: 'Analista de comisiones',
  analista_renovaciones: 'Analista de renovaciones',
  admin: 'Administrador funcional',
  auditor: 'Consulta / Auditoría',
};

export type Portal = 'Intermediarios' | 'Oficinas' | 'Oficina Principal';

export function portalDeRol(rol: Rol): Portal {
  if (rol === 'intermediario') return 'Intermediarios';
  if (rol === 'usuario_oficina' || rol === 'director_oficina') return 'Oficinas';
  return 'Oficina Principal';
}

export function nivelDeRol(rol: Rol): Nivel | null {
  switch (rol) {
    case 'director_oficina':
      return 1;
    case 'tecnico_ramo':
      return 2;
    case 'gerente_tecnico':
      return 3;
    case 'vicepresidencia':
      return 4;
    default:
      return null;
  }
}

export const ACCIONES_APROBADOR = [
  'aprobar',
  'aprobar_condiciones',
  'devolver',
  'rechazar',
  'escalar',
] as const;
export type AccionAprobador = (typeof ACCIONES_APROBADOR)[number];

// ---------------------------------------------------------------------------
// Matriz de atribuciones
// ---------------------------------------------------------------------------

export interface ReglaMatriz {
  ramoId: string;
  /** null = aplica a cualquier tipo de movimiento */
  tipoMovimiento: string | null;
  /** null = aplica a cualquier tipo de negocio */
  tipoNegocio: string | null;
  /** Valor asegurado mínimo (excluyente si > 0). COP. */
  valorMin: number;
  /** Valor asegurado máximo (incluyente). null = sin tope. */
  valorMax: number | null;
  nivel: Nivel;
}

export interface DatosEvaluacion {
  ramoId: string;
  tipoMovimiento: string;
  tipoNegocio: string;
  valorAsegurado: number;
}

export function reglaAplica(r: ReglaMatriz, d: DatosEvaluacion): boolean {
  if (r.ramoId !== d.ramoId) return false;
  if (r.tipoMovimiento && r.tipoMovimiento !== d.tipoMovimiento) return false;
  if (r.tipoNegocio && r.tipoNegocio !== d.tipoNegocio) return false;
  const v = d.valorAsegurado;
  const sobreMin = r.valorMin <= 0 ? v >= 0 : v > r.valorMin;
  const bajoMax = r.valorMax == null || v <= r.valorMax;
  return sobreMin && bajoMax;
}

/**
 * Calcula el nivel requerido. Si coinciden varias reglas aplica la de mayor
 * nivel; si no coincide ninguna, el nivel por defecto (PRD §7: nivel 2).
 */
export function nivelRequerido(
  reglas: ReglaMatriz[],
  d: DatosEvaluacion,
  nivelPorDefecto: Nivel = 2,
): { nivel: Nivel; porDefecto: boolean } {
  let max: Nivel | 0 = 0;
  for (const r of reglas) if (reglaAplica(r, d) && r.nivel > max) max = r.nivel;
  return max === 0 ? { nivel: nivelPorDefecto, porDefecto: true } : { nivel: max, porDefecto: false };
}

// ---------------------------------------------------------------------------
// SLA
// ---------------------------------------------------------------------------

export type SlaHoras = Record<Nivel, number>;
export const SLA_BASE: SlaHoras = { 1: 24, 2: 48, 3: 72, 4: 72 };
export const ALERTAS_RENOVACION_BASE = [60, 30, 15];
export const HORA = 3_600_000;
export const DIA = 24 * HORA;

export type Semaforo = 'verde' | 'ambar' | 'rojo' | 'na';

export interface EstadoSla {
  semaforo: Semaforo;
  horas: number;
  limite: number | null;
  texto: string;
}

/** Proporción del SLA a partir de la cual se envía recordatorio y el semáforo pasa a ámbar. */
export const UMBRAL_AMBAR = 0.75;

export function estadoSla(
  s: { estado: string; nivelActual: number; asignadaEn: number },
  sla: SlaHoras,
  ahora = Date.now(),
): EstadoSla {
  const horas = Math.max(0, (ahora - s.asignadaEn) / HORA);
  if (s.estado === 'Devuelta')
    return { semaforo: 'na', horas, limite: null, texto: `En solicitante ${Math.round(horas)} h (SLA en pausa)` };
  if (s.estado !== 'En revisión') return { semaforo: 'na', horas, limite: null, texto: '—' };
  const limite = sla[s.nivelActual as Nivel] ?? 48;
  const p = horas / limite;
  const semaforo: Semaforo = p >= 1 ? 'rojo' : p >= UMBRAL_AMBAR ? 'ambar' : 'verde';
  return { semaforo, horas, limite, texto: `${Math.round(horas)} h / ${limite} h` };
}

// ---------------------------------------------------------------------------
// Renovaciones
// ---------------------------------------------------------------------------

export function diasParaVencer(vigenciaHasta: string, ahora = Date.now()): number {
  const fin = Date.parse(vigenciaHasta + 'T23:59:59-05:00');
  return Math.ceil((fin - ahora) / DIA);
}

/** Devuelve el umbral de alerta alcanzado (el menor que cumpla), o null. */
export function umbralAlerta(dias: number, umbrales: number[]): number | null {
  const orden = [...umbrales].sort((a, b) => a - b);
  for (const u of orden) if (dias <= u) return u;
  return null;
}
