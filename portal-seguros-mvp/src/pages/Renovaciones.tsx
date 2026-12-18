import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { Cargando, FechaCorte, Kpis, MensajeError, Pill, Punto, useDatos } from '../components/ui';
import { dinero, fecha, millones } from '../formato';
import { puedeCrear, useSesion } from '../sesion';
import type { Carga } from '../tipos';

interface Pol {
  numero: string;
  ramo: string;
  tomadorNombre: string;
  oficina: string;
  intermediario: string;
  valorAsegurado: number;
  prima: number;
  vigenciaHasta: string;
  dias: number;
  estado: string;
  solicitudId: string | null;
}

export default function Renovaciones() {
  const { yo } = useSesion();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [ventana, setVentana] = useState('');
  const [estado, setEstado] = useState('');
  const filtro = qs({ ventana, estado });
  const { datos, error } = useDatos(() => api.get<{ alertas: number[]; ventana: number; polizas: Pol[]; ultimaCarga: Carga | null }>(`/api/renovaciones${filtro}`), [filtro]);
  if (!yo) return null;
  const resaltar = sp.get('poliza');
  const al = datos?.alertas ?? [60, 30, 15];
  const [a0, a1, a2] = [...al].sort((a, b) => b - a);
  const sinGestion = (x: number) => (datos?.polizas ?? []).filter((p) => p.dias >= 0 && p.dias <= x && p.estado === 'Pendiente').length;
  const sem = (d: number): ['rojo' | 'ambar' | 'verde' | 'na', string] =>
    d < 0 ? ['rojo', 'Vencida'] : d <= (a2 ?? 15) ? ['rojo', `${d} días`] : d <= (a1 ?? 30) ? ['ambar', `${d} días`] : d <= a0 ? ['verde', `${d} días`] : ['na', `${d} días`];

  return (
    <>
      <h1>Renovaciones</h1>
      <p className="sub">Pólizas próximas a vencer. Alertas automáticas a {al.join(', ')} días por correo y en el portal.</p>
      <FechaCorte carga={datos?.ultimaCarga} />
      <MensajeError msg={error} />
      {!datos ? <Cargando /> : (
        <>
          <Kpis items={[
            ...(a2 ? [{ valor: sinGestion(a2), etiqueta: `Sin gestionar ≤ ${a2} días`, tono: 'bad' }] : []),
            ...(a1 ? [{ valor: sinGestion(a1), etiqueta: `Sin gestionar ≤ ${a1} días`, tono: 'warn' }] : []),
            { valor: sinGestion(a0), etiqueta: `Sin gestionar ≤ ${a0} días` },
            { valor: datos.polizas.filter((p) => p.estado === 'En trámite').length, etiqueta: 'Renovaciones en trámite' },
          ]} />
          <div className="card">
            <div className="filters">
              <select value={ventana} onChange={(e) => setVentana(e.target.value)} aria-label="Ventana">
                <option value="">Próximos {datos.ventana} días</option>
                {al.map((x) => <option key={x} value={x}>Vencen en ≤ {x} días</option>)}
              </select>
              <select value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado">
                <option value="">Todos los estados</option>
                {['Pendiente', 'En trámite', 'Renovada', 'No renovada'].map((x) => <option key={x}>{x}</option>)}
              </select>
              <span className="muted" style={{ marginLeft: 'auto' }}>{datos.polizas.length} pólizas</span>
              <a className="btn sec sm" href={`/api/export/renovaciones${filtro}`} style={{ textDecoration: 'none' }}>Exportar a Excel</a>
            </div>
            {datos.polizas.length ? (
              <div className="tw">
                <table>
                  <thead><tr><th>Póliza</th><th>Ramo</th><th>Tomador</th><th>Oficina</th><th>Intermediario</th><th className="right">Valor asegurado</th><th className="right">Prima</th><th>Vence</th><th>Faltan</th><th>Estado</th><th /></tr></thead>
                  <tbody>
                    {datos.polizas.map((p) => {
                      const [c, t] = sem(p.dias);
                      return (
                        <tr key={p.numero} style={resaltar === p.numero ? { outline: '2px solid var(--y)' } : undefined}>
                          <td className="nowrap"><b>{p.numero}</b></td>
                          <td>{p.ramo}</td>
                          <td>{p.tomadorNombre}</td>
                          <td>{p.oficina}</td>
                          <td>{p.intermediario}</td>
                          <td className="right nowrap">{millones(p.valorAsegurado)}</td>
                          <td className="right nowrap">{dinero(p.prima)}</td>
                          <td className="nowrap">{fecha(p.vigenciaHasta)}</td>
                          <td className="nowrap"><Punto c={c} />{t}</td>
                          <td><Pill>{p.estado}</Pill></td>
                          <td className="nowrap">
                            {p.estado === 'Pendiente' && puedeCrear(yo) ? (
                              <button className="btn sm" onClick={() => nav(`/nueva?poliza=${encodeURIComponent(p.numero)}&tipo=Renovación`)}>Iniciar renovación</button>
                            ) : p.solicitudId ? (
                              <Link className="btn sec sm" to={`/solicitudes/${p.solicitudId}`} style={{ textDecoration: 'none' }}>Ver {p.solicitudId}</Link>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">No hay pólizas con estos filtros.</div>}
          </div>
        </>
      )}
    </>
  );
}
