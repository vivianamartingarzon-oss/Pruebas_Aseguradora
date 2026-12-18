import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Catalogos, Yo } from './tipos';

interface Sesion {
  yo: Yo | null;
  cat: Catalogos | null;
  contadores: { pendientes: number; notificaciones: number };
  cargando: boolean;
  recargar: () => Promise<void>;
  refrescarContadores: () => void;
  salir: () => Promise<void>;
}

const Ctx = createContext<Sesion>(null as unknown as Sesion);
export const useSesion = () => useContext(Ctx);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [yo, setYo] = useState<Yo | null>(null);
  const [cat, setCat] = useState<Catalogos | null>(null);
  const [contadores, setContadores] = useState({ pendientes: 0, notificaciones: 0 });
  const [cargando, setCargando] = useState(true);

  const refrescarContadores = useCallback(() => {
    api.get<typeof contadores>('/api/contadores').then(setContadores).catch(() => {});
  }, []);

  const recargar = useCallback(async () => {
    setCargando(true);
    try {
      const u = await api.get<Yo>('/api/auth/yo');
      setYo(u);
      setCat(await api.get<Catalogos>('/api/catalogos'));
      refrescarContadores();
    } catch {
      setYo(null);
      setCat(null);
    } finally {
      setCargando(false);
    }
  }, [refrescarContadores]);

  useEffect(() => {
    recargar();
    const vencida = () => {
      setYo(null);
    };
    window.addEventListener('sesion-vencida', vencida);
    return () => window.removeEventListener('sesion-vencida', vencida);
  }, [recargar]);

  useEffect(() => {
    if (!yo) return;
    const t = setInterval(refrescarContadores, 60_000);
    return () => clearInterval(t);
  }, [yo, refrescarContadores]);

  const salir = async () => {
    await api.post('/api/auth/logout');
    setYo(null);
    setCat(null);
  };

  return <Ctx.Provider value={{ yo, cat, contadores, cargando, recargar, refrescarContadores, salir }}>{children}</Ctx.Provider>;
}

export const puedeCrear = (yo: Yo) => yo.rol === 'intermediario' || yo.portal === 'Oficinas' || yo.rol === 'admin';
export const esAdmin = (yo: Yo) => yo.rol === 'admin';
export const veAdmin = (yo: Yo) => yo.rol === 'admin' || yo.rol === 'auditor';
