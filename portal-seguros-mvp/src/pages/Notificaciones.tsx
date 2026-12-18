import { Link } from 'react-router-dom';
import { api } from '../api';
import { Cargando, MensajeError, useDatos } from '../components/ui';
import { fechaHora } from '../formato';
import { useSesion } from '../sesion';

interface N {
  id: number;
  titulo: string;
  mensaje: string;
  enlace: string | null;
  leida: boolean;
  creadaEn: number;
  correo: string;
}

export default function Notificaciones() {
  const { refrescarContadores } = useSesion();
  const { datos, error, recargar } = useDatos(() => api.get<{ noLeidas: number; notificaciones: N[] }>('/api/notificaciones'), []);
  const leer = async (body: { ids?: number[]; todas?: boolean }) => {
    await api.post('/api/notificaciones/leer', body);
    recargar();
    refrescarContadores();
  };
  return (
    <>
      <h1>Notificaciones</h1>
      <p className="sub">Avisos de la plataforma. También se envían por correo cuando el buzón corporativo está configurado.</p>
      <MensajeError msg={error} />
      {!datos ? <Cargando /> : (
        <div className="card">
          <div className="toolbar">
            <span className="muted">{datos.noLeidas} sin leer</span>
            <span className="sp" />
            {datos.noLeidas > 0 && <button className="btn sec sm" onClick={() => leer({ todas: true })}>Marcar todas como leídas</button>}
          </div>
          {datos.notificaciones.length ? datos.notificaciones.map((n) => (
            <div key={n.id} className={`notif ${n.leida ? '' : 'nueva'}`}>
              <div style={{ flex: 1 }}>
                <div className="t">{n.leida ? '' : '● '}{n.titulo}</div>
                <div>{n.mensaje}</div>
                <div className="h">{fechaHora(n.creadaEn)} · correo: {n.correo}</div>
              </div>
              <div className="nowrap">
                {n.enlace && <Link className="btn sm" to={n.enlace} style={{ textDecoration: 'none' }} onClick={() => !n.leida && leer({ ids: [n.id] })}>Abrir</Link>}{' '}
                {!n.leida && <button className="btn sec sm" onClick={() => leer({ ids: [n.id] })}>Leída</button>}
              </div>
            </div>
          )) : <div className="empty">No tiene notificaciones.</div>}
        </div>
      )}
    </>
  );
}
