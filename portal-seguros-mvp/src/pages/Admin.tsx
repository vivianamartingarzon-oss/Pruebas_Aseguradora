import { useEffect, useState } from 'react';
import type { ReglaMatriz } from '../../shared/dominio';
import { ROLES, ROL_NOMBRE } from '../../shared/dominio';
import { api } from '../api';
import { Cargando, MensajeError, toast, useDatos } from '../components/ui';
import { dinero, fechaHora } from '../formato';
import { esAdmin, useSesion } from '../sesion';
import type { Carga } from '../tipos';

const PESTANAS = [
  ['matriz', 'Matriz de atribuciones'],
  ['parametros', 'SLA y alertas'],
  ['catalogos', 'Catálogos'],
  ['usuarios', 'Usuarios'],
  ['bitacora', 'Bitácora'],
  ['datalake', 'Datalake'],
] as const;

export default function Admin() {
  const [tab, setTab] = useState<(typeof PESTANAS)[number][0]>('matriz');
  const { yo } = useSesion();
  if (!yo) return null;
  return (
    <>
      <h1>Administración</h1>
      <p className="sub">{esAdmin(yo) ? 'Parámetros del negocio. Todo cambio queda en la bitácora.' : 'Modo consulta (auditoría): solo lectura.'}</p>
      <div className="tabs" role="tablist">
        {PESTANAS.map(([k, t]) => (
          <a key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</a>
        ))}
      </div>
      {tab === 'matriz' && <Matriz />}
      {tab === 'parametros' && <Parametros />}
      {tab === 'catalogos' && <Catalogos />}
      {tab === 'usuarios' && <Usuarios />}
      {tab === 'bitacora' && <Bitacora />}
      {tab === 'datalake' && <Datalake />}
    </>
  );
}

// ------------------------------------------------------------------ Matriz
type Fila = Omit<ReglaMatriz, 'valorMax' | 'tipoMovimiento' | 'tipoNegocio'> & { valorMax: number | null | ''; tipoMovimiento: string | null; tipoNegocio: string | null };
interface MatrizResp { versionId: number | null; reglas: ReglaMatriz[]; versiones: { id: number; creadaEn: number; creadaPor: string; nota: string; vigente: boolean }[] }

