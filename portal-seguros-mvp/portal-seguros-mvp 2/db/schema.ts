/**
 * Esquema de la base de datos (Turso / SQLite) con Drizzle ORM.
 * Fechas-hora: enteros en milisegundos (epoch). Fechas de vigencia: texto ISO (YYYY-MM-DD).
 * Montos: enteros en pesos colombianos (COP).
 */
import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const ahora = sql`(cast(unixepoch('subsec') * 1000 as integer))`;

// ---------------------------------------------------------------- Catálogos
export const oficinas = sqliteTable('oficinas', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  codigo: text('codigo'),
  activa: integer('activa', { mode: 'boolean' }).notNull().default(true),
});

export const ramos = sqliteTable('ramos', {
  id: text('id').primaryKey(), // código corto, p. ej. CU
  nombre: text('nombre').notNull(),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
});

export const productos = sqliteTable('productos', {
  id: text('id').primaryKey(),
  ramoId: text('ramo_id').notNull().references(() => ramos.id),
  nombre: text('nombre').notNull(),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
});

export const tiposNegocio = sqliteTable('tipos_negocio', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
});

/** Documentos requeridos por ramo y/o tipo de movimiento (null = todos). */
export const documentosRequeridos = sqliteTable('documentos_requeridos', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  ramoId: text('ramo_id').references(() => ramos.id),
  tipoMovimiento: text('tipo_movimiento'),
  obligatorio: integer('obligatorio', { mode: 'boolean' }).notNull().default(true),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
});

// ------------------------------------------------- Espejo de lectura (datalake)
export const intermediarios = sqliteTable('intermediarios', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  nit: text('nit'),
  oficinaId: text('oficina_id').notNull().references(() => oficinas.id),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
  fechaCorte: text('fecha_corte'),
});

export const polizas = sqliteTable(
  'polizas',
  {
    numero: text('numero').primaryKey(),
    ramoId: text('ramo_id').notNull(),
    productoId: text('producto_id'),
    tomadorNombre: text('tomador_nombre').notNull(),
    tomadorId: text('tomador_id').notNull(),
    intermediarioId: text('intermediario_id'),
    oficinaId: text('oficina_id').notNull(),
    valorAsegurado: integer('valor_asegurado').notNull(),
    prima: integer('prima').notNull(),
    vigenciaDesde: text('vigencia_desde').notNull(),
    vigenciaHasta: text('vigencia_hasta').notNull(),
    fechaCorte: text('fecha_corte'),
  },
  (t) => [
    index('polizas_vence_idx').on(t.vigenciaHasta),
    index('polizas_inter_idx').on(t.intermediarioId),
    index('polizas_oficina_idx').on(t.oficinaId),
  ],
);

export const liquidaciones = sqliteTable(
  'liquidaciones',
  {
    id: text('id').primaryKey(),
    periodo: text('periodo').notNull(), // YYYY-MM
    intermediarioId: text('intermediario_id').notNull(),
    oficinaId: text('oficina_id').notNull(),
    ramoId: text('ramo_id').notNull(),
    polizaNumero: text('poliza_numero'),
    primaRecaudada: integer('prima_recaudada').notNull(),
    porcentaje: integer('porcentaje_x100').notNull(), // 15 % = 1500
    valor: integer('valor').notNull(),
    estado: text('estado').notNull(), // Liquidada | En proceso | Pagada | Retenida
    fechaPago: text('fecha_pago'),
    motivoRetencion: text('motivo_retencion'),
    fechaCorte: text('fecha_corte'),
  },
  (t) => [index('liq_inter_periodo_idx').on(t.intermediarioId, t.periodo)],
);

export const cargasDatalake = sqliteTable('cargas_datalake', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  inicio: integer('inicio').notNull(),
  fin: integer('fin'),
  estado: text('estado').notNull(), // En curso | Exitosa | Fallida
  fechaCorte: text('fecha_corte'),
  detalle: text('detalle'),
});

// ------------------------------------------------------------ Usuarios
export const usuarios = sqliteTable('usuarios', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  nombre: text('nombre').notNull(),
  rol: text('rol').notNull(),
  oficinaId: text('oficina_id').references(() => oficinas.id),
  intermediarioId: text('intermediario_id').references(() => intermediarios.id),
  /** JSON con los ids de ramo asignados; vacío = todos. */
  ramos: text('ramos', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
  creadoEn: integer('creado_en').notNull().default(ahora),
});

// ---------------------------------------------------------- Parámetros
export const parametros = sqliteTable('parametros', {
  clave: text('clave').primaryKey(),
  valor: text('valor', { mode: 'json' }).notNull(),
  actualizadoEn: integer('actualizado_en').notNull().default(ahora),
});

export const matrizVersiones = sqliteTable('matriz_versiones', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  creadaEn: integer('creada_en').notNull().default(ahora),
  creadaPor: text('creada_por'),
  nota: text('nota'),
  vigente: integer('vigente', { mode: 'boolean' }).notNull().default(false),
});

export const matrizReglas = sqliteTable(
  'matriz_reglas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    versionId: integer('version_id').notNull().references(() => matrizVersiones.id),
    ramoId: text('ramo_id').notNull(),
    tipoMovimiento: text('tipo_movimiento'),
    tipoNegocio: text('tipo_negocio'),
    valorMin: integer('valor_min').notNull().default(0),
    valorMax: integer('valor_max'),
    nivel: integer('nivel').notNull(),
  },
  (t) => [index('reglas_version_idx').on(t.versionId)],
);

