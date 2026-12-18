import { useState } from 'react';
import { api, qs } from '../api';
import { Cargando, FechaCorte, Kpis, MensajeError, Pill, useDatos } from '../components/ui';
import { dinero, fecha, millones } from '../formato';
import { useSesion } from '../sesion';
import type { Carga } from '../tipos';

interface Liq {
  id: string;
  periodo: string;
  intermediario: string;
  ramo: string;
  polizaNumero: string | null;
  primaRecaudada: number;
  porcentaje: number;
  valor: number;
  estado: string;
  fechaPago: string | null;
  motivoRetencion: string | null;
}
interface Resp {
  periodos: string[];
  totales: { total: number; pagada: number; liquidada: number; enProceso: number; retenida: number };
  liquidaciones: Liq[];
  ultimaCarga: Carga | null;
}

export default function Comisiones() {
  const { yo, cat } = useSesion();
  const [periodo, setPeriodo] = useState('');
  const [estado, setEstado] = useState('');
  const [intermediario, setInter] = useState('');
  const filtro = qs({ periodo, estado, intermediario });
  const { datos, error } = useDatos(() => api.get<Resp>(`/api/liquidaciones${filtro}`), [filtro]);
  if (!yo || !cat) return null;
  const esInter = yo.rol === 'intermediario';
  return (
    <>
      <h1>Comisiones</h1>
      <p className="sub">Consulta de liquidaciones y estado de pago {esInter ? 'de su agencia' : 'por intermediario y periodo'}. Los reclamos de comisiones llegan en la fase 2.</p>
      <FechaCorte carga={datos?.ultimaCarga} />
      <MensajeError msg={error} />
      {!datos ? <Cargando /> : (
        <>
          <Kpis items={[
            { valor: millones(datos.totales.total), etiqueta: 'Total liquidado (filtro)' },
            { valor: millones(datos.totales.pagada), etiqueta: 'Pagado' },
            { valor: millones(datos.totales.liquidada + datos.totales.enProceso), etiqueta: 'Liquidado / en proceso de pago', tono: 'warn' },
            { valor: millones(datos.totales.retenida), etiqueta: 'Retenido', tono: datos.totales.retenida ? 'bad' : undefined },
          ]} />
          <div className="card">
            <div className="filters">
              <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} aria-label="Periodo">
                <option value="">Todos los periodos</option>
                {datos.periodos.map((p) => <option key={p}>{p}</option>)}
              </select>
              <select value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado">
                <option value="">Todos los estados</option>
                {['Liquidada', 'En proceso', 'Pagada', 'Retenida'].map((p) => <option key={p}>{p}</option>)}
              </select>
              {!esInter && (
                <select value={intermediario} onChange={(e) => setInter(e.target.value)} aria-label="Intermediario">
                  <option value="">Todos los intermediarios</option>
                  {cat.intermediarios.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
                </select>
              )}
              <span className="muted" style={{ marginLeft: 'auto' }}>{datos.liquidaciones.length} registros · {dinero(datos.totales.total)}</span>
              <a className="btn sec sm" href={`/api/export/liquidaciones${filtro}`} style={{ textDecoration: 'none' }}>Exportar a Excel</a>
            </div>
            {datos.liquidaciones.length ? (
              <div className="tw">
                <table>
                  <thead><tr><th>Liquidación</th><th>Periodo</th>{!esInter && <th>Intermediario</th>}<th>Ramo</th><th>Póliza</th><th className="right">Prima recaudada</th><th className="right">%</th><th className="right">Comisión</th><th>Estado</th><th>Pago / motivo</th></tr></thead>
                  <tbody>
                    {datos.liquidaciones.map((l) => (
                      <tr key={l.id}>
                        <td className="nowrap"><b>{l.id}</b></td>
                        <td>{l.periodo}</td>
                        {!esInter && <td>{l.intermediario}</td>}
                        <td>{l.ramo}</td>
                        <td className="nowrap">{l.polizaNumero}</td>
                        <td className="right nowrap">{dinero(l.primaRecaudada)}</td>
                        <td className="right">{l.porcentaje} %</td>
                        <td className="right nowrap"><b>{dinero(l.valor)}</b></td>
                        <td><Pill>{l.estado}</Pill></td>
                        <td className="muted" style={{ fontSize: 12 }}>{l.fechaPago ? `Pagada ${fecha(l.fechaPago)}` : l.motivoRetencion ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">No hay liquidaciones con estos filtros.</div>}
          </div>
        </>
      )}
    </>
  );
}
