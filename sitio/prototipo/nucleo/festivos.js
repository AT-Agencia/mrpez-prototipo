// @ts-check
/**
 * Festivos de Colombia calculados con la regla vigente (Ley 51 de 1983, «Ley Emiliani»):
 *
 * - Fijos, se celebran el día que caen: 1 ene, 1 may, 20 jul, 7 ago, 8 dic y 25 dic.
 * - Trasladables al lunes siguiente si no caen en lunes: 6 ene (Reyes), 19 mar (San José),
 *   29 jun (San Pedro y San Pablo), 15 ago (Asunción), 12 oct (Día de la Raza),
 *   1 nov (Todos los Santos) y 11 nov (Independencia de Cartagena).
 * - Ligados a la Pascua: Jueves y Viernes Santo (sin traslado); Ascensión (+43 días),
 *   Corpus Christi (+64) y Sagrado Corazón (+71), que ya caen en lunes.
 *
 * Módulo autónomo (no importa `tiempo.js`) para que `tiempo.js` pueda usar la tabla por defecto.
 * Dueño: PV-01.
 */

const DIA_MS = 86400000;

/** @param {number} a @param {number} m @param {number} d */
const aDia = (a, m, d) => Math.floor(Date.UTC(a, m - 1, d) / DIA_MS);
/** @param {number} n */
const deDia = (n) => new Date(n * DIA_MS).toISOString().slice(0, 10);

/** Acepta FechaCivil o Instante (se toma su día civil en Bogotá). @param {string} v */
function fechaDe(v) {
  if (typeof v !== 'string') throw new TypeError('Se esperaba una fecha AAAA-MM-DD o un instante ISO');
  if (v.length === 10) return v;
  const ms = Date.parse(v);
  if (Number.isNaN(ms)) throw new TypeError(`Instante no válido: ${v}`);
  return new Date(ms - 5 * 3600000).toISOString().slice(0, 10);
}
/** @param {string} f */
const numeroDia = (f) => aDia(Number(f.slice(0, 4)), Number(f.slice(5, 7)), Number(f.slice(8, 10)));
/** 0 = domingo … 6 = sábado. @param {number} n */
const semanaDe = (n) => (((n + 4) % 7) + 7) % 7; // 1970-01-01 fue jueves

/**
 * Domingo de Pascua (algoritmo anónimo gregoriano, Meeus/Jones/Butcher).
 * @param {number} anio
 * @returns {number} número de día desde 1970-01-01
 */
export function domingoDePascua(anio) {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return aDia(anio, mes, dia);
}

/** Lunes siguiente (o el mismo día si ya es lunes). @param {number} n */
const alLunes = (n) => n + ((8 - semanaDe(n)) % 7);

/**
 * Festivos de un año con su nombre, ordenados. Dos festivos que coinciden (p. ej. 30/06/2025)
 * aparecen como una sola fecha con los dos nombres.
 * @param {number} anio
 * @returns {{fecha: string, nombre: string}[]}
 */
export function festivosDe(anio) {
  const pascua = domingoDePascua(anio);
  /** @type {[number, string][]} */
  const lista = [
    [aDia(anio, 1, 1), 'Año Nuevo'],
    [alLunes(aDia(anio, 1, 6)), 'Día de los Reyes Magos'],
    [alLunes(aDia(anio, 3, 19)), 'Día de San José'],
    [pascua - 3, 'Jueves Santo'],
    [pascua - 2, 'Viernes Santo'],
    [aDia(anio, 5, 1), 'Día del Trabajo'],
    [pascua + 43, 'Ascensión del Señor'],
    [pascua + 64, 'Corpus Christi'],
    [pascua + 71, 'Sagrado Corazón de Jesús'],
    [alLunes(aDia(anio, 6, 29)), 'San Pedro y San Pablo'],
    [aDia(anio, 7, 20), 'Día de la Independencia'],
    [aDia(anio, 8, 7), 'Batalla de Boyacá'],
    [alLunes(aDia(anio, 8, 15)), 'Asunción de la Virgen'],
    [alLunes(aDia(anio, 10, 12)), 'Día de la Raza'],
    [alLunes(aDia(anio, 11, 1)), 'Día de Todos los Santos'],
    [alLunes(aDia(anio, 11, 11)), 'Independencia de Cartagena'],
    [aDia(anio, 12, 8), 'Día de la Inmaculada Concepción'],
    [aDia(anio, 12, 25), 'Navidad'],
  ];
  /** @type {Map<number, string[]>} */
  const porDia = new Map();
  for (const [n, nombre] of lista) porDia.set(n, [...(porDia.get(n) || []), nombre]);
  return [...porDia.entries()].sort((x, y) => x[0] - y[0]).map(([n, nombres]) => ({ fecha: deDia(n), nombre: nombres.join(' y ') }));
}

/** @type {Map<number, Map<string, string>>} */
const cache = new Map();
/** @param {number} anio */
function mapaDe(anio) {
  let m = cache.get(anio);
  if (!m) {
    m = new Map(festivosDe(anio).map((f) => [f.fecha, f.nombre]));
    cache.set(anio, m);
  }
  return m;
}

/** Festivos de Colombia 2025–2027 (Ley Emiliani aplicada), en orden. @type {string[]} */
export const FESTIVOS = Object.freeze([2025, 2026, 2027].flatMap((a) => festivosDe(a).map((f) => f.fecha)));

/** Nombre del festivo o `null`. Funciona para cualquier año. @param {string} fecha */
export function nombreFestivo(fecha) {
  const f = fechaDe(fecha);
  return mapaDe(Number(f.slice(0, 4))).get(f) || null;
}

/** @param {string} fecha FechaCivil o Instante */
export function esFestivo(fecha) {
  return nombreFestivo(fecha) !== null;
}

/** Ni domingo ni festivo (el sábado es hábil). @param {string} fecha */
export function esDiaHabil(fecha) {
  const f = fechaDe(fecha);
  return semanaDe(numeroDia(f)) !== 0 && !esFestivo(f);
}

/** @param {string} fecha @returns {string} la misma si ya es hábil */
export function diaHabilAnterior(fecha) {
  let n = numeroDia(fechaDe(fecha));
  while (!esDiaHabil(deDia(n))) n -= 1;
  return deDia(n);
}

/** @param {string} fecha @returns {string} la misma si ya es hábil */
export function diaHabilSiguiente(fecha) {
  let n = numeroDia(fechaDe(fecha));
  while (!esDiaHabil(deDia(n))) n += 1;
  return deDia(n);
}
