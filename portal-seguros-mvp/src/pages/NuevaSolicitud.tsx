import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs, subirArchivo } from '../api';
import { MensajeError, toast } from '../components/ui';
import { dinero } from '../formato';
import { useSesion } from '../sesion';

interface Evaluacion {
  nivel: number;
  porDefecto: boolean;
  versionId: number | null;
  ruta: { nivel: number; nombre: string; sla: number }[];
  slaTotal: number;
}

const manana = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10);

export default function NuevaSolicitud() {
  const { yo, cat, refrescarContadores } = useSesion();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [f, setF] = useState({
    tipoMovimiento: 'Expedición',
    ramoId: cat?.ramos[0]?.id ?? '',
    productoId: '',
    tipoNegocio: 'NUEVO',
    oficinaId: yo?.oficinaId ?? '',
    intermediarioId: yo?.intermediarioId ?? '',
    tomadorNombre: '',
    tomadorId: '',
    polizaNumero: '',
    valorAsegurado: '',
    primaEstimada: '',
    vigenciaDesde: manana(),
    vigenciaHasta: '',
    descripcion: '',
  });
  const [docs, setDocs] = useState<Record<string, File | null>>({});
  const [extra, setExtra] = useState<File[]>([]);
  const [ev, setEv] = useState<Evaluacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  // Precarga desde póliza (RF-05 / RF-42)
  const precargar = async (numero: string, tipo?: string) => {
    if (!numero.trim()) return;
    try {
      const p = await api.get<{ numero: string; ramoId: string; productoId: string | null; tomadorNombre: string; tomadorId: string; intermediarioId: string | null; oficinaId: string; valorAsegurado: number; prima: number; vigenciaHasta: string; fechaCorte: string | null }>(
        `/api/polizas/${encodeURIComponent(numero.trim())}`,
      );
      setF((x) => ({
        ...x,
        tipoMovimiento: tipo ?? x.tipoMovimiento,
        tipoNegocio: tipo === 'Renovación' ? 'RENOVACION' : x.tipoNegocio,
        polizaNumero: p.numero,
        ramoId: p.ramoId,
        productoId: p.productoId ?? '',
        tomadorNombre: p.tomadorNombre,
        tomadorId: p.tomadorId,
        intermediarioId: p.intermediarioId ?? '',
        oficinaId: p.oficinaId,
        valorAsegurado: String(p.valorAsegurado),
        primaEstimada: String(p.prima),
        vigenciaDesde: tipo === 'Renovación' ? p.vigenciaHasta : x.vigenciaDesde,
        descripcion: x.descripcion || (tipo === 'Renovación' ? `Renovación de la póliza ${p.numero}. ` : ''),
      }));
      setAviso(`Datos precargados de la póliza ${p.numero} (datalake, corte ${p.fechaCorte ?? 's/f'}).`);
    } catch (e) {
      setAviso((e as Error).message);
    }
  };

  useEffect(() => {
    const p = sp.get('poliza');
    if (p) precargar(p, sp.get('tipo') ?? 'Renovación');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nivel requerido en vivo (RF-04)
  useEffect(() => {
    const valor = Number(f.valorAsegurado);
    if (!f.ramoId || !valor) {
      setEv(null);
      return;
    }
    const t = setTimeout(() => {
      api
        .get<Evaluacion>(`/api/solicitudes/evaluar${qs({ ramoId: f.ramoId, tipoMovimiento: f.tipoMovimiento, tipoNegocio: f.tipoNegocio, valorAsegurado: valor })}`)
        .then(setEv)
        .catch(() => setEv(null));
    }, 250);
    return () => clearTimeout(t);
  }, [f.ramoId, f.tipoMovimiento, f.tipoNegocio, f.valorAsegurado]);

  const requeridos = useMemo(
    () => (cat?.documentosRequeridos ?? []).filter((d) => d.activo && (!d.ramoId || d.ramoId === f.ramoId) && (!d.tipoMovimiento || d.tipoMovimiento === f.tipoMovimiento)),
    [cat, f.ramoId, f.tipoMovimiento],
  );

  if (!yo || !cat) return null;
  const conPoliza = cat.tiposConPoliza.includes(f.tipoMovimiento);
  const oficinas = yo.oficinaId ? cat.oficinas.filter((o) => o.id === yo.oficinaId) : cat.oficinas.filter((o) => o.activa);
  const oficinaSel = f.oficinaId || (yo.intermediarioId ? cat.intermediarios.find((i) => i.id === yo.intermediarioId)?.oficinaId : '') || '';
  const inters = cat.intermediarios.filter((i) => i.activo && (!oficinaSel || i.oficinaId === oficinaSel));
  const maxMb = cat.parametros.adjuntoMaxMb;

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const faltan = requeridos.filter((d) => d.obligatorio && !docs[d.id]);
    if (faltan.length) return setError(`Adjunte: ${faltan.map((d) => d.nombre).join(', ')}.`);
    const grandes = [...Object.values(docs), ...extra].filter((a): a is File => !!a && a.size > maxMb * 1048576);
    if (grandes.length) return setError(`Estos archivos superan ${maxMb} MB: ${grandes.map((a) => a.name).join(', ')}.`);
    setEnviando(true);
    try {
      const adjuntos: { id: string; documentoRequeridoId: string | null }[] = [];
      for (const [docId, a] of Object.entries(docs)) if (a && requeridos.some((d) => d.id === docId)) adjuntos.push({ id: (await subirArchivo(a)).id, documentoRequeridoId: docId });
      for (const a of extra) adjuntos.push({ id: (await subirArchivo(a)).id, documentoRequeridoId: null });
      const r = await api.post<{ id: string; nivelRequerido: number }>('/api/solicitudes', {
        ...f,
        oficinaId: oficinaSel,
        productoId: f.productoId || null,
        intermediarioId: f.intermediarioId || null,
        polizaNumero: conPoliza || f.polizaNumero ? f.polizaNumero : null,
        vigenciaHasta: f.vigenciaHasta || undefined,
        adjuntos,
      });
      toast(`Solicitud ${r.id} radicada. Nivel requerido: ${r.nivelRequerido}.`);
      refrescarContadores();
      nav(`/solicitudes/${r.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const opt = (xs: { id: string; nombre: string }[]) => xs.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>);
  return (
    <>
      <h1>Nueva solicitud</h1>
      <p className="sub">Radique cotizaciones, expediciones y movimientos que requieren aprobación técnica. El nivel de aprobación se calcula con la matriz de atribuciones vigente.</p>
      <form className="card" onSubmit={enviar}>
        <div className="form">
          <label className="f">Tipo de movimiento
            <select value={f.tipoMovimiento} onChange={(e) => set('tipoMovimiento', e.target.value)}>{cat.tiposMovimiento.map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          {conPoliza && (
            <label className="f"><span>Número de póliza <span className="req">*</span></span>
              <span style={{ display: 'flex', gap: 6 }}>
                <input value={f.polizaNumero} onChange={(e) => set('polizaNumero', e.target.value)} onBlur={(e) => precargar(e.target.value)} placeholder="CU-11-123456" required style={{ flex: 1 }} />
                <button type="button" className="btn sec sm" onClick={() => precargar(f.polizaNumero)}>Precargar</button>
              </span>
            </label>
          )}
          <label className="f">Ramo
            <select value={f.ramoId} onChange={(e) => { set('ramoId', e.target.value); set('productoId', ''); }}>{opt(cat.ramos.filter((r) => r.activo))}</select>
          </label>
          <label className="f">Producto
            <select value={f.productoId} onChange={(e) => set('productoId', e.target.value)}>
              <option value="">(Sin especificar)</option>
              {opt(cat.productos.filter((p) => p.activo && p.ramoId === f.ramoId))}
            </select>
          </label>
          <label className="f">Tipo de negocio
            <select value={f.tipoNegocio} onChange={(e) => set('tipoNegocio', e.target.value)}>{opt(cat.tiposNegocio.filter((t) => t.activo))}</select>
          </label>
          {yo.rol !== 'intermediario' && (
            <>
              <label className="f">Oficina
                <select value={oficinaSel} onChange={(e) => { set('oficinaId', e.target.value); set('intermediarioId', ''); }} disabled={oficinas.length === 1}>
                  {oficinas.length > 1 && <option value="">Seleccione…</option>}
                  {opt(oficinas)}
                </select>
              </label>
              <label className="f">Intermediario
                <select value={f.intermediarioId} onChange={(e) => set('intermediarioId', e.target.value)}>
                  <option value="">Directo (sin intermediario)</option>
                  {opt(inters)}
                </select>
              </label>
            </>
          )}
          <label className="f"><span>Tomador / asegurado <span className="req">*</span></span><input value={f.tomadorNombre} onChange={(e) => set('tomadorNombre', e.target.value)} required placeholder="Razón social o nombre" /></label>
          <label className="f"><span>NIT / cédula <span className="req">*</span></span><input value={f.tomadorId} onChange={(e) => set('tomadorId', e.target.value)} required placeholder="900123456-7" /></label>
          <label className="f"><span>Valor asegurado (COP) <span className="req">*</span></span>
            <input type="number" min={1} step={1} value={f.valorAsegurado} onChange={(e) => set('valorAsegurado', e.target.value)} required placeholder="850000000" />
            {f.valorAsegurado && <small className="ayuda">{dinero(Number(f.valorAsegurado))}</small>}
          </label>
          <label className="f">Prima estimada (COP)<input type="number" min={0} step={1} value={f.primaEstimada} onChange={(e) => set('primaEstimada', e.target.value)} /></label>
          <label className="f"><span>Vigencia desde <span className="req">*</span></span><input type="date" value={f.vigenciaDesde} onChange={(e) => set('vigenciaDesde', e.target.value)} required /></label>
          <label className="f">Vigencia hasta<input type="date" value={f.vigenciaHasta} onChange={(e) => set('vigenciaHasta', e.target.value)} /><small className="ayuda">Vacío = un año</small></label>
        </div>
        <label className="f" style={{ marginTop: 14 }}><span>Descripción y justificación técnica <span className="req">*</span></span>
          <textarea value={f.descripcion} onChange={(e) => set('descripcion', e.target.value)} required placeholder="Condiciones solicitadas, objeto del contrato, siniestralidad, descuentos, motivo del movimiento…" />
        </label>

        <h2 style={{ marginTop: 18 }}>Documentos soporte <small className="ayuda">PDF, imágenes o Excel · máx. {maxMb} MB por archivo</small></h2>
        {requeridos.map((d) => (
          <div className="doc-row" key={d.id}>
            <span className="n">{d.nombre} {d.obligatorio ? <span className="req">*</span> : <span className="muted">(opcional)</span>}</span>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.xls,.xlsx,.csv" onChange={(e) => setDocs((x) => ({ ...x, [d.id]: e.target.files?.[0] ?? null }))} aria-label={d.nombre} />
          </div>
        ))}
        <div className="doc-row">
          <span className="n">Otros documentos</span>
          <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.xls,.xlsx,.csv" onChange={(e) => setExtra([...(e.target.files ?? [])])} aria-label="Otros documentos" />
        </div>

        {aviso && <div className="ok">{aviso}</div>}
        <div className="req-box" aria-live="polite">
          {ev ? (
            <>
              Nivel de aprobación requerido: <b>Nivel {ev.nivel} · {cat.niveles[ev.nivel as 1]}</b>
              {ev.porDefecto && <span className="muted"> (ninguna regla aplica: nivel por defecto)</span>}
              <br />
              <span className="muted">Ruta: {ev.ruta.map((r) => r.nombre).join(' → ')}. Tiempo objetivo total: {ev.slaTotal} h. Matriz versión {ev.versionId ?? '—'}.</span>
            </>
          ) : (
            <span className="muted">Indique ramo y valor asegurado para calcular el nivel de aprobación.</span>
          )}
        </div>
        <MensajeError msg={error} />
        <button className="btn" type="submit" disabled={enviando}>{enviando ? 'Radicando…' : 'Radicar solicitud'}</button>{' '}
        <button className="btn sec" type="button" onClick={() => nav('/solicitudes')}>Cancelar</button>
      </form>
    </>
  );
}
