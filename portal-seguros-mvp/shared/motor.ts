/**
 * Motor de aprobaciones multinivel (PRD §5.2.B y §6.1).
 * Función pura: recibe el estado de la solicitud y una acción, y devuelve los
 * cambios a persistir, el evento de trazabilidad y a quién notificar.
 */
import { NIVELES, type EstadoSolicitud, type Nivel } from './dominio.js';

export interface EstadoFlujo {
  estado: EstadoSolicitud;
  nivelRequerido: number;
  nivelActual: number;
  asignadaEn: number;
  condiciones: string | null;
  resultado: string | null;
  polizaExpedida: string | null;
}

export type Accion =
  | { tipo: 'aprobar'; comentario: string }
  | { tipo: 'aprobar_condiciones'; comentario: string }
  | { tipo: 'devolver'; comentario: string }
  | { tipo: 'rechazar'; comentario: string }
  | { tipo: 'escalar'; comentario: string }
  | { tipo: 'reenviar'; comentario: string }
  | { tipo: 'registrar_expedicion'; comentario: string; polizaExpedida: string }
  | { tipo: 'anular'; comentario: string }
  | { tipo: 'escalamiento_automatico' };

export type Destinatario = 'aprobadores_nivel_actual' | 'aprobadores_nivel_anterior' | 'solicitante';

export interface ResultadoAccion {
  cambios: Partial<EstadoFlujo>;
  evento: { accion: string; comentario: string; nivel: number | null };
  notificar: { a: Destinatario[]; titulo: string };
}

export class ErrorFlujo extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const nombreNivel = (n: number) => NIVELES[n as Nivel] ?? `Nivel ${n}`;

export function aplicarAccion(s: EstadoFlujo, a: Accion, ahora = Date.now()): ResultadoAccion {
  const comentario = 'comentario' in a ? a.comentario.trim() : '';
  if (a.tipo !== 'escalamiento_automatico' && !comentario)
    throw new ErrorFlujo('El comentario es obligatorio.');
  const n = s.nivelActual;

  switch (a.tipo) {
    case 'aprobar':
    case 'aprobar_condiciones': {
      exigir(s.estado === 'En revisión', 'La solicitud no está en revisión.');
      const conCond = a.tipo === 'aprobar_condiciones';
      const condiciones = conCond
        ? [s.condiciones, `Nivel ${n}: ${comentario}`].filter(Boolean).join('\n')
        : s.condiciones;
      if (n < s.nivelRequerido) {
        return {
          cambios: { nivelActual: n + 1, asignadaEn: ahora, condiciones },
          evento: {
            accion: conCond ? 'Aprobado con condiciones' : 'Aprobado',
            comentario: `${comentario} → Pasa a nivel ${n + 1} (${nombreNivel(n + 1)}).`,
            nivel: n,
          },
          notificar: { a: ['aprobadores_nivel_actual', 'solicitante'], titulo: `Aprobada en nivel ${n}, pasa a nivel ${n + 1}` },
        };
      }
      const resultado = condiciones ? 'Aprobada con condiciones' : 'Aprobada';
      return {
        cambios: { estado: 'Enviada al core', resultado, condiciones, asignadaEn: ahora },
        evento: { accion: resultado, comentario: `${comentario} → Enviada al core para expedición.`, nivel: n },
        notificar: { a: ['solicitante'], titulo: `${resultado}: lista para expedición en el core` },
      };
    }
    case 'devolver':
      exigir(s.estado === 'En revisión', 'La solicitud no está en revisión.');
      return {
        cambios: { estado: 'Devuelta', asignadaEn: ahora },
        evento: { accion: 'Devuelta para ajustes', comentario, nivel: n },
        notificar: { a: ['solicitante'], titulo: 'Solicitud devuelta para ajustes' },
      };
    case 'rechazar':
      exigir(s.estado === 'En revisión', 'La solicitud no está en revisión.');
      return {
        cambios: { estado: 'Rechazada', resultado: 'Rechazada', asignadaEn: ahora },
        evento: { accion: 'Rechazada', comentario, nivel: n },
        notificar: { a: ['solicitante'], titulo: 'Solicitud rechazada' },
      };
    case 'escalar':
      exigir(s.estado === 'En revisión', 'La solicitud no está en revisión.');
      exigir(n < 4, 'El nivel 4 es el máximo; no se puede escalar.');
      return {
        cambios: { nivelActual: n + 1, nivelRequerido: Math.max(s.nivelRequerido, n + 1), asignadaEn: ahora },
        evento: { accion: 'Escalada manualmente', comentario: `${comentario} → Nivel ${n + 1}.`, nivel: n },
        notificar: { a: ['aprobadores_nivel_actual', 'solicitante'], titulo: `Escalada a nivel ${n + 1}` },
      };
    case 'reenviar':
      exigir(s.estado === 'Devuelta', 'Solo se pueden reenviar solicitudes devueltas.');
      return {
        cambios: { estado: 'En revisión', asignadaEn: ahora },
        evento: { accion: 'Reenviada con ajustes', comentario, nivel: null },
        notificar: { a: ['aprobadores_nivel_actual'], titulo: 'Solicitud reenviada con ajustes' },
      };
    case 'registrar_expedicion':
      exigir(s.estado === 'Enviada al core', 'Solo se registra la expedición de solicitudes enviadas al core.');
      exigir(!!a.polizaExpedida.trim(), 'Indique el número de póliza o movimiento expedido en el core.');
      return {
        cambios: { estado: 'Cerrada', polizaExpedida: a.polizaExpedida.trim() },
        evento: { accion: 'Cerrada (expedida en el core)', comentario: `${comentario} · Póliza/movimiento: ${a.polizaExpedida.trim()}`, nivel: null },
        notificar: { a: ['solicitante'], titulo: 'Solicitud cerrada: expedida en el core' },
      };
    case 'anular':
      exigir(s.estado === 'Devuelta' || s.estado === 'En revisión', 'Solo se anulan solicitudes en trámite.');
      return {
        cambios: { estado: 'Anulada' },
        evento: { accion: 'Anulada', comentario, nivel: null },
        notificar: { a: ['aprobadores_nivel_actual'], titulo: 'Solicitud anulada por el solicitante' },
      };
    case 'escalamiento_automatico':
      exigir(s.estado === 'En revisión', 'La solicitud no está en revisión.');
      exigir(n < 4, 'El nivel 4 no tiene nivel superior.');
      return {
        cambios: { nivelActual: n + 1, nivelRequerido: Math.max(s.nivelRequerido, n + 1), asignadaEn: ahora },
        evento: {
          accion: 'Escalamiento automático por SLA',
          comentario: `Venció el tiempo de respuesta del nivel ${n} sin decisión. Pasa a nivel ${n + 1} (${nombreNivel(n + 1)}).`,
          nivel: n,
        },
        notificar: {
          a: ['aprobadores_nivel_actual', 'aprobadores_nivel_anterior', 'solicitante'],
          titulo: `Escalamiento automático a nivel ${n + 1} por vencimiento de SLA`,
        },
      };
  }
}

function exigir(cond: boolean, msg: string): asserts cond {
  if (!cond) throw new ErrorFlujo(msg, 409);
}
