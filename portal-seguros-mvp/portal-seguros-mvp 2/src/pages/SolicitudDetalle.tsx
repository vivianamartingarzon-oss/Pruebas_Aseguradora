import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { EstadoSla } from '../../shared/dominio';
import { api, subirArchivo } from '../api';
import { Cargando, EstadoSolicitud, MensajeError, Semaforo, toast, useDatos } from '../components/ui';
import { dinero, fecha, fechaHora, tamano } from '../formato';
import { useSesion } from '../sesion';

interface Detalle {
  id: string;
  tipoMovimiento: string;
  ramo: string;
  producto: string | null;
  tipoNegocio: string;
  tomadorNombre: string;
  tomadorId: string;
  intermediario: string;
  oficina: string;
  valorAsegurado: number;
  primaEstimada: number;
  vigenciaDesde: string;
  vigenciaHasta: string;
  polizaNumero: string | null;
  polizaExpedida: string | null;
  descripcion: string;
  estado: string;
  resultado: string | null;
  condiciones: string | null;
  nivelRequerido: number;
  nivelActual: number;
  nivelPorDefecto: boolean;
  matrizVersionId: number | null;
  creadaEn: number;
  sla: EstadoSla;
  ruta: { nivel: number; nombre: string; decididoPor: string | null }[];
  eventos: { id: number; en: number; usuarioNombre: string; accion: string; comentario: string | null; nivel: number | null }[];
  adjuntos: { id: string; nombre: string; tamano: number; subidoEn: number; documento: string | null }[];
  permisos: { decidir: boolean; responder: boolean; cerrar: boolean; anular: boolean; comentar: boolean };
}

