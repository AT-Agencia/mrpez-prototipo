// @ts-check
/**
 * Piezas comunes del generador: tiempo en milisegundos, cola de eventos y fábrica de entidades.
 * Internamente el generador trabaja con milisegundos UTC (enteros, múltiplos de 1 s) y convierte a
 * instantes ISO de Bogotá solo al escribir. Dueño: PV-03.
 */
import { deMs } from '../../nucleo/tiempo.js';
import { crearId } from '../../nucleo/ids.js';
import { ESQUEMAS } from '../../contratos/entidades.js';

export const SEG = 1000;
export const MIN = 60 * SEG;
export const HORA = 60 * MIN;
export const DIA = 24 * HORA;
const DESPLAZAMIENTO = 5 * HORA;

/** Instante ISO de Bogotá. @param {number} ms */
export const iso = (ms) => deMs(ms);
/** Fecha civil de Bogotá. @param {number} ms */
export const diaDe = (ms) => new Date(ms - DESPLAZAMIENTO).toISOString().slice(0, 10);
/** Mes civil 'AAAA-MM'. @param {number} ms */
export const mesDe = (ms) => new Date(ms - DESPLAZAMIENTO).toISOString().slice(0, 7);
/** Milisegundos de una fecha civil y hora 'HH:MM'. @param {string} fecha @param {string} [hora] */
export const msDe = (fecha, hora = '00:00') => Date.parse(`${fecha}T${hora}:00-05:00`);
/** Medianoche de Bogotá del día del instante. @param {number} ms */
export const medianoche = (ms) => ms - ((ms - DESPLAZAMIENTO) % DIA + DIA) % DIA;
/** Minutos transcurridos del día civil. @param {number} ms */
export const minutoDelDia = (ms) => Math.floor((ms - medianoche(ms)) / MIN);
/** Día de la semana 0 = domingo … 6 = sábado. @param {number} ms */
export const diaSemanaNum = (ms) => new Date(ms - DESPLAZAMIENTO).getUTCDay();
/** Redondea a segundos. @param {number} ms */
export const aSegundos = (ms) => Math.round(ms / SEG) * SEG;
/** Parse de un instante ISO. @param {string} s */
export const ms = (s) => Date.parse(s);

/** Cola de prioridad por instante (y orden de llegada a igual instante). */
export class Cola {
  constructor() {
    /** @type {{t:number, s:number, f:Function, d:any}[]} */
    this.h = [];
    this.n = 0;
  }
  /** @param {number} t @param {Function} f @param {any} [d] */
  poner(t, f, d) {
    const h = this.h;
    const e = { t, s: this.n++, f, d };
    h.push(e);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (menor(h[p], e)) break;
      h[i] = h[p];
      i = p;
    }
    h[i] = e;
  }
  sacar() {
    const h = this.h;
    const top = h[0];
    const ultimo = /** @type {any} */ (h.pop());
    if (h.length) {
      let i = 0;
      const n = h.length;
      for (;;) {
        const a = 2 * i + 1;
        if (a >= n) break;
        const b = a + 1;
        const c = b < n && menor(h[b], h[a]) ? b : a;
        if (menor(ultimo, h[c])) break;
        h[i] = h[c];
        i = c;
      }
      h[i] = ultimo;
    }
    return top;
  }
  get tamano() { return this.h.length; }
  get primero() { return this.h[0]; }
}
/** @param {{t:number, s:number}} a @param {{t:number, s:number}} b */
const menor = (a, b) => a.t < b.t || (a.t === b.t && a.s < b.s);

/**
 * Fábrica de entidades con identificadores correlativos por colección y campos base.
 */
export function crearFabrica() {
  /** @type {Record<string, any[]>} */
  const colecciones = {};
  /** @type {Record<string, number>} */
  const contadores = {};
  return {
    colecciones,
    /**
     * @param {string} col @param {Record<string, any>} datos @param {number} enMs
     * @returns {any}
     */
    nueva(col, datos, enMs) {
      const esq = ESQUEMAS[col];
      const n = (contadores[col] = (contadores[col] || 0) + 1);
      const t = iso(enMs);
      const e = { id: esq.prefijo ? crearId(esq.prefijo, n) : datos.id, ...datos, creadoEn: t, actualizadoEn: t, version: 1 };
      (colecciones[col] ||= []).push(e);
      return e;
    },
    /** Marca una escritura posterior. @param {any} e @param {number} enMs */
    tocar(e, enMs) {
      const t = iso(enMs);
      if (Date.parse(t) > Date.parse(e.actualizadoEn)) e.actualizadoEn = t;
      e.version += 1;
    },
    /** @param {string} col */
    lista(col) { return (colecciones[col] ||= []); },
  };
}

/** Poisson pequeño (Knuth). @param {{siguiente:()=>number}} azar @param {number} lambda */
export function poisson(azar, lambda) {
  if (lambda <= 0) return 0;
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k += 1; p *= azar.siguiente(); } while (p > L);
  return k - 1;
}

/** Redondea pesos a centenas. @param {number} n */
export const centenas = (n) => Math.round(n / 100) * 100;
