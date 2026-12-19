import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { MensajeError } from '../components/ui';
import { MARCA } from '../marca';
import { useSesion } from '../sesion';

interface UsuarioDemo {
  id: string;
  nombre: string;
  rol: string;
  portal: string;
}

export default function Login() {
  const { recargar } = useSesion();
  const nav = useNavigate();
  const [q] = useSearchParams();
  const [prov, setProv] = useState<{ internos: boolean; externos: boolean; demo: boolean } | null>(null);
  const [demo, setDemo] = useState<UsuarioDemo[]>([]);
  const [sel, setSel] = useState('');
  const [error, setError] = useState<string | null>(q.get('error') === 'usuario_no_habilitado' ? 'Su usuario no está habilitado en la plataforma. Contacte al administrador.' : null);

  useEffect(() => {
    api.get<typeof prov>('/api/auth/proveedores').then((p) => {
      setProv(p);
      if (p?.demo) api.get<UsuarioDemo[]>('/api/auth/demo/usuarios').then((u) => { setDemo(u); setSel(u[0]?.id ?? ''); });
    }).catch((e) => setError(e.message));
  }, []);

  const entrarDemo = async () => {
    try {
      await api.post('/api/auth/demo', { usuarioId: sel });
      await recargar();
      nav('/');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const grupos = ['Intermediarios', 'Oficinas', 'Oficina Principal'];
  return (
    <div className="login">
      <div className="card">
        <div className="detalle-head">
          <div className="logo" style={{ color: 'var(--g)', borderColor: 'var(--g)' }}>LOGO<br />oficial</div>
          <div>
            <h1>{MARCA.nombre}</h1>
            <div className="muted">{MARCA.subtitulo}</div>
          </div>
        </div>
        <div className="franja" />
        <MensajeError msg={error} />
        <div className="stack">
          {prov?.internos && (
            <a className="btn" href="/api/auth/oidc/internos/login" style={{ textAlign: 'center', textDecoration: 'none' }}>
              Entrar con cuenta corporativa (Microsoft)
            </a>
          )}
          {prov?.externos && (
            <a className="btn sec" href="/api/auth/oidc/externos/login" style={{ textAlign: 'center', textDecoration: 'none' }}>
              Entrar como intermediario
            </a>
          )}
          {prov && !prov.internos && !prov.externos && !prov.demo && (
            <div className="note">No hay proveedores de identidad configurados. Revise las variables de entorno (README).</div>
          )}
        </div>
        {prov?.demo && (
          <div style={{ marginTop: 18 }}>
            <div className="note">
              <b>Modo demostración.</b> Entre como cualquier usuario de prueba (datos ficticios). Desactive <code>AUTH_DEMO</code> en producción.
            </div>
            <label className="f">
              Entrar como
              <select value={sel} onChange={(e) => setSel(e.target.value)}>
                {grupos.map((g) => (
                  <optgroup key={g} label={`Portal ${g}`}>
                    {demo.filter((u) => u.portal === g).map((u) => (
                      <option key={u.id} value={u.id}>{u.nombre} · {u.rol}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <button className="btn" style={{ marginTop: 12 }} onClick={entrarDemo} disabled={!sel}>
              Entrar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
