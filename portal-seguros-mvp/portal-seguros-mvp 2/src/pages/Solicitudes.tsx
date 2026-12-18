import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import TablaSolicitudes from '../components/TablaSolicitudes';
import { Cargando, MensajeError, Punto, useDatos } from '../components/ui';
import { useSesion } from '../sesion';
import type { SolicitudFila } from '../tipos';

const ESTADOS = ['En revisión', 'Devuelta', 'Enviada al core', 'Cerrada', 'Rechazada', 'Anulada'];

export default function Solicitudes() {
  const { yo, cat } = useSesion();
  const [sp, setSp] = useSearchParams();
  const f = Object.fromEntries(sp.entries());
  const filtro = qs(f);
  const { datos, error } = useDatos(() => api.get<SolicitudFila[]>(`/api/solicitudes${filtro}`), [filtro]);
  if (!yo || !cat) return null;
  const set = (k: string, v: string | boolean) => {
    const n = new URLSearchParams(sp);
    if (v === '' || v === false) n.delete(k);
    else n.set(k, String(v));
    setSp(n, { replace: true });
  };
  const sel = (k: string, opciones: { v: string; t: string }[], todos: string) => (
    <select value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} aria-label={todos}>
      <option value="">{todos}</option>
      {opciones.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
    </select>
  );
  const alcance = yo.portal === 'Intermediarios' ? 'Ve solo sus negocios.' : yo.portal === 'Oficinas' ? 'Ve los negocios de su oficina.' : 'Ve todo el país.';
  const sla = cat.parametros.sla;
  return (
    <>
      <h1>Solicitudes</h1>
      <p className="sub">Aprobaciones técnicas, cotizaciones, renovaciones y movimientos de póliza. {alcance}</p>
      <div className="card">
        <div className="filters">
          <input
            placeholder="Buscar radicado, tomador, NIT, póliza, intermediario…"
            defaultValue={f.q ?? ''}
            onKeyDown={(e) => e.key === 'Enter' && set('q', (e.target as HTMLInputElement).value)}
            onBlur={(e) => set('q', e.target.value)}
            style={{ minWidth: 280 }}
            aria-label="Buscar"
          />
          {sel('estado', ESTADOS.map((e) => ({ v: e, t: e })), 'Todos los estados')}
          {sel('tipo', cat.tiposMovimiento.map((e) => ({ v: e, t: e })), 'Todos los tipos')}
          {sel('ramo', cat.ramos.map((r) => ({ v: r.id, t: r.nombre })), 'Todos los ramos')}
          {yo.portal === 'Oficina Principal' && sel('oficina', cat.oficinas.map((o) => ({ v: o.id, t: o.nombre })), 'Todas las oficinas')}
          {yo.portal !== 'Intermediarios' && sel('intermediario', cat.intermediarios.map((o) => ({ v: o.id, t: o.nombre })), 'Todos los intermediarios')}
          {sel('nivel', [1, 2, 3, 4].map((n) => ({ v: String(n), t: `Nivel ${n}` })), 'Todos los niveles')}
          {sel('semaforo', [{ v: 'verde', t: 'Dentro del tiempo' }, { v: 'ambar', t: '≥ 75 % del tiempo' }, { v: 'rojo', t: 'Vencidas' }], 'Todo semáforo')}
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={f.miTurno === 'true'} onChange={(e) => set('miTurno', e.target.checked)} /> Solo las que requieren mi acción
          </label>
          <span className="muted" style={{ marginLeft: 'auto' }}>{datos ? `${datos.length} resultados` : ''}</span>
          <a className="btn sec sm" href={`/api/export/solicitudes${filtro}`} style={{ textDecoration: 'none' }}>Exportar a Excel</a>
        </div>
        <MensajeError msg={error} />
        {datos ? <TablaSolicitudes lista={datos} /> : <Cargando />}
      </div>
      <p className="muted" style={{ fontSize: 12 }}>
        <Punto c="verde" />Dentro del tiempo <span style={{ marginLeft: 10 }} />
        <Punto c="ambar" />≥ 75 % del tiempo <span style={{ marginLeft: 10 }} />
        <Punto c="rojo" />Vencida (SLA por nivel: {Object.entries(sla).map(([n, h]) => `N${n} ${h} h`).join(', ')})
      </p>
    </>
  );
}