export const secuencias = sqliteTable('secuencias', {
  nombre: text('nombre').primaryKey(),
  valor: integer('valor').notNull().default(0),
});

// ------------------------------------------------------------ Proceso
export const solicitudes = sqliteTable(
  'solicitudes',
  {
    id: text('id').primaryKey(), // radicado SOL-AAAA-NNNNNN
    tipoMovimiento: text('tipo_movimiento').notNull(),
    ramoId: text('ramo_id').notNull().references(() => ramos.id),
    productoId: text('producto_id').references(() => productos.id),
    tipoNegocio: text('tipo_negocio').notNull(),
    tomadorNombre: text('tomador_nombre').notNull(),
    tomadorId: text('tomador_id').notNull(),
    intermediarioId: text('intermediario_id').references(() => intermediarios.id),
    oficinaId: text('oficina_id').notNull().references(() => oficinas.id),
    valorAsegurado: integer('valor_asegurado').notNull(),
    primaEstimada: integer('prima_estimada').notNull().default(0),
    vigenciaDesde: text('vigencia_desde').notNull(),
    vigenciaHasta: text('vigencia_hasta').notNull(),
    polizaNumero: text('poliza_numero'),
    descripcion: text('descripcion').notNull(),
    estado: text('estado').notNull(),
    nivelRequerido: integer('nivel_requerido').notNull(),
    nivelActual: integer('nivel_actual').notNull(),
    matrizVersionId: integer('matriz_version_id').references(() => matrizVersiones.id),
    nivelPorDefecto: integer('nivel_por_defecto', { mode: 'boolean' }).notNull().default(false),
    asignadaEn: integer('asignada_en').notNull(),
    /** Último nivel para el que se envió recordatorio de SLA (evita duplicados). */
    recordatorioNivel: integer('recordatorio_nivel').notNull().default(0),
    resultado: text('resultado'),
    condiciones: text('condiciones'),
    polizaExpedida: text('poliza_expedida'),
    creadaPor: text('creada_por').notNull().references(() => usuarios.id),
    creadaEn: integer('creada_en').notNull(),
    actualizadaEn: integer('actualizada_en').notNull(),
  },
  (t) => [
    index('sol_estado_idx').on(t.estado, t.nivelActual),
    index('sol_oficina_idx').on(t.oficinaId),
    index('sol_inter_idx').on(t.intermediarioId),
    index('sol_creada_idx').on(t.creadaEn),
  ],
);

export const eventos = sqliteTable(
  'eventos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    solicitudId: text('solicitud_id').notNull().references(() => solicitudes.id),
    en: integer('en').notNull(),
    usuarioId: text('usuario_id'),
    usuarioNombre: text('usuario_nombre').notNull(),
    accion: text('accion').notNull(),
    comentario: text('comentario'),
    nivel: integer('nivel'),
  },
  (t) => [index('eventos_sol_idx').on(t.solicitudId)],
);

export const adjuntos = sqliteTable(
  'adjuntos',
  {
    id: text('id').primaryKey(),
    solicitudId: text('solicitud_id').references(() => solicitudes.id),
    documentoRequeridoId: text('documento_requerido_id'),
    nombre: text('nombre').notNull(),
    tipoMime: text('tipo_mime').notNull(),
    tamano: integer('tamano').notNull(),
    blobKey: text('blob_key').notNull(),
    subidoPor: text('subido_por').notNull(),
    subidoEn: integer('subido_en').notNull(),
  },
  (t) => [index('adjuntos_sol_idx').on(t.solicitudId)],
);

export const gestionRenovaciones = sqliteTable('gestion_renovaciones', {
  polizaNumero: text('poliza_numero').primaryKey(),
  estado: text('estado').notNull(), // Pendiente | En trámite | Renovada | No renovada
  solicitudId: text('solicitud_id'),
  actualizadaEn: integer('actualizada_en').notNull(),
});

export const alertasRenovacion = sqliteTable(
  'alertas_renovacion',
  {
    polizaNumero: text('poliza_numero').notNull(),
    umbral: integer('umbral').notNull(),
    enviadaEn: integer('enviada_en').notNull(),
  },
  (t) => [primaryKey({ columns: [t.polizaNumero, t.umbral] })],
);

export const notificaciones = sqliteTable(
  'notificaciones',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    usuarioId: text('usuario_id').notNull().references(() => usuarios.id),
    titulo: text('titulo').notNull(),
    mensaje: text('mensaje').notNull(),
    enlace: text('enlace'),
    leida: integer('leida', { mode: 'boolean' }).notNull().default(false),
    creadaEn: integer('creada_en').notNull(),
    /** pendiente | enviado | omitido | error */
    correo: text('correo').notNull().default('pendiente'),
    intentosCorreo: integer('intentos_correo').notNull().default(0),
  },
  (t) => [index('notif_usuario_idx').on(t.usuarioId, t.leida), index('notif_correo_idx').on(t.correo)],
);

export const bitacora = sqliteTable(
  'bitacora',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    en: integer('en').notNull(),
    usuarioId: text('usuario_id'),
    usuarioNombre: text('usuario_nombre').notNull(),
    ip: text('ip'),
    entidad: text('entidad').notNull(),
    entidadId: text('entidad_id'),
    accion: text('accion').notNull(),
    antes: text('antes', { mode: 'json' }),
    despues: text('despues', { mode: 'json' }),
  },
  (t) => [index('bitacora_en_idx').on(t.en), index('bitacora_entidad_idx').on(t.entidad, t.entidadId)],
);
