/**
 * Datos de demostración (ficticios) para desarrollo, pruebas y piloto.
 * Uso:  npm run db:seed            (falla si ya hay datos)
 *       npm run db:seed -- --reset (borra todo y vuelve a sembrar)
 * Requiere haber aplicado las migraciones (npm run db:migrate).
 */
import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { getDb, type DB } from '../db/client.js';
import * as t from '../db/schema.js';
import { DIA, HORA, NIVELES, SLA_BASE, nivelRequerido, type Nivel, type ReglaMatriz } from '../shared/dominio.js';
import { aplicarAccion, type Accion, type EstadoFlujo } from '../shared/motor.js';

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export async function sembrar(db: DB, ahora = Date.now()) {
  const r = rng(20261216);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

  const RAMOS = [
    ['CU', 'Cumplimiento'], ['RC', 'Responsabilidad civil'], ['SO', 'SOAT'], ['AU', 'Automóviles'],
    ['HO', 'Hogar'], ['TR', 'Todo riesgo'], ['TP', 'Transporte'], ['VG', 'Vida grupo'],
  ] as const;
  await db.insert(t.ramos).values(RAMOS.map(([id, nombre]) => ({ id, nombre })));
  await db.insert(t.productos).values([
    { id: 'CU-EST', ramoId: 'CU', nombre: 'Cumplimiento entidades estatales' },
    { id: 'CU-PAR', ramoId: 'CU', nombre: 'Cumplimiento entre particulares' },
    { id: 'RC-EXT', ramoId: 'RC', nombre: 'RC extracontractual' },
    { id: 'RC-PRO', ramoId: 'RC', nombre: 'RC profesional' },
    ...RAMOS.slice(2).map(([id, n]) => ({ id: `${id}-GEN`, ramoId: id, nombre: `${n} general` })),
  ]);
  await db.insert(t.tiposNegocio).values([
    { id: 'NUEVO', nombre: 'Nuevo' },
    { id: 'RENOVACION', nombre: 'Renovación sin cambios' },
    { id: 'RENOVACION_CAMBIOS', nombre: 'Renovación con cambios' },
    { id: 'MODIFICACION', nombre: 'Modificación' },
  ]);
  await db.insert(t.documentosRequeridos).values([
    { id: 'SOL-FIRMADA', nombre: 'Solicitud firmada por el tomador', obligatorio: true },
    { id: 'CU-CONTRATO', nombre: 'Contrato o pliego de condiciones', ramoId: 'CU', obligatorio: true },
    { id: 'CU-EEFF', nombre: 'Estados financieros del último año', ramoId: 'CU', obligatorio: false },
    { id: 'TR-INSPECCION', nombre: 'Inspección de riesgo', ramoId: 'TR', obligatorio: false },
  ]);

  const OFICINAS = [['BOG', 'Bogotá', '11'], ['MED', 'Medellín', '12'], ['CAL', 'Cali', '13'], ['BAQ', 'Barranquilla', '14'], ['BGA', 'Bucaramanga', '15']] as const;
  await db.insert(t.oficinas).values(OFICINAS.map(([id, nombre, codigo]) => ({ id, nombre, codigo })));
  const corte = iso(ahora - DIA);
  const INTER = [
    ['I1', 'Agencia Andina de Seguros Ltda.', 'BOG'], ['I2', 'Protección Total Corredores S.A.', 'BOG'],
    ['I3', 'Ruiz & Asociados Agencia de Seguros', 'MED'], ['I4', 'Antioquia Seguros y Fianzas Ltda.', 'MED'],
    ['I5', 'Pacífico Asesores de Seguros', 'CAL'], ['I6', 'Caribe Agencia de Seguros', 'BAQ'],
    ['I7', 'Santander Seguros y Riesgos', 'BGA'], ['I8', 'Fianzas del Oriente Ltda.', 'BGA'],
  ] as const;
  const nit = () => `90${String(Math.floor(r() * 1e7)).padStart(7, '0')}-${Math.floor(r() * 10)}`;
  await db.insert(t.intermediarios).values(INTER.map(([id, nombre, oficinaId]) => ({ id, nombre, oficinaId, nit: nit(), fechaCorte: corte })));

  const D = 'segurosdelestado.example';
  const U: (typeof t.usuarios.$inferInsert)[] = [
    { id: 'u1', nombre: 'Andrea Gómez', email: 'andrea.gomez@agencia-andina.example', rol: 'intermediario', intermediarioId: 'I1' },
    { id: 'u2', nombre: 'Carlos Ruiz', email: 'carlos.ruiz@ruiz-asociados.example', rol: 'intermediario', intermediarioId: 'I3' },
    { id: 'u14', nombre: 'Juliana Ortiz', email: 'juliana.ortiz@' + D, rol: 'usuario_oficina', oficinaId: 'BOG' },
    { id: 'u3', nombre: 'Laura Pérez', email: 'laura.perez@' + D, rol: 'director_oficina', oficinaId: 'BOG' },
    { id: 'u4', nombre: 'Jorge Restrepo', email: 'jorge.restrepo@' + D, rol: 'director_oficina', oficinaId: 'MED' },
    { id: 'u11', nombre: 'Sandra Lozano', email: 'sandra.lozano@' + D, rol: 'director_oficina', oficinaId: 'CAL' },
    { id: 'u12', nombre: 'Andrés Pacheco', email: 'andres.pacheco@' + D, rol: 'director_oficina', oficinaId: 'BAQ' },
    { id: 'u13', nombre: 'Natalia Rincón', email: 'natalia.rincon@' + D, rol: 'director_oficina', oficinaId: 'BGA' },
    { id: 'u5', nombre: 'Diana Torres', email: 'diana.torres@' + D, rol: 'tecnico_ramo', ramos: ['CU', 'RC'] },
    { id: 'u6', nombre: 'Felipe Mora', email: 'felipe.mora@' + D, rol: 'tecnico_ramo', ramos: ['SO', 'AU', 'HO', 'TR', 'TP', 'VG'] },
    { id: 'u7', nombre: 'Mónica Herrera', email: 'monica.herrera@' + D, rol: 'gerente_tecnico' },
    { id: 'u8', nombre: 'Ricardo Salazar', email: 'ricardo.salazar@' + D, rol: 'vicepresidencia' },
    { id: 'u9', nombre: 'Paola Castro', email: 'paola.castro@' + D, rol: 'analista_comisiones' },
    { id: 'u15', nombre: 'Esteban Quintero', email: 'esteban.quintero@' + D, rol: 'analista_renovaciones' },
    { id: 'u16', nombre: 'Lucía Benavides', email: 'lucia.benavides@' + D, rol: 'auditor' },
    { id: 'u10', nombre: 'Administrador funcional', email: 'admin@' + D, rol: 'admin' },
  ];
  await db.insert(t.usuarios).values(U);

  // Matriz de atribuciones (valores ficticios, PRD §7)
  const TOPES: Record<string, [number, number, number]> = {
    CU: [500e6, 2000e6, 10000e6], RC: [300e6, 1500e6, 4000e6], SO: [200e6, 1000e6, 3000e6], AU: [150e6, 800e6, 3000e6],
    HO: [800e6, 2000e6, 5000e6], TR: [1000e6, 5000e6, 20000e6], TP: [500e6, 3000e6, 10000e6], VG: [1000e6, 5000e6, 15000e6],
  };
  const reglas: ReglaMatriz[] = [];
  for (const [ramoId, [a, b, c]] of Object.entries(TOPES)) {
    reglas.push(
      { ramoId, tipoMovimiento: null, tipoNegocio: null, valorMin: 0, valorMax: a, nivel: 1 },
      { ramoId, tipoMovimiento: null, tipoNegocio: null, valorMin: a, valorMax: b, nivel: 2 },
      { ramoId, tipoMovimiento: null, tipoNegocio: null, valorMin: b, valorMax: c, nivel: 3 },
      { ramoId, tipoMovimiento: null, tipoNegocio: null, valorMin: c, valorMax: null, nivel: 4 },
      { ramoId, tipoMovimiento: 'Cancelación / revocación', tipoNegocio: null, valorMin: 0, valorMax: null, nivel: 2 },
    );
  }
  const [v] = await db.insert(t.matrizVersiones).values({ creadaEn: ahora - 60 * DIA, creadaPor: 'Carga inicial', nota: 'Matriz base del piloto (valores ficticios)', vigente: true }).returning();
  await db.insert(t.matrizReglas).values(reglas.map((x) => ({ ...x, versionId: v.id })));
  await db.insert(t.parametros).values([
    { clave: 'sla', valor: SLA_BASE },
    { clave: 'alertasRenovacion', valor: [60, 30, 15] },
    { clave: 'nivelPorDefecto', valor: 2 },
    { clave: 'adjuntoMaxMb', valor: 4 },
    { clave: 'ventanaRenovacionDias', valor: 90 },
  ]);

  const TOM = ['Constructora Los Andes S.A.S.', 'Inversiones El Roble S.A.', 'Transportes Rápido Caribe Ltda.', 'Consorcio Vial Oriente 2026', 'Clínica Santa Lucía S.A.S.', 'Comercializadora Nativa S.A.S.', 'Hotel Brisas del Mar S.A.', 'Agroindustrial La Esperanza S.A.S.', 'Ingeniería y Montajes ICM S.A.S.', 'Colegio Nuevo Horizonte', 'Logística Integral del Pacífico S.A.S.', 'Textiles Valle Verde S.A.', 'Consorcio Acueducto Regional', 'Servicios Médicos Integrales IPS', 'Distribuidora Carbonell S.A.S.', 'Unión Temporal Puentes del Norte', 'Alimentos La Cosecha S.A.', 'Cooperativa Lechera del Valle', 'Edificio Torre Central P.H.', 'Minerales del Sur S.A.S.'];
  const codOf = Object.fromEntries(OFICINAS.map(([id, , c]) => [id, c]));
  const numPol = (ramo: string, of: string) => `${ramo}-${codOf[of]}-${100000 + Math.floor(r() * 899999)}`;
  const valorAleatorio = (min = 40e6, f = 300) => Math.round(Math.exp(Math.log(min) + r() * Math.log(f)) / 1e6) * 1e6;

  // Pólizas (espejo del datalake): vencimientos entre -5 y +95 días
  const pols: (typeof t.polizas.$inferInsert)[] = [];
  for (let i = 0; i < 40; i++) {
    const [interId, , of] = pick(INTER);
    const [ramoId] = pick(RAMOS);
    const valor = valorAleatorio();
    const hasta = ahora + Math.round(-5 + r() * 100) * DIA;
    pols.push({
      numero: numPol(ramoId, of), ramoId, productoId: ramoId === 'CU' ? 'CU-EST' : ramoId === 'RC' ? 'RC-EXT' : `${ramoId}-GEN`,
      tomadorNombre: pick(TOM), tomadorId: nit(), intermediarioId: interId, oficinaId: of,
      valorAsegurado: valor, prima: Math.round((valor * (0.004 + r() * 0.02)) / 1000) * 1000,
      vigenciaDesde: iso(hasta - 365 * DIA), vigenciaHasta: iso(hasta), fechaCorte: corte,
    });
  }
  await db.insert(t.polizas).values(pols);

  // Liquidaciones de comisiones (espejo)
  const PCT: Record<string, number> = { CU: 20, RC: 15, SO: 5, AU: 15, HO: 20, TR: 12, TP: 12, VG: 10 };
  const mesActual = new Date(ahora);
  const periodos = [3, 2, 1].map((k) => {
    const d = new Date(mesActual.getFullYear(), mesActual.getMonth() - k, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const liqs: (typeof t.liquidaciones.$inferInsert)[] = [];
  let lq = 1;
  periodos.forEach((per, pi) => {
    for (const [interId, , of] of INTER) {
      const n = 2 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const [ramoId] = pick(RAMOS);
        const prima = Math.round((3e6 + r() * 60e6) / 1000) * 1000;
        const estado = pi < 2 ? (r() < 0.9 ? 'Pagada' : 'Retenida') : r() < 0.25 ? 'Pagada' : r() < 0.7 ? 'Liquidada' : r() < 0.85 ? 'En proceso' : 'Retenida';
        const [y, m] = per.split('-').map(Number);
        liqs.push({
          id: `LIQ-${String(lq++).padStart(6, '0')}`, periodo: per, intermediarioId: interId, oficinaId: of, ramoId,
          polizaNumero: numPol(ramoId, of), primaRecaudada: prima, porcentaje: PCT[ramoId] * 100, valor: Math.round((prima * PCT[ramoId]) / 100), estado,
          fechaPago: estado === 'Pagada' ? iso(new Date(y, m, 5 + Math.floor(r() * 10)).getTime()) : null,
          motivoRetencion: estado === 'Retenida' ? pick(['Prima no recaudada', 'Pendiente cruce de cartera', 'Documentación del intermediario vencida']) : null,
          fechaCorte: corte,
        });
      }
    }
  });
  await db.insert(t.liquidaciones).values(liqs);
  await db.insert(t.cargasDatalake).values({ inicio: ahora - DIA, fin: ahora - DIA + 40_000, estado: 'Exitosa', fechaCorte: corte, detalle: JSON.stringify({ polizas: pols.length, liquidaciones: liqs.length, intermediarios: INTER.length, oficinas: OFICINAS.length, nota: 'Datos de demostración' }) });

  // Solicitudes con historia generada por el motor de aprobaciones
  const aprobador = (n: number, of: string, ramo: string) =>
    U.find((u) =>
      n === 1 ? u.rol === 'director_oficina' && u.oficinaId === of
      : n === 2 ? u.rol === 'tecnico_ramo' && (u.ramos as string[]).includes(ramo)
      : n === 3 ? u.rol === 'gerente_tecnico' : u.rol === 'vicepresidencia')!;
  const DESC: Record<string, string> = {
    'Cotización': 'Solicitud de cotización con condiciones especiales que no admite el cotizador.',
    'Expedición': 'Expedición de póliza que requiere aprobación técnica previa.',
    'Renovación': 'Renovación con ajuste de valor asegurado y revisión de siniestralidad.',
    'Endoso / modificación': 'Endoso de aumento de valor asegurado e inclusión de asegurado adicional.',
    'Cancelación / revocación': 'Revocación solicitada por el tomador por terminación del contrato.',
    'Prórroga': 'Prórroga de vigencia por ampliación del plazo contractual.',
  };
  const TIPOS = Object.keys(DESC);
  const FORZADAS = [
    { inter: 'I1', ramo: 'CU', tipo: 'Expedición', valor: 850e6, fin: 'rev', lvl: 1, horas: 5 },
    { inter: 'I1', ramo: 'CU', tipo: 'Expedición', valor: 1200e6, fin: 'rev', lvl: 2, horas: 30 },
    { inter: 'I1', ramo: 'RC', tipo: 'Cotización', valor: 250e6, fin: 'rev', lvl: 1, horas: 20 },
    { inter: 'I2', ramo: 'CU', tipo: 'Expedición', valor: 3500e6, fin: 'rev', lvl: 2, horas: 60 },
    { inter: 'I3', ramo: 'RC', tipo: 'Endoso / modificación', valor: 900e6, fin: 'rev', lvl: 1, horas: 10 },
    { inter: 'I3', ramo: 'CU', tipo: 'Expedición', valor: 12000e6, fin: 'rev', lvl: 3, horas: 40 },
    { inter: 'I1', ramo: 'CU', tipo: 'Expedición', valor: 650e6, fin: 'dev', lvl: 1, horas: 8 },
  ];
  let seq = 0;
  const anio = new Date(ahora).getFullYear();
  for (let i = 0; i < 34; i++) {
    const f = FORZADAS[i] as (typeof FORZADAS)[number] | undefined;
    const it = f ? INTER.find((x) => x[0] === f.inter)! : pick(INTER);
    const ramoId = f?.ramo ?? pick(RAMOS)[0];
    const tipo = f?.tipo ?? pick(TIPOS);
    const valor = f?.valor ?? valorAleatorio(60e6, 250);
    const tipoNegocio = tipo === 'Renovación' ? 'RENOVACION_CAMBIOS' : tipo === 'Endoso / modificación' ? 'MODIFICACION' : 'NUEVO';
    const req = nivelRequerido(reglas, { ramoId, tipoMovimiento: tipo, tipoNegocio, valorAsegurado: valor }).nivel;
    const fin = f?.fin ?? (() => { const x = r(); return x < 0.45 ? 'rev' : x < 0.55 ? 'dev' : x < 0.75 ? 'ok' : x < 0.85 ? 'cond' : x < 0.93 ? 'cerrada' : 'no'; })();
    const lvlObjetivo = Math.min(f?.lvl ?? 1 + Math.floor(r() * req), req);
    const creada = ahora - Math.round(6 + r() * 230) * HORA - (f ? 300 * HORA : 0);
    const id = `SOL-${anio}-${String(++seq).padStart(6, '0')}`;
    const desde = iso(ahora + Math.round(r() * 30) * DIA);
    const creador = U.find((u) => u.intermediarioId === it[0]) ?? U.find((u) => u.rol === 'usuario_oficina')!;
    const s = {
      id, tipoMovimiento: tipo, ramoId, productoId: null, tipoNegocio, tomadorNombre: pick(TOM), tomadorId: nit(),
      intermediarioId: it[0], oficinaId: it[2], valorAsegurado: valor, primaEstimada: Math.round((valor * (0.004 + r() * 0.02)) / 1000) * 1000,
      vigenciaDesde: desde, vigenciaHasta: iso(Date.parse(desde) + 365 * DIA),
      polizaNumero: ['Renovación', 'Endoso / modificación', 'Cancelación / revocación', 'Prórroga'].includes(tipo) ? numPol(ramoId, it[2]) : null,
      descripcion: DESC[tipo], estado: 'En revisión', nivelRequerido: req, nivelActual: 1, matrizVersionId: v.id, nivelPorDefecto: false,
      asignadaEn: creada, recordatorioNivel: 0, resultado: null as string | null, condiciones: null as string | null, polizaExpedida: null as string | null,
      creadaPor: creador.id!, creadaEn: creada, actualizadaEn: creada,
    };
    const evs: (typeof t.eventos.$inferInsert)[] = [
      { solicitudId: id, en: creada, usuarioId: creador.id, usuarioNombre: creador.nombre, accion: 'Radicada', comentario: `Nivel requerido según matriz (versión ${v.id}): ${req} · ${NIVELES[req]}.` },
    ];
    let tt = creada;
    const aplicar = (a: Accion, quien: { id?: string; nombre: string } | null) => {
      const res = aplicarAccion(s as unknown as EstadoFlujo, a, tt);
      Object.assign(s, res.cambios);
      evs.push({ solicitudId: id, en: tt, usuarioId: quien?.id ?? null, usuarioNombre: quien?.nombre ?? 'Sistema (tarea programada)', accion: res.evento.accion, comentario: res.evento.comentario, nivel: res.evento.nivel });
    };
    const objetivo = fin === 'rev' || fin === 'dev' ? lvlObjetivo : req;
    while (s.nivelActual < objetivo) {
      tt += Math.round(2 + r() * 20) * HORA;
      aplicar({ tipo: 'aprobar', comentario: 'Cumple las políticas del nivel.' }, aprobador(s.nivelActual, s.oficinaId, ramoId));
    }
    const quien = aprobador(s.nivelActual, s.oficinaId, ramoId);
    if (fin === 'dev') { tt += Math.round(2 + r() * 10) * HORA; aplicar({ tipo: 'devolver', comentario: 'Adjuntar estados financieros actualizados y experiencia del contratista.' }, quien); }
    if (fin === 'no') { tt += Math.round(2 + r() * 20) * HORA; aplicar({ tipo: 'rechazar', comentario: 'El riesgo excede el apetito definido para el ramo.' }, quien); }
    if (fin === 'ok' || fin === 'cerrada') { tt += Math.round(2 + r() * 20) * HORA; aplicar({ tipo: 'aprobar', comentario: 'Aprobado. Puede expedirse en el core.' }, quien); }
    if (fin === 'cond') { tt += Math.round(2 + r() * 20) * HORA; aplicar({ tipo: 'aprobar_condiciones', comentario: 'Deducible del 10 % y contragarantía firmada.' }, quien); }
    if (fin === 'cerrada') { tt += Math.round(4 + r() * 24) * HORA; aplicar({ tipo: 'registrar_expedicion', comentario: 'Expedida en el core.', polizaExpedida: s.polizaNumero ?? numPol(ramoId, s.oficinaId) }, aprobador(1, s.oficinaId, ramoId)); }
    // Tiempos en bandeja variados para el semáforo
    if (fin === 'rev') {
      const horas = f?.horas ?? Math.round((0.05 + r() * 1.1) * SLA_BASE[s.nivelActual as Nivel]);
      s.asignadaEn = ahora - horas * HORA;
    }
    // Nada en el futuro
    const ultimo = Math.max(s.asignadaEn, ...evs.map((e) => e.en));
    if (ultimo > ahora - HORA / 2) {
      const d = ultimo - (ahora - HORA / 2);
      s.creadaEn -= d; s.asignadaEn -= d; evs.forEach((e) => (e.en -= d));
    }
    if (fin === 'rev' && s.asignadaEn < Math.max(...evs.map((e) => e.en))) s.asignadaEn = Math.max(...evs.map((e) => e.en));
    s.actualizadaEn = Math.max(...evs.map((e) => e.en));
    await db.insert(t.solicitudes).values(s);
    await db.insert(t.eventos).values(evs);
    if (tipo === 'Renovación' && s.polizaNumero) {
      const estado = s.estado === 'Cerrada' ? 'Renovada' : s.estado === 'Rechazada' ? 'No renovada' : 'En trámite';
      await db.insert(t.gestionRenovaciones).values({ polizaNumero: s.polizaNumero, estado, solicitudId: id, actualizadaEn: s.actualizadaEn }).onConflictDoNothing();
    }
  }
  await db.insert(t.secuencias).values({ nombre: `SOL-${anio}`, valor: seq });
  return { usuarios: U.length, polizas: pols.length, liquidaciones: liqs.length, solicitudes: seq };
}

const TABLAS = ['bitacora', 'notificaciones', 'alertas_renovacion', 'gestion_renovaciones', 'adjuntos', 'eventos', 'solicitudes', 'secuencias', 'matriz_reglas', 'matriz_versiones', 'parametros', 'usuarios', 'cargas_datalake', 'liquidaciones', 'polizas', 'intermediarios', 'documentos_requeridos', 'tipos_negocio', 'productos', 'ramos', 'oficinas'];

export async function vaciar(db: DB) {
  for (const tabla of TABLAS) await db.run(sql.raw(`DELETE FROM ${tabla}`));
}

const esPrincipal = import.meta.url === `file://${process.argv[1]}`;
if (esPrincipal) {
  const db = await getDb();
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(t.usuarios);
  if (n > 0 && !process.argv.includes('--reset')) {
    console.error('La base ya tiene datos. Use "npm run db:seed -- --reset" para borrarlos y volver a sembrar.');
    process.exit(1);
  }
  if (n > 0) await vaciar(db);
  console.log('Datos de demostración creados:', await sembrar(db));
}
