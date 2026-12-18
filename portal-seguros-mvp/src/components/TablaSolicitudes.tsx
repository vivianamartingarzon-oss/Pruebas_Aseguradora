import { useNavigate } from 'react-router-dom';
import { millones } from '../formato';
import type { SolicitudFila } from '../tipos';
import { EstadoSolicitud, Semaforo } from './ui';

export default function TablaSolicitudes({ lista, compacta }: { lista: SolicitudFila[]; compacta?: boolean }) {
  const nav = useNavigate();
  if (!lista.length) return <div className="empty">No hay solicitudes para mostrar.</div>;
  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            <th>Radicado</th>
            <th>Tipo</th>
            <th>Ramo</th>
            <th>Tomador</th>
            {!compacta && <th>Oficina · Intermediario</th>}
            <th className="right">Valor aseg.</th>
            <th>Nivel</th>
            <th>Estado</th>
            <th>Tiempo</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((s) => (
            <tr key={s.id} className="click" onClick={() => nav(`/solicitudes/${s.id}`)}>
              <td className="nowrap">
                <a href={`/solicitudes/${s.id}`} onClick={(e) => e.preventDefault()}><b>{s.id}</b></a>
                {s.miTurno && (<><br /><span className="pill p-dev">Mi turno</span></>)}
              </td>
              <td>{s.tipoMovimiento}</td>
              <td>{s.ramo}</td>
              <td>{s.tomadorNombre}</td>
              {!compacta && (
                <td>
                  <b>{s.oficina}</b>
                  <br />
                  <span className="muted" style={{ fontSize: 12 }}>{s.intermediario}</span>
                </td>
              )}
              <td className="right nowrap">{millones(s.valorAsegurado)}</td>
              <td className="nowrap">{s.estado === 'En revisión' || s.estado === 'Devuelta' ? `${s.nivelActual} de ${s.nivelRequerido}` : s.nivelRequerido}</td>
              <td><EstadoSolicitud estado={s.estado} resultado={s.resultado} /></td>
              <td><Semaforo sla={s.sla} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
