import { describe, expect, it } from 'vitest';
import { estadoSla, nivelRequerido, umbralAlerta, type ReglaMatriz } from '../shared/dominio';
import { aplicarAccion, type EstadoFlujo } from '../shared/motor';

const reglas: ReglaMatriz[] = [
  { ramoId: 'CU', tipoMovimiento: null, tipoNegocio: null, valorMin: 0, valorMax: 500e6, nivel: 1 },
  { ramoId: 'CU', tipoMovimiento: null, tipoNegocio: null, valorMin: 500e6, valorMax: 2000e6, nivel: 2 },
  { ramoId: 'CU', tipoMovimiento: null, tipoNegocio: null, valorMin: 2000e6, valorMax: 10000e6, nivel: 3 },
  { ramoId: 'CU', tipoMovimiento: null, tipoNegocio: null, valorMin: 10000e6, valorMax: null, nivel: 4 },
  { ramoId: 'CU', tipoMovimiento: 'Cancelación / revocación', tipoNegocio: null, valorMin: 0, valorMax: null, nivel: 2 },
];
const d = (valor: number, tipo = 'Expedición') => ({ ramoId: 'CU', tipoMovimiento: tipo, tipoNegocio: 'NUEVO', valorAsegurado: valor });

describe('matriz de atribuciones', () => {
  it('asigna el nivel por rango de valor (límites incluyentes arriba)', () => {
    expect(nivelRequerido(reglas, d(500e6)).nivel).toBe(1);
    expect(nivelRequerido(reglas, d(500e6 + 1)).nivel).toBe(2);
    expect(nivelRequerido(reglas, d(2000e6)).nivel).toBe(2);
    expect(nivelRequerido(reglas, d(9000e6)).nivel).toBe(3);
    expect(nivelRequerido(reglas, d(20000e6)).nivel).toBe(4);
  });
  it('con varias reglas aplica la de mayor nivel', () => {
    expect(nivelRequerido(reglas, d(100e6, 'Cancelación / revocación')).nivel).toBe(2);
  });
  it('sin regla aplicable usa el nivel por defecto', () => {
    expect(nivelRequerido(reglas, { ...d(1), ramoId: 'XX' })).toEqual({ nivel: 2, porDefecto: true });
  });
});

describe('SLA y alertas', () => {
  it('semáforo verde, ámbar y rojo', () => {
    const sla = { 1: 24, 2: 48, 3: 72, 4: 72 } as const;
    const ahora = Date.now();
    const s = (h: number) => estadoSla({ estado: 'En revisión', nivelActual: 1, asignadaEn: ahora - h * 3600e3 }, sla, ahora).semaforo;
    expect(s(5)).toBe('verde');
    expect(s(19)).toBe('ambar');
    expect(s(25)).toBe('rojo');
  });
  it('umbral de alerta de renovación', () => {
    expect(umbralAlerta(70, [60, 30, 15])).toBeNull();
    expect(umbralAlerta(45, [60, 30, 15])).toBe(60);
    expect(umbralAlerta(10, [60, 30, 15])).toBe(15);
  });
});

describe('motor de aprobaciones', () => {
  const base: EstadoFlujo = { estado: 'En revisión', nivelRequerido: 2, nivelActual: 1, asignadaEn: 0, condiciones: null, resultado: null, polizaExpedida: null };
  it('exige comentario', () => {
    expect(() => aplicarAccion(base, { tipo: 'aprobar', comentario: '  ' })).toThrow(/obligatorio/);
  });
  it('aprobar en nivel inferior sube al siguiente nivel', () => {
    expect(aplicarAccion(base, { tipo: 'aprobar', comentario: 'ok' }).cambios.nivelActual).toBe(2);
  });
  it('aprobar con condiciones en nivel bajo conserva las condiciones hasta la aprobación final', () => {
    const r1 = aplicarAccion(base, { tipo: 'aprobar_condiciones', comentario: 'deducible 10 %' });
    const r2 = aplicarAccion({ ...base, ...r1.cambios }, { tipo: 'aprobar', comentario: 'ok' });
    expect(r2.cambios.estado).toBe('Enviada al core');
    expect(r2.cambios.resultado).toBe('Aprobada con condiciones');
  });
  it('no escala más allá del nivel 4', () => {
    expect(() => aplicarAccion({ ...base, nivelActual: 4 }, { tipo: 'escalar', comentario: 'x' })).toThrow();
  });
});