function Matriz() {
  const { yo, cat } = useSesion();
  const { datos, error, recargar } = useDatos(() => api.get<MatrizResp>('/api/admin/matriz'), []);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [nota, setNota] = useState('');
  const [sim, setSim] = useState<{ total: number; actual: Record<number, number>; propuesta: Record<number, number>; suben: number; bajan: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ramoFiltro, setRamoFiltro] = useState('');
  useEffect(() => {
    if (datos) setFilas([...datos.reglas].sort((a, b) => a.ramoId.localeCompare(b.ramoId) || a.nivel - b.nivel));
  }, [datos]);
  if (!yo || !cat) return null;
  const editable = esAdmin(yo);
  const upd = (i: number, k: keyof Fila, v: unknown) => { setFilas((f) => f.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setSim(null); };
  const cuerpo = () => ({ reglas: filas.map((f) => ({ ...f, valorMax: f.valorMax === '' ? null : f.valorMax })) });
  const simular = async () => { setErr(null); try { setSim(await api.post('/api/admin/matriz/simular', cuerpo())); } catch (e) { setErr((e as Error).message); } };
  const publicar = async () => {
    setErr(null);
    try {
      const r = await api.post<{ versionId: number }>('/api/admin/matriz', { ...cuerpo(), nota });
      toast(`Matriz versión ${r.versionId} publicada. Las solicitudes ya radicadas conservan su versión.`);
      setNota(''); setSim(null); recargar();
    } catch (e) { setErr((e as Error).message); }
  };
  const ramoNombre = (id: string) => cat.ramos.find((r) => r.id === id)?.nombre ?? id;
  if (error) return <MensajeError msg={error} />;
  if (!datos) return <Cargando />;
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <h2 style={{ margin: 0 }}>Reglas vigentes · versión {datos.versionId ?? '—'}</h2>
          <span className="sp" />
          <select value={ramoFiltro} onChange={(e) => setRamoFiltro(e.target.value)} aria-label="Filtrar ramo">
            <option value="">Todos los ramos</option>
            {cat.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Regla: ramo + tipo de movimiento + tipo de negocio + rango de valor asegurado (mínimo excluyente, máximo incluyente) → nivel. Si aplican varias, gana la de mayor nivel; si ninguna, nivel {cat.parametros.nivelPorDefecto} por defecto.
        </p>
        <div className="tw mtx">
          <table>
            <thead><tr><th>Ramo</th><th>Tipo de movimiento</th><th>Tipo de negocio</th><th className="right">Valor mayor a</th><th className="right">Hasta (vacío = sin tope)</th><th>Nivel</th>{editable && <th />}</tr></thead>
            <tbody>
              {filas.map((f, i) => (ramoFiltro && f.ramoId !== ramoFiltro ? null : (
                <tr key={i}>
                  <td>{editable ? <select value={f.ramoId} onChange={(e) => upd(i, 'ramoId', e.target.value)}>{cat.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select> : ramoNombre(f.ramoId)}</td>
                  <td>{editable ? <select value={f.tipoMovimiento ?? ''} onChange={(e) => upd(i, 'tipoMovimiento', e.target.value || null)}><option value="">Cualquiera</option>{cat.tiposMovimiento.map((t) => <option key={t}>{t}</option>)}</select> : f.tipoMovimiento ?? 'Cualquiera'}</td>
                  <td>{editable ? <select value={f.tipoNegocio ?? ''} onChange={(e) => upd(i, 'tipoNegocio', e.target.value || null)}><option value="">Cualquiera</option>{cat.tiposNegocio.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select> : cat.tiposNegocio.find((t) => t.id === f.tipoNegocio)?.nombre ?? 'Cualquiera'}</td>
                  <td className="num right">{editable ? <input type="number" min={0} value={f.valorMin} onChange={(e) => upd(i, 'valorMin', Number(e.target.value))} title={dinero(f.valorMin)} /> : dinero(f.valorMin)}</td>
                  <td className="num right">{editable ? <input type="number" min={0} value={f.valorMax ?? ''} onChange={(e) => upd(i, 'valorMax', e.target.value === '' ? '' : Number(e.target.value))} title={f.valorMax ? dinero(Number(f.valorMax)) : 'Sin tope'} /> : f.valorMax == null ? 'Sin tope' : dinero(Number(f.valorMax))}</td>
                  <td>{editable ? <select value={f.nivel} onChange={(e) => upd(i, 'nivel', Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} · {cat.niveles[n as 1]}</option>)}</select> : `${f.nivel} · ${cat.niveles[f.nivel]}`}</td>
                  {editable && <td><button className="btn sec sm" onClick={() => { setFilas((x) => x.filter((_, j) => j !== i)); setSim(null); }} aria-label="Eliminar regla">✕</button></td>}
                </tr>
              )))}
            </tbody>
          </table>
        </div>
        {editable && (
          <>
            <div className="actions">
              <button className="btn sec" onClick={() => { setFilas((x) => [...x, { ramoId: ramoFiltro || cat.ramos[0].id, tipoMovimiento: null, tipoNegocio: null, valorMin: 0, valorMax: '', nivel: 1 }]); setSim(null); }}>+ Agregar regla</button>
              <button className="btn blu" onClick={simular}>Vista previa del impacto</button>
            </div>
            {sim && (
              <div className="req-box">
                Sobre <b>{sim.total}</b> solicitudes de los últimos 90 días: <b>{sim.suben}</b> subirían de nivel y <b>{sim.bajan}</b> bajarían.<br />
                <span className="muted">Distribución por nivel (actual → propuesta): {[1, 2, 3, 4].map((n) => `N${n}: ${sim.actual[n]} → ${sim.propuesta[n]}`).join(' · ')}</span>
              </div>
            )}
            <div className="form" style={{ marginTop: 10 }}>
              <label className="f">Nota de la versión (obligatoria)<input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: Ajuste de topes de Cumplimiento según comité técnico" /></label>
            </div>
            <MensajeError msg={err} />
            <div className="actions"><button className="btn" disabled={!nota.trim()} onClick={publicar}>Publicar nueva versión</button></div>
          </>
        )}
      </div>
      <div className="card">
        <h2>Historial de versiones</h2>
        <table><thead><tr><th>Versión</th><th>Fecha</th><th>Por</th><th>Nota</th><th /></tr></thead>
          <tbody>{datos.versiones.map((v) => <tr key={v.id}><td>{v.id}</td><td>{fechaHora(v.creadaEn)}</td><td>{v.creadaPor}</td><td>{v.nota}</td><td>{v.vigente ? <span className="pill p-ok">Vigente</span> : ''}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

// -------------------------------------------------------------- Parámetros
function Parametros() {
  const { yo, cat, recargar } = useSesion();
  const [p, setP] = useState(cat?.parametros);
  const [err, setErr] = useState<string | null>(null);
  if (!yo || !cat || !p) return null;
  const ed = esAdmin(yo);
  const guardar = async () => {
    setErr(null);
    try { await api.put('/api/admin/parametros', p); toast('Parámetros guardados.'); await recargar(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="card">
      <h2>SLA por nivel (horas)</h2>
      <div className="form">
        {([1, 2, 3, 4] as const).map((n) => (
          <label key={n} className="f">Nivel {n} · {cat.niveles[n]}<input type="number" min={1} disabled={!ed} value={p.sla[n]} onChange={(e) => setP({ ...p, sla: { ...p.sla, [n]: Number(e.target.value) } })} /></label>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 12 }}>Al 75 % del SLA se envía recordatorio; al vencer, la solicitud se escala automáticamente al siguiente nivel (revisión cada 15 minutos). [SUPUESTO] Horas calendario; validar si deben ser hábiles.</p>
      <h2 style={{ marginTop: 18 }}>Renovaciones y adjuntos</h2>
      <div className="form">
        <label className="f">Días de alerta de renovación (separados por coma)<input disabled={!ed} value={p.alertasRenovacion.join(', ')} onChange={(e) => setP({ ...p, alertasRenovacion: e.target.value.split(',').map((x) => Number(x.trim())).filter(Boolean) })} /></label>
        <label className="f">Ventana de la vista de renovaciones (días)<input type="number" disabled={!ed} value={p.ventanaRenovacionDias} onChange={(e) => setP({ ...p, ventanaRenovacionDias: Number(e.target.value) })} /></label>
        <label className="f">Nivel por defecto sin regla aplicable<select disabled={!ed} value={p.nivelPorDefecto} onChange={(e) => setP({ ...p, nivelPorDefecto: Number(e.target.value) as 1 })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="f">Tamaño máximo por adjunto (MB, máx. 5)<input type="number" min={1} max={5} disabled={!ed} value={p.adjuntoMaxMb} onChange={(e) => setP({ ...p, adjuntoMaxMb: Number(e.target.value) })} /></label>
      </div>
      <MensajeError msg={err} />
      {ed && <div className="actions"><button className="btn" onClick={guardar}>Guardar parámetros</button></div>}
    </div>
  );
}

// --------------------------------------------------------------- Catálogos
const CATS = {
  ramos: { t: 'Ramos', campos: [['nombre', 'Nombre'], ['activo', 'Activo']] },
  productos: { t: 'Productos', campos: [['nombre', 'Nombre'], ['ramoId', 'Ramo'], ['activo', 'Activo']] },
  oficinas: { t: 'Oficinas', campos: [['nombre', 'Nombre'], ['codigo', 'Código'], ['activa', 'Activa']] },
  tiposNegocio: { t: 'Tipos de negocio', campos: [['nombre', 'Nombre'], ['activo', 'Activo']] },
  documentosRequeridos: { t: 'Documentos requeridos', campos: [['nombre', 'Nombre'], ['ramoId', 'Ramo'], ['tipoMovimiento', 'Tipo de movimiento'], ['obligatorio', 'Obligatorio'], ['activo', 'Activo']] },
} as const;
type ClaveCat = keyof typeof CATS;

function Catalogos() {
  const { yo, cat, recargar } = useSesion();
  const [c, setC] = useState<ClaveCat>('ramos');
  const [nuevo, setNuevo] = useState<Record<string, unknown>>({});
  const [err, setErr] = useState<string | null>(null);
  if (!yo || !cat) return null;
  const ed = esAdmin(yo);
  const filas = cat[c] as unknown as Record<string, unknown>[];
  const guardar = async (fila: Record<string, unknown>) => {
    setErr(null);
    try { await api.put(`/api/admin/catalogos/${c}`, fila); toast('Catálogo actualizado.'); setNuevo({}); await recargar(); } catch (e) { setErr((e as Error).message); }
  };
  const campo = (k: string, fila: Record<string, unknown>, onCambio: (v: unknown) => void) => {
    const v = fila[k];
    if (k === 'activo' || k === 'activa' || k === 'obligatorio') return <input type="checkbox" disabled={!ed} checked={v !== false} onChange={(e) => onCambio(e.target.checked)} />;
    if (k === 'ramoId') return <select disabled={!ed} value={String(v ?? '')} onChange={(e) => onCambio(e.target.value || null)}><option value="">{c === 'documentosRequeridos' ? 'Todos' : 'Seleccione…'}</option>{cat.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select>;
    if (k === 'tipoMovimiento') return <select disabled={!ed} value={String(v ?? '')} onChange={(e) => onCambio(e.target.value || null)}><option value="">Todos</option>{cat.tiposMovimiento.map((t) => <option key={t}>{t}</option>)}</select>;
    return <input disabled={!ed} value={String(v ?? '')} onChange={(e) => onCambio(e.target.value)} />;
  };
  return (
    <div className="card">
      <div className="toolbar">
        {(Object.keys(CATS) as ClaveCat[]).map((k) => <button key={k} className={`btn sm ${c === k ? '' : 'sec'}`} onClick={() => { setC(k); setNuevo({}); }}>{CATS[k].t}</button>)}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>Desactive en lugar de borrar para conservar la trazabilidad. Oficinas e intermediarios también se actualizan con la sincronización del datalake.</p>
      <MensajeError msg={err} />
      <div className="tw mtx">
        <table>
          <thead><tr><th>Código</th>{CATS[c].campos.map(([, t]) => <th key={t}>{t}</th>)}{ed && <th />}</tr></thead>
          <tbody>
            {filas.map((f) => <FilaCatalogo key={String(f.id)} fila={f} campos={CATS[c].campos.map(([k]) => k)} campo={campo} ed={ed} guardar={guardar} />)}
            {ed && (
              <tr>
                <td><input placeholder="Código nuevo" value={String(nuevo.id ?? '')} onChange={(e) => setNuevo({ ...nuevo, id: e.target.value })} /></td>
                {CATS[c].campos.map(([k]) => <td key={k}>{campo(k, nuevo, (v) => setNuevo({ ...nuevo, [k]: v }))}</td>)}
                <td><button className="btn sm" onClick={() => guardar({ activo: true, activa: true, obligatorio: true, ...nuevo })}>Agregar</button></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilaCatalogo({ fila, campos, campo, ed, guardar }: { fila: Record<string, unknown>; campos: readonly string[]; campo: (k: string, f: Record<string, unknown>, cb: (v: unknown) => void) => React.ReactNode; ed: boolean; guardar: (f: Record<string, unknown>) => void }) {
  const [f, setF] = useState(fila);
  useEffect(() => setF(fila), [fila]);
  const cambiado = JSON.stringify(f) !== JSON.stringify(fila);
  return (
    <tr>
      <td><b>{String(f.id)}</b></td>
      {campos.map((k) => <td key={k}>{campo(k, f, (v) => setF({ ...f, [k]: v }))}</td>)}
      {ed && <td>{cambiado && <button className="btn sm" onClick={() => guardar(Object.fromEntries(['id', ...campos].map((k) => [k, f[k]])))}>Guardar</button>}</td>}
    </tr>
  );
}

// ---------------------------------------------------------------- Usuarios
interface U { id: string; email: string; nombre: string; rol: string; oficinaId: string | null; intermediarioId: string | null; ramos: string[]; activo: boolean }
function Usuarios() {
  const { yo, cat } = useSesion();
  const { datos, error, recargar } = useDatos(() => api.get<U[]>('/api/admin/usuarios'), []);
  const [edit, setEdit] = useState<Partial<U> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!yo || !cat) return null;
  const ed = esAdmin(yo);
  const guardar = async () => {
    setErr(null);
    try { await api.put('/api/admin/usuarios', edit); toast('Usuario guardado.'); setEdit(null); recargar(); } catch (e) { setErr((e as Error).message); }
  };
  const nombreDe = (u: U) => u.oficinaId ? cat.oficinas.find((o) => o.id === u.oficinaId)?.nombre : u.intermediarioId ? cat.intermediarios.find((i) => i.id === u.intermediarioId)?.nombre ?? u.intermediarioId : '';
  return (
    <div className="card">
      <MensajeError msg={error} />
      {ed && <div className="toolbar"><span className="sp" /><button className="btn sm" onClick={() => setEdit({ activo: true, ramos: [], rol: 'intermediario' })}>+ Nuevo usuario</button></div>}
      {edit && (
        <div className="card" style={{ background: '#fafcfb' }}>
          <h2>{edit.id ? 'Editar usuario' : 'Nuevo usuario'}</h2>
          <div className="form">
            <label className="f">Nombre<input value={edit.nombre ?? ''} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} /></label>
            <label className="f">Correo (el mismo del proveedor de identidad)<input type="email" value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
            <label className="f">Rol<select value={edit.rol} onChange={(e) => setEdit({ ...edit, rol: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{ROL_NOMBRE[r]}</option>)}</select></label>
            {edit.rol === 'intermediario' ? (
              <label className="f">Intermediario<select value={edit.intermediarioId ?? ''} onChange={(e) => setEdit({ ...edit, intermediarioId: e.target.value })}><option value="">Seleccione…</option>{cat.intermediarios.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}</select></label>
            ) : (
              <label className="f">Oficina<select value={edit.oficinaId ?? ''} onChange={(e) => setEdit({ ...edit, oficinaId: e.target.value })}><option value="">(Oficina Principal)</option>{cat.oficinas.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
            )}
            {['tecnico_ramo', 'gerente_tecnico', 'vicepresidencia'].includes(edit.rol ?? '') && (
              <fieldset className="f" style={{ border: '1px solid var(--bd)', borderRadius: 6 }}>
                <legend>Ramos asignados (ninguno = todos)</legend>
                {cat.ramos.map((r) => (
                  <label key={r.id} style={{ display: 'inline-flex', gap: 4, marginRight: 10, fontWeight: 400 }}>
                    <input type="checkbox" checked={edit.ramos?.includes(r.id) ?? false} onChange={(e) => setEdit({ ...edit, ramos: e.target.checked ? [...(edit.ramos ?? []), r.id] : (edit.ramos ?? []).filter((x) => x !== r.id) })} />{r.nombre}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="f" style={{ flexDirection: 'row', alignItems: 'center' }}><input type="checkbox" checked={edit.activo !== false} onChange={(e) => setEdit({ ...edit, activo: e.target.checked })} /> Activo</label>
          </div>
          <MensajeError msg={err} />
          <div className="actions"><button className="btn" onClick={guardar}>Guardar</button><button className="btn sec" onClick={() => setEdit(null)}>Cancelar</button></div>
        </div>
      )}
      {!datos ? <Cargando /> : (
        <div className="tw">
          <table>
            <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Oficina / intermediario</th><th>Ramos</th><th>Estado</th>{ed && <th />}</tr></thead>
            <tbody>{datos.map((u) => (
              <tr key={u.id}>
                <td>{u.nombre}</td><td>{u.email}</td><td>{ROL_NOMBRE[u.rol as keyof typeof ROL_NOMBRE]}</td><td>{nombreDe(u)}</td>
                <td>{u.ramos.join(', ')}</td><td><span className={`pill ${u.activo ? 'p-ok' : 'p-gray'}`}>{u.activo ? 'Activo' : 'Inactivo'}</span></td>
                {ed && <td><button className="btn sec sm" onClick={() => setEdit(u)}>Editar</button></td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Bitácora
interface B { id: number; en: number; usuarioNombre: string; ip: string | null; entidad: string; entidadId: string | null; accion: string; antes: unknown; despues: unknown }
function Bitacora() {
  const [entidad, setEntidad] = useState('');
  const { datos, error } = useDatos(() => api.get<B[]>(`/api/admin/bitacora${entidad ? `?entidad=${entidad}` : ''}`), [entidad]);
  return (
    <div className="card">
      <div className="toolbar">
        <select value={entidad} onChange={(e) => setEntidad(e.target.value)} aria-label="Entidad">
          <option value="">Todas las entidades</option>
          {['solicitud', 'matriz', 'parametros', 'catalogo', 'usuario'].map((x) => <option key={x}>{x}</option>)}
        </select>
        <span className="muted">Registro inmutable de acciones y cambios de parámetros (últimos 300).</span>
      </div>
      <MensajeError msg={error} />
      {!datos ? <Cargando /> : (
        <div className="tw"><table>
          <thead><tr><th>Fecha</th><th>Usuario</th><th>IP</th><th>Entidad</th><th>Acción</th><th>Antes</th><th>Después</th></tr></thead>
          <tbody>{datos.map((b) => (
            <tr key={b.id}>
              <td className="nowrap">{fechaHora(b.en)}</td><td>{b.usuarioNombre}</td><td>{b.ip ?? ''}</td><td>{b.entidad} {b.entidadId}</td><td>{b.accion}</td>
              <td><div className="json">{b.antes ? JSON.stringify(b.antes).slice(0, 300) : ''}</div></td>
              <td><div className="json">{b.despues ? JSON.stringify(b.despues).slice(0, 300) : ''}</div></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Datalake
function Datalake() {
  const { yo } = useSesion();
  const { datos, error, recargar } = useDatos(() => api.get<Carga[]>('/api/admin/cargas'), []);
  const [err, setErr] = useState<string | null>(null);
  if (!yo) return null;
  const sincronizar = async () => {
    setErr(null);
    try { await api.post('/api/admin/cargas'); toast('Sincronización iniciada en segundo plano.'); setTimeout(recargar, 3000); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="card">
      <div className="toolbar">
        <h2 style={{ margin: 0 }}>Cargas del datalake</h2><span className="sp" />
        {esAdmin(yo) && <button className="btn sm" onClick={sincronizar}>Sincronizar ahora</button>}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>La copia de lectura (pólizas, intermediarios, oficinas y liquidaciones) se actualiza a diario a las 5:00 a. m. con una Background Function.</p>
      <MensajeError msg={error ?? err} />
      {!datos ? <Cargando /> : (
        <table><thead><tr><th>#</th><th>Inicio</th><th>Fin</th><th>Estado</th><th>Fecha de corte</th><th>Detalle</th></tr></thead>
          <tbody>{datos.map((c) => <tr key={c.id}><td>{c.id}</td><td>{fechaHora(c.inicio)}</td><td>{c.fin ? fechaHora(c.fin) : ''}</td><td><span className={`pill ${c.estado === 'Exitosa' ? 'p-ok' : c.estado === 'Fallida' ? 'p-no' : 'p-rev'}`}>{c.estado}</span></td><td>{c.fechaCorte}</td><td className="json">{c.detalle}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}
