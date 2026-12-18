import type { EstadoSla, Nivel, Portal, Rol } from '../shared/dominio';

export interface Yo {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  rolNombre: string;
  portal: Portal;
  oficinaId: string | null;
  intermediarioId: string | null;
  ramos: string[];
}

export interface Carga {
  id: number;
  inicio: number;
  fin: number | null;
  estado: string;
  fechaCorte: string | null;
  detalle: string | null;
}

export interface Catalogos {
  ramos: { id: string; nombre: string; activo: boolean }[];
  productos: { id: string; ramoId: string; nombre: string; activo: boolean }[];
  oficinas: { id: string; nombre: string; codigo: string | null; activa: boolean }[];
  intermediarios: { id: string; nombre: string; oficinaId: string; activo: boolean }[];
  tiposNegocio: { id: string; nombre: string; activo: boolean }[];
  documentosRequeridos: { id: string; nombre: string; ramoId: string | null; tipoMovimiento: string | null; obligatorio: boolean; activo: boolean }[];
  tiposMovimiento: string[];
  tiposConPoliza: string[];
  niveles: Record<Nivel, string>;
  parametros: { sla: Record<Nivel, number>; alertasRenovacion: number[]; nivelPorDefecto: Nivel; adjuntoMaxMb: number; ventanaRenovacionDias: number };
  ultimaCarga: Carga | null;
}

export interface SolicitudFila {
  id: string;
  tipoMovimiento: string;
  ramoId: string;
  ramo: string;
  oficina: string;
  intermediario: string;
  intermediarioId: string | null;
  tomadorNombre: string;
  tomadorId: string;
  polizaNumero: string | null;
  valorAsegurado: number;
  estado: string;
  resultado: string | null;
  nivelRequerido: number;
  nivelActual: number;
  creadaEn: number;
  miTurno: boolean;
  sla: EstadoSla;
}
