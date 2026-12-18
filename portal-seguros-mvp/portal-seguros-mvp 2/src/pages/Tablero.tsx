import { Link } from 'react-router-dom';
import { api } from '../api';
import TablaSolicitudes from '../components/TablaSolicitudes';
import { Barras, Cargando, Kpis, MensajeError, useDatos } from '../components/ui';
import { dinero } from '../formato';
import { useSesion } from '../sesion';
import type { SolicitudFila } from '../tipos';

interface DatosTablero {
  kpis: { valor: number; etiqueta: string; tono?: string }[];
  porEstado: Record<string, number>;
  porRamo: Record<string, number>;
  porNivel: Record<string, number>;
  porOficina: Record<string, number> | null;
  porSemaforo: Record<string, number>;
}

export default function Tablero() {
  const { yo, cat } = useSesion();
  const t = useDatos(() => api.get<DatosTablero>('/api/tablero'), []);
  const lista = useDatos(() => api.get<SolicitudFila[]>('/api/solicitudes?miTurno=true'), []);
  const enTramite = useDatos(() => api.get<SolicitudFila[]>('/api/solicitudes?estado=En revisión'), []);
  if (!yo || !cat) return null;
  const atencion = lista.datos?.length ? lista.datos : enTramite.datos ?? [];
  const ramos = yo.ramos.map((r) => cat.ramos.find((x) => x.id === r)?.nombre ?? r).join(', ');
  const oficina = cat.oficinas.find((o) => o.id === yo.oficinaId)?.nombre;
  return (
    <>
      <h1>Hola, {yo.nombre.split(' ')[0]}</h1>
      <p className="sub">
        {yo.rolNombre}
        {oficina ? ` · Oficina ${oficina}` : ''}
        {ramos ? ` · Ramos: ${ramos}` : ''}
      </p>
      <MensajeError msg={t.error} />
      {!t.datos ? (
        <Cargando />
      ) : (
        <>
          <Kpis items={t.datos.kpis.map((k) => ({ ...k, valor: k.etiqueta.includes('COP') ? dinero(k.valor) : k.valor }))} />
          <div className="card">
            <h2>{lista.datos?.length ? (yo.portal === 'Intermediarios' ? 'Requieren mi acción' : 'Requieren mi aprobación') : 'Solicitudes en trámite'}</h2>
            <TablaSolicitudes lista={atencion.slice(0, 8)} compacta />
            <div style={{ marginTop: 10 }}>
              <Link className="btn sec sm" to="/solicitudes" style={{ textDecoration: 'none' }}>Ver todas las solicitudes</Link>
            </div>
          </div>
          <div className="grid2">
            <div className="card"><h2>Solicitudes por estado</h2><Barras datos={t.datos.porEstado} /></div>
            <div className="card"><h2>En trámite por semáforo de SLA</h2><Barras datos={t.datos.porSemaforo} /></div>
            <div className="card"><h2>En trámite por nivel de aprobación</h2><Barras datos={t.datos.porNivel} /></div>
            <div className="card"><h2>En trámite por ramo</h2><Barras datos={t.datos.porRamo} /></div>
            {t.datos.porOficina && <div className="card"><h2>En trámite por oficina (nacional)</h2><Barras datos={t.datos.porOficina} /></div>}
          </div>
        </>
      )}
    </>
  );
}