export default function SolicitudDetalle() {
  const { id } = useParams();
  const { cat, refrescarContadores } = useSesion();
  const { datos: s, error, recargar } = useDatos(() => api.get<Detalle>(`/api/solicitudes/${id}`), [id]);
  const [comentario, setComentario] = useState('');
  const [nota, setNota] = useState('');
  const [poliza, setPoliza] = useState('');
  const [archivos, setArchivos] = useState<File[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (error) return <MensajeError msg={error} />;
  if (!s || !cat) return <Cargando />;

  const accion = async (accion: string, extra: Record<string, unknown> = {}) => {
    setErr(null);
    const texto = accion === 'registrar_expedicion' ? comentario || 'Expedida en el core.' : comentario;
    if (!texto.trim()) {
      setErr('El comentario es obligatorio.');
      return;
    }
    setOcupado(true);
    try {
      const adjuntos = [];
      for (const a of archivos) adjuntos.push((await subirArchivo(a)).id);
      await api.post(`/api/solicitudes/${s.id}/acciones`, { accion, comentario: texto, adjuntos, ...extra });
      toast('Acción registrada. Se notificó a los involucrados.');
      setComentario('');
      setArchivos([]);
      recargar();
      refrescarContadores();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const comentar = async () => {
    if (!nota.trim()) return;
    try {
      await api.post(`/api/solicitudes/${s.id}/comentarios`, { comentario: nota });
      setNota('');
      recargar();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const tipoNegocio = cat.tiposNegocio.find((t) => t.id === s.tipoNegocio)?.nombre ?? s.tipoNegocio;
  const n = s.nivelActual;
  const claseNivel = (k: number) => {
    if (['Enviada al core', 'Cerrada'].includes(s.estado)) return 'done';
    if (s.estado === 'Rechazada') return k < n ? 'done' : k === n ? 'bad' : '';
    if (s.estado === 'Anulada') return k < n ? 'done' : '';
    return k < n ? 'done' : k === n ? 'cur' : '';
  };

  return (
    <>
      <p><Link to="/solicitudes">← Volver a solicitudes</Link></p>
      <div className="detalle-head">
        <h1>{s.id}</h1>
        <EstadoSolicitud estado={s.estado} resultado={s.resultado} />
      </div>
      <p className="sub">{s.tipoMovimiento} · {s.ramo}{s.producto ? ` · ${s.producto}` : ''} · radicada {fechaHora(s.creadaEn)}</p>

      <div className="card">
        <div className="info">
          <div><small>Tomador</small>{s.tomadorNombre}</div>
          <div><small>NIT / CC</small>{s.tomadorId}</div>
          <div><small>Intermediario</small>{s.intermediario}</div>
          <div><small>Oficina</small>{s.oficina}</div>
          <div><small>Tipo de negocio</small>{tipoNegocio}</div>
          <div><small>Valor asegurado</small>{dinero(s.valorAsegurado)}</div>
          <div><small>Prima estimada</small>{dinero(s.primaEstimada)}</div>
          <div><small>Vigencia</small>{fecha(s.vigenciaDesde)} – {fecha(s.vigenciaHasta)}</div>
          <div><small>Póliza</small>{s.polizaExpedida ?? s.polizaNumero ?? 'Nueva'}</div>
          <div><small>Nivel requerido (matriz v{s.matrizVersionId ?? '—'})</small>{s.nivelRequerido} · {cat.niveles[s.nivelRequerido as 1]}{s.nivelPorDefecto ? ' (por defecto)' : ''}</div>
          <div><small>Tiempo en nivel actual</small><Semaforo sla={s.sla} /></div>
        </div>
        <h2>Descripción / justificación</h2>
        <div className="pre">{s.descripcion}</div>
        {s.condiciones && (<><h2 style={{ marginTop: 14 }}>Condiciones de aprobación</h2><div className="note pre">{s.condiciones}</div></>)}
        <div style={{ marginTop: 12 }} className="muted">
          Adjuntos:{' '}
          {s.adjuntos.length ? s.adjuntos.map((a) => (
            <a key={a.id} className="pill p-gray" style={{ marginRight: 6, textDecoration: 'none' }} href={`/api/adjuntos/${a.id}`} title={a.documento ?? ''}>
              📎 {a.nombre} ({tamano(a.tamano)})
            </a>
          )) : 'ninguno'}
        </div>
      </div>

      <h2>Flujo de aprobación</h2>
      <div className="steps">
        {s.ruta.map((r) => {
          const c = claseNivel(r.nivel);
          return (
            <div key={r.nivel} className={`step ${c}`}>
              <div className="c">{c === 'done' ? '✓' : c === 'bad' ? '✕' : r.nivel}</div>
              <b>Nivel {r.nivel}</b><br />
              <span className="muted">{r.nombre}</span><br />
              <span className="muted">{r.decididoPor ?? ''}</span>
            </div>
          );
        })}
      </div>

      <MensajeError msg={err} />

      {s.permisos.decidir && (
        <div className="card" style={{ background: '#fafcfb' }}>
          <h2>Mi decisión · Nivel {n} ({cat.niveles[n as 1]})</h2>
          <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Comentario obligatorio: justificación, condiciones, ajustes requeridos…" aria-label="Comentario" />
          <div className="actions">
            <button className="btn" disabled={ocupado} onClick={() => accion('aprobar')}>{n < s.nivelRequerido ? `Aprobar y pasar a nivel ${n + 1}` : 'Aprobar'}</button>
            <button className="btn lime" disabled={ocupado} onClick={() => accion('aprobar_condiciones')}>Aprobar con condiciones</button>
            <button className="btn amb" disabled={ocupado} onClick={() => accion('devolver')}>Devolver para ajustes</button>
            {n < 4 && <button className="btn blu" disabled={ocupado} onClick={() => accion('escalar')}>Escalar a nivel {n + 1}</button>}
            <button className="btn red" disabled={ocupado} onClick={() => accion('rechazar')}>Rechazar</button>
          </div>
          <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>
            Al aprobar en un nivel inferior al requerido, la solicitud pasa automáticamente al siguiente nivel. Con la aprobación final queda "Enviada al core" para su expedición.
          </p>
        </div>
      )}

      {s.permisos.responder && (
        <div className="card" style={{ background: '#fffaf0' }}>
          <h2>Responder ajustes solicitados</h2>
          <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Describa los ajustes realizados…" aria-label="Respuesta" />
          <div style={{ margin: '8px 0' }}>
            <input type="file" multiple onChange={(e) => setArchivos([...(e.target.files ?? [])])} aria-label="Adjuntar documentos" />
          </div>
          <div className="actions">
            <button className="btn" disabled={ocupado} onClick={() => accion('reenviar')}>Reenviar a nivel {n}</button>
            {s.permisos.anular && <button className="btn red" disabled={ocupado} onClick={() => accion('anular')}>Anular solicitud</button>}
          </div>
        </div>
      )}

      {s.permisos.cerrar && (
        <div className="card" style={{ background: '#f3f9f3' }}>
          <h2>Registrar expedición en el core</h2>
          <p className="muted" style={{ marginTop: 0 }}>En el MVP la expedición se confirma manualmente con el número de póliza o movimiento del core.</p>
          <div className="form">
            <label className="f">Número de póliza o movimiento<input value={poliza} onChange={(e) => setPoliza(e.target.value)} placeholder="CU-11-123456" /></label>
            <label className="f">Comentario<input value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Expedida en el core" /></label>
          </div>
          <div className="actions"><button className="btn" disabled={ocupado || !poliza.trim()} onClick={() => accion('registrar_expedicion', { polizaExpedida: poliza })}>Cerrar solicitud</button></div>
        </div>
      )}

      {s.estado === 'En revisión' && !s.permisos.decidir && (
        <div className="note">En espera de decisión del nivel {n} ({cat.niveles[n as 1]}).</div>
      )}

      <h2>Trazabilidad</h2>
      <div className="tl">
        {s.eventos.map((e) => (
          <div className="e" key={e.id}>
            <div className="h">{fechaHora(e.en)} · <b>{e.usuarioNombre}</b>{e.nivel ? ` · Nivel ${e.nivel}` : ''}</div>
            <div className="m"><b>{e.accion}.</b> {e.comentario}</div>
          </div>
        ))}
      </div>
      {s.permisos.comentar && !s.permisos.decidir && !s.permisos.responder && (
        <div style={{ marginTop: 10 }}>
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Agregar un comentario a la trazabilidad (no cambia el estado)…" aria-label="Comentario" />
          <button className="btn sec sm" style={{ marginTop: 6 }} onClick={comentar}>Agregar comentario</button>
        </div>
      )}
    </>
  );
}
