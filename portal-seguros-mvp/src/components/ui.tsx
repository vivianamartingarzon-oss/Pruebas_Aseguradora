import { useEffect, useState, type ReactNode } from 'react';
import type { EstadoSla } from '../../shared/dominio';
import { fechaHora } from '../formato';
import type { Carga } from '../tipos';

const CLASE_ESTADO: Record<string, string> = {
  'En revisión': 'p-rev',
  Devuelta: 'p-dev',
  'Enviada al core': 'p-ok',
  Cerrada: 'p-gray',
  Rechazada: 'p-no',
  Anulada: 'p-gray',
  Aprobada: 'p-ok',
  'Aprobada con condiciones': 'p-cond',
  Pendiente: 'p-gray',
  'En trámite': 'p-rev',
  Renovada: 'p-ok',
  'No renovada': 'p-no',
  Pagada: 'p-ok',
  Liquidada: 'p-rev',
  'En proceso': 'p-env',
  Retenida: 'p-no',
};

export const Pill = ({ children }: { children: string }) => <span className={`pill ${CLASE_ESTADO[children] ?? 'p-gray'}`}>{children}</span>;

export function EstadoSolicitud({ estado, resultado }: { estado: string; resultado?: string | null }) {
  return (
    <>
      <Pill>{estado}</Pill>
      {resultado && estado !== 'Rechazada' && estado !== 'En revisión' ? (
        <>
          {' '}
          <Pill>{resultado}</Pill>
        </>
      ) : null}
    </>
  );
}

const DOT = { verde: 'd-g', ambar: 'd-a', rojo: 'd-r', na: 'd-n' } as const;
export const Semaforo = ({ sla }: { sla: EstadoSla }) => (
  <span className="nowrap">
    <span className={`dot ${DOT[sla.semaforo]}`} />
    {sla.texto}
  </span>
);
export const Punto = ({ c }: { c: keyof typeof DOT }) => <span className={`dot ${DOT[c]}`} />;

export function Kpis({ items }: { items: { valor: ReactNode; etiqueta: string; tono?: string }[] }) {
  return (
    <div className="kpis">
      {items.map((k, i) => (
        <div key={i} className={`kpi ${k.tono ?? ''}`}>
          <div className="v">{k.valor}</div>
          <div className="l">{k.etiqueta}</div>
        </div>
      ))}
    </div>
  );
}

export function Barras({ datos }: { datos: Record<string, number> | null }) {
  const e = Object.entries(datos ?? {}).sort((a, b) => b[1] - a[1]);
  if (!e.length) return <div className="empty">Sin datos</div>;
  const m = Math.max(...e.map((x) => x[1]));
  return (
    <div className="bars">
      {e.map(([l, v]) => (
        <div className="row" key={l}>
          <span className="lab">{l}</span>
          <span className="bar" style={{ width: `${Math.max(4, (v / m) * 60)}%` }} />
          <span className="n">{v}</span>
        </div>
      ))}
    </div>
  );
}

export const Cargando = () => <div className="cargando">Cargando…</div>;
export const MensajeError = ({ msg }: { msg: string | null }) => (msg ? <div className="err" role="alert">{msg}</div> : null);

export function FechaCorte({ carga }: { carga: Carga | null | undefined }) {
  if (!carga) return <p className="corte">Sin cargas del datalake registradas.</p>;
  return (
    <p className="corte">
      Fuente: datalake · fecha de corte <b>{carga.fechaCorte}</b> · última carga {fechaHora(carga.fin ?? carga.inicio)}
    </p>
  );
}

let avisar: (m: string) => void = () => {};
export const toast = (m: string) => avisar(m);
export function Toasts() {
  const [msgs, setMsgs] = useState<{ id: number; m: string }[]>([]);
  useEffect(() => {
    avisar = (m) => {
      const id = Date.now() + Math.random();
      setMsgs((x) => [...x, { id, m }]);
      setTimeout(() => setMsgs((x) => x.filter((y) => y.id !== id)), 4000);
    };
  }, []);
  return (
    <>
      {msgs.map((x, i) => (
        <div key={x.id} className="toast" role="status" style={{ bottom: 22 + i * 60 }}>
          {x.m}
        </div>
      ))}
    </>
  );
}

/** Hook mínimo de carga de datos. */
export function useDatos<T>(cargar: () => Promise<T>, deps: unknown[]) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    setError(null);
    cargar()
      .then((d) => vivo && setDatos(d))
      .catch((e) => vivo && setError(e.message));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { datos, error, recargar: () => setN((x) => x + 1) };
}
