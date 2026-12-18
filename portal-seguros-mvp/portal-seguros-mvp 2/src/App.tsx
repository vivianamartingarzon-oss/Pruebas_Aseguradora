import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Cargando, Toasts } from './components/ui';
import Admin from './pages/Admin';
import Comisiones from './pages/Comisiones';
import Login from './pages/Login';
import NuevaSolicitud from './pages/NuevaSolicitud';
import Notificaciones from './pages/Notificaciones';
import Renovaciones from './pages/Renovaciones';
import SolicitudDetalle from './pages/SolicitudDetalle';
import Solicitudes from './pages/Solicitudes';
import Tablero from './pages/Tablero';
import { MARCA } from './marca';
import { puedeCrear, useSesion, veAdmin } from './sesion';

export default function App() {
  const { yo, cat, cargando, contadores, salir } = useSesion();
  if (cargando && !yo) return <Cargando />;
  if (!yo || !cat)
    return (
      <>
        <Routes>
          <Route path="*" element={<Login />} />
        </Routes>
        <Toasts />
      </>
    );

  const enlaces = [
    { to: '/', t: 'Tablero', i: '▦', fin: true },
    { to: '/solicitudes', t: 'Solicitudes', i: '☰', badge: contadores.pendientes },
    ...(puedeCrear(yo) ? [{ to: '/nueva', t: 'Nueva solicitud', i: '＋' }] : []),
    { to: '/renovaciones', t: 'Renovaciones', i: '⟳' },
    { to: '/comisiones', t: 'Comisiones', i: '$' },
    { to: '/notificaciones', t: 'Notificaciones', i: '✉', badge: contadores.notificaciones },
    ...(veAdmin(yo) ? [{ to: '/admin', t: 'Administración', i: '⚙' }] : []),
  ];

  return (
    <>
      <header>
        <div className="logo" title="Reemplace por el logo oficial">
          LOGO
          <br />
          oficial
        </div>
        <div className="brand">
          <b>{MARCA.nombre}</b>
          <span>{MARCA.subtitulo}</span>
        </div>
        <div className="who">
          <span className="portal-tag">Portal {yo.portal}</span>
          <span>
            <span className="nombre">{yo.nombre}</span>
            <br />
            <span style={{ opacity: 0.8 }}>{yo.rolNombre}</span>
          </span>
          <NavLink to="/notificaciones" className="bell" aria-label="Notificaciones">
            🔔{contadores.notificaciones ? <span className="badge">{contadores.notificaciones}</span> : null}
          </NavLink>
          <button className="salir" onClick={salir}>
            Salir
          </button>
        </div>
      </header>
      <div className="layout">
        <nav aria-label="Menú principal">
          {enlaces.map((e) => (
            <NavLink key={e.to} to={e.to} end={e.fin} className={({ isActive }) => (isActive ? 'active' : '')}>
              <span>{e.i}</span>
              <span className="t">{e.t}</span>
              {e.badge ? <span className="badge">{e.badge}</span> : null}
            </NavLink>
          ))}
          <div className="sep" />
          <div className="foot">
            MVP · datos del datalake con fecha de corte {cat.ultimaCarga?.fechaCorte ?? 'sin carga'}.
          </div>
        </nav>
        <main>
          <Routes>
            <Route path="/" element={<Tablero />} />
            <Route path="/solicitudes" element={<Solicitudes />} />
            <Route path="/solicitudes/:id" element={<SolicitudDetalle />} />
            <Route path="/nueva" element={puedeCrear(yo) ? <NuevaSolicitud /> : <Navigate to="/" />} />
            <Route path="/renovaciones" element={<Renovaciones />} />
            <Route path="/comisiones" element={<Comisiones />} />
            <Route path="/notificaciones" element={<Notificaciones />} />
            <Route path="/admin" element={veAdmin(yo) ? <Admin /> : <Navigate to="/" />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
      <Toasts />
    </>
  );
}
