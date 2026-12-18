/** Exportación a Excel (RF-82). */
import ExcelJS from 'exceljs';
import type { DB } from '../db/client.js';
import type { Usuario } from './auth.js';
import { liquidacionesConsulta, renovaciones } from './consultas.js';
import { noEncontrado } from './http.js';
import { filtrosDeUrl, listarSolicitudes } from './solicitudes.js';

interface Columna {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
}

async function libro(nombre: string, columnas: Columna[], filas: Record<string, unknown>[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = `Portal de Gestión · ${process.env.VITE_MARCA_NOMBRE || 'Mi Aseguradora'}`;
  wb.created = new Date();
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columnas.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 18, style: c.numFmt ? { numFmt: c.numFmt } : {} }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2D5C' } };
  ws.addRows(filas);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  return wb.xlsx.writeBuffer();
}

const COP = '"$"#,##0';
const fecha = (ms: number) => new Date(ms);

export async function exportar(db: DB, u: Usuario, tipo: string, url: URL): Promise<Response> {
  let buf: ExcelJS.Buffer;
  if (tipo === 'solicitudes') {
    const lista = await listarSolicitudes(db, u, filtrosDeUrl(url), 20_000);
    buf = await libro(
      'Solicitudes',
      [
        { header: 'Radicado', key: 'id' },
        { header: 'Tipo', key: 'tipoMovimiento', width: 22 },
        { header: 'Ramo', key: 'ramo', width: 22 },
        { header: 'Tomador', key: 'tomadorNombre', width: 34 },
        { header: 'NIT / CC', key: 'tomadorId' },
        { header: 'Oficina', key: 'oficina' },
        { header: 'Intermediario', key: 'intermediario', width: 34 },
        { header: 'Póliza', key: 'polizaNumero' },
        { header: 'Valor asegurado', key: 'valorAsegurado', numFmt: COP },
        { header: 'Nivel requerido', key: 'nivelRequerido', width: 10 },
        { header: 'Nivel actual', key: 'nivelActual', width: 10 },
        { header: 'Estado', key: 'estado' },
        { header: 'Resultado', key: 'resultado', width: 24 },
        { header: 'Semáforo SLA', key: 'semaforo', width: 12 },
        { header: 'Horas en nivel', key: 'horas', width: 12 },
        { header: 'Radicada', key: 'creadaEn', numFmt: 'dd/mm/yyyy hh:mm' },
      ],
      lista.map((s) => ({ ...s, semaforo: s.sla.semaforo, horas: Math.round(s.sla.horas), creadaEn: fecha(s.creadaEn) })),
    );
  } else if (tipo === 'renovaciones') {
    const r = await renovaciones(db, u, url);
    buf = await libro(
      'Renovaciones',
      [
        { header: 'Póliza', key: 'numero' },
        { header: 'Ramo', key: 'ramo', width: 22 },
        { header: 'Tomador', key: 'tomadorNombre', width: 34 },
        { header: 'Oficina', key: 'oficina' },
        { header: 'Intermediario', key: 'intermediario', width: 34 },
        { header: 'Valor asegurado', key: 'valorAsegurado', numFmt: COP },
        { header: 'Prima', key: 'prima', numFmt: COP },
        { header: 'Vence', key: 'vigenciaHasta' },
        { header: 'Días', key: 'dias', width: 8 },
        { header: 'Estado', key: 'estado' },
        { header: 'Solicitud', key: 'solicitudId' },
        { header: 'Fecha de corte', key: 'fechaCorte' },
      ],
      r.polizas,
    );
  } else if (tipo === 'liquidaciones') {
    const r = await liquidacionesConsulta(db, u, url);
    buf = await libro(
      'Comisiones',
      [
        { header: 'Liquidación', key: 'id' },
        { header: 'Periodo', key: 'periodo', width: 10 },
        { header: 'Intermediario', key: 'intermediario', width: 34 },
        { header: 'Ramo', key: 'ramo', width: 22 },
        { header: 'Póliza', key: 'polizaNumero' },
        { header: 'Prima recaudada', key: 'primaRecaudada', numFmt: COP },
        { header: '% comisión', key: 'porcentaje', width: 10 },
        { header: 'Comisión', key: 'valor', numFmt: COP },
        { header: 'Estado', key: 'estado' },
        { header: 'Fecha de pago', key: 'fechaPago' },
        { header: 'Motivo de retención', key: 'motivoRetencion', width: 34 },
        { header: 'Fecha de corte', key: 'fechaCorte' },
      ],
      r.liquidaciones,
    );
  } else throw noEncontrado();
  const nombre = `${tipo}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(buf as ArrayBuffer, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${nombre}"`,
      'cache-control': 'no-store',
    },
  });
}
